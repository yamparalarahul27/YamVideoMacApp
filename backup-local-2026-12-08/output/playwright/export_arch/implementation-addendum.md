# YamVideo adaptation sequence — architecture challenge

This addendum narrows the Ultramock research into the smallest implementation path that preserves YamVideo's reliable per-clip FFmpeg behavior. It is based on the current source and a fresh `./test.sh` run: **200/200 checks passed**. The existing test harness compiles `Models.swift`, `Shell.swift`, `FFmpeg.swift`, `CropEditor.swift`, and `Tests/main.swift`; it does **not** compile or exercise `AppModel.swift`, `ContentView.swift`, project state, persistence, or undo.

## Current data flow

```text
Finder / file picker / drop
        ↓
AppModel.addFiles → [VideoItem(status: probing)]
        ↓ async
FFmpeg.probe → MediaInfo + full-frame crop → ready
        ↓
SwiftUI reads AppModel directly; edit callbacks mutate one VideoItem
        ↓
FFmpeg.thumbnail for the selected clip (debounced, cached)
        ↓
convertSelected / convertAll snapshots each clip in turn
        ↓
one-input FFmpeg graph: obscure → crop → zoom → fps → scale
        ↓
one independent output per VideoItem; `.done(URL)` enables Reveal
```

The queue is runtime state, not a document. `VideoItem` mixes durable edit intent with transient probe/export state, while `ExportSettings` is one global value. Project identity, stable reopenable media references, dirty state, autosave, undo, and schema migration do not exist.

## What fits the current per-clip model

These features can ship without inventing a sequence renderer:

- Save and reopen the current batch queue, including crop, blur regions, zoom shots, and global export settings.
- New/Open/Save/Save As/Duplicate, recent projects, recovery after a crash, project thumbnails, and local move-to-Trash deletion.
- Stable clip/edit IDs, missing-media detection, relink, and optional content fingerprints.
- Undo/redo for crop, blur, zoom, queue operations, and settings.
- Exact output summaries, named landscape/portrait/square/custom presets, and fit/fill/pad canvas policies for each independent export.
- Better progress/completion: output dimensions, codec/fps/audio, last file size, Reveal, Export Again, and the native share picker.
- A per-clip zoom track or scrubber improvements. The existing `ZoomShot` already lives in clip-relative seconds.
- Batch templates such as “apply these crop/blur/zoom settings to compatible clips.”

Calling the saved object a **batch project** is important: `Convert All` still produces N independent files. Persistence alone must not silently change that contract.

## What requires a true multi-scene project

These features cannot be layered on `convertAll()`:

- One video containing ordered clips back to back.
- Project-duration playback, scene reordering, in/out trims, and a sequence playhead.
- Transitions across clip boundaries.
- One soundtrack or normalized mixed audio across clips.
- A common delivery canvas/fps/timebase across heterogeneous scene sources.
- Global progress based on sequence duration and one composition output.
- GIF/WebP palette generation across the whole sequence.
- General transform keyframes spanning properties beyond today's per-clip zoom shots.

The existing renderer is explicitly single-input: filters start at `[0:v]`, audio maps from `0:a:0`, progress uses one `MediaInfo.duration`, output naming derives from one input, and GIF palettes are generated per clip. A composition exporter therefore needs a separate plan and command builder; looping the current exporter is not composition.

## Smallest concrete implementation sequence

### 1. Freeze current behavior with pure project DTOs

Add persistence types separate from runtime `VideoItem`:

- `BatchProjectFile`: `schemaVersion`, app version, stable project ID/name/dates, ordered clip records, and export settings record.
- `ClipRecord`: stable ID, `MediaReference`, crop/aspect, blur records, and zoom records.
- `MediaReference`: path/bookmark plus cheap identity data such as file size, modification date, expected displayed dimensions, and duration.
- Explicit rectangle/point records rather than depending on CoreGraphics' encoded representation.

Do not persist probe status, conversion progress/failure, thumbnail cache, selection, in-flight tasks, or `.done(URL)`. A recent export may be stored separately as history, never as clip state.

Why first: IDs and the file schema become the stable boundary for undo, autosave, recovery, and later scene migration. `VideoItem.id` currently cannot be restored through its initializer, although blur and zoom IDs can.

### 2. Add a pure codec and migrations before UI integration

Implement `ProjectCodec` with deterministic JSON, schema dispatch, future-version rejection, validation, and atomic replacement. Start with a single `.yamvideo` JSON file; move to a package only when embedded thumbnails/assets justify it.

Add CLI tests for:

- Exact round-trip and stable IDs.
- A checked-in v1 fixture migrating to the current schema.
- Corrupt/truncated JSON and unsupported future versions.
- Clamping or rejecting invalid crop/zoom values.
- Excluding runtime status and output history from the durable edit snapshot.

Include the new pure source files in `test.sh`; do not wait for UI automation to validate the file format.

### 3. Integrate explicit file commands in the existing single window

Keep `Window` and `AppModel.shared` initially. Add current project URL, dirty state, last saved time, New/Open/Save/Save As, and a close/new/open confirmation when dirty. Distinguish `.yamvideo` files from media in the AppDelegate open-file path.

On load, rebuild runtime items from records, re-probe every source, and only then validate source-space edits. This preserves the current preview/export path instead of rewriting it with persistence.

Do not move to `DocumentGroup` in this step. The app deliberately funnels Finder opens into one shared queue; adopting multi-document windows changes lifecycle, command routing, and task ownership simultaneously.

### 4. Make media reopening explicit and recoverable

Resolve stored URLs/bookmarks, detect stale or replaced sources, and provide Relink. Re-probe rather than trusting stored codecs/duration. If displayed dimensions changed, preserve the old edits for inspection but block export until the user chooses reset or remap; blindly clamping can hide a wrong-source replacement.

An unsandboxed build can reopen paths, but bookmark support should be designed now if sandboxed distribution is plausible. Never copy large source videos into a project by default.

### 5. Centralize semantic mutations, then add autosave and undo

Route durable changes through AppModel mutation methods. Today several settings use direct SwiftUI bindings, crop changes fire continuously with no end event, and zoom-target dragging has no `onEnded`. Add begin/update/end edit transactions so one drag creates one undo step and one debounced save, not hundreds.

After an explicit first save, debounce atomic autosaves. For an unsaved batch, write a recovery snapshot under Application Support and remove it only after a clean save/discard. Capture an immutable snapshot on the main actor before background encoding/writing, and use a generation number so an older write cannot replace a newer edit.

Register inverse operations with `UndoManager` at transaction boundaries. Start with buttons and numeric controls, then crop/region/zoom drags once their gesture lifecycle is explicit.

### 6. Add a pure per-clip `ExportPlan`

Derive a plan from `ClipRecord + MediaInfo + ExportSettings` and use it for both UI summary and FFmpeg command generation. Add exact delivery canvases with an explicit policy:

- Fit: scale and pad without distortion.
- Fill: scale and crop to the target aspect.
- Source crop: today's behavior.

Do not represent an exact 1080x1920 preset as the current long-side cap; the existing `scaledSize` deliberately preserves the cropped aspect and never upscales. Keep that behavior as a separate option and warn before requested upscaling.

At this point YamVideo can adopt most of Ultramock's durable-project and export clarity while remaining a per-clip batch converter. If the product does not need one combined output, stop here.

### 7. Introduce composition as a separate vertical slice

Add a project mode or v2 optional sequence containing:

- `MediaAsset` records, reusable by multiple scenes.
- Ordered `Scene` records referencing an asset plus in/out points and the existing edit record.
- One project canvas, fps, and derived duration.
- Transition data, initially restricted to hard cuts.

First composition milestone: MP4 only, hard cuts only, fixed canvas/fps, and AAC audio. Keep the existing batch exporter untouched.

Before building the sequence command, refactor reusable filter construction so it accepts an input label and unique output-label prefix instead of hardcoding `[0:v]`. A new `CompositionFFmpeg` can then construct N trimmed/reset scene branches, normalize size/fps/pixel aspect/audio, and concatenate them. Missing audio needs synthetic silence; `AudioMode.copy` must be unavailable because mixed inputs cannot safely retain arbitrary original codecs and layouts.

Only after the hard-cut MP4 path has real-encode coverage should the product add `xfade`/`acrossfade`, general property keyframes, or whole-sequence GIF/WebP. GIF palette generation must see the composed frames, not independent scene palettes.

## Migration and correctness risks

- **Batch versus composition semantics:** preserve `Convert All` as separate outputs. Make combined export an explicit project mode/action.
- **Source identity:** paths go stale and files can be replaced in place. Store identity hints, re-probe, and require relink/reset on dimension mismatch.
- **Coordinate validity:** crop/blur/zoom are displayed-source pixels. Rotation or dimension changes can invalidate them; do not normalize them silently during file decode.
- **Global settings:** blur style/strength and export settings are global today. If they later become per-scene, ship an explicit schema migration that copies the old global value into every scene.
- **Autosave races:** never encode mutable `AppModel` state from a detached task. Snapshot first and prevent stale writes.
- **Undo explosion:** continuous crop and zoom gestures currently lack sufficient transaction boundaries. Coalesce before registering undo or autosave.
- **Runtime restoration:** never resume `.converting`, `.failed`, or `.done` states from disk. Probe and return to ready/missing states.
- **Composition audio:** stream copy is not a valid default across different sources; normalize/re-encode and synthesize silence where needed.
- **FFmpeg transparency:** a composition may have a large multi-input command. Preserve YamVideo's “show exact command” principle by presenting an export plan plus every command, not only the selected clip's command.
- **Test coverage seam:** the current 200 checks strongly protect filter/output correctness but not AppModel state. New project/session logic should be pure enough to compile into the CLI harness. Add a separate state harness before relying on SwiftUI behavior.
- **Swift concurrency debt:** the current test run emitted three warnings for mutating captured progress arrays from `@Sendable` callbacks. Fix these collectors before Swift 6 strict mode turns them into errors and before adding async persistence tests.

## Minimum acceptance gates

1. Save/reopen produces the same independent outputs as before, byte-semantic settings included.
2. Missing or replaced media never exports with silently misapplied coordinates.
3. One drag equals one undo step and cannot generate stale autosave overwrites.
4. The original 200 encode checks remain green; codec/migration/recovery tests are added.
5. Composition is not declared complete until a two-scene real encode verifies duration, cut-frame identity, canvas/fps, mixed audio/no-audio, monotonic progress, cancellation, and temporary-file cleanup.

