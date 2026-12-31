# WebMaya Studio 7

Open [index.html](index.html) in a current desktop browser with WebGL enabled. The standalone HTML includes the editor, Three.js, modelling extensions, font, icons and editable example. It runs directly from disk. No account or server is required. On a small screen, use the layers and inspector controls at opposite ends of the mode bar. Scroll the timeline toolbar horizontally to reach more actions.

The compiled editor is committed at the root. Download the [standalone HTML](https://raw.githubusercontent.com/kai9987kai/webmaya/main/index.html) and save it as `index.html`, or clone the repository. The previous [Component Studio v6 guide](https://github.com/kai9987kai/webmaya/blob/ca087c1ac9b6089b3fd0706599604ea010a1f9d0/README.md) remains available for older projects.

## First project

1. With no saved scene, the studio opens a 15-part instant camera. Press Space to preview the camera move. Press Space again to pause. Use **File → New scene** for a blank canvas. **File → Instant camera example** loads the model again.
2. Add a cube, choose **Face**, click one triangle and choose **Select planar**. A side of the default cube contains 32 triangles. **Inset region** at 20% creates one perimeter around them. **Extrude Region** at 0.45 lifts the inset patch. The original **Inset Each** still works triangle by triangle.
3. Open **Tools → Mesh health → Inspect mesh**. The example above should have 256 triangles, no open edges and a volume of approximately 9.152 cubic scene units. Select issues for inspection or use **Clean mesh** to reconcile winding and remove coincident or collapsed faces. Undo restores the previous mesh.
4. In **Object**, use the transform gizmo, or type coordinates and press Enter. Press K at frame 0, scrub to another frame, move the object and press K. Select a key to set its outgoing easing. The video camera button adds a view key.
5. Save a local project with **Ctrl S**. IndexedDB autosave stays in the current browser and origin, where available. Files on disk, privacy settings and storage limits can affect persistence. Keep project files for important work.

## Controls

| Action | Input |
|---|---|
| Command palette | Ctrl or Cmd K |
| Object, face, vertex, sculpt | F8 through F11 or mode bar |
| Select, move, rotate, scale | Q, W, E, R |
| Orbit, pan, zoom | Drag, right drag, scroll |
| Frame selection or all | F or A |
| Front, side, top, projection | 1, 3, 7, 5 |
| Viewport shading | Backslash |
| Maximise viewport | Tab when canvas is focused |
| Measure between two visible surfaces | M, click twice, Esc to exit. Shift snaps to the closest vertex on the hit triangle |
| Box select components | B then drag. Shift adds and Ctrl removes |
| Toggle individual components | Shift click |
| Temporary snap inversion | Hold Ctrl |
| Proportional vertex editing | O |
| Brush radius, smooth, invert | Square brackets, Shift, Alt |
| Play, record object key | Space, K |
| Retime or remove a key | Drag or right-click. Shift with Left or Right nudges a focused key |
| Undo, redo, duplicate | Ctrl Z, Ctrl Y or Ctrl Shift Z, Ctrl D |

## What changed

- The four editing modes, sculpt brushes and masks, CSG operations, modifiers, deformers, materials, HDR environments, shadows, bloom, shading modes, project history, timeline, turntable and original exports are available. Tools are grouped into a searchable scene list, a viewport toolbar and inspector tabs.
- Patch selection compares normals to the seed. Inset scales each convex planar patch around its area centroid. Adaptive triangle subdivision splits adjacent edges to avoid T-junctions. Symmetry clips crossing triangles at the local origin and interpolates corner data at the cut.
- Brush hit testing uses the source triangle ID returned by indirect BVH traversal. Geometry history packs typed arrays and caches attribute versions. Use `attribute.needsUpdate = true` after changing an array through the developer console. Undo history is capped at 30 entries with a soft limit of 128 million JSON characters and at least two entries when available.
- View controls include projection switching, saved views, surface distance, custom snap increments, isolation, a fading grid and a clean PNG export. The GPU can idle when the scene is still.
- Camera and object keys can be retimed, copied and pasted. Occupied targets are protected. Frame, lens, bookmarks, view and track settings are included in saved projects.

## Interchange and limits

- Open v6 project files directly. V7 writes conventional Three.js geometry arrays in downloaded projects and uses a more compact format in autosave. Use a dedicated copy when moving between versions. A v6 installation cannot use the new internal autosave representation.
- Import self-contained GLB or glTF, standalone OBJ geometry and STL. The importer flattens static meshes, bakes transforms and expands instances. It does not rebuild external dependency trees, skeletal rigs, imported animation clips or OBJ material libraries. Bake skinned meshes before import.
- GLB and glTF include supported object transform tracks with linear glTF interpolation between keys. Camera motion and the editor's easing are best preserved in a project or rendered video. OBJ and STL carry geometry. Exporting the model is separate from project backup.
- Use **Export → Render animation · WebM** for one encoded frame per timeline frame, including both endpoints. It requires WebCodecs with VP8, uses the viewport resolution rounded down to even dimensions and allows up to six minutes. Keep the viewport fixed. Camera keys take precedence over a turntable. **Live playblast · WebM** uses MediaRecorder and may drop frames on slower devices. Browser support varies. Both video paths are silent.
- HDR files are session resources. Reload them after reopening. Per-corner UVs, colours and sculpt masks are supported by the new region and seam tools. Boolean remeshing can discard extra attributes. Verify material and UV results before export. Mesh health uses approximate positional welding, does not test self-intersections and cannot certify printability. Clean mesh does not fill holes.
- Inputs are limited to 2,500 objects, 400,000 triangles per mesh and 1,000,000 triangles total. Available memory can impose a lower practical limit. Large images, undo history, topology operations and in-memory video encoding all consume additional memory.

## Source and testing

The editor modules share scope. Edit the files in `src/`, then run the build and commit the resulting root `index.html` alongside the source. The build joins modules in dependency order, bundles JavaScript with esbuild and embeds the CSS, markup, fonts, icons and dependency notices. The site packaging step copies the editor and social image to `dist/client` and generates the Cloudflare Worker in `dist/server`. The directory `dist/` remains untracked.

Use Node 22 or newer for builds. Run the following from the repository root to install the locked dependencies, build the editor and test the site, editor source, topology and storage.

```sh
npm ci
npm test
```

- `npm run build` rebuilds the editor and site without running the tests.
- `npm run build:editor` rebuilds just the portable HTML.
- `npm run build:site` packages the committed HTML and social card using only Node.
- `npm run test:geometry` runs the geometry and storage tests.

For offline browser checks, install Python 3.11 or newer and Playwright. Initial installation and browser provisioning require internet access. The tests run with networking disabled.

```sh
python3 -m pip install playwright
python3 -m playwright install chromium
npm run test:browser
```

Use `npm run test:all` for both the Node and browser suites. For a local browser, pass its executable path to `python3 tests/check.py --browser /path/to/chromium` or set `CHROMIUM_PATH`. With ffprobe on PATH the WebCodecs test also decodes and counts the encoded frames. `python3 tests/check.py --skip-video` excludes both browser video tests.

The [verification logs](verification/) cover the released HTML and the [SHA256SUMS](SHA256SUMS) file records the release contents. From the repository root on Linux, use `sha256sum -c SHA256SUMS` to check the files. Browser results are from Chromium on Linux with software WebGL and a simulated narrow viewport. Physical phone, pen, Safari, Firefox and all combinations of imported scenes and modifiers have not been tested.

## Source map

| File | Main responsibility |
|---|---|
| `src/interface.html`, `src/tools.html`, `src/render.html`, `src/palette.html` | Workspace and inspector controls |
| `src/legacy.css`, `src/studio.css` | Base component rules, desktop and responsive layout |
| `src/editor.js` | Editor, scene, history, sculpting, materials, commands and file interchange |
| `src/topology.js` | Patch selection, region inset, stitched subdivision, inspection, cleanup and symmetry |
| `src/stage.js` | Cameras, guides, measurements and still capture |
| `src/animation.js`, `src/export.js` | Animation, live capture and WebCodecs rendering |
| `src/storage.js` | Geometry packing, validation and portable file expansion |
| `src/example.js`, `src/previews.json` | Editable camera and local primitive thumbnails |
| `src/studio.js`, `src/startup.js` | UI binding and startup |
| `build.mjs`, `scripts/build-site.mjs` | Standalone build and site packaging |
| `tests/` | Site, source, geometry, storage and browser regressions |

The repository includes the [GNU General Public License v3](LICENSE). Third-party licence notices are embedded in the HTML and available through **Help → About WebMaya 7**.

To regenerate the 11 primitive icons after changing their geometry, run `python3 tools/previews.py` after installing the test dependencies, then rebuild. The source already includes the rendered icons. On this build, the optional regeneration check matched all 11 PNGs.

The lockfile pins the original v6 Three.js and BVH versions. npm marks three-mesh-bvh 0.7.8 and webm-muxer 5.1.4 as deprecated. Any update to the geometry or video dependencies should be checked against the included tests.
