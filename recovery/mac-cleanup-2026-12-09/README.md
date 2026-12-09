# YamVideo

A native macOS editor for screen recordings: cut mistakes, reorder sections, crop and
blur the frame, arrange smooth zooms, preview the result with sound, and export MP4,
animated GIF or animated WebP. Save the edits in a `.yamvideo` project and pick up later.

Each imported recording has its own timeline. Export recordings separately, or switch to
**Movie** to combine them into one export. **Suggest Zooms** finds concentrated visual
activity locally and proposes editable zooms for you to preview and accept.

Built as a plain SwiftUI app that drives `ffmpeg` — no Xcode project, no dependencies to
vendor, and the exact command it runs is always visible in the Export sheet.

## Requirements

- macOS 14 or later
- `ffmpeg` and `ffprobe`: `brew install ffmpeg`

The app looks in `/opt/homebrew/bin`, `/usr/local/bin`, `/opt/local/bin` and `/usr/bin`
(a GUI app doesn't inherit your shell `PATH`). If yours lives somewhere else, the banner
at the top of the window has a **Locate ffmpeg…** button.

WebP export additionally needs an ffmpeg built with `libwebp`, and Homebrew's plain
`ffmpeg` is now a slim build without it — the everything-included one is a separate
formula:

```sh
brew install ffmpeg-full
```

It is keg-only, so it stays out of `bin`; the app looks in
`/opt/homebrew/opt/ffmpeg-full/bin` (and the `/usr/local` equivalent) before the usual
places and picks it up on its own. Check what yours has with
`ffmpeg -encoders | grep libwebp`. The app runs that check itself on launch and says so in
the Format section rather than failing at the end of an export. GIF and MP4 need nothing
extra.

Converting an HDR clip to SDR needs `zscale`, which comes from libzimg, and burning
subtitles in needs `subtitles`, which comes from libass — both optional build flags
(`ffmpeg -filters | grep -E 'zscale|subtitles'`). The app checks for each the same way and
only mentions them when the clip you have selected actually needs them.

## Build and run

```sh
./build.sh
open build/YamVideo.app
```

To keep it around, drag `build/YamVideo.app` to `/Applications` — or:

```sh
cp -R build/YamVideo.app /Applications/
```

Run the checks with `./test.sh` (about 1400 assertions, about 5 minutes: 1 to compile, 4
to run). To run only some features, name them: `./test.sh screen shorts` runs those and
any feature they start from; `./test.sh --list` names the features (core, editing,
agents, playback, colour, effects, graphics, publish, thumbnail, endscreen, autoedit,
shorts, screen). One feature takes seconds to about a minute after the compile. Tests include real encodes and
frame-by-frame verification that blurs actually remove detail, zooms land where they
should, burned-in captions land in the band they were aimed at, HDR clips come back
tagged Rec.709, and normalised audio lands on target — plus video and audio section
ordering, exact frame counts, native preview/export coordinate comparisons, undo/redo,
project round trips, autosave recovery, and export failure/cancellation cleanup. Movie
checks cover mixed dimensions, frame rates, rotated footage, silent recordings, GIF
palettes, preview/export parity, and preserving existing exports on cancellation.

## Daily production

Open **Daily production** from the Library or Calendar toolbar. Paste the evening report,
select raw folders or individual documents, and choose the preparation date. **Creator
profile** opens a private local file for audience, voice, examples, and publication boundaries.
**Create batch** saves the report, source paths, current channel style, and an agent brief
under `~/Library/Application Support/YamVideo/Daily Production/`.

A chat agent can also take your spoken or typed update and run `build/yamvideo-daily YYYY-MM-DD [source paths ...]` with the report on stdin. Its batch appears in the same desk.

**Generate drafts** uses your configured Codex CLI and model provider. For another connected
agent, use **Copy agent task**. The brief asks for evidence-backed writing, Mosaic video
edits, a shoot list, and a ranked plan for the next day. Video editing and export use the
existing local agent bridge. The agent records missing inputs or tools in the plan.

Open the batch to read **Plan.md**. Open a draft to check its copy and media, then **Approve**
moves that folder to **Handoff**. The publisher gets only the approved folders, each with
the copy, assets and posting instructions. Release suggestions stay in the batch until a
person schedules them. Raw files are referenced in place, so keep them accessible.

## Library: ideas and past videos

The sidebar on the left switches between **Library**, **Calendar** and **Studio** (⌘1, ⌘4, ⌘2). Studio is
the editor. The Library keeps what you plan to make and what you made, apart from any project: each idea has a
title, notes, a topic, links and images (dropped, pasted or chosen; they are copied in).
The list groups items by stage (*Idea*, *In production*, *Ready*, *Scheduled*, *Posted*) and filters
them by topic. The **Calendar** shows when each video goes out and where. **Schedule**
(the first view) is a list: **Needs you** (past releases not posted on a platform yet),
then this week, next week and on, each day said in words ("Tomorrow", "In 6 days").
**Month** and **Week** have an **Up next** strip and how far ahead you have planned; past
days are faded and today is outlined. A long video has a film icon and a LONG VIDEO
label, a Short a phone icon, and each platform's logo (YouTube, Instagram, X, LinkedIn)
is in colour once posted there, grey while planned, and ringed in red when its day has
passed without it. **Rhythm** sets the days videos
usually go out (by default a long video every other Thursday and Shorts on Tuesday and
Saturday at 19:00, eight weeks ahead); a day in it with nothing planned shows as a dashed
empty slot. Drag a video to another day or slot, or from *Not planned* onto one; click
one to choose its day, time, platforms (all four unless you untick one) and any
platform's own day, or to mark it posted with its link. An idea's page shows
its **Release plan**: the long video with a branch to each Short, each with its day and
platforms, and **Plan All Shorts…** spreads them one every few days. Nothing is ever
posted for you.

**Start a Project from This Idea…** saves a new project named after the idea, links it,
and opens Studio to add the recordings. **Link the Open Project** links one you already
have. Studio's toolbar then shows the idea, and a click goes back to it; the link follows
the project file when you move it. The Library has its own Undo (⌘Z on the Library page).

**Past videos.** **Scan a Folder…** (or drop a project, an export or a folder on the
Library page) finds your YamVideo projects and Export for YouTube folders and lists them
to tick. Each project becomes an item showing its long video and Shorts, with what was
exported and where it is published: paste a post's link (YouTube, Instagram, X or
LinkedIn) or mark it posted. Each video can be opened in Studio, played, shown in Finder
or opened at its post, and its title, description and tags copied. Nothing is copied:
the Library remembers where the files are, and new exports of a linked project appear by
themselves.

**Style and notes.** **Style** (⌘3) is your channel's editing rules, `Style.md` in the
Library folder: rules by kind of video, each with where it came from. Every agent reads it
before it edits and adds a rule only after you say yes; edit it in the app or any text
editor. **Project Notes…** (⇧⌘N) says why a video is edited the way it is, and projects
now keep a history of every change and who made it. At every save and export YamVideo
writes `<project> Video.md` beside the project: the edit, each Short, the notes and the
history, for you and any agent to read. `docs/channel` keeps a copy of Style.md, each
Video.md and a recipe for each series in Git: run `docs/channel/sync.sh` after a video,
then commit.

Everything stays on this Mac, in `~/Library/Application Support/YamVideo/Library`
(`YAMVIDEO_LIBRARY_PATH` moves it, for a test instance). YamVideo never posts to or reads
from YouTube, Instagram, X or LinkedIn: you publish by hand. Agents read and change ideas
with `yamvideoctl library` (the `yamvideo_*_library` MCP tools). See the
[distribution plan](docs/plans/distribution.md).

## Footage folder

Keep all footage in `~/Desktop/Yamparala Media`, one folder for each video: the project
at the top, the recordings in `Recorded/`, the exports in `Edited/` (Shorts in
`Edited/Shorts/`) and thumbnails and other made files in `Files/`. Drop new recordings in
`Inbox/`, and an agent sorts them. With no output folder set, YamVideo suggests `Edited/`
for exports and saves thumbnails in `Files/`. Each Mac writes a list of its video folders
to `docs/channel/macs/`, and the Library says which videos are only on another Mac. The
full rule is in [docs/footage-layout.md](docs/footage-layout.md).

## Building a movie

Use the **Movie** workspace in the toolbar after importing recordings. Include or exclude
recordings with the checkboxes and change their order with the arrow buttons. **Edit**
opens a recording's timeline; its cuts, crop, blur areas and zooms also apply in the movie.
The movie preview plays through every included recording with sound.

Choose **Match first clip**, **16:9**, **9:16**, or **1:1** for the canvas. Recordings fit
inside it with black bars where needed. Frame rates normalize to the first recording's
rate without changing playback speed. The export size limit applies to the canvas.
**Export Movie…** (⌘R in Movie) writes one MP4, GIF, or WebP to your chosen destination.
MP4 audio is normalized to AAC; silent clips receive silence. Cancellation keeps an
existing destination intact. Inclusion, order and canvas save with the project.

## Screen + speaker

For a walkthrough, record yourself and your screen at the same time, then add the screen
recording to your recording: **Screen → Add Screen Recording…** in the inspector. Your
recording stays the master. Its sound, sections, captions and graphics drive both
pictures, and each cut cuts the screen at the same moment.

1. Set the **Offset**: the screen recording's time at your recording's time 0. Or type the
   screen's time that belongs at the playhead in **Screen at playhead** (for example the
   moment of a click you name). Use **−1 fr** and **+1 fr** to make it exact.
2. Choose the base **Layout**: **Speaker** (you fill the frame), **Screen** (the screen
   fills the frame, you in a bubble: a **Circle** or a **Rounded square** with soft corners
   you can set), **Side by side** (you in a tall panel on the
   left, the screen on the right) or **Ink** (you on the right at full size, and on the
   left, over a dark shade, only the bright lines of a drawing recorded on a dark canvas,
   such as YamDraw: its background is keyed out by brightness). For Ink, crop the screen
   to the part of the canvas where you draw, so the lines show large.
3. Use **Add Layout** to give part of the video another layout. Layouts show on the
   Layout lane; drag them, or drag an edge. A change of layout eases over 0.4 s.

**Find Speaker** puts the bubble on the face Apple Vision finds at the playhead. **Crop
Border** cuts away a dark border round a recorded window. Small text on the screen reads
better with a zoom: **Add Zoom** puts a 2× screen zoom at the playhead, and a click on the
screen in the Preview aims it; **Suggest** finds moments of activity on the screen
recording for you to review. Screen zooms show on their own lane. The Preview and the
export draw the same layouts and zooms. Shorts and Movie show the speaker only. The screen
recording's own sound is not used, and a rotated or HDR screen recording is refused. Turn
on the microphone in the screen recording if you want a later version to sync by sound.

## Assisted zooms

In a recording's **Zoom** controls, choose **Suggest Zooms**. Analysis samples up to
1,200 small frames on this Mac, looks for localized changes, and ignores full-screen
changes, removed footage, activity outside the crop, and existing zooms. Preview each
suggestion, uncheck any you do not want, then choose **Add Selected**. Added shots use
the same target, timing, strength and undo controls as manual zooms.

This is a visual-activity heuristic: it does not recognize mouse clicks, track a cursor,
or understand which part of your content matters. Quiet footage may yield no suggestions.

## Editing a recording

- **Waveform:** an audio waveform appears below the video sections as analysis finishes.
  It follows cuts, reordering and speed changes. Click or drag it to seek. Analysis stays
  on this Mac; recordings without audio show **No audio track**.
- **Remove pauses:** choose **Review Silence…**, adjust the audio threshold, minimum
  pause length and padding around speech, then listen to each proposed cut. Uncheck cuts
  you want to keep and choose **Apply Cuts**. The time saving reflects current section
  speeds; the minimum-pause setting measures the original recording. One Undo restores
  all removed sections. Low volume is not necessarily silence, so review quiet speech
  and intentional pauses before applying.
- **Media panel:** the left panel has tabs, as in Filmora. **Media** lists the recordings
  and adds a screen recording. **Graphics** adds a name plate, a title card, kinetic
  text, a section card or the end screen, or imports a graphics file. **Logos** shows the
  logo library (the one Find Brands fills) and adds a logo badge. **Effects** adds a blur
  area, a full-frame blur, a zoom, a screen zoom or a marker. Click **+** to add at the
  playhead, or drag an item onto the timeline to add it where you let go.
- **Audio and Captions rows:** the Audio row is linked to the sections: a click selects
  the section with its picture, the selected section's sound is outlined, the cuts show
  as lines, and yellow marks the pauses still in the edit. The Captions row shows the
  captions as the export shows them. Click one to fix its words in the inspector: the
  transcript keeps the fix, so the SRT and burned-in captions take it. Captions from a
  file show as they are.
- **Timeline layout:** the tool bar above the timeline has the edit tools: Undo, Redo,
  Delete, Split, Crop (⌥C), Speed, Zoom, Blur and Marker, then Auto Edit and Review Silence,
  then Snapping, Tall rows and the timeline zoom. Each row has a header at the left:
  Shorts, Graphics, Effects, Zoom (and Layout and Screen zoom with a screen recording),
  Video, Audio and Captions. An empty row folds to a thin row; its **+** adds the first item at the
  playhead. The **eye** hides a row in the Preview only, and the export keeps it. The
  **lock** stops the timeline from changing a row. On Audio, the speaker mutes the
  Preview. These are view settings, not saved in the project. Each video section shows
  frames from the recording, its number, and badges for its speed, the crop, blur areas
  and colour correction. Blur areas show as a band on the Effects row. **Tall rows**
  makes the frames and the waveform bigger, and the setting is remembered.
- **Change speed:** select a video section and choose **Speed**, from **0.25× to 4×**.
  With several sections selected, one choice sets them all as a single undo step; if any
  is too short for that speed, none change. Split a section first to retime only part of it. Audio preserves pitch in native playback
  and export. Movies, waveforms and time labels follow the new duration. Zoom starts stay
  anchored to their source frames; their hold lengths remain in playback seconds and
  may be shortened or removed if they no longer fit.
- **The player:** one player shows the edited movie with crop, blur, zooms, colour, cuts,
  graphics and audio. The bar under the picture has the time, frame back, **Play** (Space)
  and frame forward (Left/Right), then **Crop** (⌥C), **Before/After**, **Video / Short**,
  **Safe zones** and **Snapshot**. **Before/After** shows the recording as it was, with the
  same cuts and no crop, zooms, blur, colour or graphics. **Short** plays the selected Short
  at 9:16, and **Safe zones** shows faintly where YouTube draws its buttons over it.
  **Snapshot** saves the frame under the playhead as a PNG, as the edit shows it, without
  graphics. With a zoom selected, **Aim** opens it on the frame.
- **Edits on the frame:** the crop, the blur areas, aiming a zoom and the colour
  comparison open the recording's frame in the player's place, with a bar under it to
  finish. **Crop** shows the whole frame with the crop box and ratio chips (Free, 16:9,
  9:16, 1:1, 4:5, 4:3, 2.39:1); nothing changes until **Apply** (Return), and **Cancel**
  (Esc) leaves the crop as it was. **Blur areas** open from the Effects row's band or
  **Add Area**; drag on the picture to add one, and press **Done**.
- **Seek:** click or drag the time ruler, or click inside a video section. The timeline
  magnification slider provides more room for precise cuts; scroll horizontally when zoomed in.
- **Split:** place the playhead inside a section and press **⌘B**, click **Split** in the
  tool bar, or click the scissors that show on the playhead while the pointer is over the timeline.
- **Trim:** drag a section's left/right handle, or select it and enter source seconds in
  **In / Out**. Changes snap to source frames. **⌘⇧[ / ⌘⇧]** (or **⌥[ / ⌥]**, as in Filmora)
  trim the current section's start/end to the playhead. Hidden footage can be restored up to neighboring retained ranges.
- **Select several sections:** **⇧-click** selects every section from the last one clicked
  to this one, in the order they play. **⌘-click** adds or removes one, and **⌘A** selects
  them all. Neither moves the playhead. **⌘← / ⌘→** select the previous or next section,
  and **⇧Home / ⇧End** move the playhead to where the selection starts or to its last
  frame. These keys leave text fields alone, so ⌘A still selects text while you type.
  Trims and order are edited one section at a time.
- **Delete:** select one or more sections, then click the trash button or press **⌘⌫**.
  Several go as one undo step. The space they used stays on the timeline as a gap, so
  nothing else moves while you cut. Playback and exports always join the sections.
  **Close Gaps** (above the timeline, or **⌥⌘G**) joins them on the timeline too, and the
  × on a gap closes only that one. **⇧⌘⌫** deletes and closes at once. At least one
  section stays; remove the sidebar item to discard a recording.
- **Move:** drag a section into the space beside it or into a gap further along. Drag it
  over another section to reorder. The sections around it stay where they are. Trims and
  speed changes leave space too, rather than pulling the rest along.
- **Snapping:** with **Snapping** on (the button above the timeline, **N**, or Timeline ▸
  Snapping), dragged edges line up with the playhead, section boundaries, zoom edges and
  the start and end of the timeline once they come within 8 points of one. An accent
  line shows what an edge is holding to. It applies to trims, moving and resizing zooms,
  and dragging the playhead. A trim snaps only to things over its own section, since
  those are the frames it can cut at. Hold **⌥** while dragging to place freely. The
  reach is fixed on screen, so zooming in weakens it until it disappears at frame level.
  The setting is remembered.
- **Arrange zooms:** use the Zoom tool or the Zoom row's **+** to add one at the playhead. Drag a cyan timeline block
  to move its start; drag its right handle to change the hold duration. Zooms stay inside
  the edited duration and cannot overlap. When cutting or reordering, their start frames
  anchor them to retained footage. Zooms whose start was removed, or which no longer fit,
  are removed with a status message; Undo restores them.
- **Undo / redo:** **⌘Z / ⌘⇧Z** restore timeline, crop, blur, zoom, subtitle and
  export-setting edits. A drag or slider is one step however long it is held; it ends when
  you let go. History is kept for the current session, and steps made by a local agent
  are named with the agent's name in the Edit menu.
- **Save:** **⌘S** saves a `.yamvideo` project; **⌘⇧S** saves it under a new name as a
  separate project. **⌘⇧O** opens a project, and **⌘N** starts a new one. Opening/starting
  a project can also be undone. If the project file changed on disk since you opened it,
  ⌘S asks before replacing it.
  Projects are saved as version 4, which adds per-recording colour settings (version 3
  added a project identity and the chosen subtitle file). This build opens versions 1–4;
  older builds refuse a newer file rather than dropping edits they do not understand.
- **Recover:** edits autosave after a short idle period and when quitting. The next launch
  restores the session, including its named save destination. Recovery lives in
  `~/Library/Application Support/YamVideo/Recovery.yamvideo`; it does not overwrite a named
  project until you save. Projects reference the original source paths. If a source moves,
  **Locate Source…** reconnects a video with matching dimensions and duration.

Playback uses AVFoundation and Core Image, so ordinary MP4/MOV recordings preview without
an intermediate render. Other formats remain available for FFmpeg export but may not play
natively. Soft blur/pixelation can look slightly different between the native preview and
FFmpeg export; the frame shown for edits uses the FFmpeg blur graph. Export resolution, encoder
quality and animation frame thinning apply during export. Cuts encode audio to AAC even
when Copy is selected, to keep the cut boundaries synchronized.

## Using it

| | |
|---|---|
| **Add clips** | Drop files (or a folder) onto the window, press ⌘O, or open a video with the app from Finder |
| **Crop** | Press **Crop** (⌥C) under the picture or in the timeline's tool bar. Drag inside the rectangle to move it, drag any of the 8 handles to resize, or drag on the dimmed area to draw a new one, then **Apply**. Exact pixel values are under **Details** in the inspector |
| **Lock a shape** | Pick a ratio chip (16:9, 9:16, 1:1, 4:5, 4:3, 2.39:1) under the picture, or a preset in the inspector, and resizing keeps that ratio |
| **Blur an area** | Click the blur band on the Effects row (or **Add Area** in the inspector) and drag over anything you want hidden — a face, a name, a URL. Add as many areas as you like; drag or resize them the same way as the crop. **Add Area** drops one in the middle if you'd rather not draw. To hide something for only part of the recording (an ID card on a phone screen), go to its first frame and click **Start Here** in the blur area's inspector, then **End Here** at its last frame. The range is in the recording's own time, so later cuts do not move it |
| **Zoom in** | Scrub to the moment and press the Zoom tool, or select a zoom and press **Aim** under the picture, then click or drag the spot. The video eases in, holds still, and eases back out. Pick 1.5×/2×/3× and how long it holds |
| **Pick the frame you work against** | Drag the playhead on the timeline's ruler |
| **Inspect what you select** | The inspector on the right follows your selection — a section, a zoom, a blur area, a graphic — with tabs below it, as in Filmora: **Speed** (a section's speed, trims and order; ⌥R), **Video** (frame, blur areas, zooms, screen, graphics, Shorts, effects and markers), **Audio** (captions and loudness) and **Colour** |
| **Switch a change off** | The Frame, Blur areas, Zooms, Graphics and Colour sections each have a switch and a reset in their header. Off keeps the change in the project but leaves it out of the player and every export, so you can compare; on brings it back as it was. Reset goes back to no change (the whole frame, no blur areas, no zooms, the recorded colour). With nothing selected, **Changes on this video** lists every change with its switch, including ones agents made, and the export's captions and loudness |
| **Reuse your work** | **Use on All Recordings** copies the crop, blur areas *and* zooms to every other queued clip with the same dimensions |
| **Add graphics** | In the inspector under **Graphics**, **Import…** a graphics file (graphics.json). The graphics show over the video in **Preview**, in the Graphics lane under the timeline, and in the inspector when you select one: drag a block to move it, drag its right edge to change its length, and change its text, times and images. **Look** chooses glass cards, ink, or ink for panels and cards for the rest. **Size** (100–150 %) draws cards and panels larger for viewers on a phone: cards grow to the left from the column's right edge, panels grow half as much, and logo badges, the end screen and Shorts keep their sizes. **Kinetic Text** puts big words over the whole picture from the playhead, each on the time it is spoken (from the transcript; one centred line, or one word on each line), and **Section Card** puts a part's title over a seek bar that shows how far into the video it starts. Both sit on near black or a darkened picture; in a Short, captions pause under them |
| **Move and resize graphics** | In **Preview**, click a graphic on the picture to select it, drag it to move it, or drag a corner to resize it. It snaps to the title-safe area, the centre lines, its own place, and the column or panel; hold ⌥ to place it freely. ⌥ arrow keys nudge it. The inspector has **Across**, **Down**, **Size %** and **Reset Position**. Exports draw it where you put it |
| **Export with graphics** | Export draws a recording's graphics into the video, with the picture sliding aside under each panel exactly as **Preview** shows it. The first time, the Export sheet's **Graphics** section offers **Download HyperFrames…** (a free renderer and the browser it draws with, about 220 MB, once). Each graphic is drawn once and reused until it changes, so later exports are quicker. Untick **Draw graphics into the video** to export without them. Movies leave graphics out for now |
| **Publish to YouTube** | **Publish…** in the toolbar keeps the title, description, tags, category, chapters and thumbnail with the recording, counts them against YouTube's limits as you type, and previews the watch page and a search result. **Suggest from Markers and Graphics** makes chapters from named markers and panel graphics; they follow their footage when you cut. **Export for YouTube…** writes the MP4, the captions as an SRT timed on the edited video, a 1280×720 thumbnail under 2 MB, and a text file with everything to paste into YouTube Studio |
| **Shorts with the screen** | For a recording with a screen recording, a Short's **Screen: On top** puts the screen across the top of the 1080×1920 Short and you below, with the captions between the two. Where the video shows only you, the Short shows only you, full height. The Short follows the screen's zooms and yours, also one that began before the Short or ends after it, and the change between the two eases as in the video. Your face is kept in YouTube's clear area (an issue says when it cannot be), and `preview --short --furniture` shows agents YouTube's player over a frame. **Captions in Shorts** is a setting of its own: by default Shorts burn their captions in whenever the video has captions, also when the long video only uploads an SRT |
| **Make a thumbnail** | **Thumbnail** under **Studio** in the left bar (or **Go → Make Thumbnail…**, ⇧⌘T, or **Make Thumbnail…** in **Publish…**) takes a frame, cuts you out with Apple Vision and puts a big title (words between asterisks in the accent colour, or on a band of it with **Highlight**), a tag and an optional picture beside you, with a white outline of the width you choose and a darker, blurred, plain or white background, or **White frost**: the whole frame moves with you to the far side and a white blurred shade holds the title, as in the Ink layout. The picture's **Size** goes up to 160 %, and the title gets smaller to make room. **Suggest Frames** finds the moments where you smile, look at the camera and have your eyes open; click one to use it. **Place: Clear** moves you to the far side so nothing overlaps. With a screen recording, the maker uses your own picture at every moment, at full size also under the end screen. The live preview shows it large, and **Phone** shows it at the size of an iPhone's YouTube home feed and search list. **Eye path** shows where the eye goes, in order: the face, then the words by size, contrast and colour. The **Thumbnail check** under it says what does not read in 0.5 s there: letters too small, too many words, low contrast or a face too small. Write the **Video title** beside the thumbnail's words: the maker says when the thumbnail only repeats the title, and which words it adds, so the two open a question together. **Save** makes the 1280×720 PNG next to the recording, uses it for the video and keeps the title. For YouTube's **Test & Compare**, **+ Version** adds version B or C (a copy to change); **Save** makes a PNG of each, **Export for YouTube** writes them as "… thumbnail A.jpg" and the others, and after the test the **Winner** menu makes the winning version the thumbnail and notes the result in the project's idea in the Library |
| **End screen for YouTube** | In the inspector's **Graphics** section (or **Publish…**), **End Screen** keeps the last 5–20 seconds for YouTube's end screen: you move into a half-size frame over a blurred copy of the picture, and empty, marked boxes stay where YouTube puts its Subscribe circle and one or two video cards, so nothing covers them. Drag its block on the timeline to choose where it starts; it always runs to the end. In **Publish…**, choose what goes in each box (Subscribe or another channel; Best for viewer, Most recent upload, a chosen video or a playlist). YouTube's upload cannot place these, so **Export for YouTube…** writes each element and its box into the upload text for YouTube Studio's End screen editor |
| **Auto edit a talking head** | **Auto Edit…** in the toolbar (⇧⌘E) keeps your answers with the project: the transcript model (Large v3 Turbo, or Base for English) and language, how tight to cut, what to do with captions, and whether to normalise loudness to -14 LUFS. **Auto Edit** transcribes the recording on this Mac with whisper.cpp (`brew install whisper-cpp`; the model downloads once, when you click), cuts pauses and, with **Tight**, the “um”s, repeated words and restarts found in the transcript, and sets captions and loudness, all as one undo step. **Tight** leaves about 0.22 s inside a sentence, 0.30 s after a comma and 0.40 s after a full stop, so each new sentence does not come in too soon. At every cut the sound fades out and back in over 12 ms, in the preview and in exports, so a joint never clicks and the room's hum does not jump. **Review each cut** lists the cuts to listen to and choose first. Agents read and follow the same answers |
| **Captions** | Drop an `.srt`, `.vtt` or `.ass` next to the video under the same name and it is picked up automatically, or pick one under **Captions** in the inspector; a transcribed recording gets captions from what is said, without the words you cut. **Use** chooses **SRT for upload** (they go up beside the video with Export for YouTube), **Burn in and SRT**, or **None**. Choose where burned-in captions sit and how big they are. SRT, VTT and transcript captions follow cuts and speed changes |
| **Make a GIF or WebP** | Pick the format in the Export sheet. Everything else — crop, blur, zoom — works exactly the same |
| **Correct Pocket 3 D-Log M colour** | In the inspector's **Colour** section set **Recorded colour** to **DJI Pocket 3 D-Log M**. The first time, **Get DJI Conversion** opens DJI's download page and **Import Conversion File…** takes the `.cube` you saved. After that, **Natural Colour** is one click, and one Undo. Auto never assumes D-Log M: a `DJI_` file name only makes it ask |
| **Adjust the look** | **Brightness**, **Warmth**, **Contrast** and **Colour strength**, each with its own reset. Exact values are under **Details**. A drag is one undo step, and the picture follows it straight away |
| **Compare before and after** | **Before/After** under the picture shows the recording as it was. For colour alone, **Compare on the Frame** in the inspector's Colour section shows the original on the left half and the corrected picture on the right, at the same frame. Neither changes the project or the export |
| **Copy colour to other recordings** | **Copy Colour…** copies the look. Tick **Also copy the recorded colour and conversion** only for recordings made the same way |
| **Blur the whole picture for a moment** | The Blur tool (or **Add Blur Effect** in the inspector) adds a full-frame blur at the playhead that fades in and out, for a transition, a private moment or a backdrop for a title. Drag its block on the Effects lane to move it, or its edges to retime it; it stops at its neighbours. The inspector sets **Amount**, **Mix**, **Fade in/out**, exact times, and **On** to bypass it without deleting it. The player shows the result |
| **Mark a moment** | Press **M** to drop a marker at the playhead; **⇧M** names the selected one; **⇧↑ / ⇧↓** jump between markers. Markers fly in the ruler, follow their footage through cuts, and are snap targets. They are also how you and an agent can point at the same moment |
| **Export** | **Export…** opens a sheet for the selected recording, all recordings or the movie, with format, quality, audio and destination. ⌘R still exports all recordings (or the movie in Movie). ⌘. stops |

Individual clip output lands next to each source file as `<name>-converted.<ext>` (`.mp4`, `.gif` or
`.webp`, following the format) unless you choose another folder. Existing files are never
overwritten and the source is never clobbered.

### Settings

- **Format** — **MP4 video**, **Animated GIF**, or **Animated WebP**. GIF and WebP are
  silent and looping; the encoder, speed and audio controls are replaced by the options
  that actually apply to them
- **Encoder** (MP4) — H.264 via x264 (best quality per byte), H.264 via VideoToolbox (much
  faster, hardware), or HEVC via VideoToolbox (smallest, tagged `hvc1` so QuickTime plays it)
- **Quality** — one slider; the CRF, VideoToolbox `q` or libwebp quality it maps to is
  shown next to it
- **Scale** — optionally cap the long side (4K/2560/1080p/720p/480p/640/480). Never upscales
- **Blur areas** — **Blur** (soft gaussian), **Pixelate** (chunky mosaic), or **Black box**
  (solid fill, nothing recoverable), plus a strength/block-size slider
- **Subtitles** — burns a subtitle file into the picture. The file is per clip; the
  styling is shared. **Placement** is either **Bottom edge** or **Clear of social UI** —
  the second lifts captions above the caption, username and button rail that TikTok, Reels
  and Shorts draw over the bottom quarter of a vertical frame, where anything low in the
  frame is simply covered up. **Size** is Small, Medium or Large
- **Audio** (MP4) — re-encode to AAC 192k (default), normalise the loudness, copy the
  original stream, or drop it. **Normalise** targets -14 LUFS / -1 dBTP, which is what
  YouTube, Instagram, TikTok and LinkedIn all normalise toward: hit it and they leave your
  audio alone instead of turning it down. It costs one extra pass over the audio
- **Colour** — appears only when the selected clip is HDR (HLG or PQ). **Convert HDR to
  SDR** is on by default and tone-maps to Rec.709; turn it off to pass the source colours
  through untouched

For GIF and WebP:

- **Frame rate** — 24/20/15/12/10 fps, or leave the source rate alone. 15 fps is the
  default and halves the file against 30 fps for very little visible cost. It never pads a
  slow source *up* to a higher rate
- **Loop** — forever (default) or play once
- **Colours** (GIF) — 256/128/64/32. Screen recordings are mostly flat UI colour and
  usually survive 64 with no visible difference
- **Dither** (GIF) — **Ordered** (a fixed pattern, so it compresses well between frames),
  **Diffusion** (best gradients, noisier and bigger), or **None** (hard edges, ideal for
  text and flat UI)
- **Lossless** (WebP) — pixel-exact and much larger; worth it for text-heavy captures

Zooms are per-clip and set in the editor rather than here: level, start and hold length.
The ease is fixed at 0.5s in and out — a consistent ease is most of what makes these look
deliberate rather than homemade.

Every MP4 gets `+faststart` so it streams and scrubs properly on the web.

## Notes on correctness

A few things this handles that are easy to get wrong:

- **Rotated footage.** iPhone and screen-recorded MOVs carry a rotation matrix. ffmpeg
  applies it before filters, so crop and blur rectangles are expressed against the
  *displayed* frame — what you see in the preview is what you get.
- **HDR footage needs tone mapping, not just a bit-depth cut.** iPhone video is HLG by
  default and screen recordings on an HDR display can be too. Converting one straight to
  8-bit `yuv420p` produces a file that is still *tagged* HLG, so every player that honours
  the tag stretches it back out and shows it blown out — except QuickTime on the Mac that
  recorded it, which is why this is easy to ship by accident. The app detects PQ and HLG
  from `color_transfer`, tone-maps through linear light, and tags the result Rec.709.
- **Tone mapping happens in linear light, in float RGB.** Averaging pixels only means
  anything in linear light, and doing the conversion in subsampled YUV would resample
  chroma twice on the way through. The chain linearises, converts to `gbrpf32le`, maps,
  and converts back.
- **The tone map runs at the head of the graph.** Before the blur regions, not after, so
  the blur sees the same pixels the export writes — and so does the preview, which shares
  the graph builder.
- **A whole-frame blur fades per frame, not per pixel.** ffmpeg's `blend` with an
  expression evaluates it for every sample and took 73 s for six seconds of 1080p.
  The fade only changes once a frame, so the app computes each frame's weight itself
  (the same function the preview uses) and hands ffmpeg a `sendcmd` script setting a
  plain opacity per frame: 3.8 s for the same clip. Both renderers blur after crop and
  zoom, before scaling, on encoded RGB in float with no subsampled chroma; on a test
  clip they fade on the same frames and match within 4.4 of 255 across a hard edge.
- **Colour is one table, applied the same way twice.** A recording's DJI conversion and
  its four adjustments are compiled into a single 3D table. ffmpeg applies it with `lut3d`
  (trilinear, float RGB, from the source's own YUV matrix and range, back to 10-bit
  BT.709), and Core Image applies the same table for playback. On a 10-bit test chart the
  two agree within 3 of 255 levels at the 99th percentile. The table runs first, before blur
  areas, so a black area stays black whatever the grade.
- **macOS does not read Rec.709 video with the textbook curve.** It decodes into its own
  `CoreMedia709` space; converting through `itur_709` moves mid-grey by about 19 levels.
  Core Image therefore applies the table in the frame's own decoding space.
- **Conversion files travel by content.** Imported tables are kept under their SHA-256 in
  `~/Library/Application Support/YamVideo/LUTs`, and saving a project copies the ones it
  uses into a `YamVideo Assets` folder beside it. Opening the project on another Mac takes
  them from there. If a table is nowhere to be found, export refuses rather than writing
  uncorrected video. DJI's file is never bundled; the app recognises it by hash.
- **Loudness normalisation is two passes, not one.** `loudnorm` with no measurements is a
  dynamic-range compressor: it moves quiet and loud parts relative to each other. Measuring
  first and handing the numbers back (`linear=true`) makes the second pass a single gain
  change, which is what "normalise" ought to mean. The measurements are passed back as the
  strings ffmpeg printed rather than re-formatted Doubles.
- **`loudnorm` works at 192 kHz internally** and will hand that rate to the encoder if you
  let it, so the output sample rate is pinned back to 48k explicitly.
- **Digital silence measures as `-inf`,** which ffmpeg will not accept back as a
  measurement. That case falls through to the unmeasured filter rather than failing the
  export — normalising silence is a no-op either way.
- **Subtitles are burned last.** After the crop, after the zoom, after the scale, after
  the blur areas. Ahead of the scale the text would be resampled with the picture; ahead
  of the zoom it would be magnified along with it; ahead of a blur area it could be
  smeared by one. Both GIF passes get the same treatment, or the palette would be built
  for a picture the encode never renders.
- **The subtitle file is copied somewhere safe before it is named in a filter.** The
  `subtitles` filter takes its filename as a filter argument, where `:` separates options,
  `,` and `;` separate the graph, and `'` and `\` quote — all of which are perfectly legal
  in a macOS filename. Rather than escape three parser levels by hand, the file is copied
  to a temporary name built only from characters none of them care about. The name comes
  from a hash of the original path, so it is stable between runs (the command in the
  sidebar is the one that runs) and two different files can never share a copy.
- **Blur runs before the crop.** Blur areas live in full-frame coordinates, so moving the
  crop doesn't drag them along with it. The preview bakes the blur in using the same graph
  builder the export uses, so preview and output can't drift apart.
- **A timed blur area keeps source time.** Its `start` and `end` are seconds of the
  recording. The player and the export both turn them into edited-time spans through the
  same timeline (`BlurBox.boxes`), widened by 0.1 s on each side, so a frame rounded at a
  cut never shows what the area hides. The export limits the overlay with
  `enable='between(t,…)'`.
- **`-filter_complex` breaks stream selection.** Blurring needs a filter graph rather than a
  simple chain, which silently drops audio unless every stream is mapped explicitly. There's
  a test for exactly that.
- **Even dimensions.** `yuv420p` needs even width, height, and offsets, so crop values
  snap to even numbers rather than failing at encode time.
- **Audio copying.** ffmpeg will happily copy PCM audio into MP4 as `ipcm`, producing a
  file QuickTime and Safari can't decode. The app warns when the selected clip's audio
  isn't MP4-compatible and Copy is chosen.
- **Progress and cancelling.** Progress is parsed from ffmpeg's `-progress` stream;
  cancelled or failed encodes delete their partial output instead of leaving a stub.
- **Zoom keeps the exact frame rate.** `zoompan` re-times to whatever rate you give it, so
  rounding 29.97 to 30 shortens a clip by ~1ms/s and drifts audio out of sync. The rate is
  carried through verbatim as `30000/1001`.
- **Zooming upscales.** A 2× zoom on 1080p shows 540p worth of pixels stretched back up, so
  it looks softer. Record at 4K (or Retina) and export to 1080p and zooms cost nothing.
- **Zooms near an edge clamp inward** rather than showing black bars, so the target may not
  end up dead centre when it sits close to the frame edge.
- **GIF is exported in two passes.** One `palettegen` pass over the whole clip, then an
  encode through that palette (`stats_mode=diff` + `paletteuse=diff_mode=rectangle`, which
  is what makes a screen recording compress at all). The one-command version of this trick
  makes ffmpeg buffer every frame in memory before it can emit any; two passes cost a
  decode and stay flat regardless of clip length. The palette lands in the temp folder and
  is deleted afterwards, including when the encode fails.
- **Zoom and frame rate agree.** `zoompan` emits one frame per input, so its input cadence
  must match its declared output rate. Clip exports normalize both to the chosen rate;
  movies normalize each source to a common rate and thin animation frames after assembly.
- **The two formats spell "play once" differently.** GIF wants `-loop -1`, WebP wants
  `-loop 1`, and both use `0` for forever. Getting this backwards silently produces a
  one-shot animation.
- **WebP needs libwebp.** It is an optional ffmpeg build flag, so the app checks
  `ffmpeg -encoders` up front and explains itself instead of surfacing ffmpeg's
  "Unknown encoder 'libwebp'" after the export has already started.

## Local agents

A Codex or Claude session on the same Mac can edit the open project alongside you with
`build/yamvideoctl`: read the project, apply typed edits against the revision it read,
undo its own steps, render preview frames, analyze silence or motion, and export. Its
edits land on the real timeline as ordinary undo steps, and an edit planned against an
out-of-date revision is refused instead of overwriting yours. Everything stays on this
Mac: the app listens only on a private socket that other users cannot reach. See
[Tools/YamVideoCLI/README.md](Tools/YamVideoCLI/README.md), and run
`Tools/YamVideoCLI/demo.sh` with a recording open to watch two clients edit at once.

**Agents Manual.** Every agent starts with `yamvideoctl manual` (the MCP tool
`yamvideo_manual`): the rules for work with you and a recipe for each common job, from a
first edit to the thumbnail and Export for YouTube. Its source is
[Resources/AgentsManual.md](Resources/AgentsManual.md), and the app serves the copy built
into it. In the **Local agents** panel (and the Help menu), **Agents Manual** opens it and
**Copy Brief for an Agent** copies a short brief to paste into Claude, Codex or another
agent, so it starts the right way.

Everything in the editor is open to agents: sections, crop, blur areas, zooms,
whole-frame blur effects, markers, colour, the movie and export. An agent does not need
to know the app in advance. `yamvideoctl catalog` (the MCP tool `yamvideo_describe`)
returns every command with its fields, types, units, ranges and defaults, a worked
example, and the rules every request follows, straight from the app; the test suite keeps
it in step with what the app accepts. `preview --composed` renders a frame exactly as your
Preview shows it, so an agent can look at a zoom or an effect it just added, and `reveal`
selects something to show it to you.

## Layout

```
Sources/
  App.swift         @main, menu commands, Finder open-file handling
  AppModel.swift    queue, selection, preview, conversion driver
  ContentView.swift window layout: the module sidebar; in Studio, the Media panel, picture and inspector over a full-width timeline
  MediaPanel.swift / MediaLibrary.swift the Media panel's tabs, what it adds or drops on the timeline, caption cues and audio pauses
  Library.swift     the Library: ideas, their rules, stages and links to projects, the Library commands and reducer
  LibraryEditing.swift / LibraryView.swift loading and saving the Library, its undo, the owner's actions, the sidebar and the Library page
  LibraryAgents.swift the Library for agents: library, libraryApply, libraryUndo, libraryRedo and scanFolder
  LibraryScan.swift / LibraryVideos.swift / LibraryVideosView.swift past videos: finding projects and exports, an item's videos and their actions, the Add Past Videos, Style and Project Notes sheets
  Style.swift       Style.md: rules by heading, adding and removing them, the starter
  ProjectNotes.swift a project's Why notes and history of changes, and Video.md
  InspectorView.swift selection-following inspector: section, zoom, blur area, effect, marker, recording
  ExportSheet.swift scope, format, quality, audio and destination for one Export button
  AgentActivityView.swift Local agents status, pause switch, activity and setup commands
  CropEditor.swift  crop/blur/zoom overlays, handle/resize maths, pixel fields
  FFmpeg.swift      locating the binaries, probing, thumbnails, export
  Models.swift      media info, export settings, geometry helpers
  Timeline.swift    ordered source ranges, snapping, selection and project serialization (schema v18)
  ColorLUT.swift    .cube parser and trilinear sampling
  ColorAdjustments.swift colour settings, the four adjustments and Auto's inference
  ColorPipeline.swift table store and the colour stage shared by ffmpeg and Core Image
  ColorEditing.swift / ColorInspector.swift colour actions and the Colour inspector
  VisualEffects.swift whole-frame blur and markers: timing, validation, remapping
  VisualEffectsEditing.swift / VisualEffectsView.swift effect and marker actions, lane and inspectors
  Graphics.swift    graphics data, validation, remapping, the move aside and the engine page
  GraphicsRender.swift graphics in exports: the move aside in ffmpeg, render units, HyperFrames, the cache
  GraphicsPlacement.swift moving and resizing graphics on the picture: boxes, snapping, the Preview layer
  Publish.swift / PublishEditing.swift / PublishView.swift what YouTube needs, its rules, Export for YouTube, the Publish sheet
  Captions.swift    SRT and VTT captions moved onto the edited timeline
  AutoEdit.swift    auto edit answers, transcripts, stumbles, the cut planner, captions from words and the captions choice
  AutoEditing.swift / AutoEditView.swift transcribing, planning and applying an auto edit, model downloads, the Auto Edit sheet
  Whisper.swift     whisper.cpp: finding whisper-cli, downloading and checking models, transcribing, reading its JSON
  Thumbnail.swift / ThumbnailView.swift the thumbnail maker: design, Vision cut-out, rendering, the maker sheet
  EndScreen.swift   the end screen: YouTube's rules, the layout, the element in each box, the Studio step
  Screen.swift      screen + speaker: the screen track, layouts over time and their geometry
  ScreenPlayback.swift the two-track preview: the compositor and `composeLayout`
  ScreenExport.swift the screen in exports: its stream on the speaker's frames and the layout stage
  ScreenEditing.swift / ScreenAgents.swift / ScreenView.swift screen actions, agent commands, the Screen section and Layout lane
  GraphicsEditing.swift / GraphicsInspector.swift / GraphicsOverlay.swift graphics actions, inspector and preview layer
  AgentCatalog.swift every agent command described for agents, served by `catalog`
  AgentsManual.swift the Agents Manual (Resources/AgentsManual.md), served by `manual`, and the brief for an agent
  FrameSuggestions.swift Suggest Frames: Apple Vision smile, face and eye scores for thumbnail moments
  ThumbnailCheck.swift  the phone check: a thumbnail at a phone's sizes, and what does not read in 0.5 s
  ThumbnailGap.swift    the information gap: the thumbnail's words against the video's title
  ThumbnailEyePath.swift the eye path: where a viewer looks first on a thumbnail
  EditCommands.swift typed edit commands and the pure, all-or-nothing reducer
  ProjectCommandDispatcher.swift revisions, gestures, shared undo, sessions, change feed
  AgentProtocol.swift wire types and socket helpers shared with yamvideoctl
  LocalAgentServer.swift private Unix-socket listener and discovery record
  AgentRequests.swift every agent request: state, apply, preview, jobs, save
  TimelineView.swift timeline: tool bar, row headers, filmstrip sections, trim handles and zoom blocks
  TimelineTracks.swift the timeline's rows, eye and lock, section badges and filmstrip tiles
  PictureEditing.swift the one player's edits on the frame: crop with Apply, blur areas, zoom aim, Before/After, snapshot
  ChangeSwitches.swift changes switched off (saved in the project), reset, captions and loudness switches, inspector tabs
  Playback.swift    native video/audio composition and live effects
  ProjectEditing.swift undo history, project files and session recovery
  Movie.swift       movie canvas and multi-source FFmpeg export graph
  MoviePlayback.swift native compositor for differently oriented recordings
  MovieEditing.swift movie actions and atomic export publishing
  MovieView.swift   assembly preview, inclusion and order controls
  ZoomSuggestions.swift local motion analysis and suggestion review
  AudioAnalysis.swift audio waveform, silence detection and reviewable cuts
  Shell.swift       process runner with streamed output
Tests/              end-to-end checks (./test.sh [feature ...]): main.swift runs the features,
                    Checks<Feature>.swift has each feature's checks, Base.swift the shared
                    values and clips, Support.swift the shared helpers
Tools/makeicon.swift  draws the app icon at build time
Tools/YamVideoCLI/    yamvideoctl, its guide and the two-client demo
Tools/AgentBridge/    MCP server for Claude Code and Codex, with setup and a smoke test
Tools/Snapshot/       renders the real window offscreen to PNGs for layout checks
Tools/Graphics/       writes HyperFrames pages from graphics JSON (graphics track, phase G0)
Resources/Graphics/   graphics engine: kinds, glass and ink looks, pinned GSAP and fonts
```

## Implementation plans

The [local co-editing plan](docs/plans/local-coediting.md) coordinates the next editor
work: a simpler selection inspector, shared local edits from Codex/Claude, and a
[beginner Pocket 3 D-Log M colour workflow](docs/plans/pocket-3-colour.md). It reconciles
the earlier [timeline navigation](docs/plans/timeline-navigation.md) and
[whole-frame blur](docs/plans/full-frame-blur-effects.md) plans. Its foundation and
shared-command phases (project identity, one edit path with revisions and gestures, the
local socket and `yamvideoctl`) are implemented; the remaining phases describe planned
work, not features available in this build.

The [screen + speaker plan](docs/plans/screen-speaker.md) puts a screen recording with
the speaker's recording, synced by one offset, in Speaker, Screen, Side by side or Ink layouts.
Part 1 is implemented; section 10 lists part 2.

The [graphics track plan](docs/plans/graphics-track.md) is the layer design that the
co-editing plan asks for: timed motion graphics over a recording, in a glass-card look or
an ink look (handwriting over a soft haze), plus ink clips drawn on an iPad. Its first
phase is the template engine in `Resources/Graphics/` with `Tools/Graphics/assemble.mjs`.
Graphics now show and are edited in the app (G1 part 1) and are drawn into exports
(G1 part 2); section 6a of the plan lists the next features in order.

The [distribution plan](docs/plans/distribution.md) takes the app past the export: a
local Library of ideas, post kits for YouTube, Instagram, X and LinkedIn, a calendar with
reminders, and results at day 1, 7 and 30, all on this Mac with no platform APIs. The
owner publishes by hand. Phase 1 (the Library, the sidebar and Ideas) and past videos are
implemented.

### Mosaic templates in daily production

**Daily production → Mosaic → Open brand editor** previews and edits the kit locally.
Change the shared colors, signature and typeface, or select a template layer to change
its text, position, type size or portrait. Download SVG or PNG for one asset. **Export
YamVideo theme** saves the cross-template settings as JSON. **Mosaic → Import theme**
activates that file for new batches. The **Base kit** download contains the originals.

Chat intake and app intake snapshot the same templates. Once the agent has chosen the
piece format, `build/yamvideo-daily --select BATCH FORMAT PIECE-SLUG` creates the
appropriate working files under the batch’s Work directory. See Mosaic/Formats.json
for supported format keys. For example, networking-card selects two sides and
linkedin-carousel selects three slides. Use linkedin-text for a native text post.
Approved assets continue through Drafts and Handoff.
