<!--
SPDX-FileCopyrightText: 2026 André Fiedler
SPDX-License-Identifier: CC-BY-SA-4.0
-->

# API

## Root contract

`kicad-toolkit` exposes the exact same root classes as the other ECAD toolkits:

```js
import {
    BomTableRenderer,
    CircuitJsonDocument,
    CircuitJsonDocumentContext,
    CircuitJsonIndexer,
    CircuitJsonUnits,
    ManufacturingService,
    Parser,
    PcbInteractionIndex,
    PcbScene3dBuilder,
    PcbScene3dPreparator,
    PcbSvgRenderer,
    ProjectLoader,
    QueryService,
    SchematicSvgRenderer,
    SelfAdjustingComputation,
    SimulationService,
    ToolkitCapabilities,
    ToolkitError
} from 'kicad-toolkit'
```

All source-neutral services are the same implementations exported by
`circuitjson-toolkit` and consume canonical document envelopes or prepared
`CircuitJsonDocumentContext` values directly.

## Parser

```js
import { Parser } from 'kicad-toolkit/parser'

const document = await Parser.parseAsync(
    { fileName: file.name, data: await file.arrayBuffer() },
    { worker: 'auto' }
)
```

The parser subpath also exports the shared `CircuitJsonDocumentContext`,
`DocumentResult`, asset, diagnostic, progress, error, and worker-protocol
classes with the same identities as `circuitjson-toolkit/parser`.
`Parser.parse()`, `parseAsync()`, `tryParse()`, and `supports()` follow the
common contract. Inputs use `{ fileName, data, assets? }`; `data` may be a
string, `ArrayBuffer`, or `Uint8Array`. Successful parsing returns an immutable
`ecad-toolkit.document.v1` envelope with dense CircuitJSON in `document.model`.
The parser applies the shared `CircuitJsonDocument.normalizeModel()` boundary
before validation, so its model is directly consumable by the viewer and the
other common services.

The convergence builder transfers its newly decoded ordinary CircuitJSON and
native extension graphs into the shared owned-document validator. Eligible
graph nodes retain identity and are deeply frozen in place, avoiding a second
full defensive copy. This is an internal ownership optimization after source
decoding: raw caller data remains untrusted, and every public parser parameter,
validation rule, document field, and return shape is unchanged.

Common options include `worker`, `signal`, `onProgress`, `extensions`,
`preserveRaw`, `decodeAssets`, `retainSource`, `transferInput`,
`transferResult`, and `reports`.
Unknown extension/report ids fail with `ERR_CAPABILITY_UNAVAILABLE`.
Worker parsing sends only the same public `{ fileName, data, assets? }` input
shape. Full binary assets remain available in the returned document;
`transferInput: false` preserves caller buffers and `transferInput: true`
transfers exact transferable buffers.

`transferResult: true` is for a host that parses in a worker of its own and
sends the result to another context at once. The canonical model is validated
and frozen as always, but the native extension stays open, because the receiver
seals the copy that it gets, for example with
`CircuitJsonDocumentContext.prepareStructuredCloneAsync()`. Do not keep such a
result in the context that parsed it.

The parser supports native `.kicad_sch`, `.kicad_pcb`, `.kicad_mod`,
`.kicad_sym`, `.kicad_jobset`, `.kicad_dru`, `.kicad_wks`, `.net`, `.cmp`,
legacy `.lib`/`.dcm`/`.mod`, `fp-lib-table`, and `sym-lib-table` inputs. Other
programs use `.net`, `.cmp`, `.lib`, `.dcm`, and `.mod` as well, so
`Parser.supports()` and the project loader take such a file only when it begins
like one of KiCad.

### Retained native model

Canonical CircuitJSON remains the default and is sufficient for shared
rendering, query, BOM, manufacturing, simulation, and 3D services. When a host
needs source-native KiCad schematic, PCB, layer, or interaction fidelity, it
can retain the native renderer model during the same parse and resolve it
through the explicit extension boundary:

```js
import { Parser } from 'kicad-toolkit/parser'
import { KicadExtensionResolver } from 'kicad-toolkit/extensions'

const document = Parser.parse(
    { fileName: 'board.kicad_pcb', data: boardBytes },
    { extensions: ['kicad.native-model'], decodeAssets: 'full' }
)
const nativeModel = KicadExtensionResolver.nativeModel(document)

if (KicadExtensionResolver.hasNativeModel(document)) {
    console.log(nativeModel.pcb)
}
```

`nativeModel(document)` returns the owned `extensions.kicad.native` record only
for an `ecad-toolkit.document.v1` envelope whose owned `source.format` is
exactly `kicad`. It returns `null` for canonical documents that did not request
the extension and for other source formats. Historical renderer models pass
through unchanged only when their owned `sourceFormat` is `kicad` or their
owned schema begins with `urn:kicad-toolkit:` or `kicad-toolkit.`. The resolver
does not invoke accessors or reparse source data.

`ProjectLoader.load()` and `loadAsync()` accept the same
`extensions: ['kicad.native-model']` option and retain the native model on each
returned KiCad document.

Viewers can ask for `extensions: ['kicad.view-model']` instead. It is the native
model with everything that is drawn, listed, or exported, but without the
reports about a board (`layerUsage`, `regionSemantics`, `fidelityDiagnostics`,
`geometryReadiness`, `modelReadiness`, `rigidFlexTopology`, `routeAnalysis`,
`reviewMetadata`, and `footprintExtractionManifest`) and without the raw tree
and the geometry report of a sheet (`kicadAst` and `geometryReadiness`). The
rows of filled areas in `pcb.polygons` have no `segments` and no `contours`
either: `pcb.kicadBoard.drawings` holds the same edges as points, and drawings
take those. The row of the board outline keeps its `segments`. All of this is
not even built then, so large boards open sooner and take less memory.
`$meta.omitted` names the parts that are missing, for example
`pcb.routeAnalysis` or `pcb.polygons.segments`, and
`KicadExtensionResolver.nativeModel(document)` returns this model like the
complete one. If both ids are selected, the result holds the complete model.

## Project loading

```js
import { ProjectLoader } from 'kicad-toolkit/project'

const project = await ProjectLoader.loadAsync([
    { name: 'design.zip', data: zipArrayBuffer }
])
```

`ProjectLoader.load()`, `loadAsync()`, `tryLoad()`, and `supports()` accept
dense `{ name, data, assets? }` entry arrays. ZIP blobs are expanded
internally; callers do not need an app adapter. The files of an archive take
its place under `<archive name without .zip>/<path in the archive>`. Member
paths, entry counts, expanded bytes, per-entry bytes, nesting, and compression
ratio are bounded by the common `archiveLimits` option. Supported entries
become canonical document envelopes; companion files become assets according to
`decodeAssets`. ZIP metadata is preflighted before inflation and every
extracted member is checked against its declared size and CRC32. Async loading
snapshots names, exact byte windows, assets, and options before progress
delivery. Candidates parse independently: successful documents remain in the
project, failed candidates emit deterministic diagnostics, and
`statistics.failureCount` counts those parse failures and the archives that
could not be read.

- A document that is damaged in its archive gives an `ERR_ARCHIVE_INVALID`
  diagnostic whose `source` names it. A damaged companion gives a warning and
  keeps `data: null`.
- An archive that cannot be read is reported under its own name and stays a
  companion while the other entries open.
- An archive inside an archive stays a closed companion. An archive that holds
  nothing but further archives fails with `ERR_ARCHIVE_LIMIT_EXCEEDED` and
  `details.limit` `maxArchiveDepth`.
- Where the unpacked copy of an archive lies beside it, the unpacked file is
  used. Hidden files and folders and `__MACOSX` are left out.
- When nothing opens, `details.diagnostics` of the error lists every file and
  archive with its reason.

### Schematic drawing sheets

Pass the `.kicad_pro`, `.kicad_sch` and `.kicad_wks` files together with their
relative names, or supply their archive. The native and view models expose
the selected template at `schematic.sheet.worksheet`, including in the first
document callback. The template replaces the default drawing sheet. A blank
template, including one with only a zero-length line, turns off both
`borderOn` and `titleBlockOn`.

The loader reads `schematic.page_layout_descr_file` from the nearest project
folder. When several projects share a folder, the loader uses a matching file
stem or an unambiguous top-level sheet path or sheet UUID. A project-relative
path or a path beginning with `${KIPRJMOD}/` can only select a supplied file
inside the folder selection or archive. Both `kicad_wks` and `page_layout`
roots are supported. Standalone sheets, ambiguous projects and projects with
no selection keep the standard drawing sheet. An unavailable or unreadable
selected template also keeps the standard and adds a
`KICAD_DRAWING_SHEET_UNAVAILABLE` warning.

For hosts that fetch files individually,
`KicadProjectDrawingSheet.relativePath(projectBytes, projectFileName)` from
`kicad-toolkit/extensions` returns the normalized worksheet path relative to
the selection. `projectBytes` accepts UTF-8 text, a `Uint8Array` or an
`ArrayBuffer`. Omit `projectFileName` to resolve paths from the project folder.
Absent and unsafe references return an empty string. The helper performs no
file or network access.

Within a project, `titleBlock` states the place of each sheet: `sheetNumber`,
`sheetTotal`, `sheetName`, and `sheetPath`, such as `/Power/Regulator/`. The
path of a root sheet is `/`. A file that several sheets use has the place of the
sheet with the lowest page.

To use another drawing sheet for one render, pass a parsed worksheet to
either native renderer. The same template can be reused on several pages.
Each page supplies its own paper size, title fields and text variables.

```js
import {
    KicadPlainSvgRenderer,
    KicadWorksheetParser,
    SchematicSvgRenderer
} from 'kicad-toolkit/extensions'

const worksheet = KicadWorksheetParser.parse(layoutText)
const plain = KicadPlainSvgRenderer.renderSchematic(nativeModel, { worksheet })
const annotated = SchematicSvgRenderer.render(nativeModel, { worksheet })
```

With `drawingSheet: 'source'` (the default), an explicit `worksheet` replaces
the built-in or project layout, even when either layout is blank. Omit
`worksheet` to use the document's own layout again. `drawingSheet: 'empty'`
hides the drawing sheet even when a worksheet was supplied. Both renderers
leave the source model and template unchanged.

### Progress within a document

With `documentProgress: true`, `loadAsync()` also tells how far it is inside of
a document, so a progress bar keeps moving while a single large board is read:

```js
await ProjectLoader.loadAsync(entries, {
    documentProgress: true,
    onProgress: ({ detail, document, work }) => {
        if (work) show(detail, document?.phase, work.completed / work.total)
    }
})
```

`detail` names the file and `document.phase` its step:

| Phase      | Step                                              | Counts                 |
| ---------- | ------------------------------------------------- | ---------------------- |
| `decode`   | The text of the file is read                      |                        |
| `project`  | Its footprints or symbols become objects          | Footprints and symbols |
| `adapt`    | The CircuitJSON elements are made                 | Parts and pads         |
| `validate` | The document is put together, checked, and frozen |                        |

`work` holds the work of all files in the milliseconds that it usually takes. A
file counts by its size and kind, one of an archive by its unpacked size. The fields
are the same for all source formats, see
[Progress of a load](https://github.com/SunboX/circuitjson-toolkit/blob/main/docs/progress.md).

### First document

A viewer that shows one document of a project does not have to wait for all of
them, nor for its CircuitJSON elements:

```js
const project = await ProjectLoader.loadAsync(entries, {
    worker: false,
    extensions: ['kicad.view-model'],
    firstDocument: {
        select: (fileNames) =>
            fileNames.find((name) => /\.kicad_pcb$/iu.test(name)),
        onNativeModel: (native, fileName, sourceNets) =>
            show(fileName, PcbSvgRenderer.render(native, { side: 'top' }))
    }
})
```

`load()` and `loadAsync()` call `select` once with the names of all supported
files in the order of the result, those of archives with their path. The file
that it returns is read before all others. `onNativeModel` gets its native
model as soon as it is complete, which is after about half the time that the
whole document takes. The drawings of this model are those of the finished
document. The model may hold more than the result keeps. It must not be
changed, and not be used after the call, since the loader goes on working with
it. `sourceNets` lists the `source_net` rows that the document of a board will
have, without its scope in their ids. The drawing names the nets as the file
does, for example `/GPIO0`, and these rows tell the `name` that the document
uses instead, here `GPIO0`, beside the `raw_name`. The list is empty for all
other files.

The order of documents and diagnostics in the result does not depend on the
choice. If `select` returns no name of the list, all files are read in their
order and `onNativeModel` is not called; the same goes for a file that cannot
be read. An error that `onNativeModel` throws ends the load. Functions cannot
be sent to a worker, so the workers of the toolkit ignore the option: a host
that reads in the background calls the loader with `worker: false` in a worker
of its own.

### Workers

The worker path accepts the same public entries without sender-only accounting
fields. Asset byte lengths are derived inside the receiving worker, so
`archiveLimits` include assets in `none`, `metadata`, and `full` decode modes.

The project subpath also exports the shared `ArchiveEntryPath`, `ArchiveLimits`,
`ProjectResult`, and `ZipArchiveInspector` identities from
`circuitjson-toolkit/project`.

For PCB projects, the loader resolves `${KIPRJMOD}` references against the
directory of the nearest owning `.kicad_pro` entry and emits exact canonical
asset paths. It falls back to the `.kicad_pcb` directory only when the project
contains no owning project entry. Every visible native footprint model becomes
its own `cad_component` row. Full asset mode keeps the companion bytes
available to ECAD Forge and the shared 3D viewer without an app-specific
resolver.

## Package layout

| Subpath                                   | Purpose                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------ |
| `kicad-toolkit/parser`                    | Common parser, context, errors, assets, diagnostics, progress, worker protocol |
| `kicad-toolkit/project`                   | Common project loader, archive inspector/limits, project envelope              |
| `kicad-toolkit/renderers`                 | Shared CircuitJSON SVG and BOM renderers                                       |
| `kicad-toolkit/interaction`               | Shared PCB interaction service                                                 |
| `kicad-toolkit/query`                     | Shared document query service                                                  |
| `kicad-toolkit/manufacturing`             | Shared manufacturing exporters                                                 |
| `kicad-toolkit/simulation`                | Shared injected simulation service                                             |
| `kicad-toolkit/scene3d`                   | Shared CircuitJSON scene builder and preparator                                |
| `kicad-toolkit/capabilities`              | Common capability inventory                                                    |
| `kicad-toolkit/extensions`                | Browser-safe native 1.0.29 API and canonical native-model resolver             |
| `kicad-toolkit/extensions/node`           | Native Node-only CLI helper                                                    |
| `kicad-toolkit/extensions/netlist-query`  | Native netlist query helpers                                                   |
| `kicad-toolkit/testing`                   | Shared contract fixtures and runner                                            |
| `kicad-toolkit/workers/parser.worker.mjs` | Common worker endpoint                                                         |
| `kicad-toolkit/styles/renderers.css`      | Common optional renderer CSS                                                   |

The complete native API reference remains in [Native Extension API](native-api.md).
