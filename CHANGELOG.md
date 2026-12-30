# Changelog

The canonical Bragi Canvas plugin release history. Historical entries describe behavior at the time of each release. Unreleased entries have not shipped.

## Unreleased

- Proposed Nano Banana 2 Lite (`nano-banana-2-lite`, `gemini-3.1-flash-lite-image`): direct Gemini image generation at 1K with ten ratios, disabled by default. It is not in the catalog and has not shipped.

## 1.83.0 — 2026-12-30

- Show estimated generation-request cost in result Information when provider pricing or a documented charge is available. The question mark explains that final billing belongs to the provider. Unknown costs stay hidden; multiple outputs share their request estimate.

## 1.82.1 — 2026-12-30

- Automatically downscale MachGen MAGI-2.5 reference images above 16 million pixels before upload, preserving aspect ratio and the original vault image. Other providers and MAGI-2 are unchanged.

## 1.82.0 — 2026-12-30

- Add MachGen as an opt-in provider for MAGI-2 and MAGI-2.5, including Smart duration at 1080p, frame and multimodal reference modes, and resumable video tasks.

## 1.81.0 — 2026-12-29

- Add Midjourney V9 as an APIMart-only version with Fast, Standard/HD, and optional Thinking. Keep existing Midjourney versions, provider selection and resumable candidate retrieval.

## 1.80.0 — 2026-12-25

- Add Seedance 2.6 Flash through BytePlus as a separate opt-in video model at 480p, 720p, or 1080p. Standard Seedance 2.6 keeps its existing 720p, 1080p, and 4K options. Flash supports the same task modes with its own reference limits and can resume checking accepted tasks. Neither 2.6 model supports Draft.

## 1.79.0 — 2026-12-24

- Add opt-in Nano Banana 2 and 3 pairings through SVRouter. Keep existing provider selections, and keep Transparent background available only through direct Gemini on Nano Banana 3. Accepted SVRouter Nano Banana 2 and 3 tasks can resume checking without another submission.

## 1.78.0 — 2026-12-24

- Add Happywan Standard through SVRouter, with text, first frame, first and last frames, and mixed references at 480p/720p/1080p. Accepted tasks can resume checking; direct Model Studio keeps its Standard/Prime and 4K options, and existing Pika connections do not change.

## 1.77.0 — 2026-12-24

- Add BeatAPI as an opt-in provider for Seedance 2.6 and Seedream 5.5. Recover uncertain submissions with their original idempotency key; after acceptance, resume checking the same provider task without submitting another generation.

## 1.76.3 — 2026-12-23

- Use Seedream 5.0 Pro and Seedream 5.0 Flash through SVRouter, with the same sizes and reference images as BytePlus. Pro keeps its Standard / Fast speed choice. Connecting SVRouter does not enable either model or change your current provider.

## 1.76.2 — 2026-12-22

- Resume any APIMart image task that returns a task ID. After ten minutes of checking, Bragi pauses and keeps the original task available across restarts. Choose **Resume checking** to continue without paying for another generation.
- Right-click a Muse Image node that timed out after 300 seconds in an older version to resume it if the task ID is still present. Direct image responses still save immediately.

## 1.76.1 — 2026-12-22

- APIMart Midjourney checks now pause after ten minutes. Use **Resume checking** to retrieve the original images without submitting another request, even after reopening the canvas.
- Right-click an older Midjourney node that timed out after 600 seconds and choose **Resume checking** while APIMart still has the results.

## 1.76.0 — 2026-12-22

- Choose Standard or Prime before choosing a resolution for HappyWan on Alibaba Cloud Model Studio. Both offer 480p, 720p and 1080p; Prime also offers 4K SDR and 4K HDR. Saved selections without a version keep their previous routing.

## 1.75.0 — 2026-12-21

- Inspect generated video, audio and text just like images. Hover over the info button for the model, provider and total time. Pin it to see request and receipt times and the Bragi Canvas version used.
- Keep the original generation details when duplicating results or resuming queued jobs. Older results show only the details saved with them.

## 1.74.0 — 2026-12-21

- Remove an image, video or audio connection from a prompt with the top-right ×. The source node and file stay in place. Undo restores the connection and its position.
- Drag from the six dots at the top left to reorder references. The remove button hides while you drag.

## 1.73.0 — 2026-12-21

- Add Kling 4.5 Preview as an opt-in APIMart model for text-to-video, first-frame and first/last-frame video. Choose 480p or 1080p and 3–45 seconds; output always includes audio.

## 1.72.0 — 2026-12-21

- Add SVRouter as an opt-in provider for Seedance 2.6 (`sv-seedance-2.6`), with the same modes, 720p/1080p/4K output, durations and references as BytePlus.

## 1.71.0 — 2026-12-21

- Open **Canvas notes** from the participant list to share Markdown rules, decisions and next steps with agents. Notes stay in local plugin data and are excluded from canvas exports.
- Keep your draft when another editor saves first. Review the latest text and bring an agent's additions into your draft before saving.
- MCP clients can read, replace or append notes with `get_canvas_notes`, `set_canvas_notes` and `append_canvas_notes`. When notes contain guidance, canvas edits and generation require the current `notesVersion`. Notes never enter prompts automatically.

## 1.70.2 — 2026-12-20

- Keep the canvas visible when an agent moves or resizes a node or frame. Changing just the height, for example, preserves the current position and width.

## 1.70.1 — 2026-12-20

- Use standard input method events when writing comments and captions. Open the current Canvas help page when the native help control is unavailable. These changes address two Obsidian Community review errors.

## 1.70.0 — 2026-12-20

- Press **C** to leave comments on nodes, frames or open canvas space. The compact comment cursor places the pin at the tip of the bubble. Reply in place, choose from an agent's suggestions and add captions to media.
- Invite an agent from Canvas, see recent activity and follow an agent's work. Agent selections stay private. Use `get_selection` with `visibleOnly: true` to read the visible selection.
- Six new MCP tools let trusted clients read and write reviews and captions on an explicitly targeted canvas. Reviews live in plugin data and stay out of canvas files, exported packages and source media. A connected client can read reviews and may send them to its own service.
- Use frame controls, snap media to nearby edges and sizes, and play audio or video on the canvas. Seek on the waveform and resize media proportionally from any corner.
- Resize square text cards freely while the text wraps at its original size. Text and audio keep a neutral background with matching outlines and corner handles.
- New audio results start at 400 × 144. Existing cards keep their size. The audio menu stays clear on hover, including on 100 px cards.

## 1.69.0 — 2026-12-19

- Add Seedance 2.6 on BytePlus as an opt-in model, with up to 4K output and support for text, frames, multimedia references, editing, and extension. It does not use Seedance 2.5 Draft Mode.

## 1.68.1 — 2026-12-19

- Keep generated results with their prompt inside a Canvas frame. Make room where possible without moving nearby cards.

## 1.68.0 — 2026-12-19

- See connected images, videos and audio together on a prompt node. Drag files into order, preview video frames and check clip durations. Connected text and notes keep their own order below the media.
- Use optional `@img1`, `@vid1` and `@aud1` labels to refer to files by type. Bragi expands them for generation without changing the written prompt. Check numbered references after reordering files of the same type.
- Inspect the mixed row in `get_upstream.mediaRefs`. Ordered video paths now follow the row alongside images and audio.

## 1.67.1 — 2026-12-18

- Add Auto and Transparent background choices for Nano Banana 3 on Google Gemini. Transparent requests a PNG with an alpha channel.

## 1.67.0 — 2026-12-18

- Hover over a generated image to check its model, provider and total time. Pin the details to see local request and receipt times and the Bragi Canvas version used. Older results show only what was recorded.

## 1.66.1 — 2026-12-18

- Show dimensions on hover or focus using media already loaded by Canvas. Reduce repeated style updates on pictures and videos while zooming.

## 1.66.0 — 2026-12-18

- Add PixVerse V7 as an opt-in APIMart model for text, first frame, and mixed image, video, and audio Fusion references. Choose 3–60 seconds, 480p through 2K, and optional output sound.

## 1.65.0 — 2026-12-18

- Add **Muse Video 2.0 Ext** on APIMart for text, image references, first frames and first-to-last transitions. Choose 4–30 seconds at 720p, with or without audio. Existing Muse Video stays separate.

## 1.64.0 — 2026-12-18

- Choose 4K SDR or 4K HDR for Happywan on Alibaba Cloud Model Studio. Both options use HappyWan Prime and save 10-bit HEVC MP4 video; existing resolution options and Pika behavior are unchanged.

## 1.63.1 — 2026-12-17

- Keep your current tab active when an MCP client opens a saved canvas, even when Obsidian normally focuses new tabs. An empty tab stays available for your own work.

## 1.63.0 — 2026-12-17

- Add Multi Canvas MCP. Agents can work on one canvas together or target different canvases while you keep editing. Use `list_open_canvases`, `bind_canvas` or a per-call `canvasPath`.
- Open vault canvases in the background with `open_canvas` without a confirmation dialog. Trusted MCP clients can now open and edit canvases without a click. Review connected clients and set an access token if you enable the local server.
- Keep targeted selections private, reject changes to nodes being edited and support `expectedText` to catch conflicting edits. Closed targets return an error.

## 1.62.0 — 2026-12-16

- Add Sand AI as an opt-in MAGI-2 provider for text-to-video and general image-reference video. Existing Pika and Higgsfield connections do not change.

## 1.61.0 — 2026-12-11

- Add native 4K output and 4K draft finalization for Seedance 2.5 on BytePlus, alongside the existing 1080p option.

## 1.60.0 — 2026-12-10

- Add TokenHub Singapore as an opt-in provider for five Wand Vega video models, with canvas references and resumable task checking.

## 1.59.1 — 2026-12-10

- Place **Models** before **Credentials** and show all added models for the selected type in one list.
- Show one provider and a count of other options in **Add a model**. Selecting a new model opens the full provider picker.
- Link **Get key** for APIMart to its registration page.

## 1.59.0 — 2026-12-10

- Add models from a searchable catalog, then choose a provider. Compatible providers with saved credentials connect when you add the model.
- Manage credentials in **API keys**, and choose each model's default provider or edit supported custom model IDs in **Models**.
- Choose a provider for a canvas node from the generate bar's Obsidian menus, or pass a provider to a single MCP generation request. Requests use the selected provider without automatic fallback.
- Review unused Bragi outputs across the vault, and import or export provider credentials from **General**. Credential exports contain plaintext.
- Keep the provider dialog open when toggling key visibility.

## 1.58.0 — 2026-12-09

- Add opt-in Nano Banana 3 through the paid Gemini Developer API. Generate one image at 1K, 2K, or 4K from a prompt and optional connected image references.

## 1.57.0 — 2026-12-08

- Add APIMart as an opt-in provider for Seedance 2.5, Seedance 2.0, and Seedance 2.0 Fast, without changing active connections.
- Add standalone Seedance 2.0 Mini and Seedance 2.5 Flash models on APIMart for text, frame, and media-reference video generation.

## 1.56.0 — 2026-12-08

- Add Alibaba Cloud Model Studio (DashScope) as an opt-in Happywan provider for text, first frame, first and last frames, and mixed image, video, and audio references. Keep the existing Pika connection and reference-only mode unchanged.

## 1.55.0 — 2026-12-07

- Add opt-in Happywan reference-to-video on Pika, with ordered image, video, and audio references.
- Add Pika as an opt-in provider for MAGI-2, preserving existing Higgsfield settings and canvas modes.

## 1.54.0 — 2026-12-05

- Add opt-in Muse Image on APIMart. Generate one WebP from a prompt and up to nine ordered image references, with Auto or seven aspect ratios.

## 1.53.0 — 2026-12-05

- Add opt-in Muse Video on APIMart. Generate 720p video with audio from a prompt and up to nine ordered image references.
- Add opt-in Kling 4.0 long image on APIMart. Use a prompt and one to three ordered product photos to generate a tall ecommerce detail image, with length and resolution controls.

## 1.52.0 — 2026-12-04

- Add SVRouter as an opt-in provider for Seedream 5.5 (`sv-seedream-5.5`) and Seed Audio 1.5 (`sv-seed-audio-1.5`). Seedream 5.5 keeps UHD sizes, transparent backgrounds, and PNG or JPEG output. Seed Audio runs as a gateway task for audio creation, dubbing, and stem separation, and the video toolbar's Dubbing and Separate actions follow the model's active provider. Neither model is enabled automatically.

## 1.51.0 — 2026-12-04

- Add opt-in GPT Image 2.6 on APIMart. Pick Flare or Sunburst for still image generation and reference editing.
- Rename the video toolbar's **Edit video** button to **Trim video**, so it no longer shares a name with the Edit Video generation mode. The trimmer and frame capture work as before.
- Remove the **Denoise** image action. Both its local NLM 35 method, which needed a separate local service, and its FLUX.2 Klein 9B refine with upstream color matching are gone, along with the **Denoise** settings section. Saved settings drop the old service URL on the next load. FLUX.2 Klein 9B image generation is unchanged.

## 1.50.1 — 2026-12-03

- Label the optional field in the Dubbing dialog **Subtitle file (optional)** in sentence case, so the release passes the Obsidian Community scan without disabling its sentence-case rule. Dubbing behavior is unchanged from 1.50.0.

## 1.50.0 — 2026-12-03

- Add Seed Audio video workflows on BytePlus. Prompted video voice-over and automatic dubbing save the finished video beside its soundtrack. Dubbing can follow a timed SRT translation, and custom stem separation accepts a video directly.
- Add **Dubbing** and **Separate the soundtrack** to the video toolbar when Seed Audio 1.5 is enabled with a BytePlus key. Separation saves voice, music and effects as three tracks.
- Show a one-time guide with a short animation of the steps for each new video action. A purple dot marks an action until you open its guide.
- Seed Audio 1.5 generation is now verified with live BytePlus requests for prompted audio, dubbing and stem separation.

## 1.49.0 — 2026-12-01

- Group Midjourney in one catalog entry. Pick V8.2 or Niji 7 on Legnext, or either version and Niji 8 on APIMart. APIMart saves all returned candidates and supports connected style references.
- Add opt-in Seedream 5.5 on BytePlus for image generation and reference editing, with native PNG transparency and output sizes up to UHD.
- Add opt-in Seed Audio 1.5 on BytePlus for prompt-driven audio, video dubbing, and stem separation. This integration requires model access in Singapore ModelArk. Live generation remains unverified.
- Keep Apply visible when managing a provider's models. Refresh model rows and provider dropdowns after saving while keeping the settings scroll position.

## 1.48.0 — 2026-11-26

- Add first-frame, first-and-last-frame, and multimodal reference generation to the existing Higgsfield MAGI-2 video model.

## 1.47.0 — 2026-11-25

- Add opt-in MAGI-2 text-to-video through Higgsfield, with 1080p output, optional generated audio, six ratios, a 4–30 second duration, and 45 minutes of automatic status checking.

## 1.46.0 — 2026-10-30

- Add Draft to Seedance 2.5 resolution choices on SVRouter. Generate 1080p finalizes an SVRouter draft through SVRouter; drafts stay tied to the provider that created them.

## 1.45.0 — 2026-10-27

- Add Kling 4.0 on APIMart, including an independent Keyframes mode with optional ending-frame notation, multimodal references, editing, and extension.
- Add Standard and Prime version choices to Wan 3.0 on DashScope; existing selections continue to use Standard.
- Add opt-in Vidu Q4 Preview on APIMart with first-frame and reference-image modes, optional MP3 reference audio, and prompt-free single-frame animation.

## 1.44.0 — 2026-10-26

- Add Draft to Seedance 2.5 resolution choices on BytePlus. Save 480p draft identity with the video node and use Generate 1080p to create a separate final video. Expired or inaccessible drafts use the normal generation error node.

## 1.43.1 — 2026-10-21

- Repackage the verified 1.43.0 plugin for a new Obsidian Community release scan after the previous automated review could not complete.
- Retain the existing runtime behavior, models, providers, dependencies, and validation limitations documented for 1.43.0.

## 1.43.0 — 2026-10-16

- Add the SVRouter provider pairing to the existing GPT Image 2.5 model, preserving the Flare/Sunburst variant control and explicit model/provider selection.
- Add Fast H3 Omni through a configured SVRouter Reactor worker, with exact fractional clip durations, image/audio references, frame controls, and authenticated MP4 download. Completed live MP4 validation remains unverified after an upstream GPU execution failure.
- Keep MCP audio reference numbering aligned with the visible reference order and video/text generation, including duplicate connections and stale saved ordering.

## 1.42.0 — 2026-10-14

- Add BreezeBlue Voice Design with Breeze TTS 2 Multilingual. Choose one, two or three candidates per request.
- Keep the voice description in an upstream text node and the spoken preview script in the current node. Each candidate becomes a separate audio file for use as a video voice reference.
- Generate reference audio directly from previews, without saving a formal voice or requesting another speech recording.

## 1.41.0 — 2026-09-30

- Add Seedream 5.0 Pro (`seedream-5.0-pro`) and Seedream 5.0 Flash (`seedream-5.0-flash`) image generation on Volcengine and BytePlus. Both take text plus up to 10 reference images at 1K, 1.5K or 2K. Pro also has a Fast speed mode.
- Let every Volcengine and BytePlus model use a custom model ID or inference endpoint (`ep-...`). The ID was previously locked for all Volcengine models; BytePlus already allowed it. Seedance and Seedream keep the selected model's capabilities with a custom ID.
- Save Seedream images with the extension of the returned bytes (`.jpg` for the default JPEG output) instead of always using `.png`, and show upstream Volcengine / BytePlus error codes and messages instead of a generic request failure.
- Keep a generation that fails while other generations on the same canvas are starting marked as **Generation Failed** with the provider's error. Previously, another placeholder's save could reload the canvas from disk, the failed placeholder then reverted to generating, and it was later marked **Generation Interrupted** without the error.

## 1.40.3 — 2026-09-28

- Bind background request deadlines and cleanup to the plugin main window without disabling the Obsidian timer rule. Preserve timeout and retry behavior when focus moves to or a user closes a popout window.

## 1.40.2 — 2026-09-28

- Preserve the selected Seedance model's capabilities when BytePlus uses a custom API model ID or inference endpoint. Keep existing Wan and HappyHorse routing unchanged.
- Keep DashScope voice-design previews within CosyVoice and Qwen text limits without shortening the final speech text.
- Show generation stages and retry countdowns, stop animation during retries or pauses, and show a pause icon when checking needs attention. Open checking or error details from either the top toolbar or the button beside the model name.
- Pause automatic checks after five failed retries or a 15-minute checking window. Resume checking the accepted task without submitting another generation.
- Bound SVRouter reference preparation, submission, status and download requests while retaining upstream error details. Reference registration failures are identified before video submission.
- Include download state, retry count, deadline and pause diagnostics in MCP task inspection.

## 1.40.1 — 2026-09-24

- Keep pending audio and video tasks across settings changes and restarts, including tasks belonging to closed canvases. Temporary network and rate-limit failures retry the original task; interrupted downloads and canvas saves can be resumed.
- Add **Resume checking** to generation placeholders and the command palette. Task status now distinguishes waiting, retrying, and issues requiring attention.
- Preserve shared source files when tidying assets. Only the selected canvas is updated, with a backup and clear partial-failure reporting.
- Restrict local MCP requests by Host, Origin, JSON content type, body size, and read timeout while keeping local clients compatible with optional access tokens.
- Add type checking, behavioral regression tests, and consistent pull-request/release checks. Production builds no longer copy files into a development vault.

## 1.40.0 — 2026-09-24

- Added Pika MiniMax H3 generation across text-to-video, first-frame, first-last-frame, image-reference, and video-reference modes, including audio-only references. Local media references use Bragi Relay, and provider errors retain their upstream details.
- Added Sonilo Music with text-to-music and video-to-music modes. Music generation supports MP3, M4A, and WAV output; video inputs follow Canvas edges through Bragi Relay. Sonilo tasks are asynchronous and save playable audio nodes to the canvas.
- Added provider-specific regression checks for Pika and Sonilo. Both integrations were verified with generated media on Obsidian canvases.
- Bumped the plugin version to `1.40.0`.

## 1.39.1 — 2026-09-20

- Fixed failed SVRouter Seedance 2.5 tasks to show the provider error code together with the full error message, including request IDs supplied by the provider.
- Preserved SVRouter JSON error strings and plain-text gateway failures instead of replacing them with JSON parsing errors, including asset registration and status responses.
- Added regression coverage for Seedance task failures, other video task failures, and gateway error responses.
- Bumped the plugin version to `1.39.1`.

## 1.39.0 — 2026-09-10

- Added GPT Image 2.5 on APIMart as one aggregated `gpt-image-2.5` model whose `variant` param picks the `flare` (faster, default) or `sunburst` (editing precision) upstream build, with the extended `xhigh` / `max` quality tiers and up to 16 reference images.
- Extended the APIMart `quality` gate from the official GPT Image 2 channel to every `gpt-image-2.5*` route.
- Widened the `aggregated` provider flag to cover param-keyed upstream routing, not just mode-keyed.
- Added HappyHorse 1.1 on DashScope as the aggregated `happyhorse-1.1` model, routing text-to-video, first-frame, image-ref, and video-edit to `happyhorse-1.1-t2v` / `-i2v` / `-r2v` / `happyhorse-1.0-video-edit`.
- Removed HappyHorse 1.0 entirely: the `happyhorse-1.0-t2v` / `happyhorse-1.0-i2v` catalog entries, the TokenRouter HappyHorse payload branch, and stale settings keys (settings schema 13).
- Made DashScope video downloads model-neutral (`dashscope_video_*`) instead of labelling Wan 3.0 and HappyHorse output as Wan 2.7.
- Restored the API-model-id pencil editor, which had been unreachable since the provider-integration refactor introduced `editableApiModelId` without opting any catalog entry in. All four BytePlus entries (Seedance 2.5 / 2.0 / 2.0 Fast, Seedream 5.0 Lite) now set it, so a custom `ep-...` inference endpoint can be entered again.
- Added `pruneApiModelIdOverrides()`, run on every load: stored API-model-id overrides are dropped when the model leaves the catalog, the provider drops the model, or the pairing is not editable. `resolveApiModelId` applies overrides unconditionally, so an unreachable one silently rewrote every request with no pencil and no "Modified" badge in the UI.
- Moved the id-editability rule into one exported `isApiModelIdEditable()`; the settings pencil, the override pruning, and `audit:catalog` had (or would have had) three separate copies.
- Bumped the plugin version to `1.39.0`.

## 1.38.0 — 2026-09-04

- Added asynchronous SVRouter image task submission and three-second polling for APIMart-backed routes, with a ten-minute maximum wait.
- Preserved the legacy synchronous image endpoint as a compatibility fallback when the gateway does not expose asynchronous tasks.
- Added SVRouter image task endpoint, polling, fallback, and reference-image regression coverage.
- Bumped the plugin version to `1.38.0`.

## 1.37.0 — 2026-08-26

- Upgraded the stable `midjourney-v8` model to Midjourney V8.2 through Legnext, replacing the unsupported quality control with Standard/2K resolution and adding V8.2-compatible stylize, chaos, raw style, stop, and weird controls.
- Added token-aware Midjourney prompt flag handling and V8.2 catalog/request regression coverage while preserving explicit prompt flags and the existing individual-image result selection.
- Bumped the plugin version to `1.37.0`.

## 1.36.2 — 2026-08-24

- Fixed MCP reference-image generation races by waiting for newly imported Canvas edges before reading upstream inputs, including GPT Image 2 edit flows.
- Added 1080p output for Seedance 2.5 in both the canvas generation bar and MCP model parameters.
- Bumped the plugin version to `1.36.2`.

## 1.36.1 — 2026-08-21

- Fixed portrait videos in native fullscreen playback so they are contained within the viewport instead of being cropped.
- Kept canvas video thumbnails on the existing cover-fit behavior while applying fullscreen-specific contain-fit styling.
- Bumped the plugin version to `1.36.1`.

## 1.36.0 — 2026-08-20

- Upgraded the native xAI Grok Imagine image route to `grok-imagine-image-2.0` while preserving the stable Bragi `grok-imagine` model ID.
- Added xAI Image 2.0 aspect ratio, 1K/2K resolution, and Low/Medium quality controls with provider-scoped fal.ai compatibility.
- Upgraded Grok Video generation to `grok-imagine-video-1.5` for text-to-video, first-frame, and image-reference modes while keeping legacy xAI edit and extension routing.
- Added xAI Grok provider, catalog, mode, payload, polling, and documentation regression coverage.
- Bumped the plugin version to `1.36.0`.

## 1.35.0 — 2026-08-14

- Added MiniMax-H3 video generation through APIMart with text-to-video, first-frame, first-last-frame, image-reference, and video-reference modes.
- Added MiniMax-H3 image/video/audio Relay handling, strict frame-versus-reference validation, 4–15 second duration, 2K/768P output, adaptive/fixed ratios, and optional watermarking.
- Added APIMart MiniMax-H3 request, relay, async polling, error, catalog, and documentation regression coverage.
- Bumped the plugin version to `1.35.0`.

## 1.34.2 — 2026-08-13

- Added SVRouter support for Seedance 2.5 through `sv-seedance-2.5`.
- Forwarded SVRouter Seedance 2.5 mode and output format through gateway metadata.
- Added a settings migration that backfills the Seedance 2.5 SVRouter provider connection without changing the active provider.
- Expanded Seedance 2.5 and SV NewAPI video parameter regression coverage.
- Bumped the plugin version to `1.34.2`.

## 1.34.1 — 2026-08-08

- Added a configurable BytePlus Seedance task endpoint in provider settings.
- Applied the configured BytePlus endpoint to Seedance 2.0, Seedance 2.0 Fast, and Seedance 2.5 task submission and polling.
- Kept the current BytePlus Singapore endpoint as the default and made connection tests use the configured endpoint.
- Added BytePlus Seedance endpoint regression coverage.
- Bumped the plugin version to `1.34.1`.

## 1.34.0 — 2026-08-07

- Added Seedance 2.5 video generation for Volcengine and BytePlus.
- Supported Seedance 2.5 text-to-video, first-frame, first-last-frame, multimodal reference, video extension, and video editing modes.
- Added Seedance 2.5 provider validation for duration, adaptive-only modes, resolution, output format, reference limits, and upstream model IDs.
- Added Seedance 2.5 provider regression coverage.
- Bumped the plugin version to `1.34.0`.

## 1.33.0 — 2026-08-07

- Added Wan 3.0 video generation through DashScope, with text-to-video, first-frame, first-last-frame, image-ref, and video-ref modes.
- Added image, video, audio, and PDF reference handling for Wan 3.0, including temporary HTTPS upload support for PDFs.
- Added Wan 3.0 params for 480P/720P/1080P output, adaptive or fixed ratios, auto or 2-30 second duration, generated audio, and seed clamping.
- Added DashScope Wan 3.0 request-shape and validation regression coverage.
- Bumped the plugin version to `1.33.0`.

## 1.32.0 — 2026-08-06

- Added Mureka Music under Audio → Music with prompt-to-song, upstream-lyrics-to-song, and instrumental generation.
- Generalized the persistent async task queue to track and resume both audio and video tasks while preserving older video-only snapshots.
- Unified native MiniMax and Mureka lyrics generation around ordered upstream text nodes, with the target node kept as the music/style prompt.
- Added offline request, polling, download, lyrics guard, batching-contract, and async audio queue regression coverage.
- Bumped the plugin version to `1.32.0`.

## 1.31.3 — 2026-08-05

- Updated the fixed SVRouter gateway base URL to `https://gateway.one-take-ai.com`.
- Bumped the plugin version to `1.31.3`.

## 1.31.2 — 2026-08-03

- Fixed Pika Kling routing to use the current `kling-3.0` API paths.
- Removed the unavailable Pika Kling 3.0 Omni route and hid the unsupported Pika quality selector.
- Updated Pika provider regression coverage and provider rules.
- Bumped the plugin version to `1.31.2`.

## 1.31.1 — 2026-07-31

- Removed the forbidden `obsidianmd/ui/sentence-case` disable comment from the Denoise choice modal.
- Changed Denoise option labels to sentence case for Obsidian community review.
- Bumped the plugin version to `1.31.1`.

## 1.31.0 — 2026-07-31

- Added Pika provider support for Kling 3.0 and Kling 3.0 Omni, including provider-scoped modes and static request verification.
- Added provider-scoped Seedance Asset ID binding to audio file nodes through the canvas context menu and MCP, with `asset://` reuse during video generation.
- Added Seedance 2.0 `4k` resolution support for the generation bar and MCP calls.
- Added local NLM 35 as the default Denoise choice, with a configurable local service URL and static verification.
- Bumped the plugin version to `1.31.0`.

## 1.30.1 — 2026-07-16

- Removed forbidden `obsidianmd/ui/sentence-case` disable comments from Voice Changer UI copy.
- Changed Voice Changer notices and tooltips to sentence case for Obsidian community review.
- Bumped the plugin version to `1.30.1`.

## 1.30.0 — 2026-07-16

- Added ElevenLabs Voice Changer for audio nodes using `eleven_multilingual_sts_v2`: the selected audio supplies content and emotion, one incoming audio supplies the target voice, and every click creates an independent parallel output node.
- Reused cached ElevenLabs custom voices across TTS and Voice Changer, with in-flight clone deduplication for parallel conversions.
- Fixed Kling 3.0 Omni video editing so native Kling and APIMart requests can combine one base video with reference images.
- Added payload regression coverage for Kling 3.0 Omni base-video edits with multiple image references.
- Bumped the plugin version to `1.30.0`.

## 1.29.2 — 2026-07-16

- Fixed Legnext image result selection so single-image outputs prefer the first individual image instead of the composite preview grid.
- Added static verification coverage for Legnext image result parsing.
- Bumped the plugin version to `1.29.2`.

## 1.29.1 — 2026-07-15

- Tuned fal.ai FLUX.2 Klein 9B base inference and request shaping.
- Expanded static verification coverage for fal FLUX Klein routing.
- Bumped the plugin version to `1.29.1`.

## 1.29.0 — 2026-07-15

- Added fal.ai as a provider for FLUX.2 Klein 9B image generation, alongside BFL and Runpod.
- Added static verification for fal FLUX Klein payload routing.
- Fixed the Denoise toolbar action so it is hidden when no available provider supports the action.
- Bumped the plugin version to `1.29.0`.

## 1.28.0 — 2026-07-14

- Renamed SV NewAPI to SVRouter in provider-facing UI while keeping the same `svnewapi` settings key for compatibility, and fixed SVRouter asset registration to use the centralized gateway URL.
- Added Kling 3.0 Omni through the native Kling and APIMart providers, including text-to-video, first/last-frame, multi-image reference, feature-video reference, and video-edit flows.
- Added 3–15 second duration, Standard/Pro/4K quality, optional generated audio, source-audio retention, and advanced multi-shot/subject payload support while keeping the generator bar mode-specific and compact.
- Exposed intelligent multi-shot generation as the default `Multi shots` control, with `Single shot` as the alternative, and clarified generated-audio choices as `Audio On` / `Audio Off`.
- Added payload contract verification for both provider request shapes and native Omni task polling.
- Added FLUX.2 Klein 9B image generation through BFL and Runpod, including reference-image generation, safety tolerance, provider-specific seed handling, denoise defaults, and optional color matching.
- Fixed BytePlus and SVRouter asset failures so terminal `Result.Error.Message` / `Code` details surface when `FailedReason` is absent.
- Added regression verification for BFL denoise, Kling Omni payloads, and BytePlus/SVRouter asset failure messages.
- Bumped the plugin version to `1.28.0`.

## 1.27.3 — 2026-06-24

- Fixed SV NewAPI Seedance Auto duration by forwarding it as `metadata.duration = -1`, matching the direct BytePlus/Volcengine Ark Seedance behavior.
- Added static verification coverage for SV NewAPI video parameters.
- Bumped the plugin version to `1.27.3`.

## 1.27.2 — 2026-06-23

- Fixed SV NewAPI Nano Banana Pro requests by forwarding the selected aspect ratio as APIMart-style `size` and the selected image size as `resolution`.
- Added static verification coverage for the SV NewAPI Nano Banana Pro payload shape.
- Bumped the plugin version to `1.27.2`.

## 1.27.1 — 2026-06-18

- Fixed APIMart GPT Image 2 routing by using the official upstream model ID while keeping Bragi's stable `gpt-image-2` model ID.
- Bumped the plugin version to `1.27.1`.

## 1.27.0 — 2026-06-17

- Added GPT Image 2 (Official) as a selectable APIMart/SV NewAPI image model with quality-aware routing.
- Aligned SV NewAPI gateway model IDs for image, video, audio, and text models.
- Forwarded SV NewAPI media generation parameters for Seedance and fal-routed video models.
- Fixed SV NewAPI GPT Image 2 sizing/quality handling and Seedream image sizing.
- Added SV NewAPI image reference and audio parameter verification scripts.
- Bumped the plugin version to `1.27.0`.

## 1.26.3 — 2026-06-16

- Fixed canvas-scoped duplicate handling so duplicated nodes and generated assets stay associated with the correct canvas.
- Fixed reference thumbnail refresh behavior after duplicate/canvas operations.
- Bumped the plugin version to `1.26.3`.

## 1.26.2 — 2026-06-16

- Fixed TokenRouter GPT Image edit requests so reference images are uploaded and routed correctly.
- Added verification coverage for TokenRouter reference image upload handling.
- Bumped the plugin version to `1.26.2`.

## 1.26.1 — 2026-06-12

- Fixed Obsidian review source warnings by typing the fflate stream callback used during `.bragi` ZIP import.
- Tightened Gemini Files API response parsing to avoid unsafe file/state response access.
- Tightened SV NewAPI gateway asset flow response parsing and error extraction without `any` response access.
- Bumped the plugin version to `1.26.1`.

## 1.26.0 — 2026-06-11

- Added Kling V3 Motion Control mode for character image plus reference motion video generation on the native Kling provider.
- Added APIMart support for Kling V3 Motion Control through the `kling-v3-motion-control` model path.
- Added Motion Control UI handling, including automatic mode selection for one image plus one video, Orientation and Audio controls, and hidden duration/aspect ratio controls for this mode.
- Routed Kling Motion Control reference videos through the relay and added polling for the native `/v1/videos/motion-control` endpoint.
- Restricted non-motion Kling providers to their supported modes so fal, TokenRouter, and SV NewAPI do not expose Motion Control.
- Bumped the plugin version to `1.26.0`.

## 1.25.0 — 2026-06-11

- Expanded SV NewAPI reference media support so Seedance routes image, audio, and video refs through top-level gateway arrays for text-to-video, first-frame, image-ref, and video-ref modes.
- Enabled SV NewAPI Grok video modes for text-to-video, image-ref, and video-extend flows.
- Generalized SV NewAPI provider media upload handling across image, audio, and video refs, preserving HTTP(S) and `asset://` refs when possible.
- Added SV NewAPI gateway asset registration via `/v1/assets`, including per-node cache validation, polling, `asset://` reuse, and graceful fallback when registration is unsupported.
- Fixed SV NewAPI Seedance reference image routing by sending refs through top-level `images`.
- Bumped the plugin version to `1.25.0`.

## 1.24.0 — 2026-06-10

- Added the provider integration standard: provider/model differences are now declared in the catalog, including aggregated providers, editable API model IDs, provider-specific modes, parameter overrides, and reference-media delivery behavior.
- Added centralized reference-media delivery with relay, inline, native asset, and passthrough strategies, including relay-first defaults where provider APIs accept URLs.
- Merged Wan 2.7 provider variants into the unified `wan-2.7` model with provider-effective modes and migrated existing settings.
- Fixed Gemini multimodal text references by uploading video, audio, PDF, and large image inputs through the Gemini Files API instead of passing relay URLs to AI Studio.
- Added SV NewAPI as a configurable OpenAI-compatible gateway provider for existing text, image, video, and audio catalog models.
- Added catalog validation and audit tooling for provider/model/mode/reference delivery rules.
- Bumped the plugin version to `1.24.0`.

## 1.23.0 — 2026-06-06

- Reworked `.bragi` export/import to use a streaming ZIP package format that avoids large-canvas string and buffer limits while keeping legacy JSON package import compatibility.
- Added an export confirmation modal with asset/package size stats, destination selection, and reveal-in-file-manager support.
- Fixed merge import, large canvas export/import, and asset-heavy package handling so imported nodes repaint reliably and exports clean up partial files on failure.
- Changed ElevenLabs Sound Effects duration to a range control with provider-specific ElevenLabs and fal.ai limits, including clamped provider/MCP defaults.
- Cleared Obsidian community review lint warnings and deprecated settings re-render self-calls.
- Bumped the plugin version to `1.23.0`.

## 1.22.0 — 2026-06-04

- Added DashScope Wan 2.7 video generation with text-to-video, image-to-video, reference-to-video, video extend, and video edit modes.
- Added configurable DashScope native base URL support, including southeast workspace compatibility.
- Simplified Wan 2.7 UI params and mode labels, including merging multi-image reference into Ref Image and fixing the Duration toolbar hover height.
- Fixed grid split, collage, and duplicate-with-connections flows so newly imported canvas nodes render immediately after being persisted.
- Fixed reference strip drag state so image, text, and audio refs self-heal if a drag is cancelled or dropped outside the window.
- Bumped the plugin version to `1.22.0`.

## 1.21.3 — 2026-06-03

- Fixed TokenRouter text generation with upstream video references by sending relay video URLs as `video_url` content parts.
- Kept non-video file references on the existing file content path for TokenRouter text generation.
- Bumped the plugin version to `1.21.3`.

## 1.21.2 — 2026-06-03

- Skipped the ModelArk and BytePlus asset moderation prefilter when creating reference assets for supported generation flows.
- Fixed reference asset uploads that could be rejected before the provider generation request started.
- Bumped the plugin version to `1.21.2`.

## 1.21.1 — 2026-06-02

- Fixed Obsidian community audit warnings by removing unused AI SDK dependencies from the plugin package.
- Removed remaining CSS `!important` usage from inline tool and generated stylesheet output.
- Tightened inline tool CSS specificity so the toolbar behavior remains intact without `!important`.
- Bumped the plugin version to `1.21.1`.

## 1.21.0 — 2026-06-01

- Added `seedream-5.0-lite` as an image model on Volcengine and BytePlus, with 2K, 3K, and 4K output options.
- Added BytePlus Seedream image generation through the international BytePlus ARK endpoint.
- Changed BytePlus asset handling to use an explicit reusable Asset group ID instead of creating asset groups automatically.
- Added per-provider API model ID overrides in the provider model management UI.
- Migrated legacy BytePlus `byteplusProjectName` values that look like asset group IDs into the new `byteplusAssetGroupId` setting.
- Bumped the plugin version to `1.21.0`.

## 1.20.0 — 2026-06-01

- Added MuleRouter CarrotHub image models: `z-image-spicy` for text-to-image and `qwen-image-edit-spicy` for image-ref-to-image.
- Added SuChuang as an optional provider for the existing `omni-flash-ext` video model, including async task submission, polling, Relay image reference routing, and final URL extraction.
- Added an inline video editing tool for trimming video nodes and capturing frames back onto the canvas.
- Improved inline tool layout with node-relative top and bottom toolbars, moving video capture and save controls into the top toolbar.
- Fixed MCP tool schemas so `inputSchema` is emitted with a top-level `type: object`.
- Added verification scripts for MuleRouter CarrotHub image models and SuChuang Gemini Omni.
- Bumped the plugin version to `1.20.0`.

## 1.19.1 — 2026-05-30

- Fixed canvas inline annotation mode regressions introduced by the new image annotation tool.
- Improved inline tool session state handling, viewport focusing, toolbar suppression/reveal, and exit cleanup.
- Fixed annotation toolbar interactions for color dropdowns, pointer/focus scope, and native toolbar restoration.
- Adjusted node toolbar positioning and annotation CSS for the inline tool mode.
- Bumped the plugin version to `1.19.1`.

## 1.19.0 — 2026-05-29

- Added APIMart Omni-Flash-Ext as a video model with text-to-video, first-frame, multi-image-ref, and video-ref modes.
- Routed APIMart video reference images and videos through Bragi Relay before provider calls, avoiding raw data URIs and third-party source URLs.
- Normalized reference image upload preparation across APIMart, OpenAI-compatible, TokenRouter, and Token360 paths.
- Added reference image upload verification coverage.
- Bumped the plugin version to `1.19.0`.

## 1.18.0 — 2026-05-29

- Added inline image annotation tools on canvas image nodes, including box, number, and mosaic markup with save/undo/redo controls.
- Fixed Token360 Seedance asset uploads for WebP references by validating image bytes, converting WebP uploads to PNG, and honoring API-level error payloads.
- Changed TokenRouter ModelArk asset handling to use only an explicitly configured asset group ID, with clearer errors when the group is missing or inaccessible.
- Validated cached Seedance asset references before reusing them so stale TokenRouter, Token360, BytePlus, or Volcengine asset IDs are refreshed instead of sent blindly.
- Fixed the MCP HTTP worker listener and Node runtime resolution used by the local StreamableHTTP server.
- Bumped the plugin version to `1.18.0`.

## 1.17.2 — 2026-05-28

- Added Token360 as a Seedance video provider for `seedance-2.0` and `seedance-2.0-fast`.
- Added Token360 video task creation, polling, and download support.
- Added optional Token360 asset group uploads for RealFace / Virtual Portrait image references.
- Routed Token360 local reference media through temporary HTTPS URLs when asset upload is not configured.
- Bumped the plugin version to `1.17.2`.

## 1.17.1 — 2026-05-28

- Added MuleRouter as a video provider.
- Added Wan 2.7 Spicy I2V as an explicit opt-in video model.
- Routed MuleRouter image and audio references through Bragi temporary relay URLs before provider calls.
- Preserved explicit provider-model connection semantics so the new model is addable but not auto-enabled for existing users.
- Bumped the plugin version to `1.17.1`.

## 1.17.0 — 2026-05-28

- Refined the provider and model settings flow so provider credentials are only saved after selected models are connected.
- Added explicit provider-model connection preferences and a centralized settings migration pipeline.
- Updated Add Model, Manage Models, Remove Provider, MCP `list_models`, and the generate bar to respect connected provider-model pairs.
- Polished model/provider settings empty states and row layouts.
- Added an update reminder modal that checks the latest GitHub release when a canvas is opened or activated.
- Added the `Bragi Canvas: Check for updates` command and update-check verification script.
- Documented the update-check network request in the README.
- Bumped the plugin version to `1.17.0`.

## 1.16.0 — 2026-05-24

- Added image collage composition for multi-selected image nodes, creating a new composed PNG node and source edges.
- Added TokenRouter ModelArk asset flow for Seedance reference media, including asset group creation, upload, review polling, and cached `asset://` references.
- Added provider-scoped Seedance asset IDs for TokenRouter, BytePlus, and Volcengine, with MCP `set_asset_id` support for the provider namespace.
- Added ElevenLabs voice cloning from upstream audio references, plus stability, similarity, style, and speed controls for ElevenLabs TTS.
- Added MiniMax voice cloning from upstream audio references.
- Improved range and number parameter controls in the generate bar.
- Fixed GPT Image 2 sizing by mapping selected aspect ratio and image tier to explicit OpenAI-compatible sizes.
- Bumped the plugin version to `1.16.0`.

## 1.15.1 — 2026-05-23

- Removed runtime filesystem-based CSS hot reload code from the plugin bundle.
- Replaced the MCP SDK runtime dependency with a lightweight local JSON-RPC HTTP server.
- Scoped canvas listing, migration, and cleanup flows to Bragi-known canvases and indexed/generated assets instead of full vault enumeration.
- Replaced automatic clipboard writes in error details with a selectable read-only text area.
- Removed dynamic Pannellum script injection and imported the viewer bundle normally.
- Cleaned up community CSS lint warnings for `!important` and `:has()`.
- Bumped the plugin version to `1.15.1`.

## 1.15.0 — 2026-05-23

- Added provider-aware multimodal text input validation for upstream images, PDFs, videos, and audio.
- Added native DashScope Qwen 3.6 Plus text generation with multimodal refs.
- Exposed `supportedInputs` and `unsupportedInputs` for text models through MCP `list_models`.
- Preserved uploaded Gemini and TokenRouter file refs so large multimodal inputs are sent correctly.
- Included the Bragi theme, canvas UI polish, and improved placeholder overlays from the latest mainline UI work.
- Bumped the plugin version to `1.15.0`.

## 1.14.3 — 2026-05-22

- Added APIMart GPT-5.5 text provider support.
- Added Gemini 3.5 Flash text generation via Google Gemini and TokenRouter.
- Added Gemini multimodal text references for upstream video, audio, and PDF inputs.
- Split MCP tool registration into a dedicated registry module.
- Fixed Gemini text errors so Google quota and API-key details surface clearly.
- Bumped the plugin version to `1.14.3`.

## 1.14.2 — 2026-05-22

- Added APIMart support for Nano Banana Pro and Nano Banana 2.
- Routed APIMart image requests through each model's selected API model ID instead of hardcoding GPT Image 2.
- Expanded APIMart task failure details so structured provider errors no longer show as `[object Object]`.
- Bumped the plugin version to `1.14.2`.

## 1.14.1 — 2026-05-21

- Added TokenRouter support for Seedance 2.0 and Seedance 2.0 Fast using the Dreamina model IDs.
- Aligned TokenRouter Seedance video generation with the TokenRouter video task API, including `images`, `audios`, `videos`, and Seedance controls in `metadata`.
- Kept existing TokenRouter image/text and HappyHorse video behavior unchanged.
- Bumped the plugin version to `1.14.1`.

## 1.14.0 — 2026-05-17

### Added
- Unified Qwen Voice audio entry: built-in voices use Qwen Instruct Flash, reference voices use Qwen VC, and designed voices use Qwen VD.
- Added Design as a TTS voice source. Upstream text supplies the voice-design prompt; the current node supplies speech text without mixing the two.
- Qwen uses `qwen-voice-design`; CosyVoice Plus/Flash use `voice-enrollment` with `voice_prompt` and `preview_text`.
- Added `bragiCustomVoices` metadata distinguishing clone and design voices for later voice-ID reuse.

### Changed
- Renamed Custom to Voice ref alongside Built-in and Design.
- Replaced separate Qwen Flash/VC/Instruct entries with Qwen Voice; its built-in picker reuses the Instruct Flash sample list.

### Fixed
- MCP preserves extended audio parameters including `voiceMode` and `voiceDesignTextIndex` for reference/design workflows.
- Base64 preview audio returned by DashScope is excluded from canvas metadata to prevent oversized canvas files.

## 1.13.0 — 2026-05-16

### Added
- Searchable, filterable TTS voice picker with previews and remote sample lists from Bragi API.
- Reusable voice-clone IDs from upstream audio for DashScope/Bailian Qwen and CosyVoice TTS.
- DashScope audio support for Qwen3 TTS Flash/Instruct Flash/VC and CosyVoice v3.5 Plus/Flash.

### Changed
- Removed redundant TTS suffixes from audio model labels.
- Switched built-in reference transfer to `https://temp.bragi.now`, using the `temp/` R2 prefix.

### Fixed
- Correct voice parameter fields for fal-backed ElevenLabs/MiniMax models.
- Cleaned up new TTS CSS, English UI text, runtime response narrowing and DashScope output-path normalization for Obsidian review.

## 1.12.16 — 2026-05-15

### Added
- Gemini text generation accepts upstream MP4/MOV/WebM for video understanding and summaries.

### Changed
- Video references use Bragi Relay URLs and Gemini `fileData.fileUri`, avoiding large inline-base64 requests.

### Fixed
- Non-Gemini text providers report unsupported video references instead of silently ignoring them.

## 1.12.15 — 2026-05-14

### Changed
- Stopped tracking built `main.js`; tag workflows still build/upload the three release assets.
- MCP starts disabled on new installs; existing saved settings are preserved.
- `.bragi` import reads a user-selected browser file instead of Electron remote/Node filesystem access.

### Fixed
- Updated text entries to GPT-5.5/Pro and routed Pro through Responses API rather than the incompatible Chat Completions endpoint.
- MCP `delete_edge` verifies removal from the Canvas runtime before reporting success.
- Non-English Obsidian installations receive manual language-switch instructions; the plugin no longer changes language or restarts the app automatically.
- Merged duplicate reference-strip CSS selectors.

## 1.12.14 — 2026-05-13

### Changed
- Replaced BUSL-1.1 with MPL-2.0 so GitHub and Obsidian can identify the license.

### Fixed
- Cleaned up optional source/CSS review warnings, removed release CSS `!important`, and documented narrowly scoped runtime-data lint suppressions.
- Moved edge Remove label into More with Focus, Set color and Delete.
- Replaced the group Set background icon with a Bragi icon.
- Removed the native Edit button from text-node toolbars while preserving generation, Mark, Duplicate with connections and More.

## 1.12.13 — 2026-05-13

### Changed
- Replaced ZIP packages with version-2 JSON `.bragi` files containing base64 assets. Imports write only into vault `_bragi/assets`, never plugin installation directories.
- Package export and media download use browser Blob downloads instead of writing arbitrary local paths through Node `fs`.
- Tag releases include nonempty release notes and attestations for `manifest.json`, `main.js` and `styles.css`.

### Fixed
- Removed ZIP/JSZip and bundle signals that triggered self-update warnings, retaining package path validation.
- Declared BUSL-1.1 in package metadata and retained its license file. GitHub could still classify it as NOASSERTION/Other; that warning did not mean the file was missing.

## 1.12.12 — 2026-05-09

### Added
- Import settings from `data.json` in General. Validate the format and confirm replacement of providers, model lists/order and MCP settings; invalid files leave current settings intact.
- BytePlus Seedance 2.0/Fast reference-video mode registers up to three MP4/MOV inputs as Video assets after Relay upload, then sends `asset://` references.
- TokenRouter became an all-in-one image/video/text provider at `https://api.tokenrouter.com/v1`, covering supported GPT Image, Nano Banana, Seedream, Seedance, Kling, GPT, Gemini, Claude, Qwen and Grok routes confirmed by its model list.
- Added HappyHorse 1.0 T2V and I2V on TokenRouter. I2V uses first-frame with one reference image.

### Fixed
- Corrected import-settings sentence case and removed unused variables identified by ObsidianReviewBot, including asset-group, generation metadata, MCP and signing helpers.
- HappyHorse I2V uses `first_frame_image`; data-URI images are transferred through Relay before submission, avoiding Invalid URL errors.

## 1.12.11 — 2026-05-08

### Changed
- Updated README for Obsidian 1.8.7, BRAT/manual installation, MCP, providers, release assets and network/data disclosures.
- Removed unused imports/functions/variables and prefixed intentionally unused parameters without changing behavior.
- Restored missing Canvas tools across text/media/edges/groups. Focus, Set color and Delete moved to More; image tools include Split grid/360 viewer/Mark/Download; edge tools show Edit label/Line direction/Mark/More.

### Fixed
- Restored image overlays, panoramas, grid splitting, Mark and node More menus previously available before `708f959`.
- Cleared optional unused-code warnings without changing runtime behavior.

## 1.12.10 — 2026-05-08

### Fixed
- Changed the MCP token placeholder to `Leave blank to disable auth`, removing parentheses that triggered the remaining sentence-case check.
- Published 1.12.10 with the three individual GitHub release assets.

## 1.12.9 — 2026-05-08

### Fixed
- Corrected nine UI strings to sentence case, including fal.ai key guidance, generation notices and MCP descriptions.
- Published 1.12.9 with the three individual release assets.

## 1.12.8 — 2026-05-08

### Fixed
- Removed file-level sentence-case suppressions from import/export, main, panel, settings and language-gate code, and removed the MCP file-level explicit-any suppression.
- Narrowed MCP Canvas runtime types instead of using direct `any`.
- Used a non-async HTTP listener with `void this.handleHttpRequest(...)` to avoid misused promises.
- Published 1.12.8 with the three individual release assets.

## 1.12.7 — 2026-05-07

### Added
- Native xAI provider for Grok text, image generation/editing, video and TTS using one key.
- Grok 4.3 (`grok-4.3`, alias `grok-latest`) and Grok 4 Fast (`grok-4-fast-non-reasoning`) with vision.
- One Grok Imagine card with Quality/Normal tiers. Generation uses `/v1/images/generations`; editing uses `/v1/images/edits` with up to five references. Historical prices were $0.40/Quality and $0.20/Normal.
- Native Grok Video generation/extension: text-to-video and first-frame 1–15s, image-reference 1–10s, and extension 2–15s; added 1080p supported by the API.
- Native Grok TTS returns MP3 bytes from `/v1/tts`, with Eve/Ara/Leo/Rex/Sal and nine language choices.

### Fixed
- Image edits use `image` for one reference or `images` for multiple references, never both.
- Added per-mode duration options through `optionsByMode`; switching modes rebuilds parameters and resets invalid values to the 5s default, with provider-side clamping retained.
- Fixed collapsed mode selectors by attaching measurement lazily and explicitly updating size after programmatic option/value changes.
- Luma response parsing reads text before attempting JSON, preserving non-JSON errors.

### Changed
- Merged the short-lived separate Grok quality card into the shared model using a Quality parameter.
- Connected video-reference collection through Relay to fal/xAI extension requests.
- GPT Image 2 sizes map to supported fixed dimensions or auto.
- Documented xAI image pricing: normal $0.20, quality $0.40; deprecated pro $0.70 was not integrated.

## 1.12.6 — 2026-05-06

### Fixed
- MCP text/color updates use one full `importData` operation instead of `node.setText()`, which could invalidate live Canvas/CodeMirror state and make nodes disappear on rerender. Geometry-only updates still use `moveAndResize`.

## 1.12.5 — 2026-05-05

### Added
- Luma provider at the built-in `https://luma.bragi.now` proxy endpoint with one API key.
- Luma Uni-1 text-to-image and single-reference image generation with 1:1, 16:9, 9:16, 3:2 and 2:3 ratios.

### Fixed
- GPT Image 2 dimensions map to `1024x1024`, `1024x1536`, `1536x1024` or `auto`. Ratios above 1.15 use landscape, below 0.87 portrait, otherwise square; unsupported size tiers are ignored.
- Luma reference images are uploaded to Relay and submitted as JSON `image_url`, avoiding the proxy's roughly 4.5 MB multipart limit. Text-first error parsing preserves Request Entity Too Large responses.
- Image mode inference selects image-reference generation for one or multiple upstream images.

### Changed
- Documented the previously omitted always-new-tab patch from 1.12.4. `Workspace.getLeaf/getUnpinnedLeaf` open files in new tabs to avoid replacing active generation views; no setting switch was added.

## 1.12.4 — 2026-05-04

### Fixed
- Gemini connection tests recognize HTTP 400 with INVALID_ARGUMENT for expired/invalid keys and display Google's message.
- ElevenLabs `missing_permissions` from a restricted but valid key is treated as connected rather than invalid.

## 1.12.3 — 2026-05-03

### Added
- Added non-generating provider connection tests beside Save. OpenAI-compatible providers use model listings; Anthropic uses an empty messages request; Gemini/BytePlus use model endpoints; fal checks status authorization; ElevenLabs uses voices; MiniMax uses files; Legnext uses account balance. Bedrock/Kling testing remained unavailable because of their signing flows.

### Fixed
- Prevented overlapping TaskQueue polls from creating duplicate BytePlus result nodes using an in-flight task set, completed-ID removal and a post-await check that the task still exists.
- Kling text-to-video sends `mode: quality` rather than an undefined mode.
- Removed the obsolete `-v1:0` suffix from Claude 4 Bedrock IDs; fixed Sonnet 4.6 and removed the previous-generation Opus 4.6 entry.
- Updated fal's connection-test endpoint, switched ElevenLabs tests from user to voices, and simplified BytePlus tests to ARK models instead of an asset-group call requiring Filter.

### Changed
- Removed unsupported Kling extension mode to avoid silently falling back to text-to-video.
- Removed Claude Opus 4.6 from models/provider entries; stale preferences are harmless because unknown models are skipped.

## 1.12.2 — 2026-05-03

### Added
- At this release, the language gate skipped loading unless Obsidian used English/default English. Its modal offered disabling the plugin or switching language and restarting, with a reload fallback. This historical automatic-switch behavior was replaced by manual guidance in 1.12.15.

### Fixed
- Removed a hardcoded BytePlus test ARK key from default settings that had been distributed since 1.6.3. The credential value is not reproduced here.
- Positioned generation overlays consistently at the node's bottom center with translucent background and shadow.

## 1.12.1 — 2026-05-02

### Changed
- Replaced placement counters with live collision scans. `findFreePosition` tests the initial location, alternating vertical offsets and subsequent columns, up to 50 by 50 candidates.
- Both placeholder creation and larger result replacement find free space; user-positioned nodes are not moved.

### Removed
- Removed the old `placementOffsets` counter while keeping no-op compatibility methods for `getNextYOffset/resetPlacement`.

## 1.12.0 — 2026-05-02

### Changed
- Moved generation text into a bottom-centered overlay; placeholder content stays empty and does not rerender every second.
- Standardized elapsed-time text across types and used one shared 1s ticker that stops when no placeholders remain.
- TaskQueue no longer writes status into placeholder text; the overlay owns display.
- Removed overlay shadow and medium font weight for a quieter appearance.

### Added
- Scan for orphaned generating nodes on startup/canvas changes. Mark interrupted tasks with an explanation and show a count notice; never delete user content automatically.
- Persist model name/start time on placeholders and restore overlays/shimmer on remounted views.

### Fixed
- Clear model/start-time metadata when marking failures.
- Set generation flags after edge import so old snapshots cannot overwrite them. Add a direct-save fallback for debounced Canvas saves when an immediate reload would otherwise lose the flag.

## 1.11.2 — 2026-05-02

### Changed
- Replaced column-based placement with nearby candidate positions sorted by distance, avoiding distant or excessive vertical placements.
- Size placeholders from aspect ratio and reuse their geometry for results: 400×400 square, 400×225 landscape, 225×400 portrait; text defaults to 400×200 and audio to 400×100.
- Exported `computeOutputSize` and `readAspectRatio` for reuse.

## 1.11.1 — 2026-05-02

### Added
- MCP `update_nodes_batch` updates geometry/color through one import instead of N RPCs.
- MCP `create_group_node` creates titled Canvas groups.
- MCP `arrange_in_grid` accepts columns, origin, gaps and cell dimensions.
- Added workflows for cleaning up layouts and batch movement/color changes.

### Fixed
- Read edges from `canvas.getData().edges` because runtime `canvas.edges` is a Map, avoiding `o.map is not a function`.

## 1.11.0 — 2026-05-02

### Added — MCP
- **8 new MCP tools**:
  - `list_pending_tasks` / `get_task_status` — track async video generations via TaskQueue snapshots
  - `get_active_canvas_info` / `list_canvases` / `open_canvas` — inspect and switch canvases (switching requires user confirmation via modal)
  - `create_nodes_batch` / `connect_nodes_batch` — one `importData` call for N nodes/edges
  - `create_file_node` / `upload_image_as_node` — inject vault files or external base64 images into the canvas
  - `set_asset_id` — bind Volcengine Asset IDs to image nodes from MCP (previously UI-only)
- **`generate` now returns `placeholderIds`** and `expectedOutputType`. Agents can track which node they just started rather than guessing by re-reading the canvas.
- **Optional bearer token auth**: new `MCP access token` setting. When set, requests must send `Authorization: Bearer <token>` (401 otherwise). Blank = current open-localhost behaviour.
- **`read_canvas` size cap (100KB)**: large canvases return a `truncated` marker with hint to use `list_nodes` instead.
- **Skill package** `skills/bragi-canvas/` — SKILL.md + 4 references (tools / workflows / models / gotchas) documenting all 22 MCP tools for AI agents.

### Changed — MCP
- `generate` is now `await`-able on placeholder creation — the provider call still runs in the background, but placeholder IDs are returned synchronously so callers can track individual tasks.
- `connect_nodes` / `connect_nodes_batch` reject self-loops.
- Internals: `executeGeneration` / `executeSingleGeneration` split into `startSingleGeneration` (sync, returns placeholder id) + `runSingleGeneration` (async provider work).

### Fixed — MCP
- `delete_edge` no longer uses the two-pass `importData` hack — single atomic import of filtered edges.
- `update_node` writes text via `node.setText()` for text nodes so the live `node.text` property stays in sync with canvas JSON.
- Session-creation TDZ: `server` binding is declared before `StreamableHTTPServerTransport` closes over it.
- Edge/node IDs now use `crypto.randomUUID` instead of `Math.random` (not crypto-secure, and visually inconsistent with canvas-native IDs).

## 1.10.0 — 2026-05-02

### Added
- Grid splitting on image toolbars detects 1×1 through 5×5 layouts. A 1×1 result produces a notice without changes. The gridshots-derived detector combines dark-line detection, autocorrelation/comb scoring and multiscale validation, retaining thresholds 4, 0.55, 35 and 0.15.
- Replaced OpenCV with Canvas 2D and a 3×3 Gaussian blur. Tiles save as `_bragi/assets/tile_<ts>_<i>.png`, arranged to the right with 40 px gaps and directed edges.
- BytePlus face-reference asset flow with Volcengine HMAC-SHA256 signing verified against the Python SDK, asset-group/create/get/status operations, node/canvas caches, prevalidation, recreation and a 300s timeout. Optional Access Key, Secret Key and Project Name enable asset registration for image/audio references; otherwise URL delivery remains.
- Password visibility toggles for provider keys.
- Redirect canvas paste/drop attachments to `_bragi/assets`, restoring the user's attachment folder when leaving Canvas.
- Relay replaced direct R2 upload configuration; temporary-file lifecycle was described as 24 hours.

### Changed
- Moved Temporary cloud into General and shortened provider descriptions.
- Updated BytePlus Seedance endpoint IDs to the appropriate account.
- APIMart uses submit/poll/download with a 300s timeout; a constant selects official versus alternative routing.

### Fixed
- Simplified Add Model/provider navigation and Back buttons.
- Removed opacity from added model cards, improved unconfigured-provider badge contrast, and standardized modal spacing/classes/scrollbars.

## 1.9.2 — 2026-05-02

### Added
- Eye/eye-off controls toggle provider key visibility with Show/Hide tooltips.
- `attachment-redirect.ts` saves the user's attachment folder on Canvas entry, redirects to `_bragi/assets`, then restores it on exit.

### Changed
- Kept added model cards opaque and distinguished unconfigured provider badges from card backgrounds.

## 1.9.1 — 2026-04-30

### Added
- Hosted Bragi Relay Worker with built-in client configuration, R2 binding, authenticated `POST /upload?ext=...` and `GET /healthz`. Reference image/audio uploads use its public URLs without separate user setup; the historical `bragi/` prefix had a 24-hour lifecycle.
- APIMart GPT Image 2 with selectable official/alternative routing and asynchronous completion up to 300s.
- Reworked Add Model search/type filters, provider badges, Already added management and automatic search focus. Provider forms support a selector and Back navigation inside the same modal; Bragi modals share a 560 px width and spacing.

### Changed
- Merged cloud storage into General as Temporary cloud and removed direct R2 configuration/upload code.
- Simplified notices, removed exposed internal paths and prefixes, and used Transcription/Voice isolation terminology and typographic ellipses.
- Kept provider modal titles stable and improved card/badge contrast.

### Fixed
- Migrated remaining `ovid*` metadata to `bragi*`, reading old values as fallback but writing only new fields.
- Panorama loading uses blob URLs; mirroring rerenders the image and reverses yaw instead of flipping event coordinates with CSS.
- Hid the empty modal header that produced a black bar.

## 1.9.0 — 2026-04-29

### Added
- Provider registry declaring IDs, fields, configuration checks and modality factories. Main dispatch became four lookups instead of seventeen branches; new providers no longer require editing main dispatch.
- Add Provider search/form flow and per-modality Add Model dialogs with provider badges and configuration links.
- Provider removal checks affected models and fallback connections before confirming destructive availability changes.
- Unified audio providers behind `generateAudio`; moved direct fal audio calls into `FalAudioProvider`.
- One-time `migrationProviders_1_9` preserves enabled models for existing configured providers.

### Changed
- Settings list only added providers/models, retain model ordering and show only supported/configured providers.
- Replaced model enable toggles with explicit add/remove flows.

### Removed
- Removed fourteen direct provider-class imports and obsolete audio/video construction helpers from main.

## 1.8.1 — 2026-04-29

### Changed
- Rewrote notices, dialogs and buttons in plain English. Removed redundant product prefixes, internal paths and exclamation points; standardized ellipses.
- Renamed import choices to Open as new canvas/Add to this canvas. Tidying and cleanup dialogs show clearer actions and filenames rather than internal paths.

### Fixed
- Migrated `ovidLastGen`, `ovidImageOrder` and `ovidGenerating` with read fallback and write-only `bragi*` fields, preventing duplicate metadata from drifting.

## 1.8.0 — 2026-04-29

### Changed
- Moved generated assets from per-canvas `ss/` directories to vault-wide `_bragi/assets`; moving or renaming canvases no longer changes asset paths. Hid `_bragi` in the file tree and removed configurable output-directory input.
- Cleanup scans the shared asset directory and checks parsed canvas references plus Markdown references.
- Import/export use the shared asset location while keeping package-relative `assets/` paths.

### Added
- Historical migration flow backed up canvases under `_bragi/backup/<timestamp>`, flattened backup names, moved old assets with collision suffixes, rewrote canvas file/background paths and removed empty old directories. Users could migrate, defer or stop prompts; errors retained backups for recovery.
- Added `migrationPrompted`. Later releases changed migration to preserve shared source files; this entry records the original release behavior.

## 1.7.5 — 2026-04-26

### Added
- TokenRouter at `https://api.tokenrouter.com/v1` for GPT Image 2 and Claude/Gemini text routes, plus Qwen 3.6 Plus (`qwen/qwen3.6-plus`). Existing OpenAI image/text providers gained optional base URLs; settings gained a TokenRouter key field.
- Panorama viewer for image nodes using bundled pannellum 2.5.7. It supports drag/zoom, a node-style toolbar, true horizontal mirroring with yaw correction, and 2048×1024 PNG capture into a connected result node. The viewer is `min(1000px, 90vw)` by 600 px with a black background.

### Changed
- OpenAI image/text endpoint construction accepts custom base URLs; configured-provider detection and main dispatch recognize TokenRouter.
- Added esbuild text assets for bundled pannellum JavaScript/CSS, loaded on first use and available offline.

### Fixed
- Passed blob URLs to pannellum instead of HTMLImageElement to avoid `a.slice is not a function`.
- Replaced CSS mirroring with rendered flipped images to preserve natural dragging.
- Hid the empty modal header.

## 1.7.4 — 2026-04-26

### Added
- Canvas bottom-menu actions for package export, import choice and plugin settings, with six custom card/action icons.

### Changed
- Light canvas background `#f5f5f5`, dark `rgb(25,25,25)`, grid dots at 40% opacity; node borders became 1 px with 12 px corners and light `#e3e3e3` outlines.
- Reference strips use audio/image/text/content order, shared 5×10 px padding, 10 px spacing and extra top padding. Image badges sit inside thumbnails; badges share translucent black, white text/border and 4 px corners.
- Audio/text items use 8 px padding, 100 px width and 10 px text; audio duration uses mm:ss or hh:mm:ss. Leading drag handles and badges share a flex row.
- Hid the entire Canvas settings control group; unified control colors/icon sizes and reduced toolbar/control/card/bar shadows.
- Retained simplified Bedrock region labels and R2 copy from 1.7.3.

### Fixed
- Hide the settings control's parent group instead of leaving an isolated bordered button.
- Include `.canvas-control-item` in icon-color selectors.

## 1.7.3 — 2026-04-25

### Added
- R2 connection test uploads timestamped text and verifies the public URL with GET, reporting success/failure.
- Strip Host from outgoing SigV4 headers after signing; Chromium/Electron disallows setting it. This fixes Seedance reference-image R2 PUT errors.

### Changed
- R2 settings use native setting-group/items, rounded borders and row separators; credential and bucket/URL fields share rows.
- Simplified the R2 description to `Temporary storage for reference assets.` and Bedrock region choices to region codes.

## 1.7.2 — 2026-04-25

### Added
- More menu groups Edit, Set colour, Zoom to fit and Delete. Hover opens it; leaving closes it after 150 ms. Styling matches toolbars with 8 px corners and a 1 px overlap to avoid double borders.
- Native align/arrange menus share Bragi styling and hover behavior.

### Changed
- Generation icons appear first, followed by a conditional divider and built-in/Mark/duplicate/download tools; More stays last.
- Dark icons use white at 20 px, dark canvas uses `rgb(25,25,25)`, and Pin tooltip becomes Mark.

### Removed
- Separate multi-selection Arrange in grid button; grid remains in the alignment menu.

## 1.7.1 — 2026-04-25

### Added
- Persist video tasks in `_pendingTasks` with task/provider/model/canvas/node/output/start-time fields and resume polling after reopening the corresponding canvas.
- Restore providers, source/placeholder nodes and shimmer, resume once per canvas, and notify how many tasks resumed.
- At this historical stage, missing nodes/unavailable providers were discarded and logged; later recovery work replaced that behavior.

### Changed
- PendingTask stores snapshot/provider/canvas/placeholder/sourceNode for serialization.
- Added `hasTask`, `getSnapshots` and `onChange`.

## 1.7.0 — 2026-04-23

### Changed
- Replaced fal storage with R2 across image/video/audio reference upload, transcription and isolation. Removed `fal-upload.ts`; relevant constructors accept R2Config instead of a fal key.

### Added
- S3-compatible PUT signing through `r2-upload.ts`/`sigv4.ts` and a shared upload facade that rejects missing R2 configuration rather than falling back to fal.
- Cloud Storage settings for account, access key, secret, bucket and public base URL.
- Extended signing bodies to string, Uint8Array or ArrayBuffer.

## 1.6.9 — 2026-04-22

### Fixed
- One MCP transport/server pair per client session, routed by `Mcp-Session-Id`; initialization creates/registers a session and close/stop cleans up sessions. Reconnection and parallel clients no longer displace each other.

## 1.6.8 — 2026-04-22

### Changed
- Seedance 2.0/Fast duration follows official options: Auto (-1) plus each second from 4–15s, default 5s.

## 1.6.7 — 2026-04-22

### Changed
- Aligned GPT Image 2 parameter IDs with Nano Banana Pro: ten aspect ratios, Auto/1K/2K/4K size (2K default), and Auto/Low/Medium/High quality.
- Added size resolution rounded to multiples of 16, constrained to a 3840 px edge, 655360–8294400 pixels and at most 3:1 ratio.
- Shared parameter IDs preserve ratio selections between models.

## 1.6.6 — 2026-04-22

### Changed
- Displayed GPT Image size choices as ratios/tiers while keeping the underlying pixel values.

## 1.6.5 — 2026-04-22

### Changed
- Upgraded GPT Image 1.5 to GPT Image 2, adding 2048/3840 and auto sizes.
- Replaced AI SDK image calls, reducing the bundle from 692 KB to 609 KB. Text-only requests use JSON generations; image references use handwritten multipart edits with `image[]`; base64 responses are written to the vault.

### Fixed
- Restored missing OpenAI reference-image arguments in main dispatch.

## 1.6.4 — 2026-04-21

### Fixed
- Match both color/colour labels for Pin.
- Use native Arrange in a grid instead of a custom resize call that omitted dimensions and collapsed nodes.

## 1.6.3 — 2026-04-21

### Added
- BytePlus Seedance support in ap-southeast-1, initially with a prefilled key.
- Provider switching between Volcengine and BytePlus for Seedance 2.0/Fast.

## 1.6.2 — 2026-04-21

### Added
- Purple Pin for single/multiple selections and Grid for multiple selections.

## 1.6.1 — 2026-04-21

### Changed
- Removed debugging logs and repaired deployment steps.

## 1.6.0 — 2026-04-20

### Added
- Seedance audio-reference inputs.
- Direct MiniMax TTS/music, including Chinese-language voices.
- Expanded MCP generation and continued edge-direction cleanup.

## 1.5.2 — 2026-04-20

### Added
- MCP `list_models`, `get_upstream` and `generate` tools.

### Changed
- Generated connections default to no arrow; MCP settings moved above Providers.

## 1.5.1 — 2026-04-20

### Fixed
- Added bottom space to `.markdown-embed-content` so text reference strips do not clip the final line; corrected the selector.

## 1.5.0 — 2026-04-19

### Added
- Upstream text/Markdown strips with drag handles and single-line previews.
- Persisted ordering in `bragiTextOrder` and used it for prompt assembly.
- Image previews precede text references and node content; a shared 1s refresh follows image/text changes.

## 1.4.0 — 2026-04-18

A short-lived 1.4.1 was rolled back; Claude, Bedrock and GPT-5.4 Pro were grouped
into the 1.4.0 minor release after reviewing versioning.

### Added
- Claude Opus 4.7/4.6, Sonnet 4.6 and GPT-5.4 Pro.
- Direct Anthropic and AWS Bedrock with access key, secret and region (us-east-1 default); SigV4 uses Web Crypto without another dependency.
- Per-model Anthropic/Bedrock selection, image vision inputs and SPLIT outputs.
- Region-prefixed Bedrock inference-profile IDs.

## 1.3.1 — 2026-04-18

### Fixed
- Duplicate text nodes and connections through one atomic import, avoiding a later import overwriting a newly created node.
- Added error handling/logging.

## 1.3.0 — 2026-04-18

### Added
- Split generated text into vertically arranged nodes using `---SPLIT---`.
- Further canvas import/export improvements.

## 1.2.0 — 2026-04-17

### Added
- `.bragi` canvas export/import with media, merging into existing canvases or creating a new canvas.
- Remapped file paths, regenerated node IDs and handled filename collisions.

## 1.1.0 — 2026-04-17

Baseline: v1.0.1.

### Added
- Grok image/video through fal.ai, Midjourney v8/niji 7 through Legnext with stylize, and direct ElevenLabs TTS/music/SFX.
- ElevenLabs binary MP3 responses and Legnext provider authentication.
- Duplicate with incoming connections, preserving reference order and previous generation settings.
- Draggable reference-image order persisted in canvas JSON.
- Seedance `asset://` references through Set Asset ID.
- Media downloads, generation shimmer, custom icons across menus/controls/cards, and a divider between copy and generation.

### Changed
- Renamed 144 `ovid-` CSS classes to `bragi-`.
