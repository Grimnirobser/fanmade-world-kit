<div align="center">
<table><thead><tr>
<th width="120"><a href="./SDK.md">✓ English</a></th>
<th width="120"><a href="./SDK.zh-CN.md">简体中文</a></th>
</tr></thead></table>
</div>

# World Kit SDK

[Studio guide](../README.md) · [Type declarations](../src/index.d.mts) · [Sample connections](../examples/campus/layout.json)

Import the ES module from this checkout or install the local folder into an application. The geometry API works in Node.js 20+ and modern browsers without a renderer. The optional browser studio uses a locally installed renderer. The commands below assume you are in the repository root.

## Connect a pair

Save this example as `join.mjs` in the repository root. Run `node join.mjs` in a folder without an existing `pair.worldkit` or `pair.glb`.

```js
import { writeFileSync } from 'node:fs'
import {
  templateGLB, space, createProject, addSpace, assemble,
  saveProject, exportGLB, summary
} from './src/index.mjs'

const a = space('foyer', 'Foyer', templateGLB('hall'))
const b = space('link', 'Gallery', templateGLB('passage'))
const project = addSpace(createProject('Test pair', a), b, {
  from: 'foyer', exit: 'east', entry: 'west'
})
const result = assemble(project)
console.log(summary(result))
writeFileSync('pair.worldkit', saveProject(project), { flag: 'wx' })
if (result.ok) writeFileSync('pair.glb', exportGLB(result), { flag: 'wx' })
```

Substitute `readFileSync('my-room.glb')` or a browser `File.arrayBuffer()` to bring in an authored model. The first space anchors the layout. Its lexicographically first doorway is placed at the origin facing +Z, keeping the walking grid stable across exports. Each subsequent room moves as one rigid object so the door centres coincide and the two inward axes face opposite directions. The solver checks every additional link for drift. Use a consistent metric scale.

## API

| Call | Result |
| --- | --- |
| `templateGLB(kind, { size, opening })` | GLB bytes. Optional `size` is [width, depth] in metres. Optional `opening` is [clear width, clear height] for all openings. See [template limits](../src/templates/campus.mjs). |
| `space(id, name, bytes)` | A decoded static space. IDs start with a lowercase letter, followed by lowercase letters, digits or hyphens, up to 32 characters. |
| `withMarkers(space, markers)` | A new space with explicit markers in the original model frame. Each marker uses the [doorway format](../README.md#doorway-format). |
| `available(project)`, `candidates(project, space, preferredId)` | Free doorways and compatible pairs ordered by preference. A pair is only a suggestion. Confirm with an author. |
| `addSpace(project, space, pair)`, `removeSpace(project, id)` | A new project. Omit the pair to stage a detached part. Detached parts cannot be walked, merged or submitted. |
| `layout(project)` | World poses, transformed geometry, seam deltas and bounds. |
| `assemble(project)` | The layout plus floor, clearance, collisions, reachability and an inspection route. Check `ok` and `issues`. |
| `worldPoint(pose, point)`, `localPoint(pose, point)` | Rigid coordinate conversion. Poses use [x, y, z, yaw]. Points can omit yaw. |
| `saveProject(project)`, `openProject(bytes)` | Encode and reopen an editable project. You can save unfinished work. |
| `exportGLB(result)`, `encodeModel(space.model)` | Flatten a passing assembly, or export one space. A merged file drops paired doors and renames remaining markers to avoid collisions. |
| `summary(result)` | A serializable report, including per-space pose, marker status and the route. |

`result.walk.route` contains [x, z] points. Each movement must pass `result.walk.canTravel(previous, next)` before changing position. Use `result.walk.roomAt(x, z)` for the current room. The example keeps the camera 1.62 m above the floor. It tests the entire segment, including grid corners. Connecting two spaces never disables collision in adjacent walls.

## File formats and limits

- **Models** See [input formats and conversion](./Import.md). The low-level `decodeModel` reads self-contained static GLB. Author-facing `await ingestFiles(files)` also resolves selected files and expands supported compressed geometry. Keep your original source and interaction code.
- **Portable project** uses UTF-8 JSON with `format: "world-kit/1"`, `title`, `parts` and `links`. Each part has an ID, name and base64 GLB in `glb`. Each link has `from, exit, to, entry`. The receiver reconstructs transforms and navigation. It does not trust a client-supplied result.
- **File-based layout** uses `world-layout/1` with local GLB filenames in `file` instead of embedded content. Use only files next to the layout. Run `node kit.mjs join examples/campus/layout.json campus.worldkit`. Import the resulting project into the studio.
- **Budgets** are 12 spaces, 64 links, 96 total markers, 300,000 triangles, 550,000 vertices including up to 250,000 scan points, 384 mesh batches, 24 images, 16 × 1024² image pixels and 4096 pixels per side. Each GLB is limited to 24 MiB with a 1 MiB JSON chunk. Editable projects are limited to 48 MiB including base64. A project may fit this budget but exceed the merged GLB size or marker limit.
- **Walking** Near doors and obstacles the grid uses 4 cm cells, a 21 cm body radius, 2.02 m standing height and a minimum opening width of 70 cm. Limit the grid to 1.5 million cells and 3,500 per axis. Wide open surfaces may have nonuniform `grid.axisX` and `grid.axisZ` edges. Use `cell` and `coord` for conversion. Terrain mode adds `walk.groundAt(x,z)`. Route length is horizontal distance.
- **Quality** warnings help locate heavy scenes or missing textures. Vertex-coloured examples are valid without textures. Check first-person scale, daylight, occlusion and device performance yourself. The reported frame rate is local to a completed test walk.

## Import an existing scene

Run `node examples/build-streets.mjs demo-source` first. Save this example in the repository root. Each input is `{ name, data }` with Uint8Array or ArrayBuffer data. Pass every companion file explicitly.

```js
import { readFileSync } from 'node:fs'
import { ingestFiles, suggestJoin, sampleProject, assemble } from './src/index.mjs'

const name = 'Willow Market.glb'
const guest = await ingestFiles([{ name, data: readFileSync('demo-source/' + name) }])
if (!guest.project || !guest.info.ready) throw Error(JSON.stringify(guest.info))
const result = suggestJoin(sampleProject(), guest.project, { source: 'hall/north' })
if (!result.project) throw Error(result.reason)
const scene = assemble(result.project)
console.log(result.choice, scene.ok, scene.walk.length)
```

- `importScene(files, options)` handles uncompressed inputs synchronously. `ingestFiles` adds ZIP, FBX and compressed geometry. Use `{ up: 'Z', scale: 0.01 }` for a centimetre model with Z up. Specify window centres and opening dimensions in converted metres.
- `info.ok` checks internal navigation. `info.ready` also requires a free entrance. A scene outside the grid can return `project: null`. Surface `info.errors` and `info.notices` to the creator. Always check the placement in its host.
- `inferEntrances(part)` returns candidates only. `withMarkers` applies them to a copy. `suggestJoin` tries and checks placements. Optional `source` and `target` use `space-id/marker-id`. The returned `choice.bridge` gives the arcade length in metres, or 0 for a direct join. When calling `joinProjects(host, guest, choice)` yourself, validate with `assemble`.
- `mode` is one of `auto`, `original`, `repair`, `doorway`, `exhibit` and `district`. The last four replace markers, trim a doorway, scale an exhibit or crop a region. Show a preview before confirmation. Set `terrain: true` separately. Each space can keep its own `day`, `evening` or `night` lighting in `space.model.look` and the editable project.

## Review adapter

Use `npm run studio` for a local inbox. The terminal prints a private one-use reviewer URL. Open it in a separate tab. The review grant stays in memory for that tab and expires after four hours. Reloading loses the grant. Restart the server with `--review` to obtain another invitation. The author identity uses a browser cookie. Do not change profiles or ports if you need to keep access.

For an operator-controlled application, pass a trusted adapter to `serveStudio({ inbox, receiverName, port })` from [the Node server module](../studio/server.mjs). The operator supplies storage and identity configuration. Project files cannot select a destination or execute code. The server validates incoming projects in a worker before calling the adapter.

| Method | Responsibility |
| --- | --- |
| `put(actor, { title, credit, note, consent, bytes })` | Save validated project bytes, deduplicate retries and return a pending receipt. |
| `list(actor)`, `read(actor, id)` | Return permitted receipts and verified bytes. Authors see only their own records. |
| `decide(actor, { id, action, reason })` | Allow a reviewer to accept or return a pending version. A return needs a reason. Only the author can withdraw a record. |
| `close()` | Close storage. |

A receipt contains `id, title, credit, note, state, reason, created, digest, size`. Never include author identifiers in responses. The standalone adapter stores local test submissions under `~/.fanmade-world-kit/inbox` with a 512 MiB content limit and 2,000 receipts. Run only one server per directory. Supply `--data=/your/folder` to select a separate local folder. Deleting a submission does not remove exported copies or backups.

Keep the service on loopback. It is for trusted local review. A public service still needs accounts, isolated conversion, independent rights review, abuse controls and storage policy. Verify embedded images and remove sensitive metadata before sharing.

## Connect a local World

Use `serveStudio({ world: true, dir })` for the single-process example. It keeps its history with the inbox. An application can provide `serveStudio({ inbox, world, receiverName, port })` instead. See the [example adapter](../studio/local-world.mjs) and [connection checks](../studio/gateway.mjs).

- `world.host` is the trusted host project as bytes. Supply up to six `{ slot, exit, label, cn }` entries in `world.slots`. Exits use `part-id/marker-id` and must be unique. `world.catalog()` lists only active, authorized slots with their revisions and titles. Optional `world.back()` supplies the trusted loopback URL that can embed the visitor view.
- Only a literal boolean `share: true` in `put` grants local display rights. Older receipts default to private. Include permission in retry matching. Visitors do not receive the submission notes or credit field. Resolve any attribution requirements before sharing.
- The inbox adds reviewer-only `mounts(actor)`, `mountHistory(actor, slot)` and `mount(actor, { slot, revision, id, entry })`. Compare revisions on write, starting at zero. Set id and entry to null to clear. Recheck content and display rights on replacement. Invalidate every referencing slot and advance its revision on withdrawal.
- `resolveMount(slot, revision)` is internal. Return the current slot, title, revision, entrance and verified bytes. Never expose it directly to a visitor. The server reassembles a display copy and checks revisions again before returning it. The visitor page is `/world`.

## Test

```sh
npm ci
npm test
npm run check:editor
npm run check:import
npm run check:import -- --touch
npm run check:studio
npm run check:editor -- --touch
npm run check:studio -- --touch
```

Browser tests use a local Chrome installation and disposable inboxes. Use `--out=NEW_FOLDER` to capture inspection screenshots. The touch option emulates a phone viewport.
