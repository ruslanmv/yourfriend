Place production `.vrma` ambient clips here. The marketing site uses its own gentle procedural idle until you wire the product's curated animation library into `AvatarCanvas.tsx`.


## Local standing idle loops (2026-12-15)

The hero uses Maya, with Harper as the alternate if the first clip fails validation.
Both are CC0 1.0 standing motions from the reference project
[3D-Avatar-Chatbot, pinned revision 79a7e9c](https://github.com/ruslanmv/3D-Avatar-Chatbot/tree/79a7e9c15f549c62de4804f50d5c8170abe0a3ef/addons/vrma-idle-cc0).
That project's README documents the original Innerscene assets, conversion and
AvatarSample_A arm/grounding checks. Copied verbatim (Git blob hashes):

- idle_standing_maya.vrma: b1f31c6cbc44d3851d0c02f88420c5e08fbe0971
- idle_standing_harper.vrma: 7b70d70ad02a581950100d75a8a5f455493512f5

These assets are served locally under the configured Vite base path. The
procedural skeletal idle starts before either file is loaded and continues if
both clips fail. A static poster is reserved for loading or a genuine rendering
limitation, reduced motion or data saver.
