# Hybrid hero idle rendering

The public marketing hero is not the interactive chatbot. A phone should not need
to fetch the 15 MB VRM or initialize a GPU just to see a companion breathing.

- Mobile/coarse-pointer: transparent 420 x 700 animated WebP, six seconds,
  15 frames per second, generated from the same AvatarSample_A VRM and local
  Maya/Harper VRMA (CC0), with a procedural skeletal fallback during capture.
- Desktop: start with the rendered loop; switch to live VRM after its readiness
  checks. If WebGL fails, the loop remains available.
- Reduced motion/data saver: static poster, no loop or VRM. Offscreen: stop
  decoding the animated image and pause the live canvas.
- No new runtime JavaScript library and no remote animation requests.

The production Pages workflow generates and verifies the WebP in the validation
job, uploads it as an artifact, and inserts that exact artifact into the build
before publishing. It refuses to publish a frozen, opaque, or over-budget loop.
The image is deliberately not checked in by hand.

To generate and preview locally (requires Node, Python and Chromium):

```sh
npm ci
npm run build
pip install playwright pillow
python -m playwright install chromium
python scripts/render_companion_idle.py
npm run preview
```

The Python script renders from a local Vite capture page, tests the encoded
alpha and pixel motion, then loads the production build in Chromium using a
mobile viewport and a desktop with WebGL disabled. Both must visibly animate
without fetching a VRM. Screenshots are available as workflow artifacts.
This is a browser smoke test, not a physical Android/iOS device benchmark.
