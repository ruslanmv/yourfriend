#!/usr/bin/env python3
"""Render and validate a transparent idle loop locally from the shipped VRM/VRMA.
No external avatar website, network clip, or AI image generation is needed.
"""
from __future__ import annotations

import base64
import contextlib
import io
import os
from pathlib import Path
import signal
import subprocess
import time
import urllib.request

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

OUTPUT = Path("dist/avatar/animations/companion-idle.webp")
BUDGET = 2_000_000


@contextlib.contextmanager
def server(command, url):
    process = subprocess.Popen(command, start_new_session=True)
    try:
        for _ in range(120):
            if process.poll() is not None:
                raise RuntimeError("Vite server exited")
            try:
                with urllib.request.urlopen(url, timeout=1) as response:
                    if response.status == 200:
                        break
            except OSError:
                time.sleep(0.5)
        else:
            raise RuntimeError("Vite server did not start")
        yield
    finally:
        if process.poll() is None:
            os.killpg(process.pid, signal.SIGTERM)
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)


def assert_frame(frame):
    alpha = frame.getchannel("A")
    bounds = alpha.getbbox()
    if not bounds or bounds[3] - bounds[1] < frame.height * 0.55:
        raise RuntimeError("Avatar missing or too small")
    if any(alpha.getpixel(p) > 8 for p in [(0, 0), (419, 0), (0, 699), (419, 699)]):
        raise RuntimeError("Opaque background detected")
    if sum(alpha.histogram()[:9]) < frame.width * frame.height * 0.4:
        raise RuntimeError("Insufficient transparent background")


def capture(browser):
    url = "http://127.0.0.1:4174/tools/idle-capture.html"
    with server(["npm", "run", "dev", "--", "--host", "127.0.0.1", "--port", "4174", "--strictPort", "--base", "/"], url):
        page = browser.new_page(viewport={"width": 420, "height": 700}, device_scale_factor=1)
        try:
            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_function("Boolean(window.idleCapture)", timeout=120000)
            info = page.evaluate("async () => { const c = await window.idleCapture; return {fps:c.fps, duration:c.duration, motion:c.motion}; }")
            frames = []
            for index in range(info["fps"] * info["duration"]):
                png = page.evaluate("async i => (await window.idleCapture).frame(i)", index)
                frame = Image.open(io.BytesIO(base64.b64decode(png.split(",", 1)[1]))).convert("RGBA")
                assert_frame(frame)
                frames.append(frame)
            print("Captured", len(frames), "frames from", info["motion"])
            return frames, info
        finally:
            page.close()


def encode(frames, info):
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    delays = [round((i + 1) * 1000 / info["fps"]) - round(i * 1000 / info["fps"]) for i in range(len(frames))]
    for quality in [80, 72, 64, 56, 48]:
        frames[0].save(OUTPUT, format="WEBP", save_all=True, append_images=frames[1:],
                       duration=delays, loop=0, quality=quality, method=4)
        if OUTPUT.stat().st_size <= BUDGET:
            break
    if OUTPUT.stat().st_size > BUDGET:
        raise RuntimeError(f"Idle exceeds {BUDGET} byte budget")
    with Image.open(OUTPUT) as loop:
        if not loop.is_animated or loop.n_frames < 20 or loop.info.get("loop") != 0:
            raise RuntimeError("Encoded asset is not a continuous animated loop")
        first = loop.convert("RGBA")
        differences = []
        for i in range(1, loop.n_frames):
            loop.seek(i)
            current = loop.convert("RGBA")
            assert_frame(current)
            diff = ImageChops.difference(first.convert("RGB"), current.convert("RGB"))
            differences.append(sum(ImageStat.Stat(diff).mean) / 3)
        if max(differences) < 0.25:
            raise RuntimeError("Decoded frames are effectively frozen")
        print(f"Verified {loop.n_frames} moving frames; max pixel mean difference {max(differences):.2f}; {OUTPUT.stat().st_size} bytes")


def browser_smoke(browser):
    url = "http://127.0.0.1:4175/yourfriend/"
    with server(["npm", "run", "preview", "--", "--host", "127.0.0.1", "--port", "4175", "--strictPort"], url):
        for label, width, height, mobile in [("mobile", 390, 844, True), ("desktop-no-webgl", 1440, 900, False)]:
            context = browser.new_context(viewport={"width": width, "height": height}, is_mobile=mobile, has_touch=mobile)
            # No WebGL required for the fallback, even on a desktop.
            context.add_init_script("""if (!matchMedia('(pointer: coarse)').matches) {
                const get = HTMLCanvasElement.prototype.getContext;
                HTMLCanvasElement.prototype.getContext = function(type, ...args) {
                    if (type === 'webgl2' || type === 'webgl') return null;
                    return get.call(this, type, ...args);
                };
            }""")
            page = context.new_page()
            model_requests = []
            page.on("request", lambda request: model_requests.append(request.url) if request.url.endswith(".vrm") else None)
            page.goto(url, wait_until="domcontentloaded")
            page.locator(".immersion-gateway__begin").click()
            page.locator(".hero-avatar").scroll_into_view_if_needed()
            page.wait_for_selector(".hero-avatar[data-live-state='loop']", timeout=30000)
            image = page.locator(".avatar-loop")
            assert image.evaluate("img => img.complete && img.naturalWidth === 420")
            page.screenshot(path=f"dist/idle-smoke-{label}.png")
            # An opaque test backdrop isolates the avatar from moving scene
            # layers. This verifies pixels shown by the browser, not just
            # an onLoad event or an advancing animation timer.
            image.evaluate("img => img.style.backgroundColor = '#101e38'")
            first = Image.open(io.BytesIO(image.screenshot())).convert("RGB")
            differences = []
            for _ in range(3):
                page.wait_for_timeout(900)
                current = Image.open(io.BytesIO(image.screenshot())).convert("RGB")
                diff = ImageChops.difference(first, current)
                differences.append(sum(ImageStat.Stat(diff).mean) / 3)
            assert max(differences) > 0.10, f"{label}: avatar pixels are frozen"
            assert not model_requests, f"{label} fetched the heavy model: {model_requests}"
            context.close()
            print("Browser smoke passed:", label)


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--enable-webgl",
            "--ignore-gpu-blocklist", "--disable-dev-shm-usage",
        ])
        frames, info = capture(browser)
        encode(frames, info)
        browser_smoke(browser)
        browser.close()


if __name__ == "__main__":
    main()
