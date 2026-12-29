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
<p align="center"><strong>Connect independently built scenes into one walkable world.</strong></p>
<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="./docs/Import.md">Import guide</a> ·
  <a href="#templates">Templates</a> ·
  <a href="./docs/SDK.md">SDK</a> ·
  <a href="#review">Review</a>
</p>

FanMade World Kit is a local 3D editor and JavaScript SDK. Drop in a scene to find entrances, check walkable surfaces and try a connection you can undo. The demo joins a sunlit market and a neon street to a campus. Each author can keep their own origin, orientation and visual style.

<p align="center"><a href="./assets/map-en.jpg">Layout</a> · <a href="./assets/market-en.jpg">Market</a> · <a href="./assets/lantern-en.jpg">Lantern Lane</a> · <a href="./assets/touch-en.jpg">Phone preview</a></p>

A door can line up in a drawing and still lead straight into a wall. The kit checks doorway markers, floor triangles and walking clearance. For example, if the west door matches, does the east door still land in the right place?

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

Use Node.js 20+ and a WebGL 2 browser. The studio loads its renderer from the local installation.

```sh
git clone https://github.com/Grimnirobser/fanmade-world-kit.git
cd fanmade-world-kit
npm ci
npm run example
```

The [two-street demo](http://127.0.0.1:4173/world) starts a guided walk of about 44 metres. Visit the market, turn back through the hall, then cross the arcade into Lantern Lane. The demo removes its temporary inbox on shutdown. Stop it with Control + C. Run `npm run world` to open [your own editor](http://127.0.0.1:4173/) with a persistent local inbox. To change ports use `npm run world -- --port=4180`. Both commands work offline after installation.

1. **Test walk** crosses three connected doorways. Try **Walk back** in the opposite direction. In **Explore**, use WASD or the touch stick to move and drag to look. Press Escape to leave.
2. Choose **Import scene** or drop files to see the model, detected entrances and conversion notes. Connect to the current project or select **Open as a separate project**. Use **Add space** to build from a template.
3. Add an arcade when door sizes differ. Select a space to edit its entrances, set walk lighting or replace its model. For a sealed room, preview a cut on a copy or display it on a plinth.
4. In **Access**, green is walkable, amber is clearance and red indicates obstacles. Open **Checks** for placement errors, reachable area, texture and mesh budgets, and the measured frame rate of a completed test walk.
5. **Export** saves an editable `.worldkit` file, a merged GLB or an inspection report. Save a project before closing the tab. A merged GLB keeps free markers only.

## Choose an input

| What you have | What to do |
| --- | --- |
| GLB, glTF, binary FBX, OBJ, STL, PLY, OFF | Select one model with its local dependencies or drop a ZIP with one scene. Check dimensions and entrances. |
| A Three.js or Blender project | Choose **Open → Export from your project** to download an adapter. Capture a static snapshot in your own trusted project. |
| An existing `.worldkit` | **Open project** keeps it separate. **Import scene** connects the whole project with its internal links intact. |
| A point cloud, Gaussian scan, photo or clip | Walk around a 3D scan exhibit, or visit a gallery with a photo or short clip. The plinth or gallery provides the walking surface. |

The [import guide](./docs/Import.md) covers file limits, ramps, district selection, materials, code and recovery. The importer reads local data. It does not run submitted scripts or reconstruct a walkable street from a video.

## Templates

These are fictional scale models for testing connections. Edit the width, depth and opening size in the studio. The building and the entrance hall are separate starting points.

| GLB | Default footprint | Doorways |
| --- | --- | --- |
| [Courtyard walk](./examples/campus/walk.glb) | 6 × 8 m | North and south |
| [Campus pavilion](./examples/campus/building.glb) | 12 × 9 m | North and south |
| [Entrance hall](./examples/campus/hall.glb) | 8 × 7 m | South, east and north |
| [Gallery](./examples/campus/passage.glb) | 10 × 4 m | West, east and south |
| [Classroom](./examples/campus/class.glb) | 9 × 8 m | North |

The [four-space layout](./examples/campus/layout.json) describes the starting campus. The five new templates use 1.40 × 2.35 m openings by default. The original [two-door studio](./examples/studio.glb) uses 1.20 × 2.20 m. Set matching dimensions when creating a connector.

## Review

Run `npm run world` to enable community entrances. An author can opt in to display when submitting. After a test walk and approval, the reviewer chooses **Connect to local World**, a host gate and a free entrance. Visitors can [walk through the local district](http://127.0.0.1:4173/world). Withdrawal closes every entrance to that work. It cannot revoke downloaded copies.

The standalone editor submits to the **local inbox on this computer**. Check the receiver, provide a credit and source note, and confirm that you may share the model and its embedded images. The receiver reconstructs and checks the submitted project again.

- `npm run studio` prints a private, single-use review link valid for five minutes. Open it in a second tab. Keep the link private. For an author-only session run `npm start` instead.
- A reviewer can open the submitted version, walk it, accept it or return it with a reason. Approval records a decision. It never publishes the scene automatically.
- Authors can withdraw a submission. That removes its file from this inbox and retains a receipt. Export a copy first.
- The standalone server listens on loopback. Keep the same browser profile and port to see your submissions. An operator can [connect a separate inbox](./docs/SDK.md#review-adapter). This repository does not provide a hosted upload account.

## Command line

After `npm ci`, use Node.js to process local files. These commands create new outputs and refuse to overwrite existing files.

```sh
node examples/build-streets.mjs streets
node kit.mjs import "streets/Willow Market.glb" market.worldkit
node kit.mjs import "streets/Lantern Lane.glb" lantern.worldkit
node kit.mjs attach market.worldkit lantern.worldkit combined.worldkit --bridge
node kit.mjs check combined.worldkit
node kit.mjs starter my-campus
node kit.mjs join my-campus/layout.json my-campus/joined.worldkit
node kit.mjs check my-campus/joined.worldkit --json
node kit.mjs export my-campus/joined.worldkit my-campus/joined.glb
```

Use [the SDK](./docs/SDK.md) to place modules in your own application or run the same checks before accepting a contribution.

### Compare doorway tables

```sh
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
> A JSON comparison checks only markers. With a GLB the command also checks the floor, door clearances and reachability. The grid uses 4 cm cells near obstacles and doors, with wider cells across open ground. Enable terrain mode for a single elevation surface. A pass cannot establish photographic accuracy, permission to reuse a model or suitability for every device. Inspect the scene in person before accepting it.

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

For each pair of doors, the checker compares the position of one door from the other in both directions. It allows **20 mm horizontally**, **10 mm vertically**, **10 mm in width or height**, and **1° of relative yaw**. A heading error can also cause a large horizontal miss across a long room. With only one marker, the doorway table can establish dimensions but cannot verify the room’s relative layout.

The CLI accepts up to 64 markers, JSON up to 1 MiB, and GLB up to 24 MiB with a JSON chunk up to 1 MiB. Exit codes are `0` for a match, `1` for measured differences, and `2` for incompatible input or invalid usage.

## Contributing

A useful first contribution is a small, fictional room that exposes a measurement or exporter edge case. Add a test under [`test/`](./test/) and run `node --test`. You can also [open an issue](https://github.com/Grimnirobser/fanmade-world-kit/issues) with the command, expected result, and actual output.

Keep public examples synthetic. Leave private floor plans, personal details, restricted locations, and original captures out of issues and pull requests. The CLI does not upload files. Only an explicit submission sends your project to the selected local receiver.
