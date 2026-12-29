<div align="center">
<table><thead><tr>
<th width="120"><a href="./Import.md">✓ English</a></th>
<th width="120"><a href="./Import.zh-CN.md">简体中文</a></th>
</tr></thead></table>
</div>

# Bring an existing scene into World

[Home](../README.md) · [SDK reference](./SDK.md) · [Example source](../examples/streets.mjs)

## Try two independent scenes

Run `npm ci`, then `npm run example`. Walk from the campus into Willow Market, return to the hall and cross the arcade into Lantern Lane. At the end, use the arrows to walk back. Both scenes are fictional. A normal shutdown discards the demo inbox.

The authors use different origins and floor heights. Their models are rotated 37° and −24°. The market has no markers. The other street has a 1.80 m entrance and the hall has a 1.40 m exit. The kit locates the openings and adds an independent arcade between them, preserving both building scales. To get two original models, the editable projects and the combined layout, run these commands.

```sh
node examples/build-streets.mjs my-streets
node kit.mjs check my-streets/together.worldkit
```

## Import your work

Stop the demo. Run `npm run world`. Drag one model and its companion files into the viewport, or select **Import scene**. Select several self-contained GLB or `.worldkit` files together to preview a batch. The kit tries them in selection order and identifies the failed item if a connection fails. Your open project stays unchanged until confirmation. Files stay on this computer. Submitting to the inbox is a separate action.

1. Check the preview, materials and entrance hints. The default is metres and Y up. Choose **Units and axes** if needed. For marked models, correct the up axis in the original project before export.
2. Accept the suggested link or choose both ends yourself. For an unmarked model the kit estimates floor directions, samples exterior openings, then checks walls, headroom and walking clearance. Search is bounded. It cannot infer geographic provenance, the correct period or an author's intent.
3. Select **Open as a separate project** to submit only your own work. Choose **Connect** to extend your current project. Importing another `.worldkit` preserves internal links and resolves conflicting IDs. You can undo the placement.
4. Inspect **Access**, then test the route in both directions. Click a space to set its walk lighting. Day, dusk and night blend near the entrances. Explore using WASD or the touch stick and drag to look.
5. Save a `.worldkit` for later editing. A merged GLB removes occupied markers and can retain only a shared lighting preset. Keep the originals. The kit bakes transforms, combines compatible batches and drops some original metadata and hierarchy.

## What transfers

| Input | Supported content |
| --- | --- |
| GLB, glTF | Static triangle geometry, two UV sets, vertex colours and local or embedded PNG/JPEG. Supported instances, quantization, Draco and Meshopt expand before budget checks. |
| Materials | Metallic-roughness, normals, occlusion, emissive strength, unlit surfaces, texture transforms and samplers. Supported physical parameters include clearcoat, IOR, transmission, volume, specular, sheen, iridescence and dispersion. Glass still affects collision. |
| Binary FBX and OBJ | FBX attempts to transfer units, geometry and local textures with approximate materials. OBJ accepts faces, vertex colours, positive and negative indices, basic MTL colours and selected texture maps. Reselect missing local files together or export a GLB. |
| STL, PLY and OFF | ASCII and binary STL, common polygon PLY and OFF/COFF. Check dimensions when the source has no unit information. |
| ZIP | Use a standard unencrypted archive containing one main scene and its dependencies. Relative local paths only. URLs, absolute paths, parent traversal and duplicate names are rejected. Limit both compressed and expanded content to 48 MiB and select up to 65 files. |
| Source projects | Export a snapshot within your trusted project. Bake animation, skins, morphs, custom shaders and post-processing first. Simple node animation uses the default pose. Original cameras, lights and gameplay logic do not run inside the kit. |
| Scans | Point PLY, 32-byte record `.splat`, common Gaussian PLY and selected uncompressed Gaussian GLB. A scan without faces is displayed on a separate plinth, with base colour and up to 250,000 points. Bake non-uniform Gaussian scaling. Higher view-dependent colour bands and compressed scans need source preparation. |
| Photos and clips | The browser stages PNG, JPEG or WebP in a gallery. For locally decodable MP4, WebM and MOV files up to 128 MiB, choose a start time and sample up to eight silent seconds at about six frames per second. The project stores images or a frame atlas. Other GLB viewers may display a still atlas. The source video, sound, interactivity and geometry behind the image are not transferred. |

## When a connection fails

- **No entrance.** Try **Scan openings**. It replaces markers on the copy and leaves the walls intact. You can also open the model alone, click the space and use **Pick threshold**.
- **Closed room.** Choose **Cut an opening in a copy**. Check the side, offset, width, height and depth. The operation removes every face inside the chosen cut volume and adds a frame. It can intersect furniture and trim. Inspect the result before accepting.
- **Slopes or stairs.** Try **Ramps and steps**. This single-surface mode samples the lowest upward support in each column. It accepts grades up to about 45% and adjacent rises up to about 16.5 cm. Stairs above a continuous slab, overlapping floors, suspended bridges and moving platforms may need separate levels or dedicated collision geometry. Elevation mode cannot use the large sparse grid.
- **Large site.** A 4 cm grid around obstacles and openings uses wider cells across uninterrupted open ground. Dense districts can still exceed the budget. Choose **Select district** for a square 4–36 m wide, positioned in source coordinates after unit conversion. Geometry outside the square is cut away. **Use plinth** scales a copy and shows the scale in the preview. Neither operation overwrites the original.
- **Over budget.** Allow 24 MiB per GLB and 48 MiB per encoded project. The entire assembly shares 12 spaces, 300,000 triangles, 550,000 vertices, 384 mesh batches, 24 images and 16 × 1024² pixels. Leave capacity for the host and connectors. If necessary, open the work separately and split it into smaller areas.

## Export from code or Blender

Choose **Open → Export from your project** for adapters. For an existing Three.js project, extract the entire `world-kit-three` directory next to your own source file. Call the adapter inside your module once geometry and textures are ready. When the repository is installed as a local package, the same functions are available from `fanmade-world-kit/three`.

```js
const { downloadScene } = await import('./world-kit-three/capture.mjs')
const result = await downloadScene(scene, { look: 'night' })
console.log(result.notices)
```

Pass a visible Scene, Group or Mesh. Update animation to the desired frame first. Custom shaders require baking by default. Only set `approximate: true` if a visual approximation is appropriate, then inspect `notices`. The studio never executes uploaded projects or scripts.

In Blender 4.5, install [the add-on](../tools/world_kit_export.py) from disk. In Object Mode use **File → Export → World Kit Scene (.glb)**. You can restrict the export to selected objects. The add-on takes a temporary snapshot of evaluated visible geometry, modifiers and instances and converts scene units to metres. Optional portal empties such as `PORTAL_entry` must be upright and unscaled with local −Y facing inwards. Give them numeric `width` and `height` custom properties in metres. Export to a new file and check the result in the studio.

## Submit, replace and withdraw

Submission, acceptance and connecting an entrance are separate steps. Authors opt in to local display. A reviewer can connect an accepted work to a free gate. An unshared submission requires a new opt-in submission. Reviewers can disconnect or restore a version from **Manage World entrances**. A stale revision cannot overwrite a newer version. Withdrawal deactivates all entrances to that work. Open visitor pages recheck periodically. Previously saved copies cannot be recalled.

The local district loads the selected work first. A second work joins the same walk when its placement, seams and resource use pass. Otherwise select it from the top menu. This development server binds to loopback. A public service would still need accounts, permission and privacy processes, isolated file processing and a separate publication service.
