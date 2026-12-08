# Ultramock persistence, export, and architecture research

Research date: 2026-08-29  
Browser: WebKit, isolated Playwright CLI session `exportarch`  
Scope: anonymous editor, sign-in boundary, persistence, export, upgrade boundary, performance, browser storage, public API behavior, client architecture, and comparison with YamVideo's current native architecture.

No account was created, no email or OAuth action was submitted, no purchase was initiated, no project was deleted, and no user media was uploaded. One anonymous free-tier video export was rendered from Ultramock's starter content. Image capture was not run because the UI indicated it would consume one of the three free captures.

## Executive conclusion

Ultramock is not merely a mockup editor with an export modal. Its strongest reusable product idea is a durable composition model: ordered scenes, per-scene base state and keyframes, a timeline, versioned project payloads, autosave state, conflict-safe project writes, and export presets that explain exactly what will be produced. YamVideo already has a more transparent and mature local encode pipeline, but its current data model is an in-memory batch queue rather than a persistent composition. The first adaptation should therefore be a versioned native project document and scene/timeline model, not 3D rendering or account infrastructure.

## Account and commercial boundaries

- The editor opens anonymously. The guest status endpoint reported `signedIn: false`, `isPro: false`, `unlocked: false`, and `capturesRemaining: 3`.
- Sign-in is a separate `/sign-in` route with Google OAuth or an email code. No password option was visible.
- `Save project` is explicitly marked Pro. Selecting it opens the same upgrade modal as selecting a Pro video size.
- The observed Pro bundle lists unlimited captures, project creation/saving, watermark removal, transparent PNG, 1080p+/60fps/motion-blur video, all 3D models, and 3D environments.
- Observed pricing was $12 monthly or $96 yearly, displayed as $8/month billed yearly. This is time-sensitive and should not be copied into a product plan without rechecking.
- The public project-list endpoint rejects unsigned users with 401. The client nevertheless keeps a compact guest backup locally to support an upgrade/sign-in handoff.

## Persistence behavior

The anonymous editor serializes a versioned composition to `localStorage` under `ultramock-guest-backup`. The observed payload used schema version 15 and app version 2.41.0. It contained editor settings, viewport state, timeline state, scene base states and keyframes, transition information, and media collections. Export preferences, timeline zoom/minimization, selected scene, viewport ratio, camera state, and onboarding state are stored separately.

Important limitation: guest backup is not anonymous crash recovery. I changed the starter mockup's X rotation to 13; the backup updated and included that value. After a hard reload, the editor returned to the starter value of 0 and overwrote the backup with a new starter scene. Source inspection shows the guest payload is instead used for sign-in/upgrade continuity, including migration into an `Untitled project` for an eligible signed-in Pro user.

Signed-in project behavior visible in the client:

- Project list uses a no-cache fetch.
- Create, rename, duplicate, and delete have dedicated project endpoints.
- Autosave PATCHes a versioned payload and exposes dirty, saving, saved, and last-saved states.
- An `expectedVersion` guards against conflicting writes.
- A single-writer lease prevents two tabs from editing the same project. A conflict offers `Take over here` or read-only mode; lease heartbeats run periodically and release on page exit.
- Unmount and page-unload paths attempt a final keepalive save, and dirty state triggers a before-unload warning.
- Thumbnails are captured client-side at 640x360 JPEG with a cooldown.
- Project media uses a browser IndexedDB store named `ultramock`. Media is content-addressed and fingerprint-verified before reuse; ownership records support cleanup. Browser storage can fall back to memory for the session if IndexedDB fails.
- Larger project assets upload directly to private blob storage through upload-token and finalize endpoints with bounded retries.
- The payload has explicit migrations through schema version 15.

No service worker or CacheStorage entries were observed. Anonymous IndexedDB was empty because no user media was added.

## Export UX and implementation

### Image

- Formats: JPG (`smallest file`), PNG (`lossless, transparency`), and WEBP (`modern, small`).
- The panel exposes watermark, transparent background, orientation, and named size presets.
- Free landscape sizes observed: 1280x720, 1920x1080, 1920x1440. Free portrait sizes: 1080x1920 and 1440x1920.
- Larger desktop sizes, custom sizes, transparent PNG, watermark removal, and App Store presets are Pro-gated.
- The footer summarizes the exact dimensions and format before export.
- Source inspection shows the image path authorizes through `/api/capture`, then downloads a browser Blob with a timestamped filename. Completion telemetry is best-effort and does not block success.

### Video

- The default anonymous export was 1280x720, 30fps, medium quality, motion blur off.
- Quality choices are Low, Medium, High, and Ultra. Framerate choices are 30 and 60fps. Motion blur choices are Off, Low, Medium, and High.
- Only 720p landscape was available free in the inspected state. 1080p+, 60fps, motion blur, custom dimensions, and delivery presets were presented as Pro capabilities.
- The summary showed `1280x720 · 30 fps · ~7 Mbps`, `Balanced quality and size`, and that all two scenes would export back to back.
- The panel warns that leaving/minimizing the tab pauses export and that the tab must remain open.
- During export, the UI collapses to a compact percentage status and Cancel control while relevant editor controls become disabled.
- After completion, the toolbar retained a `2.8 MB` last-export control for downloading again. A separate growth prompt offered to copy `Created with @ultramock`; no share-link workflow was observed.

The safe test export completed successfully:

- Output: `ultramock-timeline-16-9-3s-2026-08-29T04-10-39-516Z.mp4`
- H.264, 1280x720, 30fps, 6.000 seconds, video-only
- 2,894,630 bytes; approximately 3.86 Mbps measured video bitrate
- The filename says `3s` although the media duration is 6 seconds, indicating a filename metadata mismatch.
- The displayed image-capture allowance remained at three, so this video export did not decrement the visible capture quota.

The video is rendered locally. The client authorizes settings through `/api/video-authorize`, clamps free-tier parameters, then uses WebGL/Three.js for frames, WebCodecs for H.264, an MP4 muxer, and a local Blob download. Audio-capable exports use offline audio rendering and AAC. Rendered videos are not uploaded by this path. Motion blur uses multi-sample frame accumulation. The client explicitly requires WebCodecs-capable Safari 16.4+, Chrome, or Edge.

## Architecture and performance signals

- Next.js App Router / React, with React Server Component navigation.
- Hosted on Vercel; HSTS is enabled.
- Three.js WebGL renderer with GLB models, HDRI environments, and KTX/Basis transcoding WASM.
- Radix-style menu primitives, custom dial controls, Geist fonts.
- Sentry for error/replay instrumentation and DataFast cookieless analytics.
- No service worker was registered.
- A hard reload with static chunks cached recorded 68 resource entries and about 9.46 MB transferred / 11.86 MB decoded.
- The default HDR environment dominated at about 5.49 MB transferred / 6.48 MB decoded, followed by the default GLB at about 3.69 MB transferred / 4.79 MB decoded. Basis WASM transferred about 252 KB.
- The editor displays model-loading progress and lazily loads additional chunks, but the default 3D surface still carries a substantial startup payload.
- Before intentional unsupported/unauthorized API probes, the only console observation was DataFast reporting that bot detection disabled analytics. The unsupported probes produced expected 401/405 errors. Anonymous export still succeeded even though its best-effort `/api/export-completed` telemetry returned 401.

## Project API behavior inferred from shipped client

The following paths and semantics were visible but were not mutated without an account:

- `GET /api/projects`; create via `POST /api/projects`
- `PATCH /api/projects/:id` for autosave and rename
- `DELETE /api/projects/:id`
- `POST /api/projects/:id/duplicate`
- lease acquire/heartbeat/release/takeover endpoints
- thumbnail, asset upload-token, and finalize endpoints
- template listing, project-template apply, and template snapshot endpoints
- capture, video authorization, export completion, limit request, status, use-case, and client-event endpoints

The public template listing returned 17 system templates; nine were marked Pro and nine included keyframes. Individual template payloads required authentication in the tested route. A finite project/template limit flow exists in the client, but its exact caps were not verified without an account and should not be guessed.

## YamVideo comparison

YamVideo is currently a plain SwiftUI macOS app backed by ffmpeg/ffprobe. Its strengths are local execution, exact visible commands, collision-safe outputs, MP4/GIF/WebP support, robust crop/obscuration/zoom correctness, sequential queue progress, cancellation cleanup, and a strong 200-assertion test suite.

Architecturally, however:

- `AppModel` is one shared `@MainActor ObservableObject` containing an in-memory `[VideoItem]`, a single global `ExportSettings`, preview state, and queue conversion state.
- `VideoItem` is a batch job tied to a source URL, with crop, blur regions, zoom shots, and status. It is not a scene in an ordered composition.
- Neither `VideoItem` nor `ExportSettings` is Codable, and no versioned project/document model exists.
- The app deliberately uses a single `Window`, replaces New Item, and has no `DocumentGroup`, project browser, Save/Save As/Duplicate, autosave, crash recovery, or recent-project layer.
- UserDefaults is used only for the ffmpeg folder override in the inspected source.
- Model mutations have no app-level UndoManager integration.
- Export settings cap the long side and never upscale, which is valuable for batch conversion but is different from exact delivery-canvas presets.
- Successful queue items already retain their output URLs and can reveal them in Finder, providing a good base for richer completion UX.

## Adaptation priorities

1. **Create a versioned native project document first.** Introduce `ProjectDocument: Codable` with schema/app versions, ordered scenes, global export settings, edit state, media references, and a preview thumbnail. Use a `.yamvideo` package or `DocumentGroup`, security-scoped bookmarks, autosave, dirty state, Save As, and explicit migrations.
2. **Separate composition from batch queue.** Preserve batch conversion as a mode, but add `Scene` and `Project` models with source reference, start/duration/trim, per-scene edits, optional base state/keyframes, transition, and sequence duration. This is the prerequisite for an Ultramock-style timeline and multi-scene export.
3. **Build a local project browser.** New, Open, Save, Save As, Duplicate, Rename, recent projects, thumbnails, and move-to-Trash deletion. Native local projects need no account or subscription infrastructure.
4. **Add native undo/redo.** Route crop, blur, zoom, scene, and setting mutations through commands or register inverse actions with `UndoManager`; tie undo checkpoints to autosave dirty state.
5. **Add exact delivery presets alongside the current downscale cap.** Create an `ExportCanvasPreset` for landscape, portrait, square, App Store, and custom pixel canvases. Keep YamVideo's valuable no-upscale rule as a warning/option rather than silently changing source semantics.
6. **Upgrade the export summary and completion surface.** Before export, show exact dimensions, codec/format, fps, audio, scene count/duration, and estimated size. During export, keep cancel and progress. Afterward, retain a last-output chip with size and actions for Reveal, Export Again, and native Share.
7. **Use content fingerprints for durable media relinking.** Store bookmarks and metadata rather than copying large source videos by default. Add missing-media recovery and optional fingerprint-assisted relink/deduplication.
8. **Keep rendering local.** YamVideo's ffmpeg backend is already more broadly compatible and auditable than Ultramock's WebCodecs-only path. Server rendering and upload infrastructure are unnecessary for a local MVP.
9. **Defer leases and cloud versions.** Borrow `expectedVersion`, read-only conflict mode, and take-over semantics only if cloud sync or multi-window editing becomes real. They are unnecessary complexity for a first local document implementation.
10. **Treat future 3D/mockup assets as lazy optional modules.** Ultramock's default 3D setup costs roughly 9.5 MB even with cached static chunks; YamVideo should keep its core editor instantly usable and load models/environments only when selected.

## Evidence index

- `page-2026-08-29T04-00-24-674Z.png`: anonymous editor after tour dismissal
- `page-2026-08-29T04-00-42-198Z.png`: account/application menu
- `page-2026-08-29T04-00-55-758Z.png`: sign-in route
- `page-2026-08-29T04-01-56-465Z.png`: image export panel
- `page-2026-08-29T04-02-49-671Z.png`: video export panel
- `page-2026-08-29T04-03-09-196Z.png`: upgrade modal
- `page-2026-08-29T04-10-37-885Z.png`: active export progress
- `page-2026-08-29T04-11-01-136Z.png`: post-export last-output and caption prompt
- `ultramock-timeline-16-9-3s-2026-08-29T04-10-39-516Z.mp4`: anonymous free-tier output

