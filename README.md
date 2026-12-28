<div align="center">
  <table>
    <thead>
      <tr>
        <th align="center" width="120"><a href="./README.md" title="English">&nbsp;✓ English&nbsp;</a></th>
        <th align="center" width="120"><a href="./README.zh-CN.md" title="简体中文">&nbsp;简体中文&nbsp;</a></th>
      </tr>
    </thead>
  </table>
</div>

<h1 align="center">FanMade World Kit</h1>
<p align="center"><strong>Will your 3D room line up with someone else’s hallway?</strong></p>
<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="./examples/studio.glb">Template</a> ·
  <a href="#doorway-format">Format</a> ·
  <a href="#contributing">Contribute</a>
</p>

FanMade World Kit lets two authors build a room and a hallway separately. Use the hallway’s doorway measurements to check your room locally, even if the two models have different origins or orientations.

Suppose the hallway doors are **4 metres apart**. Once the west door lines up, how far off is the east door?

<div align="center">
<table>
  <thead>
    <tr><th width="220" align="center">Model</th><th width="175" align="center">Spacing</th><th width="200" align="center">Offset</th></tr>
  </thead>
  <tbody>
    <tr><td align="center"><a href="./examples/rotated.json">90° turn</a></td><td align="center"><code>4.00 m</code></td><td align="center"><strong>✓ 0 cm</strong></td></tr>
    <tr><td align="center"><a href="./examples/drift.json">East shift</a></td><td align="center"><code>4.20 m</code></td><td align="center"><strong>✗ 20 cm</strong></td></tr>
  </tbody>
</table>
<p><a href="./assets/doorways-en.svg">View 3D diagram</a> · <a href="./assets/doorways-compact-en.svg">Portrait layout</a></p>
</div>

## Quick start

Use **Node.js 20 or later**. No package installation, account, or network connection is needed after cloning.

```sh
git clone https://github.com/Grimnirobser/fanmade-world-kit.git
cd fanmade-world-kit
node check.mjs examples/studio.json examples/rotated.json
```

The [candidate](./examples/rotated.json) is translated and rotated 90° relative to the [reference](./examples/studio.json). Both doors moved together.

```text
PASS  2 openings | 0.0 mm max horizontal error
```

Now try the [deliberately misaligned example](./examples/drift.json). This command should exit with code `1`.

```sh
node check.mjs examples/studio.json examples/drift.json
```

```text
FAIL  west -> east | horizontal 200.0 mm | limit 20.0 mm
```

## Check a model

1. Import [`examples/studio.glb`](./examples/studio.glb) into Blender. The fictional 8 × 6 m studio has two empty nodes, `PORTAL_west` and `PORTAL_east`.
2. Keep each marker at the centre of its threshold. Move or rotate the entire room together with its markers. Keep the marker scale at 1.
3. Export a single static scene as GLB with **Custom Properties** enabled to preserve `width` and `height`. Save it as `my-room.glb` in the project root.
4. Run the same check against the reference.

```sh
node check.mjs examples/studio.json my-room.glb
```

If your editor drops empty nodes, supply a [JSON table](./examples/rotated.json) with the measured doorway frames in your model’s coordinates. For a different space, use its own reference file.

> [!IMPORTANT]
> This check compares doorway **markers**. It does not inspect mesh openings, obstacles, textures, permissions, or visual quality. A wall can still block a correctly marked doorway. Verify the exported geometry and walk through both doors before accepting a room.

## Doorway format

A `world-openings/1` table identifies a place and a template revision. Each opening has a stable ID, a frame, and clear dimensions. All coordinates are in metres with **Y up**. The marker’s local **+Z points into the room**.

```json
{
  "format": "world-openings/1",
  "place": "demo.campus.studio",
  "revision": "0000000000000001",
  "openings": [
    { "id": "west", "frame": [-2, 0, 3, 3.141592653589793], "width": 1.2, "height": 2.2 },
    { "id": "east", "frame": [2, 0, 3, 3.141592653589793], "width": 1.2, "height": 2.2 }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `place`, `revision` | Both JSON tables must match. For GLB input, the reference supplies these values. |
| `id` | Unique within the room. The ID `west` maps to the empty node `PORTAL_west`. |
| `frame` | `[x, y, z, yaw]` at the centre of the threshold. Yaw is a rotation about +Y in radians. |
| `width`, `height` | Clear opening dimensions. GLB markers store these numbers in node `extras`. |

For each pair of doors, the checker compares the position of one door from the other in both directions. It allows **20 mm horizontally**, **10 mm vertically**, **10 mm in width or height**, and **1° of relative yaw**. A heading error can also cause a large horizontal miss across a long room. With a single door, the checker can compare dimensions only.

The CLI accepts up to 64 markers, JSON up to 1 MiB, and GLB up to 24 MiB with a JSON chunk up to 1 MiB. Exit codes are `0` for a match, `1` for measured differences, and `2` for incompatible input or invalid usage.

## Contributing

A useful first contribution is a small, fictional room that exposes a measurement or exporter edge case. Add a test under [`test/`](./test/) and run `node --test`. You can also [open an issue](https://github.com/Grimnirobser/fanmade-world-kit/issues) with the command, expected result, and actual output.

Keep public examples synthetic. Leave private floor plans, personal details, restricted locations, and original captures out of issues and pull requests. The checker runs locally and uploads nothing.
