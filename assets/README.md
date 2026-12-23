# Assets

Both files are written by [`tools/make_assets.py`](../tools/make_assets.py) from numbers in the script: the meshes
and the two PNG textures inside them are generated, and nothing from another model, texture pack or tool goes in.
They are original to this repository, under its [MIT license](../LICENSE) like the code. `just assets` writes them again, byte for
byte; `just validate-assets` checks them with the Khronos glTF Validator.

| File | What it is for |
|---|---|
| `demo.glb` | The scene of the `scene` example. A ground that repeats a checker texture; a `stack` node with two crates that share one mesh, the upper one scaled, turned and the parent of a `marker` pyramid; a `sign` placed by a matrix. The marker has no indices, normals or texture coordinates and two primitives with plain colors. |
| `second.glb` | A second scene built in another way, to show that loading does not depend on how `demo.glb` is laid out: one interleaved vertex buffer with a stride, 32-bit and 8-bit indices, no `scene` field and no hierarchy. |

`pulse verify` holds `demo.glb` to exact numbers: 6 nodes, 5 meshes drawn 6 times, 5 surfaces, 2 textures, and the
marker at (-1.555, 1.7, -0.054) in the world. The sign's texture `corners` is red at the top left, green at the top
right, blue at the bottom left and yellow at the bottom right; the checks look for those colors on screen to prove
that textures are the right way up. If you change the script, change `pkg/cli/verify_scene.blood` with it.
