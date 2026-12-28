<!--
SPDX-FileCopyrightText: 2026 André Fiedler

SPDX-License-Identifier: CC-BY-SA-4.0
-->

# Native Extension API

This document covers the complete 1.0.29 API retained at
`kicad-toolkit/extensions` and its explicit extension subpaths.

## Entrypoints

`kicad-toolkit/extensions` exports the supported parser, renderer, and 3D
scene-description classes from one browser-safe entrypoint.

Specialized entrypoints are also available:

- `kicad-toolkit/extensions`
- `kicad-toolkit/extensions/netlist-query`
- `kicad-toolkit/extensions/node`
- `kicad-toolkit/extensions/workers/kicad-parser.worker.mjs`
- `kicad-toolkit/extensions/styles/kicad-renderers.css`

## Canonical envelope bridge

`KicadExtensionResolver` is the additive bridge between the common canonical
document contract and the retained native renderer model:

```js
import { Parser } from 'kicad-toolkit/parser'
import { KicadExtensionResolver } from 'kicad-toolkit/extensions'

const document = Parser.parse(
    { fileName, data },
    { extensions: ['kicad.native-model'] }
)
const nativeModel = KicadExtensionResolver.nativeModel(document)
```

`nativeModel(document)` returns the retained KiCad object or `null`, and
`hasNativeModel(document)` returns the equivalent boolean. The resolver also
passes historical KiCad renderer models through unchanged, allowing old and
canonical inputs to share one native-rendering boundary. It does not alter the
canonical envelope, invoke caller accessors, or parse the source a second time.

## Parser

```js
import { KicadParser } from 'kicad-toolkit/extensions'

const circuitJson = KicadParser.parseArrayBuffer(fileName, arrayBuffer)
```

`fileName` is used to infer schematic, PCB, library, project-sidecar, and
legacy helper parsing from the extension or KiCad table basename. The parser
accepts native `.kicad_sch`, `.kicad_pcb`, `.kicad_mod`, `.kicad_sym`,
`.kicad_jobset`, `.kicad_dru`, `.kicad_wks`, `.net`, `.cmp`, legacy `.lib`,
`.dcm`, `.mod`, plus `fp-lib-table` and `sym-lib-table` bytes as an
`ArrayBuffer`. It returns a Circuit JSON element array with non-serialized
renderer-compatibility fields such as `sourceFormat`, `kind`, `fileType`,
`schematic`, `pcb`, `pcbLibrary`, `schematicLibrary`, `summary`,
`diagnostics`, and `bom` so existing renderers can consume parser output
directly during the migration. Sidecar-only files emit project metadata
elements plus their normalized compatibility roots.

PCB parsing reads KiCad S-expression board data, including layer declarations,
setup metadata, plot parameters, net declarations, footprints, legacy module
footprints, pads, graphical primitives, copper tracks, routed arcs, vias,
zones, groups, generated items, and title-block metadata. The wrapped
normalized PCB model keeps the raw KiCad board parser output available as
`pcb.kicadBoard` while projecting commonly used placement, pad, copper, BOM,
outline, layer, and summary fields into the Altium-style public model.

Schematic parsing reads KiCad S-expression sheet data, including sheet
metadata, symbols, embedded library graphics, labels, hierarchical sheets,
junctions, no-connect markers, graphical items, embedded file metadata, simple
net recovery, and grouped BOM rows.

Standalone library parsing reads KiCad `.kicad_mod` footprint roots and
`.kicad_sym` `kicad_symbol_lib` roots. Footprint libraries expose recovered
pads, footprint graphics, text, 3D model references, and `pcbLibrary`
metadata. Symbol libraries expose recovered symbol properties, pins, nested
unit/body symbols, graphics, and `schematicLibrary` metadata. Symbols that
extend another symbol of the same file are completed from it.

Library table and manifest parsing reads `fp-lib-table`, `sym-lib-table`,
`.pretty` footprint folders, packed `.kicad_sym` files, unpacked
`.kicad_symdir` folders, and `.kicad_blocks` design block folders.
`KicadLibraryIndexBuilder.build(entries)` returns a searchable manifest with
library rows, resolved local items, table metadata, and design block entries.
`KicadLibrarySearchIndex` searches footprint, symbol, design block, and mixed
index items with exact, prefix, keyword, and lightweight fuzzy matching.
`KicadLibraryRenderManifestBuilder` builds deterministic render/export
manifests for footprint libraries, symbol libraries, design block libraries,
and mixed library indexes.

Auxiliary KiCad parser helpers expose `.kicad_jobset` output jobs,
`.kicad_dru` custom rules, `.kicad_wks` worksheets, exported `.net` netlists,
`.cmp` footprint associations, and lightweight legacy `.lib`, `.dcm`, and
`.mod` inspection metadata, including recovered symbol pins, DRAW graphics,
and legacy pin style/visibility flags.
`KicadJobsetDigestBuilder` composes parsed jobsets into job, destination, and
jobs-by-destination lookup rows. `KicadEmbeddedAssetInventoryBuilder` builds a
read-only inventory of embedded schematic files, schematic images, worksheet
bitmaps, PCB 3D model references, and companion project assets.

```js
import { CircuitJsonModelSchema } from 'kicad-toolkit/extensions'

if (!CircuitJsonModelSchema.isModel(circuitJson)) {
    throw new Error('Unsupported Circuit JSON model')
}
```

Use `KicadParser.parseArrayBufferToRendererModel(fileName, arrayBuffer)` when
an integration still needs the legacy renderer model object. The
`CircuitJsonModelAdapter` export also exposes `fromRendererModel()`,
`toRendererModel()`, and `isCircuitJson()` for explicit conversions. Legacy
renderer compatibility fields keep their `NormalizedModelSchema` id for
integrations that still check the normalized model contract.

`CircuitJsonConformanceChecker.check(circuitJson)` returns a read-only report
for internal Circuit JSON references, including duplicate element ids, missing
source nets, source ports, source traces, and PCB route endpoint ports.

`CircuitJsonKicadProjectExporter.export(circuitJson, options)` emits
archive-ready KiCad project entries from a Circuit JSON element array,
including project, schematic, board, symbol library, footprint library,
library-table, and optional project-local 3D model files.
CAD component rows attach 3D model nodes only to their owning footprint when
the model source matches a supplied model file. Offsets, rotations, and model
scale are preserved relative to the footprint origin, with board thickness and
component side accounted for when CAD position data is available. PCB artwork
rows owned by a component, such as silkscreen paths/text, fabrication notes,
and courtyard outlines, are emitted as footprint primitives. Board-owned
silkscreen, drawing-note, and fabrication artwork paths, circles, and
rectangles are emitted as board graphics. Board outlines can come from
`pcb_board.outline`, and board cutouts can be emitted as circle, rect, polygon,
or path geometry on `Edge.Cuts`. Copper pour and ground-plane rows emit KiCad
zone outlines plus prefilled polygons, including inner rings from B-Rep-style
shapes, while `pcb_keepout` rows emit KiCad keepout zones with track, via, pad,
copper-pour, and footprint restrictions. The software that a document names
decides in which direction its boards count, see
[Direction and unit](model-format.md#direction-and-unit). Routed traces preserve
via and through-pad layer transitions without duplicating colocated vias, also
when only one of two rows knows the net, and pad net
names can resolve through PCB ports, source ports, and source-net connectivity
keys. Footprint pad coordinates are converted through the owning component
rotation so rotated footprints keep pad and artwork geometry aligned.
Project exports derive `.kicad_pro` net classes from board defaults plus
generic `source_net` rule fields such as trace width, clearance, and via
dimensions. Source component supplier part numbers are emitted as default
footprint properties unless explicit KiCad metadata overrides them.

The symbol of a part is what the schematic draws of it: its rectangles, lines,
circles, arcs, paths, and texts with their fills, line types, and alignment, and
its ports with their place, direction, and length. The symbol keeps its origin,
and parts with the same drawing share one library symbol. Every unit of a part
gets a body of its own. A symbol without any drawn port gets a box with its pins
on the left. Pins keep their numbers, also ones such as `A3` in the
`port_hints` of their source port, and a pin without a number has none in KiCad
either. Only the pins of a box that stands in for a missing drawing get free
numbers, as the pads of its footprint do. Ports can also provide
`sch_stem_length`, `schStemLength`, or `stem_length` to add symbol-local stem
graphics from the pin anchor toward the symbol body.

Sheets stand upright whether `y` counts down or up in the rows, as
[Direction and unit](model-format.md#direction-and-unit) describes, and keep
their coordinates.
`schematic_trace` rows are the wires of a document. Their ends reach the pins
that their source trace connects, also when they miss them by rounding, and a
wire that ends on another one gets the junction that KiCad needs. A document
without any `schematic_trace` has its wires as `schematic_line` rows, unless a
row is marked as drawing by `is_page_graphic`, `is_graphic`, `is_decoration`,
`is_electrical: false`, a section, or a role such as `annotation`. Every other
line, page graphic, text, and `schematic_section` is a non-electrical item. A
wire takes the width of its trace, or of the line that draws it.

KiCad connects what touches and what carries the same name. Parts of a net that
do neither get hidden power symbols with the name of the net, so the netlist of
KiCad is the one of the rows. Nets with the same name but different ids get
different names. A net that is only named in the rows and has no label keeps the
name that KiCad gives it.
A `schematic_net_label` becomes a KiCad label where it touches its net. Its kind
comes from `label_type`, its shape from `label_shape`, and its direction from
`facing_direction`, or else from the place it is attached at. One beside its net
becomes a power symbol, as does one with a `symbol_name` and one whose
`schematic_net_label_id` other rows name as the owner of their drawing.
A source port with `do_not_connect: true` gets the cross of an open pin.
Exported schematics include deterministic `symbol_instances` paths that point
back to the placed symbol UUIDs and preserve reference, unit, value, and
footprint information for round trips.

KiCad-specific metadata on source, schematic, PCB, and label rows can override
generated symbol and footprint names, pass properties, symbol placement flags,
pin name/number display, embedded-font flags, and footprint attributes through,
attach explicit model nodes, emit local, global, or hierarchical labels with
explicit rotation, place power-symbol labels, and add symbol search metadata
such as keywords and footprint filters. The
snake-case and camel-case metadata names are both accepted, including
`kicad_symbol`, `kicadSymbol`, `kicad_symbol_metadata`,
`kicadSymbolMetadata`, `kicad_footprint`, `kicadFootprint`,
`kicad_footprint_metadata`, and `kicadFootprintMetadata`. The
`useGenericConnectorSymbols: true` option maps simple pin-header and connector
source components with no custom symbol metadata to
`Connector_Generic:Conn_01xNN` schematic library IDs while keeping local
generated symbols as the default. The
`modelPathMode: 'library-shapes'` option packages model files under
`3dmodels/<library>.3dshapes` and updates footprint model references. Anonymous
board-owned pads and holes use geometry-derived standalone footprint names based
on pad type, shape, dimensions, drill, and rotation while explicit ids and names
remain stable. `modelSourceRules` can route matching model sources into alternate
archive directories with string, regular-expression, or predicate matchers; a
rule may also provide `modelPathPrefix` for the footprint reference path.
`modelFiles` may carry `outputPath` or `modelPath` directly. Export manifests
include `modelDirectories` alongside the legacy `modelDirectory` field.

`CircuitJsonKicadLibraryExporter.export(circuitJson, options)` emits the
library subset of the same conversion: symbol library, footprint library,
library tables, optional model files, and a library export manifest. Use it
when an integration wants reusable KiCad libraries without a generated
schematic, board, or project file. Library exports can classify metadata-marked
builtin items, omit them with `includeBuiltins: false`, deduplicate repeated
items with `dedupeLibraryItems: true`, and rewrite library-table URIs through
`libraryTableRoot` or a `packageId`-derived third-party root. With
`packageManagerLayout: true`, library exports use split `symbols/`,
`footprints/`, and `3dmodels/` directories and include a package `metadata.json`
entry populated from `packageId`, `packageName`, `packageVersion`, and
`packageDescription`.

Project exports can opt into schematic coordinate normalization with
`schematicScaleFactor`. The scale applies to schematic symbol placements,
electrical wires, labels, page graphics, junctions, and symbol-local generated
or custom geometry. Defaults remain passthrough with a factor of `1`.
`schematicCenterOnPage: true` additionally translates scaled schematic content
to the center of the selected KiCad paper size, in whole steps of the 1.27 mm
grid that pins and wires of KiCad meet on. Paper selection uses scaled
content bounds, while library-only exports can use `schematicScaleFactor` to
scale reusable symbol geometry without page centering.

`KicadPcmRepositoryIndexBuilder.build({ baseUrl, packages })` composes
`repository.json` and `packages.json` entries for KiCad package feeds from
installable package ZIP bytes. It adds repository-side download URLs, archive
SHA-256 values, download sizes, and install sizes while leaving package archive
metadata free of repository download fields. `previewResponse(result, path)`
returns a small response object for local tests or preview servers.
`KicadPcmPackageQaReportBuilder.build({ entries, strictPackage: true })`
validates installable package entries before publishing, parses packaged symbol
and footprint libraries, reports missing root metadata, unwanted library tables,
parse failures, and footprint model references that are not backed by packaged
`3dmodels/` entries.

`KicadSemanticDiffReportBuilder.build({ leftEntries, rightEntries })` compares
two KiCad source entry sets after normalizing volatile S-expression metadata and
project JSON fields. Use
`KicadSemanticDiffReportBuilder.compareText({ path, leftText, rightText })` for
single-file comparisons.

`CircuitJsonKicadModExporter.export(circuitJson, options)` emits one
standalone KiCad `.kicad_mod` entry from the same Circuit JSON footprint rows
used by project and library exports. Select a footprint with `footprintName`,
`sourceComponentId`, `pcbComponentId`, or `index`; otherwise the first footprint
row is used. The result includes `entry`, `diagnostics`, and a small manifest.
`exportText(circuitJson, options)` returns the serialized footprint text for
hosts that do not need an archive entry wrapper. The file states the version of its
format, as the footprint files of projects and libraries do. KiCad opens arcs of a
file without one only in the notation of KiCad 5.

Footprints of all exporters follow these rules:

- KiCad opens no library that has a pad of the size zero. A hole without copper gets
  the size of its drill instead, and a pad without copper and hole is left out.
- A rectangle with a `corner_radius` and a pill keep their round corners. Shapes whose
  ends are round become a circle or a line of their width.
- `is_filled` and `has_stroke` count like `fill`.
- Drawings may lie on `User.1` to `User.45`. KiCad knows the layers above `User.9` since
  version 9, so a board that uses one lists it and states the format of KiCad 9. All other
  boards keep the format of KiCad 8.
- The lines of a `pcb_trace` with a `pcb_component_id` are lines on copper in a footprint
  file. On a board they stay tracks.

`CircuitJsonKicadProjectModelResolver.resolve(options)` loads remote or local
3D model source paths into `modelFiles` entries accepted by the project and
library exporters. The resolver is local-first: it performs no network or file
I/O unless the host provides `fetch` or `readFile` callbacks, and callers can
choose whether load failures throw or become diagnostics. Resolved model rows
include `outputPath`, and the result includes `loadDiagnostics` plus a summary
of loaded and failed source paths. `modelSourceRules` use the same generic
matching contract as the exporters, allowing a resolver result to be passed
directly into project or library export while preserving routed output paths.

`KicadCliVisualSnapshotHarness.render(options)` is exported from
`kicad-toolkit/extensions/node` as an optional host-gated KiCad CLI snapshot
helper. It is
disabled unless `enabled: true` is supplied and only runs commands through an
injected `execFile` callback, so default tests and browser consumers do not
load or invoke external tools. Hosts can pass `assertNonBlank: true` plus
`readFile` to verify generated visual artifacts are present and non-empty after
the CLI commands complete.

`KicadPcbParser.parse(source, options)` accepts KiCad `.kicad_pcb` source text
and returns the lower-level board model that is wrapped by
`KicadParser.parseArrayBuffer()`. `options.fileName` is copied into the model
for host metadata and accessible renderer labels.

`KicadProjectMetadataParser.parse(source, options)` accepts KiCad `.kicad_pro`
JSON text and returns a normalized project metadata root with `textVariables`,
`netSettings.classes`, `board.designSettings.rules`, boards, sheets, and
top-level sheet metadata.

`KicadFootprintLibraryParser.parse(source, options)` accepts standalone
`.kicad_mod` source text and returns a normalized `footprint-library` root.
`KicadSymbolLibraryParser.parse(source, options)` accepts standalone
`.kicad_sym` source text and returns a normalized `symbol-library` root.
`KicadLibraryTableParser.parse(source, options)` accepts `fp-lib-table` or
`sym-lib-table` source text. `KicadLibraryIndexBuilder`,
`KicadLibrarySearchIndex`, and `KicadLibraryRenderManifestBuilder` provide
project-library manifests, search, and deterministic render/export manifests.
`KicadJobsetParser`, `KicadJobsetDigestBuilder`, `KicadDesignRulesParser`,
`KicadWorksheetParser`, `KicadNetlistParser`,
`KicadFootprintAssociationParser`, and `KicadLegacyLibraryParser` parse their
corresponding sidecar or legacy source text or compose sidecar digests.

`KicadProjectLoader.loadFiles(files)` accepts browser `FileList` or `File[]`
values. `KicadProjectLoader.loadEntries(entries)` accepts named byte entries in
the shape `{ name, bytes }`. Both methods support direct `.kicad_pcb` files and
ZIP archives containing `.kicad_pro`, `.kicad_sch`, `.kicad_pcb`, and companion
3D asset files. They also build a passive `libraries` manifest from local
library tables, `.pretty` folders, `.kicad_sym` files, `.kicad_symdir` folders,
and `.kicad_blocks` folders when those entries are present. Direct board loads
return the raw board, Circuit JSON documents, renderer compatibility documents,
project summary, library manifest, assets, diagnostics, source file name, and
source text. Full project loads return
Circuit JSON documents, renderer compatibility documents, a project summary,
library manifest, companion assets, and diagnostics. Project summaries include
`rootSchematic`, ordered `pages` records for schematic hierarchy pages and PCB
documents, plus library and local library item counts.

### Embedded drawing sheets

KiCad stores the drawing sheet selection in
`schematic.page_layout_descr_file` of the `.kicad_pro` file. A value such as
`kicad-embed://frame.kicad_wks` selects a worksheet from the root schematic's
`embedded_files`. Supply the project, its root schematics and the requested
pages together to the project loader. The first page may be a child. The
loader resolves the template before delivering the first document and
reuses it for subsequent pages of that project. A standalone schematic with
no project selection still uses the default drawing sheet.

For hosts that fetch project files individually,
`KicadProjectDrawingSheet.embeddedRoots(projectBytes, projectFileName)` from
`kicad-toolkit/extensions` returns the declared top-level schematic paths for
an embedded selection. Paths are relative to the same selection as
`projectFileName`. Without explicit roots the helper returns the usual
project-stem path. The loader can also identify a uniquely assigned renamed
root among the supplied files. External references and missing selections
return an empty list.

The selected layout is available as `schematic.sheet.worksheet`, with the
embedded URI as its `fileName`. A missing or unreadable embedded layout
produces a `KICAD_DRAWING_SHEET_UNAVAILABLE` warning and the default drawing
sheet. A loose file of the same name cannot stand in for an embedded file.
For a known project, `schematic.sheet.projectFileName`, `projectName` and
`projectParameters` remain available even when no layout was selected or
the selected one is unavailable.

`ProjectDesignBundleBuilder.build({ projectModel, documentModels })` composes
loaded KiCad project, schematic, and PCB models into one normalized
`KicadProjectDesignBundle` with sheets, components, nets, BOM, PnP rows,
indexes, and optional `effectiveVariant`. `ProjectVariantViewBuilder.build()`
applies KiCad DNP flags and project variant DNP/parameter overrides.
`ProjectNetlistExporter.buildNetlistJson()` and `buildWirelist()` emit
deterministic KiCad project netlist exports.
`KicadPcbPickPlacePositionResolver.buildModel()` exposes KiCad
footprint-origin and pad-anchor-center PnP coordinate views.
`KicadPcbComponentParticipationPolicy.resolve()` normalizes KiCad footprint
attributes such as `smd`, `through_hole`, `virtual`, `dnp`,
`exclude_from_bom`, and `exclude_from_pos_files` into BOM, netlist, and PnP
participation flags. Parsed PCB documents attach PnP data at `pnp` and
`pcb.pickPlace`.

`KicadProjectDocumentGraphBuilder.build(projectModel, options)` indexes parsed
project pages, standalone parsed documents, local libraries, design blocks,
jobsets, generated outputs, companion assets, and optional missing-path checks.
`KicadSchematicHierarchyGraphBuilder.build(projectModel, options)` indexes
schematic root pages and hierarchical sheet links.
`KicadCiArtifactBundleBuilder.build(options)` composes deterministic parser,
renderer, netlist, document graph, asset, readiness, schematic QA, and contract
gate artifacts for CI-style workflows without writing files or invoking KiCad.
Use `KicadContractGateReportBuilder.build(options)` for the same pass/fail gate
report outside the bundle. Use
`KicadSvgModelCrossLinkValidator.validate(documentModel, svgMarkup)` or
`validateSet(documentModel, svgMarkups)` to compare semantic SVG element keys
and references with the parsed schematic or PCB model.
`KicadParserCompatibilityFuzzer.run()` runs deterministic synthetic KiCad
parser smoke cases and returns a read-only compatibility report.
`KicadPcbRouteAnalysisBuilder.build()`, `KicadPcbStatisticsBuilder.build()`,
`KicadPcbLayerStackReadModelBuilder.build()`,
`KicadPcbLayerUsageReportBuilder.build()`,
`KicadPcbFidelityDiagnosticsBuilder.build()`,
`KicadPcb3dModelReadinessReportBuilder.build()`,
`KicadPcbGeometryReadinessReportBuilder.build()`,
`KicadPcbDimensionReadModelBuilder.build()`,
`KicadPcbRegionSemanticsBuilder.build()`, and
`KicadPcbOwnershipGraphBuilder.build()` expose deterministic PCB route,
board-statistics, stackup, layer-usage, fidelity, model-readiness,
geometry-readiness, dimension, region/keepout, and primitive-ownership read
models. Route-analysis rows include per-net layer participation, track/arc
lengths, connected route groups, and differential-pair summaries when supplied
by callers. Fidelity diagnostics also surface missing named font assets and
suspicious text payloads, geometry readiness reports footprint courtyard gaps,
and model-readiness rows include footprint search keys, pad-1 orientation
hints, and ranked candidate model assets.
`KicadSchematicOwnershipGraphBuilder.build()` exposes schematic component,
pin, text, sheet-entry, directive, rule-area, and net ownership rows.
`KicadPcbReviewMetadataBuilder.build()` adapts route-analysis rows into
review groups, route-highlight profiles, polygon realizations, and drill
overlays, `KicadPcbPlacedFootprintManifestBuilder.build()` emits
`.kicad_mod`-style extraction descriptors for placed footprints, and
`KicadImagePayloadManifestBuilder.build()` emits byte sizes and FNV-1a
checksums for schematic images, worksheet bitmaps, PCB images, and embedded
schematic files. Parsed PCB documents attach layer stack, layer usage, fidelity
diagnostics, geometry readiness, 3D model readiness, dimensions, region
semantics, route analysis, review metadata, and footprint extraction manifests
under `pcb.layerStack`, `pcb.layerUsage`, `pcb.fidelityDiagnostics`,
`pcb.geometryReadiness`, `pcb.modelReadiness`, `pcb.dimensions`,
`pcb.regionSemantics`, `pcb.routeAnalysis`, `pcb.reviewMetadata`, and
`pcb.footprintExtractionManifest`.
`KicadFootprintLibraryParityReportBuilder.build()` reports advanced
standalone footprint-library pad, graphic, and model fields, and standalone
`.kicad_mod` parses attach that report at `pcbLibrary.parityReport`.
`KicadProjectBomPnpReconciliationBuilder.build()` compares schematic BOM,
PCB BOM, PnP, DNP, exclude-from-BOM, and exclude-from-position-file rows.
`KicadLibraryQaReportBuilder.build()` reports duplicate library items,
symbol-library merge-plan conflicts, unresolved footprint references, missing
model assets, and symbol unit mismatches.
`KicadPcmPackageQaReportBuilder.build()` reports publish-blocking package
archive issues, including missing metadata, strict-layout library table files,
unparseable library entries, repository-only metadata fields, and unresolved
packaged model references.
`KicadSchematicQaReportBuilder.build()` reports unresolved
schematic text variables, title-block gaps, and document style summaries.
`KicadSchematicGeometryReadinessReportBuilder.build()` reports
renderer-sensitive schematic geometry, text frames, pin styles, authored
graphic styles, symbol-owned pins or fields outside parsed body bounds, and
unknown graphics. Parsed schematic documents attach this report at
`schematic.geometryReadiness`.
`KicadHostCapabilityDiagnosticsBuilder.build()` mirrors the host capability
diagnostic contract for KiCad render hosts.

Specialized parser helpers are exported for lower-level integrations, including
`CircuitJsonKicadLibraryExporter`, `CircuitJsonKicadModExporter`,
`CircuitJsonKicadProjectExporter`, `CircuitJsonKicadProjectModelResolver`,
`Geometry`, `KicadArcGeometry`,
`KicadCiArtifactBundleBuilder`, `KicadContractGateReportBuilder`,
`KicadLayerResolver`, `KicadNetResolver`,
`KicadDesignBlockLibraryParser`, `KicadDesignRulesParser`,
`KicadEmbeddedAssetInventoryBuilder`,
`KicadFootprintAssociationParser`, `KicadFootprintLibraryParser`,
`KicadFootprintLibraryParityReportBuilder`,
`KicadHostCapabilityDiagnosticsBuilder`,
`KicadImagePayloadManifestBuilder`,
`KicadJobsetDigestBuilder`, `KicadJobsetParser`,
`KicadLegacyLibraryParser`, `KicadLibraryIndexBuilder`,
`KicadLibraryRenderManifestBuilder`, `KicadLibrarySearchIndex`,
`KicadLibraryQaReportBuilder`, `KicadLibraryTableParser`, `KicadNetlistParser`,
`KicadParserCompatibilityFuzzer`, `KicadPcbDrawingParser`,
`KicadPcmPackageQaReportBuilder`, `KicadPcmRepositoryIndexBuilder`,
`KicadPcbComponentParticipationPolicy`,
`KicadPcb3dModelReadinessReportBuilder`,
`KicadPcbDimensionReadModelBuilder`, `KicadPcbFidelityDiagnosticsBuilder`,
`KicadPcbGeometryReadinessReportBuilder`, `KicadPcbLayerMetadata`,
`KicadPcbLayerStackReadModelBuilder`, `KicadPcbOwnershipGraphBuilder`,
`KicadPcbPadParser`, `KicadPcbPickPlacePositionResolver`,
`KicadPcbPlacedFootprintManifestBuilder`,
`KicadPcbRegionSemanticsBuilder`,
`KicadPcbReviewMetadataBuilder`,
`KicadPcbRigidFlexTopologyBuilder`, `KicadPcbRouteAnalysisBuilder`,
`KicadPcbRuleReadModelBuilder`, `KicadPcbStatisticsBuilder`,
`KicadProjectBomPnpReconciliationBuilder`,
`KicadProjectDocumentGraphBuilder`, `KicadProjectMetadataParser`,
`KicadProjectOutputDigestBuilder`,
`KicadFeatureParity`, `KicadReadinessReport`,
`KicadSchematicConnectivityQaBuilder`, `KicadSchematicGraphicParser`,
`KicadSchematicGeometryReadinessReportBuilder`,
`KicadSchematicHierarchyGraphBuilder`,
`KicadSchematicOwnershipGraphBuilder`, `KicadSchematicQaReportBuilder`,
`KicadSchematicSymbolParser`,
`KicadSemanticDiffReportBuilder`, `KicadSourceCoverageReportBuilder`,
`KicadSvgModelCrossLinkValidator`,
`KicadSymbolLibraryParser`,
`KicadToolkitCapabilities`,
`KicadWorksheetParser`, `ProjectDesignBundleBuilder`,
`ProjectNetlistExporter`, `ProjectVariantViewBuilder`, and
`SchematicProjectParameterResolver`, `SExpressionSchema`, and
`SExpressionTree`. The layer, net, drawing, pad, schematic, report,
capability, library, sidecar, and S-expression helpers expose the same
normalization used by
`.kicad_pcb` and `.kicad_sch` parsing. `KicadFeatureParity` exposes a data-only
parity inventory for KiCad equivalents and source-format exemptions.
`SExpressionParser.parse(source)` returns the raw nested S-expression tree used
by the KiCad parsers. `SExpressionParser.parseWithMetadata(source)` returns the
same root tree plus generic structural metadata such as root name, token count,
node count, maximum depth, direct child-name counts, duplicate direct child
names, and scalar type counts. `SExpressionSchema` provides declarative
positional, child, flag, property-map, and value-reader helpers for reusable
node mapping with recoverable diagnostics.

`KicadLayerResolver` resolves standard KiCad aliases such as silkscreen and
courtyard display names, exposes standard ordinals, layer classes, copper
participation, and front/back/both side metadata, and handles wildcard layer
sets such as `*.Cu` and `*.Mask`. `KicadPcbLayerMetadata` applies that detail to
declared document layers and primitive layers while preserving the raw declared
layer names.

`Geometry` includes generic board-coordinate helpers for rotated rectangle
points, circle/segment/polygon descriptors, geometry bounds, and analytic edge
clearance between supported shapes. A polygon descriptor may state a `radius`,
the reach around it, for rectangles with round corners.
`KicadPcbPadParser.pointsForPad()` uses those helpers so turned pads and pads with
round corners contribute accurate bounds points to footprint and board bounds.

## Capabilities And Reports

```js
import {
    KicadFeatureParity,
    KicadReadinessReport,
    KicadToolkitCapabilities
} from 'kicad-toolkit/extensions'

const parity = KicadFeatureParity.inventory()
const inventory = KicadToolkitCapabilities.inventory({
    category: 'reporting'
})
const drcSummary = KicadReadinessReport.summarizeDrcReport(drcJson)
const readiness = KicadReadinessReport.fabricationReadiness(
    documentModel.pcb.kicadBoard
)
```

`KicadToolkitCapabilities.inventory(options)` returns a read-only feature
matrix for parser, project-loading, geometry/metadata, rendering, 3D scene data,
and reporting support. Each capability record includes a safety class,
dependency list, browser and Node support flags, output shapes, dry-run support,
backup behavior, mutation behavior, and a short summary.
`KicadFeatureParity.inventory(options)` returns the auditable feature-level
parity contract against Altium Toolkit capabilities, including KiCad-native
feature records and source-format-specific exemptions.

`KicadReadinessReport.parseDrcReport(report, options)` and
`KicadReadinessReport.parseErcReport(report, options)` normalize
caller-supplied report JSON strings, objects, or arrays into consistent issue
records with counts by severity, rule, and category. The `summarizeDrcReport()`
and `summarizeErcReport()` variants return compact counts and examples.

`KicadReadinessReport.fabricationReadiness(input)` summarizes parsed board
readiness from recovered model data only. It reports blocker, warning, and info
findings for copper-layer availability, board outline presence and closure,
footprints, unrouted multi-pad nets, no-net pads, and visible 3D model metadata.
It does not invoke external commands or replace a complete design-rule,
electrical, or fabrication review.

`KicadSchematicConnectivityQaBuilder.build(schematicOrDocument)` returns
schematic-local connectivity findings for implicit net names, dangling labels,
orphan sheet entries, unconnected visible pins, and ambiguous junctions. It
uses parsed schematic model data only and does not invoke KiCad.
`KicadSchematicQaReportBuilder.build(input)` returns document-level schematic
QA for unresolved `${Variable}` references, title-block gaps, font families,
and authored line widths.
`KicadSchematicGeometryReadinessReportBuilder.build(input)` returns
renderer-readiness findings for schematic Beziers, long or degenerate arcs,
rounded rectangles, fixed text frames, pin styles, authored graphic styles, and
symbol-owned pins or fields outside parsed body bounds, plus preserved unknown
graphics.
`KicadProjectBomPnpReconciliationBuilder.build(options)` returns project-level
BOM/PnP drift findings, and `KicadLibraryQaReportBuilder.build(options)`
returns library collection QA and read-only merge-plan diagnostics for symbol
and footprint library sets.

See [Native Capabilities](native-capabilities.md) for the full inventory and
report shapes.

## Netlist Query

```js
import { LoadedDesignNetlistService } from 'kicad-toolkit/extensions/netlist-query'

const service = new LoadedDesignNetlistService({
    getDocuments: () => [
        {
            id: 'active-sheet',
            active: true,
            documentModel
        }
    ]
})

const nets = service.searchNets({ pattern: 'i2c' })
```

The `netlist-query` entrypoint exposes browser-safe helpers for loaded document
inspection: `LoadedDesignNetlistService`, `QueryNetlistBuilder`,
`CircuitTraversal`, `ComponentGrouping`, `MPN_MISSING_NOTE`, and
`RegexPattern`.

The service accepts host-provided loaded document entries and returns plain
JSON-compatible query results. It can list designs, components, and nets; search
components by reference designator, MPN, or description; query one component's
pin connections; and trace extended connectivity from a net or `REFDES.PIN`.
Normal user-query failures return `{ error: string }`.

## Renderers

```js
import {
    SchematicSvgRenderer,
    PcbSvgRenderer,
    PcbSideResolvedRenderModel,
    preparePcbSideResolvedRenderModel,
    BomTableRenderer,
    KicadSvgUtils,
    PcbArcUtils,
    PcbEdgeFacingGlyphNormalizer,
    PcbFootprintPrimitiveSelector,
    PcbSvgSemanticMetadata,
    SchematicColorResolver,
    SchematicContentLayout,
    SchematicOwnerPinLabelLayout,
    SchematicProjectParameterResolver,
    SchematicRenderOpsSidecarBuilder,
    SchematicSvgUtils,
    SchematicSvgSemanticMetadata,
    SchematicSvgTextMetrics,
    SchematicTypography
} from 'kicad-toolkit/extensions'
```

- `SchematicSvgRenderer.render(documentModel, options)` returns schematic SVG markup.
  Both native schematic renderers draw the project's resolved worksheet, including
  an intentionally empty layout, or the standard frame, zones and title block
  when there is no layout. Custom worksheets use their own margins, corner
  anchors, page selectors, repeated labels and graphics. The native renderer
  substitutes title fields, sheet numbers and project text variables before
  fitting the text independently to each cell’s `maxlen` and `maxheight`. Pass
  `projectParameters` to supply or override project variables for this rendering.
- `PcbSvgRenderer.render(documentModel, options)` returns PCB SVG markup.
  Passing `null` renders the empty drop prompt SVG.
  The board is one `.pcb-board` element. Since 1.3.70 it is a path of all
  contours on `Edge.Cuts`, also of those from footprints. With more than one
  contour it states `fill-rule="evenodd"`: what lies within the board is cut out,
  and a contour within a cutout is board again. An edge with a gap is filled as
  if it was closed, but has no line there. Since 1.3.78 the path runs a second
  time around places without board that the rule would fill, for example the gap
  between two boards that share a slot. Only when the edge surrounds nothing,
  the element is a rectangle with 4 mm of room around everything in the file.
  Rule areas that forbid something on copper are drawn as `.pcb-keepout`, also
  those of footprints, above the copper and below pads and texts. One area is one
  element, whatever number of layers it covers: `data-keepout-layers` lists them,
  separated by spaces, so that a host hides it once all of them are hidden.
  `data-keepout-forbids` tells what it forbids and `data-keepout-name` its name.
  Areas of the other side only are drawn with `includeOppositeCopper`, as
  `.pcb-keepout--opposite`. Keepouts have no net and no material, take no pointer
  events, and are missing in `PcbInteractionIndex`. They do not widen the view
  box, so a part of them beyond its margin is cut off.
  Hosts that do not want them hide the class.
- `PcbInteractionIndex` holds straight and bent tracks as items of the type
  `track`, bent ones since 1.3.77. Their `geometry` is a `compound` of short
  segments along the arc. Arcs that are only drawn on a copper layer are no
  tracks and have no item.
- `PcbSvgRenderer.renderLayerSvgs(documentModel)` returns deterministic
  per-layer KiCad SVG exports keyed by declared display layer, with the keepouts
  of the layer.
- `PcbSideResolvedRenderModel.resolve(documentModel, { side })` and
  `preparePcbSideResolvedRenderModel(documentModel, { side })` return a
  side-specific PCB render model for top-oriented renderers. Use
  `side: 'back'` to project bottom components, documentation layers, copper
  primitives, vias, pad geometry, and KiCad stroke text into the top-facing
  render surface.
- `BomTableRenderer.render(rows)` returns grouped BOM table markup.
- `KicadStrokeFont` exposes the stroke-font metrics and path construction used
  by the SVG renderer.
- `KicadSvgUtils` exposes deterministic renderer helper methods for compact
  SVG number formatting, escaping, attribute rendering, point projection, and
  path construction.
- `PcbArcUtils`, `PcbEdgeFacingGlyphNormalizer`,
  `PcbFootprintPrimitiveSelector`, `SchematicColorResolver`,
  `SchematicContentLayout`, `SchematicOwnerPinLabelLayout`,
  `SchematicSvgUtils`, and `SchematicTypography` expose renderer facade
  helpers compatible with the Altium Toolkit helper surface while using KiCad
  geometry, layer, color, layout, and stroke-text rules.
- `PcbSvgSemanticMetadata` and `SchematicSvgSemanticMetadata` expose the
  semantic metadata builders used by the PCB and schematic SVG renderers.
- `SchematicRenderOpsSidecarBuilder.build(schematic)` emits deterministic
  `kicad-toolkit.schematic.render-ops.a1` operation rows for schematic lines,
  pins, sheet entries, images, frame objects, and KiCad stroke text.
  `SchematicSvgRenderer` embeds the same sidecar as
  `<metadata id="schematic-render-ops-metadata">`.
- `SchematicProjectParameterResolver.resolveSchematic(schematic, parameters)`
  resolves KiCad `${Variable}` text without mutating the source schematic.
- `SchematicSvgTextMetrics` exposes KiCad stroke-text placement metrics used by
  the schematic renderer.
- Schematic SVG rendering includes root text boxes and table cells using the
  same KiCad stroke-font path renderer as labels and fields. Hierarchical
  sheet entries and schematic image payloads are rendered deterministically,
  with placeholders for missing image bytes or dimensions. Authored schematic
  stroke type, stroke color, and fill color are honored when present, with
  existing theme variables retained as fallbacks.

Renderer output is deterministic string markup. The library does not attach DOM
events or mutate a host document. PCB and schematic SVG output includes
semantic `data-*` attributes plus metadata sidecars for layers, nets,
components, pins, pads, drills, schematic render operations, and rendered view
context.

The sidecars state once more, for programs, what a drawing contains. Hosts that
only show drawings can take `KicadPlainSvgRenderer` instead, which was added in
1.3.60:

```js
import { KicadPlainSvgRenderer } from 'kicad-toolkit/extensions'

KicadPlainSvgRenderer.renderPcb(board, { side: 'back' })
KicadPlainSvgRenderer.renderSchematic(sheet)
```

Both methods take the options of the `render()` methods. Their markup has no
`<metadata>` elements and is otherwise the same. For the plain schematic view,
pass `drawingSheet: 'empty'` to hide the worksheet without changing the model,
paper, grid or schematic items. The default `'source'` restores the document layout.

Since 1.3.63, `renderPcb()` also takes `joinTracks: true`. Neighboring tracks and
lines of the silkscreen that share their look, layer, net, and part then become one
`<path>`, up to 16 in one. This halves the elements of many boards, so that browsers
show them sooner and need less memory. Everything stays above and below the same
objects. Tracks and lines have no `data-element-key` then, since an element can stand
for several of them.

Two attributes mark the objects that a page fades or hides together, since 1.3.65:

- `data-component-side` is `top` or `bottom` on everything that belongs to a part:
  pads and their drills, drawings, texts, areas, and openings of the solder mask. It
  states the side of the part, not the side of the view, so drills and copper of the
  other side carry it too.
- `data-layer-role` states what a layer is for, in the words of the `roles` of the
  sidecar, on everything that does not lie on copper: `silkscreen`, `solder-mask`, and
  so on. Pads, vias, and drills reach through several layers and go without a role.

Areas that KiCad fills beside the copper look like polygons drawn there. Since 1.3.68
they have the class `pcb-drawing--zone` beside those of a drawing, so that a page can
still reach them together with the copper areas, whose class is `pcb-zone`.

Only the outermost element of an object carries the two attributes. Rules for these attributes
therefore never fade an element twice. Keepouts carry neither.

Shapes that a board or a footprint draws on copper are no tracks or zones of the board, and their
layer has no role. Since 1.3.69 they state in `data-pcb-objects` with which ones they go: lines
with the `tracks` and areas, such as the bars of a barcode, with the `zones`. Their colors have
always followed the same rule. The drawings of `circuitjson-toolkit` use the same attribute.

```css
[data-component-side='bottom'] {
    visibility: hidden;
}
[data-layer-role='silkscreen'] {
    fill-opacity: 0.5;
    stroke-opacity: 0.5;
}
```

## 3D Scene Data

```js
import {
    PcbScene3dBuilder,
    PcbScene3dModelRegistry,
    PcbScene3dPackages,
    PcbScene3dScenePreparator,
    PcbScene3dSummaryRenderer,
    PcbScene3dTextBoxLayoutResolver
} from 'kicad-toolkit/extensions'
```

- `PcbScene3dBuilder.build(documentModel, options)` returns procedural board,
  placement, copper, text, zone, and external-model scene-description data.
  It includes `externalPlacements` for resolved footprint 3D models, copper
  layer text in `detail.copperTexts`, and side-specific silkscreen detail with
  drill cutouts. The board uses its declared thickness unless a positive
  `boardThicknessMil` overrides it. Each component keeps its pad index even
  when a preceding mechanical hole has no body. Positions and pads use the
  same Y-up frame. A local model stays at its placement anchor. Otherwise
  the footprint's fabrication drawing on its mounted side supplies the package
  center and dimensions. Circles, arcs, and curves of the drawing count as
  far as their line reaches. The canonical PCB row carries these measurements in
  the optional `fabrication_body` field in millimeters. Unpopulated footprints
  (the `dnp` attribute or a value of `DNF` or `DNP`) retain their pads and
  neither load a model nor draw a replacement body.
- `PcbScene3dModelRegistry` resolves companion 3D model candidates for KiCad
  component placements.
- `PcbScene3dPackages.resolve(component, padSpan)` resolves procedural package
  families and fallback dimensions.
- `PcbScene3dScenePreparator.prepare(documentModel, options)` prepares the same
  scene-description data behind an async API suitable for host workers.
- `PcbScene3dSummaryRenderer.render(documentModel)` returns static 3D summary
  HTML.
- `PcbScene3dTextBoxLayoutResolver.resolve(text)` resolves KiCad
  `gr_text_box` and `fp_text_box` geometry, margins, border, and alignment
  metadata for scene consumers. Scene text rows include `textBoxLayout` when
  parsed text-box metadata is available.

The library intentionally does not create Three.js objects, canvases, controls,
or event listeners.

## Loaded queries and retained native models

`LoadedDesignNetlistService` also accepts canonical document envelopes whose
explicit `extensions.kicad.native` field retains the normalized source model.
The library resolves that model before design discovery, component/net queries,
and traversal, preserving session ids and active selection. Callers do not need
to unwrap documents or add legacy properties to the canonical envelope.
Canonical documents without a retained native model should use the shared
`QueryService` from `kicad-toolkit/query` instead of this native query API.

### Relocated drawing sheets

Exact relative paths take priority. For a project moved from another
machine, include the external worksheet with its project files. Absolute
drive, network, home and KiCad template directory references can then use
an unambiguous matching file supplied in the project. A loose file selected
alongside the project may also supply the filename of a relative path
whose folders were lost in the file picker. Nested projects and separate
archives do not supply fallback templates for one another. The toolkit
does not read the host filesystem or environment and does not fetch URLs.

Embedded worksheets use KiCad's compressed data and MMH3 or SHA-256
checksum. The uncompressed size limit is 8 MiB per embedded drawing sheet.
Browser hosts using import maps must resolve `fzstd` to its ESM entry.
