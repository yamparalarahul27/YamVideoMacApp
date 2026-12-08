# Ultramock public UX audit

Audited on 29 August 2026 using isolated Playwright Firefox and WebKit sessions. No account was created, no OAuth or checkout was launched, no message was submitted, and no export/capture quota was intentionally consumed.

## Executive model

Ultramock is product-first rather than marketing-first. `/` opens a usable 3D mockup editor immediately, preloaded with a two-shot motion scene. The conversion path is woven into the workspace: guest users can explore controls and templates, while account and Pro gates appear at the exact action that needs them.

The overall information architecture is:

1. Guest editor at `/` with local persistence and a small daily capture allowance.
2. Account gate for cloud projects and loading templates.
3. Pro gate for watermark removal, commercial rights, premium devices/environments, transparent PNG, high-resolution/high-frame-rate exports, and unlimited captures.
4. Public support/trust pages: changelog, privacy, terms, and contact.

There is no separate public landing, pricing, help, docs, or gallery page. `/pricing`, `/help`, `/docs`, and `/gallery` return the default Next.js 404. Pricing, help, and gallery-like template discovery are editor overlays.

## Route and auth map

| Entry/action | Result | State transition |
| --- | --- | --- |
| `/` | Live editor | Guest can edit immediately; project state persists locally |
| `/sign-in` | `Sign In` page | Google OAuth or email magic code |
| `/projects` | Sign-in page | Redirects to `/sign-in?callbackUrl=/projects` |
| `/templates` | Sign-in page | Redirects to `/sign-in?callbackUrl=/templates` |
| `/account` | Sign-in page | Redirects to `/sign-in?callbackUrl=%2Faccount` |
| Guest template card | Account gate | `Sign up free` / `Already have an account? Sign in`; return context is `/?template=<id>` |
| `Save project` | Pro modal | No project is saved until upgraded/signed in |
| `Upgrade` | Pro modal | Yearly/monthly selector; checkout not opened in this audit |
| `Privacy` | `/privacy` | Public article shell |
| `Terms` | `/terms` | Public article shell |
| `Changelog` | `/changelog` | Public chronological product log |
| `Contact` / `Send feedback` from editor | `/contact?from=%2F` | Public form; sidebar project links remain account-gated |
| Contact from changelog | `/contact?from=%2Fchangelog` | Return source preserved in query |
| `/pricing`, `/help`, `/docs`, `/gallery` | 404 | Bare default Next.js 404, no recovery navigation |

### Sign-in details

- Page heading: `Sign In`
- `Continue with Google`
- Email placeholder: `EMAIL@ADDRESS.COM`
- CTA: `Send Code`
- Empty or malformed email relies on native browser validation rather than an inline product-specific message.
- A `← Back` link returns to `/`.

## Desktop workspace layout

At 1280px and wider the editor uses three persistent work regions:

- Top command bar: `Open menu`, `Viewport ratio`, `Info`, `Templates`, `Help`, capture allowance, `Save project`, `Upgrade`, quick `Capture image`, `Export`.
- Center canvas: rendered 3D scene with direct manipulation.
- Right inspector: `Source`, `Scene`, `Mockup`, `Camera`, collapsed `Blur`, `Effects` sections.
- Bottom timeline: resizable and minimizable, with Simple/Advanced modes, presets, Auto-motion, record, transport, duration, track controls, guides, and zoom.

The initial project has two three-second shots. A status hint says `Upload media to get started — or paste / drop.` with `Upload`.

The guest hamburger menu contains:

- `Sign in`
- `Undo ⌘Z`
- `Redo ⇧⌘Z`
- `Toggle timeline T`
- `Preferences`
- `Info`
- `Help`
- `Community`
- `Changelog`

## Responsive behavior

The main layout switches exactly at 768px.

| Width | Behavior |
| --- | --- |
| 767px and below | Mobile workspace: no desktop timeline or right inspector |
| 768–1023px | Desktop workspace; top bar omits `Info` and `Help` |
| 1024–1279px | Adds `Info` and `Help`; still omits `Save project` and quick `Capture image` |
| 1280px+ | Full command bar; capture counter expands from the numeral to `Free captures N` |

The mobile workspace uses:

- Top: `Open menu`, `Viewport ratio`, `Upgrade`, theme switch, `Capture image`.
- Floating `Source media` control near the viewport.
- Bottom history group: `Undo`, `Redo`.
- Bottom tab dock: `Dock settings`, `Effects controls`, `Blur controls`, `Mockup controls`, `Scene controls`, `Camera controls`.
- Settings lets users choose left- or right-handed controls.
- Camera offers `Drag moves the camera`, `Drag tilts the camera`, `Drag zooms the camera`, plus field of view.
- Blur includes a two-step gesture tip when first opened.
- Source media opens a compact elevated sheet for Upload/Replace and Clear; it closes by tapping outside.

Mobile intentionally omits Templates, Export, Save, and all video/timeline editing. On a fresh mobile visit, a delayed one-time dialog appears:

- Heading: `Welcome to Ultramock on mobile`
- Copy: `For the full experience including video editing and animation, switch to desktop — send yourself the link so it’s waiting when you get there.`
- CTAs: `Close`, `Send to yourself`
- Closing persists `um_mobile_welcome_seen=1` in local storage.

The ratio menu contains Fill, 21:9, 16:9, 3:2, 4:3, 1:1, 4:5, 3:4, 2:3, 9:16, App Store iPhone 1290×2796, iPad 2064×2752, Mac 2880×1800, App Store Video horizontal 1920×1080, and vertical 1080×1920.

## Onboarding and help

### Main tour

The desktop tour is short, dismissible, and replayable:

1. `Welcome to Ultramock` — promises about 30 seconds.
2. `The viewport` — Tilt: Click+Drag; Move: Space+Click+Drag; Zoom: Scroll.
3. `Add media` — drop image/video or paste with Command-V.
4. `The timeline` — keyframes, camera animation, dynamic video.
5. `Controls` — camera, lighting, depth of field, background, effects.
6. `The menu` — describes navigation, projects, templates, saving, community.
7. `Export` — PNG, JPEG, or video.
8. `You’re set` — drop a screenshot and replay from Help.

The menu description is partially stale for guests: it mentions project/template/save actions not present in the actual guest hamburger.

### Help menu

- `Contact`
- `Send feedback`
- `Docs` with disabled `Coming soon`
- `Restart tour`
- `Tour the timeline`
- `Tour Auto-motion`
- `Keyboard shortcuts ?`

### Timeline tour

The timeline tour begins with an embedded YouTube explainer and then nine contextual steps: switch to the simpler timeline, record camera moves, stamp property keyframes, reorder tracks, add shots/text/logo/audio, trim and open shot keyframes, set total length, resize the timeline, and export a sequenced video.

### Auto-motion tour

Auto-motion teaches by doing. The user draws two focus rectangles directly on the canvas, presses Compose, and watches it create ordinary editable camera keyframes. The completed dialog exposes:

- `Auto-motion (2 focus areas)` and `Reset`
- 3D/2D motion dimension
- Fast/Medium/Slow speed
- `Shuffle`
- `Edit focus areas`

This is a strong pattern: tutorial actions produce real editable work instead of a throwaway demo state.

### Keyboard shortcuts

- Capture image: Command-S
- Paste image/video: Command-V
- Undo/redo: Command-Z / Shift-Command-Z
- Close modal: Escape
- Toggle timeline: T
- Toggle control panel: P
- Camera: Scroll, Drag, Space+Drag or Option+Drag
- Timeline: Space play/pause; Delete; Command-Option-A select keyframes; Shift+Click toggle selection; Command-C/V copy/paste

## Templates

The `Templates` dropdown is the closest thing to a gallery. It has a single `Starter` category and cards for Concrete Macbook, Macbook 2, Dark Room Macbook, Macbook 1, Watch ultra 1, iPhone 1, iPhone 2, App Store iPhone Images, XDR 1, Tablet corner, Linear, Brutal phone, Spectrum Warfare, Hero detail, Flat look, Violet Glass, and Clean demo.

Entitlement is communicated through a `PRO` badge. Animated templates also expose `Template includes animation`. Hovering an animated card starts a silent looping preview video; `Concrete Macbook` loads a 16-second muted looping MP4.

Both a PRO card and an unbadged card showed the same guest account gate. Browsing is public, but loading any tested template required an account. This differs from older changelog copy saying free users could load and capture templates, suggesting product drift.

## Pricing and entitlement surfaces

The `Upgrade to Pro` modal is reused wherever a paid action is attempted. It lists:

- Unlimited captures
- Create and save projects
- Remove watermark
- Transparent PNG exports
- Pro video exports: 1080p+, 60fps, motion blur
- All 3D models
- 3D environments

Yearly is the default: `$8/mo`, `$96 billed yearly · save 33%`, CTA `Get Pro — $96/year`. Monthly is `$12/mo billed monthly`, CTA `Get Pro — $12/month`. `Already subscribed? Sign in` is always available.

The same gate appears for Upgrade, Save project, watermark removal, 60fps, and other Pro settings. This consistency is good. One accessibility/state mismatch was observed on monthly: the accessible label changed to `No savings on the monthly plan` while stale visible yearly savings copy remained in the animated badge.

The Terms page is a meaningful part of the pricing model: free exports are restricted to personal, non-commercial, evaluation, and educational use and visibly watermarked. Pro grants commercial/client use, and outputs made while Pro remain commercially licensed after cancellation.

## Export UX

### Image

- Format: JPG (default, `SMALLEST FILE`), PNG (`LOSSLESS, TRANSPARENCY`), WEBP (`MODERN, SMALL`).
- Watermark switch is on and opens Pro if turned off.
- Transparent Background can be selected, then changes the final CTA to `Upgrade to Pro` rather than immediately interrupting the configuration.
- Orientation: Landscape, Square, Portrait.
- Free landscape sizes observed: 1280×720, 1920×1080, 1920×1440.
- Pro sizes add 1440p, 4K, 3:2, ultrawide, App Store iPhone/iPad, Mac, and Custom.

### Video

- Orientation: Landscape, Square, Portrait.
- Free default: 1280×720, 30fps.
- Quality: Low, Med, High, Ultra.
- Frame rate: 30/60; 60 opens Pro.
- Motion blur: Off, Low, Med, High.
- The panel says all scenes export back-to-back and warns that switching/minimizing pauses the export and it resumes on return.
- Pro adds 1080p, 1440p, 4K, multiple aspect ratios, App Store horizontal/vertical, and Custom.

## Preferences and information architecture

`User preferences [Editor]` changes settings immediately, with no Save button:

- Snap to center (on)
- Quick capture keyboard shortcut (on)
- Sound effects (on)
- Simple timeline (off)
- Paste behavior: ask each time (default), replace media, or add shot

The Info modal shows version 2.41.0, maker `@joshmillgate`, a V3 waitlist, Discord/X community links, Restore purchase, Privacy, and Terms.

The public changelog is unusually prominent and detailed. It doubles as product education while Docs is unavailable, but should not be the sole source of truth because several older entries no longer match current entitlement behavior.

## Technical construction inferred from browser evidence

- Next.js App Router / React Server Components deployed on Vercel (`x-nextjs-prerender`, `x-matched-path`, RSC response variance).
- Tailwind responsive utilities, including the exact `md` 768px cutover and wider top-bar disclosure at `lg`/`xl`-like breakpoints.
- Three.js/WebGL scene rendering with GLB models, HDRI lighting, and Basis texture transcoding via WebAssembly.
- Sentry JavaScript/Next.js 10.47.0.
- Imported media is represented by browser blob URLs.
- Guest editor/project state is heavily local-first through localStorage (camera, timeline keyframes, export options, viewport ratio, settings, and tour flags).
- Google auth, Vercel, and Stripe/Link are referenced in trust/legal materials.

## Delight and friction

### Delight

- Near-zero time to value: no account before touching a real editor.
- Sample motion project makes an empty product legible.
- Paste/drop is treated as a primary workflow, not a secondary import path.
- Tours are contextual, replayable, and layered from basic to advanced.
- Desktop and mobile are designed around their input modes instead of merely shrinking the same panels.
- Paid capability gates happen at the moment of intent and preserve return context.
- Template motion previews communicate output better than static thumbnails.
- Simple and Advanced timeline modes support two mental models without splitting the product.
- Undo, Reset, Shuffle, and Edit focus areas make exploration feel safe.

### Friction

- No marketing overview means the first desktop frame is dense and asks users to understand a professional editor immediately.
- The guest menu tour does not exactly match the guest menu.
- Free-looking templates still account-gate, without explaining the distinction between account-free and Pro.
- Docs is disabled; support knowledge is fragmented across tours and changelog.
- Contact uses the account-shell sidebar while signed out, so Projects/Templates/Account bounce to authentication.
- Native form validation offers little guidance.
- Mobile removes templates, export, and animation rather than adapting them; the one-time desktop handoff dialog is therefore critical.
- Bare 404 pages for obvious routes offer no recovery navigation.
- Some pricing and export copy appears stale or out of sync with state/changelog.
- The embedded YouTube timeline tutorial produced the only observed console error.

## Patterns worth adapting for YamVideo

1. Keep a usable guest canvas and persist early work locally. Ask for identity only when the user needs cloud/project value.
2. Use a stable three-layer desktop structure: canvas, inspector, timeline. On mobile, replace the inspector with a bottom control dock and be explicit about desktop-only capabilities.
3. Let users browse templates before authentication; show animation on hover and preserve the chosen template through sign-in.
4. Maintain one centralized entitlement matrix so badges, tours, changelog, gates, and pricing cannot drift.
5. Use a single capability-aware paywall whose heading/CTA names the exact blocked action.
6. Prefer interactive tutorials that leave real, editable state behind.
7. Pair advanced controls with a simpler mode instead of making one experience serve beginners and experts simultaneously.
8. Make reversibility visible: Undo, Reset, Shuffle, and editable generated results.
9. If mobile intentionally has reduced capability, provide durable handoff—not only a one-time dismissal—and make the unavailable features visibly desktop-only.
10. Keep top-bar actions stable through responsive widths by moving hidden actions into a discoverable overflow and signalling where they went.

## Screenshot index

All files are in this directory:

- `home-desktop-full.png`
- `sign-in-modal.png`
- `preferences.png`
- `info.png`
- `help.png`
- `keyboard-shortcuts.png`
- `automotion-intro.png`
- `automotion-tour-step1.png`
- `automotion-composed.png`
- `templates.png`
- `template-hover.png`
- `pro-template-boundary.png`
- `pricing-upgrade.png`
- `export-menu.png`
- `privacy.png`
- `changelog.png`
- `contact.png`
- `home-mobile-390.png`
- `home-mobile-390-posttour.png`
- `mobile-welcome-send.png`
- `mobile-menu.png`
- `mobile-source.png`
- `mobile-ratios.png`
- `mobile-upgrade.png`
- `home-tablet-900.png`
- `home-responsive-700.png`
