# Feature intro motion

First-use modals (`src/ui/feature-intro.ts`) can show artwork above the title
through `FeatureIntro.renderGraphic`. The Seed Audio guides, Dubbing and Separate
tracks, use a short looping animation that shows the real path through the UI.
This document records the rules behind that animation so new guides look and
move the same way. The Seed Audio guides as of 2026-12-03 are the reference.

| Part | Where |
| --- | --- |
| Scene (SVG geometry, labels, pause button) | `src/ui/seed-audio-motion.ts` |
| Look, modal layout, generated keyframes | `src/styles.css`, from the comment `The guide header accepts feature-specific artwork` to the end of the file |
| Timelines in seconds | `scripts/generate-seed-audio-motion.mjs` (`npm run generate:seed-audio-motion`) |
| Wiring (title, description, icon, action) | `src/ui/seed-audio-actions.ts` |
| Design source | Bragi Canvas Figma file: Components page, `Bragi / Feature Intro` (variants Dubbing and Separate), `Bragi / Demo mosaic`, `Bragi / Demo pause`; Foundations page, frame `Motion — Feature intro guides` (storyboards and rules) |

## Story

- One feature, one loop: hover the source node, its toolbar appears, click the
  tool, fill any dialog, the results arrive as connected nodes, hold, reset.
- Use the plugin's real words. Toolbar labels, dialog titles, option names and
  result labels must match the shipped UI (`Dubbing`, `Dub video`, `Target
  language`, `French`, `Separate tracks`, `Voice`, `Sound effects`, `BGM`).
- Results arrive in reading order, top to bottom. Siblings stagger by 0.14 s
  through `--bragi-demo-delay` on `.bragi-demo-out-2` and `.bragi-demo-out-3`.
- Hold the finished result for about 2.5 s, measured from when the first result
  settles to the fade.
- The scene is a picture. It never dispatches canvas actions; only the modal's
  primary button does real work.

## Stage and camera

- The scene is an SVG with a `360 × 200` viewBox, drawn full bleed at the top of
  the modal.
- Author all geometry in the final framing. That frame is also the static frame
  for reduced motion, so it must read on its own.
- `.bragi-demo-camera` starts shifted so the source node is centred (Seed Audio:
  `translate(110px, 19px)`) and stays still while the cursor works.
- Pan only when results arrive: 0.9 s on the `cam` easing. On reset, results fade
  out first (0.3 s, `soft`), then the camera pans back (0.75 s, `cam`) and the
  loop restarts.

## Cursor and clicks

- The cursor is the canvas pointer (`CANVAS_POINTER_PATH`) at half scale with a
  white outline. It fades in at the lower right (300, 170) from 0.1 s to 0.35 s,
  drifts down and fades after the last click, and jumps back while invisible.
- X and Y run in separate keyframes (`.bragi-demo-cursor-x`, `-y`) with different
  easings (`mx`, `my`), so every move is a gentle curve. Moves take 0.4–0.8 s.
- Arrive 0.2–0.25 s before each click. Aim at the trailing part of a control so
  the pointer never covers its label.
- A click is the same everywhere: the pointer scales to .82 and the target to .95
  for 0.1 s and springs back over 0.22 s; a ripple grows from .3 to 1.7 and fades
  over 0.55 s. Hover tints appear 0.25 s before the click.

## Arrivals and exits

- Interaction chrome (toolbar, selection, dialog, menu, scrim, cursor) leaves on
  the `exit` or `soft` easing in 0.2–0.33 s before any result appears.
- The toolbar rises 6 units and fades in (0.4 s, `out`). Dialogs scale in from .94
  and 8 units low (0.4 s, `out`) over a 20% scrim. Menus open from their field
  (scaleY .94, 0.23 s, `out`). A selected value slides out up and the new one
  slides in from below.
- Each result: its edge draws out of the source (0.5 s, `out`, `pathLength=1`
  dash offset); 0.15 s later the node slides in 10 units from the left while
  scaling .96 → 1 (0.5 s, `out`); 0.12 s after the node a waveform pops scaleY
  .2 → 1 (`back`); 0.18 s after the node the label slides 4 units and fades in.
- Video progress bars move linearly while results are held.

## Timelines

Dubbing, 9.6 s:

| Time (s) | Event |
| --- | --- |
| 0.15–0.55 | Toolbar and selection appear |
| 1.4 | Click Dubbing |
| 1.55–1.95 | Dub video dialog opens |
| 2.5 | Click the language field; the menu opens at 2.55 |
| 3.35 | Click French |
| 4.4 | Click Dub video; the dialog and chrome leave by 4.98 |
| 4.95–5.85 | Camera pans to the final framing |
| 5.45–6.42 | French video, then its French audio track, arrive |
| 8.6–8.9 | Results fade |
| 8.85–9.6 | Camera pans back |

Separate tracks, 6.8 s:

| Time (s) | Event |
| --- | --- |
| 0.15–0.55 | Toolbar and selection appear |
| 1.4 | Click Separate tracks; the chrome leaves by 1.92 |
| 1.7–2.6 | Camera pans to the final framing |
| 2.2–3.3 | Voice, Sound effects and BGM arrive 0.14 s apart |
| 5.6–6.16 | Tracks fade in the same order |
| 5.85–6.6 | Camera pans back |

## Easing

| Name | Curve | Use |
| --- | --- | --- |
| `out` | `cubic-bezier(.16, 1, .3, 1)` | Entrances |
| `soft` | `cubic-bezier(.33, 1, .68, 1)` | Fades, hover tints |
| `exit` | `cubic-bezier(.4, 0, .7, .2)` | Departures |
| `cam` | `cubic-bezier(.65, 0, .35, 1)` | Camera pans |
| `mx` / `my` | `cubic-bezier(.45, 0, .25, 1)` / `cubic-bezier(.6, 0, .3, 1)` | Cursor X / Y |
| `press` | `cubic-bezier(.3, 0, .2, 1)` | Clicks |
| `back` | `cubic-bezier(.34, 1.45, .64, 1)` | Waveform pop only |
| `linear` | `linear` | Playback progress only |

## Look

- Flat, like canvas nodes: no shadow on the modal or on anything in the scene.
  Surfaces are `#fff`; menus add a 1 px `#e2ddf5` stroke. The source selection is
  a 2 px white outline.
- Backdrop: a violet field with fine grain. Four radial blobs (deep, mid, haze,
  white) over a 160° base gradient, plus a 160 px fractal-noise tile blended with
  `soft-light`. Each guide sets its own colors through `--bragi-demo-deep`,
  `--bragi-demo-mid`, `--bragi-demo-haze` and `--bragi-demo-base`:
  - Dubbing: `#8a70ee`, `#b9a3f7`, `#f5d2ee`; background `#dcd0fb`.
  - Separate tracks: `#7f7aef`, `#ada9f8`, `#d9e2ff`; background `#d3d1fb`.
- Footage is never a real image. Video nodes show a 12 × 7 pixel mosaic sampled
  from an orange → cream → lilac field, complementary to the violet backdrop,
  with a white play icon and progress bar and no dark scrim.
- Ink `#221c45`, accent `#6a59e4`, primary button `#5b4bd8`. Audio tracks use
  Voice `#6a59e4`, Sound effects `#e0664a`, BGM `#1f9a86`.

## Modal layout and type

- Modal: `min(480px, 100% - 32px)` wide, radius 16, no border, no shadow.
- Body padding `clamp(20px, 6vw, 28px)`. Title 21 px / 1.25, weight 500,
  −0.01em, balanced wrapping. Description 14 px / 1.5, weight 400, muted, at most
  two lines. Actions: 24 px above, 8 px gap, 36 px pill buttons, `Not now` first.
- Scene labels are 12 px / 400 and grow to 13 px at ≤ 480 px; dialog titles are
  13 px / 500. Labels sit 8 units right of their node.

## Behavior and accessibility

- The SVG has `role="img"` and an `aria-label` that narrates the whole flow.
- The pause button (bottom right, 8 px inset) toggles `animation-play-state`
  and swaps its label between Pause animation and Play animation.
- `prefers-reduced-motion: reduce`: no keyframes and no pause button; the final
  frame shows on its own.

## Building a new guide

1. Storyboard it first in Figma, next to the existing storyboards, with five to
   seven key frames and one caption per frame.
2. Add the scene to `src/ui/seed-audio-motion.ts` (or a sibling module): build
   the final framing with the existing helpers (`videoNode`, `audioTrack`,
   `edge`, `toolbar`, `pointer`) and add a `bragi-demo-<name>` class.
3. Add its timeline to `scripts/generate-seed-audio-motion.mjs` in seconds, reusing
   `clicks`, `ripples` and `cursorAxis`, then run
   `npm run generate:seed-audio-motion` and `npm run build`. Never hand-edit
   the generated keyframes.
4. Pass `renderGraphic` in the guide's `FeatureIntro`.

## Review

- Freeze key moments in DevTools:
  `svg.getAnimations({ subtree: true }).forEach(a => { a.pause(); a.currentTime = ms })`.
- Check at desktop width and at 320 px: nothing clips, collides or wraps badly.
- Check with reduced motion: the final frame reads on its own.
- Open each guide from a real video node in the test vault and close it with
  `Not now`; the primary button starts a real generation.
- Run `npm run verify`.
