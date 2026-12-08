# Collaborative cursor and recording frame

Local-only graphics; no image upload or generation. The same paused browser timeline draws preview and export. Project props persist and generic Graphic inspector edits image/name/booleans/sizes and keyframes. Graphics inspector has **Collaborative Cursor** and **Fit recording inside a frame** controls.

## Recording frame

```json
{"type":"setGraphicsStyle","clipID":"CLIP_ID","graphicsStyle":{"moveVideo":false,"recordingFrame":{"x":160,"y":100,"width":1600,"height":900,"background":"#F6F4EE"}}}
```

Coordinates are design pixels on the 1920-wide landscape stage. Source scales uniformly to fit the rectangle, centred, with no cropping. Background is solid. Keep the full source crop before applying. For a non-16:9 source, first use a 1920×1080 clean canvas containing the whole recording (letterboxing is safe); this control does not change the recording's canvas aspect. Rectangle must stay within1920×1080. A null `recordingFrame` removes the inset. Moving panels and YouTube end screens cannot combine with it. Existing zooms/crops still apply before framing: clear those when full source visibility is needed.

## Heading above recording

```json
{"type":"addGraphic","clipID":"CLIP_ID","graphic":{"kind":"namePlate","start":0,"end":8,"props":{"variant":"frameHeading","title":"Before","detail":"Optional context","x":960,"y":28,"fontSize":34,"color":"#203329"}}}
```

Transparent single-line text, centred at x; y is top. Independent lane coexists with bottom Mosaic captions. Headings may not overlap one another. End one at the next heading's start.

## Pointer

```json
{"type":"addGraphic","clipID":"CLIP_ID","graphic":{"kind":"logoBadge","start":0,"end":8,"props":{"variant":"collaborativeCursor","name":"Rahul","showName":true,"showAvatar":true,"image":"/absolute/local/portrait.png","pointerSize":26,"avatarSize":38,"fontSize":15,"color":"#6554DB","faceX":50,"faceY":35,"faceZoom":1.45,"keyframes":[{"at":0,"x":700,"y":350},{"at":1.4,"x":1100,"y":470,"curve":25},{"at":3,"x":1100,"y":470},{"at":5,"x":1350,"y":600,"curve":-20}]}}}
```

`start/end` are edited-recording seconds; keyframe `at` is seconds after graphic start. The pointer tip is at x/y in canvas coordinates, independent of source resolution and recording inset. Place path points within the recording frame and outside text/controls that must stay clear. At scene cuts use two nearby times to reset quickly. Repeated coordinates hold the position. First point holds before its time and last point holds to graphic end. Coordinates are 1920-wide design pixels; convert source targets through the contained rectangle before supplying them.

1–200 points, strictly increasing finite local times in[0, graphic duration]. Movement uses smoothstep eased interpolation and an optional normal curve (−400…400px on the destination point), sampled deterministically for forward/backward seek and frame export. No random motion, runtime mouse input, networking or synthetic sounds. Only one cursor at a time; can coexist with headings/captions/image graphics, not full-screen covers.

Defaults:26px arrow,38px face,15px name type. Pointer16–60, avatar24–80, type10–24. Rounded name pill measures its text,11px side padding. Avatar is circular with a thin ring, with6px spacing to the optional name. `showAvatar:false` hides face; `showName:false` hides pill; neither removes the pointer. FaceX/Y (0–100) centre that percentage of the square photo in the circle; faceZoom1–3. Set a tight face crop with hairline and chin visible. The supplied portrait remains local and must not be committed to the app repo.

Use `updateGraphic` with the same props, or edit it in the inspector. Use `removeGraphic` to remove. All commands take the usual current session/project/revision envelope. Read state after relaunch before editing. Preview with `yamvideoctl preview --clip CLIP_ID --time 2 --composed`; export with the normal recording/movie export.

## Mosaic cursor style and frame corners

Set cursor props `style:"mosaic"` (default remains `"collaborative"`). Same keyframes and interpolation, different shapes:

```json
{"style":"mosaic","markerSize":16,"markerColor":"#D7EF63","labelColor":"#EEE9DA","avatarSize":38,"fontSize":15,"showAvatar":true,"showName":true}
```

The small square marker rotates45degrees; **its centre is at keyframe x/y** (classic style uses the arrow tip). Avatar is square with no rounded corners. Name is a measured dark-ink rectangle with11px horizontal padding, cream text,6px gap from the face. Dark ink is#203329. Marker size10–24; default16. Optional face crop controls and toggles work in both styles. Selecting **Mosaic** in the cursor inspector changes the style without changing any keyframe.

Add native, static corner blocks to a recording frame:

```json
{"type":"setGraphicsStyle","clipID":"CLIP_ID","graphicsStyle":{"recordingFrame":{"x":160,"y":100,"width":1600,"height":900,"background":"#F6F4EE","cornerBlocks":{"size":32,"insetX":0,"insetY":22.5,"light":"#D7EF63","dark":"#203329"}}}}
```

Blocks use the fitted recording's corners, shifted inward by insetX/Y design pixels. For source1920×1080 padded27px top/bottom, this example aligns with the visible recording at y122.5 and977.5 (rounded once to actual pixels). Squares straddle the corners, covering the small captured rounded-corner gaps; the recording itself is not cropped or zoomed. TL/BR use light, TR/BL use dark. Light can be changed to cream#EEE9DA. Size8–64; insets0–200 and less than half the respective frame dimension. Omitted block properties use defaults (24,0,0,lime,ink). Null `cornerBlocks` disables them. Inspector exposes toggle, size, insets and both colours. Blocks are drawn by the shared native picture placement stage in preview/export, so they add no browser-render units.
