# Model Provider Rules

Use these checks when adding a built-in model/provider pairing:

- Add the model as a `ModelConfig` in `src/models/*`, then register it in `ALL_MODELS`.
- Put provider-specific model IDs in `supportedProviders`; runtime code should receive the API model ID through `params.modelId`.
- Video generation receives the selected catalog model ID separately in `VideoGenerationContext.catalogModelId`. Use that identity for model capability checks; `params.modelId` remains the callable API ID or the provider's existing routing selector. Never infer a catalog model's version from a user-editable API ID, and never serialize the internal context into an upstream request. Aggregated providers retain their mode/variant routing.
- Add `makeImage`, `makeVideo`, `makeText`, or `makeAudio` on the provider spec only for modalities the provider can actually run.
- Keep model params aligned with provider validation so saved settings or stale UI state fail with a clear message.
- For async video, return `{ done: false, taskId }` from `generateVideo` and implement `checkStatus`. Async audio/video tasks keep their original provider, task ID, canvas and output directory across retries and restarts. Retry temporary failures by checking the existing task, never by submitting another generation. Unclear responses, credential failures and local write failures must remain recoverable through `needs-attention` / **Resume checking**. Only explicit remote failure or cancellation is terminal; deleting a node or closing a canvas must not cause a new paid submission. Persist a downloaded result before applying it to the canvas. See `obsidian-review-checklist.md`.
- Upload local upstream media with the built-in Bragi temporary relay before sending it to providers that require public URLs.

## Recoverable generation across providers

- Check each provider operation for a reusable status or result handle. As soon as the provider accepts a recoverable request, return its task ID to the shared queue. Keep direct responses on the immediate path.
- Save the provider, API model ID, original canvas, node IDs, output directory and request metadata before the first check. Rebind the status reader after a restart. For images, implement `checkImageStatus(apiModelId, taskId, onProgress)`. A check may retrieve results but must never repeat the paid submission or uploads.
- Pause after ten minutes for new recoverable routes. Images inherit this window. Set `taskCheckWindowMs: 10 * 60 * 1000` on new audio and video pairings. Preserve older windows unless a migration is requested. A local timeout means `needs-attention`. Keep the same ID for **Resume checking**, including across restarts. Distinguish temporary failures, recoverable local errors and confirmed provider failures.
- Report the task through MCP. Persist downloaded paths before updating the original canvas. Preserve candidate order and metadata. Do not fabricate missing IDs for old failures.
- Add an offline test covering acceptance, a pending check past five minutes, pause, serialization, restart, manual resume, completion, and a single submission. Test synchronous fallback where supported. The APIMart image recovery suite discovers catalog entries automatically. Include equivalent coverage for other providers.

## BreezeBlue voice previews

- `breeze-tts-2-multilingual` supports Design only through BreezeBlue's synchronous `/v1/voice-previews/design` endpoint. The upstream text supplies `voice_description`; the current node supplies preview `text`. Both must contain 3–500 Unicode characters.
- `preview_count` selects 1–3 candidates per request, default 1. Each encoded preview becomes a separate vault audio file and canvas node for downstream video references.
- Preview generation does not call the save-voice or TTS endpoints and does not store temporary voice IDs. `language_code` and `guidance_scale` are omitted. There is no automatic retry of a billable synchronous generation.
- The provider's connection check reads `/v1/models` without generating audio. Settings schema 15 adds its blank API-key field through the common load/import validator; models and provider connections remain opt-in.
- No API Worker or asset-relay change is needed: candidate audio arrives inline and downstream video uploads use the existing reference preparation flow.

## Wand Vega (TokenHub Singapore, unreleased)

- TokenHub adds a blank API-key field in settings schema 19. Add the five Wand Vega models individually. Each catalog ID is the fixed upstream ID. A successful `GET /v1/models` checks the key and regional catalog. The returned list does not gate generation.
- Submit to `POST /v1/wand/vega-videos/tasks` and check `GET /v1/wand/vega-videos/tasks/{id}` at `https://tokenhub-intl.tencentcloudmaas.com`. Send the bearer key on these API requests. Download completed MP4s without the key and write them to the existing video output directory before applying them to the canvas. Output URLs expire after 12 hours.
- Standard Lite and Pro entries support a prompt alone, one first frame, two ordered first/last frames, or mixed image, video, and audio references. Frame modes require their exact image count. Reference mode accepts up to 9 images, 3 videos, 3 audio files, and 12 files total. Wand Vega 1.0 Pro requires an image or video when using audio references. Validate the complete input set before uploading to Bragi Relay.
- Resolution defaults to 768P for 1.0 Lite and 720P for the other four. Each also offers 480P, 1080P, 2K, and 4K. Ratio defaults to Adaptive, and 1.5 Lite omits 21:9. Duration defaults to 5 seconds. Use whole seconds within the model's range, or Auto where listed.
- Max exposes text and audio references. Image references require `options.asset_group_id` of up to 64 bytes and are excluded until Bragi supports that configuration. Max is capped at 15 seconds pending live verification. Excluded workflows include 1.5 Pro draft and final linking, Max multi-turn conversations, and upstream asset-group creation.
- Once a submission returns a usable task ID, use the existing queue for retries and **Resume checking**. An ambiguous submission without a usable ID needs review in TokenHub before another attempt. There is no submission replay. Existing Relay and Worker APIs cover the integration.

## Modeling provider differences

Everything that makes a provider differ from the base model lives in its `supportedProviders[providerId]` entry (`ProviderConfig`) or in a param's `providerOverrides`. Do not fork a whole second model entry for a "neutered" provider.

- `apiModelId` — the upstream model id this provider uses. The id editor in settings is **locked (static label) by default**.
- `editableApiModelId?: boolean` — opt-in. Set `true` to expose the pencil editor for providers that accept arbitrary upstream model ids. Volcengine and BytePlus are the case in point: a model can be addressed by its public id (`seedream-5-0-lite-260128`) or by a custom inference endpoint (`ep-20260601093313-4dt9g`), so every entry on both providers sets it. `npm run check:catalog` fails when a `bytedance` or `byteplus` entry leaves it off. Ignored when `aggregated` is set.
- The rule lives in exactly one place — `isApiModelIdEditable(model, providerId)` in `src/models/index.ts` — and both the settings pencil and `pruneApiModelIdOverrides()` consume it. Do not copy the `aggregated` / opt-in check into a UI or a migration; a second copy is how the editor and the stored overrides drift apart.
- Overrides are stored per provider×model in `apiModelIdOverrides`, and `resolveApiModelId` prefers them over the catalog id unconditionally. That makes an unreachable override dangerous: it keeps rewriting requests while the UI offers no way to see or clear it. `pruneApiModelIdOverrides()` therefore runs on every load and drops overrides whose model left the catalog, whose provider dropped the model, or whose pairing is not editable.
- `aggregated?: boolean` — the provider routes the model to multiple upstream ids internally. The key can be the mode (DashScope Wan 2.7 -> t2v/i2v/r2v/videoedit; HappyHorse 1.1 -> the same four; DashScope voice -> tts/enrollment models) or a param (APIMart GPT Image 2.5 -> `variant` picks flare/sunburst). Reach for this whenever the catalog `apiModelId` is a display-only umbrella that upstream will not accept on its own; forking one catalog entry per upstream build is the wrong answer, because speed/quality builds of one model are a switch inside it, not separate models. Routing stays hard-coded in the provider; the catalog only marks it. Aggregated locks the id editor and shows a static label. Must not also set `editableApiModelId`.
- `modes?: Mode[]` — restrict this provider to a subset of the model's `modes`. The mode dropdown and MCP schema only show the active provider's effective modes; unsupported modes are hidden (never shown as disabled / "not supported"). Provider resolution is strict-to-active — there is no mode-based provider fallback.
- Param `providerOverrides[providerId]` — narrow a param's `options`/`optionsByMode`/`default`/`min`/`max`/`step`/`unit` for one provider, or set `hidden: true` to drop it entirely for that provider (e.g. MuleRouter Wan 2.7 omits `ratio`; xAI Grok Video 1.5 extends reference-to-video duration to 15 seconds while the legacy fal route remains capped at 10).

Example: Wan 2.7 (`src/models/wan.ts`) is one model with DashScope (aggregated, all modes) and MuleRouter (`modes: ['first-frame']`, lowercase resolution override, hidden `ratio`).

## Static catalog check

`npm run check:catalog` (also part of root `npm run verify`) statically validates the catalog with no network. It fails the build when:

- a `supportedProviders` key is not a real provider id;
- `supportedProviders[p].modes` is not a subset of `model.modes`;
- a `model.modes` entry is offered by no provider (orphan mode);
- a `providerOverrides` key references a provider not in `supportedProviders`;
- an entry sets both `aggregated` and `editableApiModelId`, or `aggregated` has an empty `apiModelId`;
- a `bytedance` (Volcengine) or `byteplus` entry does not set `editableApiModelId: true`;
- a DashScope voice model with `clone`/`design`/`modelIds` does not mark its DashScope entry `aggregated: true`.

When you add a model/provider, run the check; if it fails, fix the catalog rather than the script.

## Happywan (DashScope)

- Keep a single Happywan model. Pika stays reference-only and keeps its existing behavior. DashScope is an opt-in pairing on the existing Model Studio workspace connection.
- The standard `happywan` API reuses DashScope async submit and polling. Text and frame modes send `reference_task_type: auto`; mixed media sends `reference`. Require exactly one image for first frame and exactly two ordered images for first/last frames, with no other media in either frame mode.
- Send Adaptive ratio for frame inputs. For text and references, use the documented ratios, 480P/720P/1080P, 2–45 seconds or Auto (`-1`), and the existing audio control. Reference counts are limited to 50 images, 10 videos and 10 audio clips, with each timed modality totaling up to 45 seconds.
- Direct DashScope offers Standard and Prime, with 4K SDR/HDR only on Prime. Tail-only, editing and extension are not exposed.
- SVRouter offers the same four modes as `sv-happywan`, Standard only, through the Singapore Model Studio gateway. Do not expose Prime or 4K on this pairing; direct DashScope's version and resolution choices are unchanged. The DashScope prompt, media and duration rules apply unchanged (`happywanUsesModelStudio`).
- Bragi sends `mode`, ordered `images`/`videos`/`audios` Relay URLs, `duration` (`-1` for Auto) and `metadata.{resolution, ratio, audio, watermark}` to `POST /v1/videos`; frame modes always send the adaptive ratio. Submit once; hand off accepted task ID to the queue, with a ten-minute check window and resume through GET. Adding the route does not change an existing active provider.

Reference: [Model Studio API](https://help.aliyun.com/zh/model-studio/happywan-video-generation-api-reference).

## MAGI-2 (Higgsfield)

- Keep the stable Bragi model ID `magi-2`. The aggregated Higgsfield ID `sand/magi-2` routes to `text-to-video`, `image-to-video`, or `reference-to-video` under the same prefix. Use the existing request-ID status and MP4 download path for all modes.
- Text-to-video needs a prompt and accepts no media. First-frame uses `image_url`; first-and-last-frame also uses `end_image_url`. Use the visible image order. The frame and reference endpoints allow an omitted prompt.
- Reference-to-video accepts up to 10 images, 5 videos, and 5 audio clips in `image_urls`, `video_urls`, and `audio_urls` respectively. Any one modality is sufficient, including audio alone. Omit empty arrays. Deliver all vault media through Bragi Relay HTTPS. Reject PDF inputs and incompatible mode/input combinations before upload.
- Use 1080p, a whole duration of 4–30 seconds, one of six documented ratios, and generated audio on by default. Omit the seed for random results. Keep the optional numeric seed in MCP only.
- Infer text mode without media, first-frame with one image, first-and-last-frame with two images, and reference-to-video with more images or any video/audio. Explicit mode selection overrides inference.
- Keep the 45-minute check window for all modes and legacy task snapshots with the old text route ID.

References: [Text](https://open.higgsfield.ai/models/sand/magi-2/text-to-video/api-reference), [Image](https://open.higgsfield.ai/models/sand/magi-2/image-to-video/api-reference), [Reference](https://open.higgsfield.ai/models/sand/magi-2/reference-to-video/api-reference).

## MAGI-2 (Sand AI)

- Use the existing MAGI-2 entry with an opt-in Sand AI connection. Accept a nonblank prompt for text-to-video or a prompt with one to ten ordered general image references. Do not offer frame roles, audio/video reference files, or an empty prompt through this route.
- Use the native API. Send a text part and optional image URL parts from the established temporary relay. There is no native-asset upload in this route, so URLs do not require parsing numeric asset IDs.
- Store the unmodified string task ID. Poll the saved task rather than resubmitting an ambiguous request. Fetch the returned HTTPS video without the provider credential.

Reference: [Sand AI native generation](https://platform.sand.ai/docs/create-generation/).

## Midjourney

- Register one catalog model, `midjourney`, and use the `version` parameter for `v8.2`, `niji-7`, `niji-8`, or `v9`. Legnext supports V8.2 and Niji 7. APIMart submits `model: midjourney` to `/v1/midjourney/generations` with version `9` or `8.2`, or `7` / `8` with `niji: true`. V9 only supports Fast, with independent HD and Thinking controls.
- Use `versions` on version-specific params and `optionsByVersion` for controls with different options. The panel puts `version` next to the model picker and MCP lists the same provider-scoped versions. Settings migration preserves old provider connections and versions from saved selections. Previously saved canvas selections and MCP `generate` calls using the old IDs still resolve their version.
- Use structured fields for aspect ratio, speed, Raw, HD and available creative controls. APIMart structured values take precedence over matching prompt flags. Turbo is available for niji 7. APIMart runs V8.2 and niji 8 in Fast when Turbo is requested. Hide Early Stop on APIMart.
- Connected vault images use the existing Relay. The Reference type selector sends them as `image_urls` or `sref`. Preserve input order.
- Save the accepted APIMart image task in the task queue. Pause after ten minutes and resume by ID, including on manual recovery of older timeout nodes. Poll `/v1/tasks/{task_id}` and read candidates from `/v1/midjourney/{task_id}`, falling back to the unified result URLs if needed. Save each returned candidate using the actual format and keep the task ID in filenames and retrieval errors. A temporary status failure is retried by querying the same task. The provider results are available for 72 hours.

## Legnext Midjourney V8.2

- For the `v8.2` version of `midjourney`, Legnext injects `--v 8.2` when the prompt does not already contain `--v` or `--version`. The `niji-7` version uses `--niji 7`.
- Legnext accepts model and render controls inside the `/v1/diffusion` `text` field. V8.2 exposes aspect ratio, Standard/2K resolution (`--hd`), stylize, chaos, raw style, stop, and weird controls. It does not expose the rejected `--q` / `--quality` flag.
- Explicit user-authored Midjourney flags win. Detect long and short aliases as complete tokens so `--s` does not collide with `--seed` and `--c` does not collide with `--cref`.
- Completed image tasks prefer the first non-empty URL in `output.image_urls`; use `output.image_url` only as a backward-compatible grid fallback.

## Muse Image (APIMart, unreleased)

- Register `muse-image-ext` as an opt-in APIMart image model. Use the existing `text-to-image` mode for prompt-only generation and for generation with up to nine ordered upstream images.
- Require a trimmed, nonempty prompt and reject non-image media. Share Muse Video's 11 MiB combined original-byte limit and validate the complete reference set before uploading. Use Bragi Relay's returned public asset URLs in canvas order.
- Send only `model`, `prompt`, `n: 1`, optional `image_urls`, and optional `aspect_ratio` to `POST /v1/images/generations`. The existing `aspectRatio` control offers Auto (omit the field), 1:1, 16:9, 9:16, 4:3, 3:4, 3:2, and 2:3. APIMart chooses the pixel dimensions.
- Read `data[0].task_id` and poll `GET /v1/tasks/{task_id}` for the URL in `data.result.images`. Retry transient status errors against that ID. Save one result using the detected image format, normally WebP, even when the URL lacks an extension.

[APIMart Muse Image API contract](https://docs.apimart.ai/en/api-reference/images/muse-image-ext/generation)

## Kling 4.0 long image (APIMart, unreleased)

- `kling-v4-long-image` is the Bragi and APIMart ID. The pairing is opt-in and uses the existing `image-ref-to-image` mode for ecommerce product detail images.
- Require a nonempty trimmed prompt and one to three product images. Preserve the canvas reference order in `image_urls` and use the existing temporary Bragi Relay. Validate the prompt, references, and controls before uploading from the canvas.
- Send `model`, `skill: "ecommerce"`, `prompt`, `image_urls`, `length` (`short`, `medium`, or `long`, default `medium`), and `resolution` (`1K` or `2K`, default `1K`) to `POST /v1/images/generations`. These are the complete request fields.
- Read `data[0].task_id` from submission and `data.result.images[0].url[0]` from the completed `/v1/tasks/{task_id}` response. Save one PNG per request. Resolution sets the width tier and length controls the variable height.

Reference [APIMart Kling 4.0 long image](https://docs.apimart.ai/en/api-reference/images/kling-v4-long-image/generation).

## GPT Image 2.6 (APIMart)

- One opt-in Bragi model, `gpt-image-2.6`. Its APIMart pairing is aggregated: `variant` selects `gpt-image-2.6-flare` (default) or `gpt-image-2.6-sunburst`.
- Both variants submit via `POST /v1/images/generations` and use the shared `GET /v1/tasks/{task_id}` result flow. Send ratio as `size`, resolution as `1k` / `2k` / `4k`, and forward explicit `quality` for both variants.
- Up to 16 ordered reference images use the existing Relay flow. GIF, SVG, masks, markup, and complexity controls are not exposed by this integration.

## Nano Banana 2 and 3 (SVRouter)

- Fixed gateway IDs `sv-nano-banana-2` and `sv-nano-banana-3` use the existing model entries and provider opt-in. Preserve direct Gemini's background control on Nano Banana 3; the gateway does not accept transparency, so hide that control only for SVRouter.
- Submit one image through `/v1/images/tasks` using the selected aspect ratio as `size`, the lowercase resolution tier, and up to 14 ordered image URLs. Nano Banana 2 supports 512 and 1K/2K/4K; Nano Banana 3 offers 1K/2K/4K. Do not fall back to another endpoint if task submission fails.
- Return the accepted task ID to the shared image queue. Query `/v1/images/tasks/{id}` without resubmitting, pause after ten minutes, and allow manual resume after restart. Download the completed HTTPS image without the gateway token and validate the actual image format.

## GPT Image 2.5 (APIMart and SVRouter)

- Bragi model ID: `gpt-image-2.5`, aggregated on APIMart. The upstream ids are `gpt-image-2.5-flare` (faster; everyday generation) and `gpt-image-2.5-sunburst` (editing precision), and the `variant` param picks one — `resolveApimartImageModelId` appends it, defaulting to `flare` for anything unrecognized. The bare `gpt-image-2.5` id is NOT callable, which is exactly why the entry is aggregated and the id editor stays locked.
- The two builds share one endpoint, one request schema, one mode, and one param set, so they are a speed/quality switch inside one model rather than two models. Do not split them back into separate catalog entries.
- A third id, `gpt-image-2.5-ext`, is listed by `/v1/models` with an empty `supported_endpoint_types` and is deliberately not wired.
- `variant` is consumed when building the request and never forwarded: the APIMart image body is an explicit whitelist (`model`, `prompt`, `size`, `resolution`, `n`, optional `quality` / `image_urls`).
- Endpoint: `POST https://api.apimart.ai/v1/images/generations`; task status uses the existing `GET /v1/tasks/{task_id}` poll, and the completed URL is read from `result.images[0].url[0]`.
- The request reuses the GPT Image 2 payload shape: the selected aspect ratio goes in `size` and the size tier goes in `resolution`. `resolution` accepts `1k` / `2k` / `4k` only, so the 2.5 models do not offer the Auto size tier.
- Both 2.5 builds honor `quality`, which adds the `xhigh` and `max` tiers on top of `auto` / `low` / `medium` / `high`. `honorsQuality()` in `apimart.ts` gates the field to the official GPT Image 2 channel plus every `gpt-image-2.5*` id; the non-official `gpt-image-2` route still omits it.
- Reference images ride the existing `image_urls` array through Bragi Relay, capped at 16.

- SVRouter uses the same catalog model, marked aggregated with umbrella ID `sv-gpt-image-2.5`. Its provider resolves the selected variant to `sv-gpt-image-2.5-flare` or `sv-gpt-image-2.5-sunburst` and preserves aspect-ratio `size`, lowercase `resolution`, and `quality`. Never submit the umbrella ID or forward `variant` as an upstream field.
- The pairing uses the existing SVRouter gateway token and asynchronous `/v1/images/tasks` path. APIMart keys remain on the gateway. Adding support does not enable the model, connect the provider, or change an existing active provider automatically.

## Fast H3 Omni (SVRouter Reactor worker)

- Bragi model ID: `fast-h3-omni`; gateway model ID: `sv-fast-h3-omni`. This is distinct from the existing APIMart/Pika MiniMax-H3 model because the Reactor command protocol, supported controls, and GPU-session billing differ.
- Submit to `/v1/videos` and poll `/v1/videos/{task_id}` using the gateway token. Download successful results from the locally derived `/v1/videos/{task_id}/content` endpoint with the same token; never attach it to an upstream or arbitrary response URL.
- Exact clip durations are `5.875`, `8`, `10.125`, `12.25`, and `14.375` seconds, transmitted as numeric `metadata.seconds`. Canvas is `16:9`, `1:1`, `9:16`, or `4:3`; output dimensions are fixed. Seed zero is a valid explicit seed.
- Image-reference generation accepts up to nine images and three ordered audios through temporary HTTPS Relay URLs. Native prompt syntax names refs `<Picture 1>` / `<Audio 1>`. Audio requires an appearance image. First/last frame controls also require appearance references; video references, arbitrary resolution, and cross-session continuation are unsupported.
- The worker owns the upstream Reactor API key and one bounded GPU session per job. The gateway reserves its configured session cap and settles measured GPU seconds; output clip length is a separate value. As of plugin 1.43.0, completed live MP4 validation remains unverified after an upstream GPU execution failure. Offline client tests do not establish gateway deployment or upstream availability.

## HappyWan Prime 4K (Model Studio)

- Keep the existing opt-in Happywan pairing and Model Studio workspace endpoint. The DashScope-only `version` selector maps `standard` to `happywan` and `prime` to `happywan-prime`. Both support 480p, 720p and 1080p without an explicit dynamic range or output format. Without a version, keep the legacy route: Prime at 4K, Standard otherwise.
- Prime-only resolution choices `4k` and `4k-hdr` send `resolution: "4K"` and `output_format: "mp4"`, and request `dynamic_range: "sdr"` and `"hdr"` respectively. Frame modes continue to use Adaptive ratio; do not send separate UHD/DCI codes for them. The existing task polling and file download are unchanged.
- Neither the version selector nor 4K is offered on Pika. No worker, settings migration, or provider switch is required.

## HappyHorse 1.1 (DashScope)

- Bragi model ID: `happyhorse-1.1`, aggregated on DashScope. The canvas mode selects the upstream id inside `DashScopeVideoProvider`: `text-to-video` → `happyhorse-1.1-t2v`, `first-frame` → `happyhorse-1.1-i2v`, `image-ref` → `happyhorse-1.1-r2v`, `video-edit` → `happyhorse-1.0-video-edit`.
- The editing model deliberately stays on 1.0: Alibaba ships no `happyhorse-1.1-video-edit`, and requesting it returns `404 InvalidParameter — Model not exist.` Verify with a probe before "upgrading" that id.
- All four ids post to `POST {baseUrl}/services/aigc/video-generation/video-synthesis` with `X-DashScope-Async: enable` and poll through the shared `GET {baseUrl}/tasks/{task_id}`, so HappyHorse reuses Wan's `checkStatus` and download path unchanged.
- The model, endpoint URL, and API key must belong to the same region. The DashScope base URL in provider settings decides the region; cross-region calls fail.
- `resolution` is `480P` / `720P` / `1080P` (default `1080P`) except video editing, which accepts `720P` / `1080P` only — expressed as an `optionsByMode` override rather than a second model.
- `ratio` (9 values, default `16:9`) applies to t2v and r2v only: i2v derives the frame from the input image and video editing follows the source clip. `duration` is 3-15s (default 5) for t2v / i2v / r2v; video editing follows the source clip length. `audio_setting` (`auto` / `origin`) is video-edit only. `watermark` is always sent as `false`.
- Reference limits: i2v takes exactly one `first_frame`; r2v takes 1-9 `reference_image` entries; video editing takes exactly one `video` plus 0-5 `reference_image` entries. Reference media is delivered as Bragi Relay HTTPS URLs (DashScope's `defaultRefDelivery`).
- HappyHorse 1.0 T2V / I2V were TokenRouter-only entries and are fully removed — catalog, TokenRouter payload branch, and stale `modelPrefs` / `modelOrder` / `apiModelIdOverrides` keys (settings schema 13).

## APIMart Omni-Flash-Ext

- Endpoint: `POST https://api.apimart.ai/v1/videos/generations`.
- Model ID: `Omni-Flash-Ext`.
- Task status: `GET https://api.apimart.ai/v1/tasks/{task_id}`.
- Supported video modes in Bragi: text-to-video, first-frame image-to-video, three-image reference fusion, and one reference video.
- All APIMart reference media must be sent as Bragi temporary relay URLs. Data URIs and external URLs must be uploaded or re-uploaded with `uploadRef` before they are assigned to `image_urls` or `video_urls`.
- Reference image count must be 0, 1, or 3. Two images are rejected by the provider.
- Reference video count must be 0 or 1. When `video_urls` is present, omit `duration`.
- Supported duration values are 4, 6, 8, and 10 seconds.
- Supported resolution values are `720p`, `1080p`, and `4k`.

## APIMart Muse Video

- Enable `muse-video-ext` explicitly and connect it to APIMart. The Bragi and APIMart model IDs are both `muse-video-ext`.
- `text-to-video` takes a prompt with zero media inputs. `image-ref` takes a prompt and 1–9 ordered images. The single-node Canvas generator and MCP default to `image-ref` when images are connected, including one or two images. The payload uses `image_urls` for every image. Video, audio and PDF references fail before upload.
- Check the sum of the original image bytes against 11 MiB before any upload. Prepare the entire set through the shared PNG/JPEG normalization helper and send only the ordered public URLs returned by Bragi Relay.
- Send a trimmed, required `prompt`, a whole-number `duration` from 2 to 10 seconds (default 10), and `resolution: "720p"`. Output always includes audio. The request omits any audio setting. `aspect_ratio` supports `1:1`, `16:9`, `9:16`, `4:3`, `3:4`, `3:2`, and `2:3`. Auto omits the field.
- Submit once to `POST /v1/videos/generations` and read `data[0].task_id`. Use the existing APIMart status check, video attachment and task recovery flow for the accepted task.

[APIMart Muse Video generation](https://docs.apimart.ai/en/api-reference/videos/muse-video-ext/generation)

## APIMart MiniMax-H3

- Bragi model ID: `minimax-h3`; APIMart model ID: `MiniMax-H3`.
- Submit with `POST https://api.apimart.ai/v1/videos/generations`; poll with `GET https://api.apimart.ai/v1/tasks/{task_id}` and read the completed URL from `result.videos[0].url`.
- Supported Bragi modes are `text-to-video`, `first-frame`, `first-last-frame`, `image-ref`, and `video-ref`. APIMart infers its upstream mode from the submitted reference fields; do not send a `mode` field.
- `first-frame` and `first-last-frame` use `first_frame_image` / `last_frame_image`. They require exactly one or two ordered images, ignore aspect ratio, and cannot include reference image/video/audio fields.
- `image-ref` sends up to 9 images in `image_urls` and may add up to 3 `audio_urls`. `video-ref` sends up to 3 `video_urls` and may combine them with up to 9 images and 3 audios. Audio cannot be the only reference modality.
- Every image, video, and audio reference must be re-uploaded through Bragi Relay. The APIMart request receives only temporary HTTPS URLs; never send data URIs or arbitrary external URLs directly.
- Prompt is required in every mode and must not exceed 7000 characters. Duration is a whole number from 4 through 15. Resolution is `2K` or `768P`.
- Ratios are `21:9`, `16:9`, `4:3`, `1:1`, `3:4`, and `9:16`. `adaptive` is accepted for reference generation; text-to-video normalizes it to `16:9`, while frame-controlled modes omit the field.
- `watermark` is a boolean and defaults to `false`. Webhooks are intentionally not exposed in the canvas model because Bragi's persistent task queue already owns completion tracking.

## BytePlus Seedream 5.5 and Seed Audio 1.5

- Both use the Singapore ModelArk API key. Seedream 5.5 uses `dola-seedream-5-5-261028` on `/api/v3/images/generations`; Seed Audio 1.5 uses `dola-seed-audio-1-5-261128` on `/api/v3/contents/generations`. The separate Seedance endpoint override applies only to Seedance.
- Seedream 5.5 sends explicit pixel dimensions, accepts up to 10 ordered image references, and returns one image. `background: transparent` requires PNG. Use the catalog identity for request capabilities so a custom inference endpoint ID keeps the same controls. UHD is capped at 8,294,400 pixels.
- Seed Audio uses a synchronous request. Create audio supports text alone, one character image, up to six voice samples, or one video with optional voice samples. Dubbing takes one video and a target language with an empty prompt. Stem separation takes one audio file and a prompt describing the tracks. Local references are delivered through Bragi Relay. Bragi saves the returned audio tracks as WAV or MP3.
- SVRouter offers both models as `sv-seedream-5.5` and `sv-seed-audio-1.5`. The gateway holds the ModelArk key; Bragi sends only the gateway token. Adding the route does not enable either model or change an existing active provider.
- SVRouter Seedream 5.5 sends the same explicit size, `background`, and `output_format` as the direct route (`seedream55Options`), so UHD and transparency work the same way. Reference images go through Bragi Relay. The gateway turns watermarks off.
- SVRouter Seed Audio sends the direct BytePlus body with the gateway model ID to `POST /v1/audio/tasks`, because dubbing runs longer than the gateway's proxy timeout allows for a synchronous response. It polls `GET /v1/audio/tasks/{id}` every five seconds for up to 40 minutes and saves a completed task's `result` exactly like a direct BytePlus response. Polling stays inside the generation call because one result can hold several files, which the task queue cannot apply; restarting Obsidian or redeploying the gateway during a long job loses that job, as a restart does on the direct route. A failed task shows `Seed Audio 1.5: code — message`; `gateway_restarted` means a gateway deploy cut the job off and the gateway refunded it.
- The video toolbar's **Dubbing** and **Separate the soundtrack** actions use the active provider of Seed Audio 1.5, BytePlus or SVRouter.

## BeatAPI (opt-in)

- Check the key with `GET /v1/models`. Use Bragi Relay HTTPS references. Seedream 5.5 accepts up to ten reference images and generates 1K, 1.5K or 2K output without background or format controls. Seedance 2.6 uses the existing modes without a format selector or Draft.
- Seedance 2.6 accepts explicit 4–30 second durations (5 seconds by default); edit keeps the source duration and omits the duration field. Extension length means added seconds, not the full source plus extension.
- Save the original serialized request and fresh idempotency key in the private pending-task record before POST to either task endpoint. Retry only the identical request before the 24-hour window expires, with the same connection. After acceptance, discard the original body, retain the returned provider task ID, and use GET for status checks. A new intentional generation gets a new key. After ten minutes the queue pauses until the user selects **Resume checking**. Result downloads do not send the API key.

## BytePlus Seedance 2.6

- Bragi model ID: `seedance-2.6`; ModelArk model ID: `dreamina-seedance-2-6-261215`. Providers: BytePlus, SVRouter (`svnewapi`, gateway model `sv-seedance-2.6`) and BeatAPI. Existing opt-in and BytePlus custom endpoint controls apply. See the [official ModelArk guide](https://docs.byteplus.com/en/docs/modelark/seedance-2-6).
- Shares the Seedance 2.5 input roles, mode constraints, native asset or relay delivery, and 30-image / 10-video / 10-audio limits. Reference clips have a combined 30-second limit for video and a separate 30-second limit for audio, enforced by ModelArk.
- Output is 720p, 1080p, or 4K; neither 480p nor Draft is supported. MP4 and MOV are available; MP4 at 1080p and 4K uses 10-bit HEVC. Duration is Auto or 4–30 seconds.
- Seedance 2.6 Flash is a separate opt-in BytePlus model (`seedance-2.6-flash`, `dreamina-seedance-2-6-flash-261215`) with 480p, 720p, and 1080p (10-bit HEVC at 1080p), no 4K or Draft, and limits of 10 images, 5 videos, and 5 audio clips. It uses the same modes, format, task-type routing and duration constraints. Accepted tasks use the existing persistent queue with a ten-minute check window.
- The Seedance 2.6 series explicitly sets `omni_reference_task_type`: `reference` for reference modes, `edit` for video edit, and `extend` for video extend. Use distinct edit or extension wording in the prompt. Frame and edit/extend modes use Adaptive ratio, and edit uses Auto duration.
- SVRouter sends the same gateway body as `sv-seedance-2.5`: `mode`, `images`/`audios`/`videos` and `metadata` (`genMode`, `ratio`, `duration`, `resolution`, `generate_audio`, `output_format`, `watermark: false`). The gateway sets `omni_reference_task_type` from the mode exactly like the direct BytePlus path, rejects 480p and Draft with a 400 before charging, and bills BytePlus list price on the returned tokens. Face-bearing references use the gateway asset flow, as on 2.5.

## Volcengine and BytePlus Seedance 2.5

- Bragi model ID: `seedance-2.5`; Volcengine model ID: `doubao-seedance-2-5-260628`; BytePlus model ID: `dreamina-seedance-2-5-260628`.
- Native Seedance requires the catalog identity supplied by the generation dispatcher. Opaque BytePlus inference endpoint IDs must preserve the selected Seedance model's modes, reference limits, duration rules, and output format; a missing identity fails before provider submission rather than guessing from the API ID. The request's `model` continues to use the configured API ID unchanged.
- Volcengine submits to `POST https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks`. BytePlus defaults to `POST https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks`, and its provider settings can override the complete Seedance task endpoint for Seedance 2.0, 2.0 Fast, and 2.5. Both poll by appending `/{task_id}` to the configured task endpoint through the existing `SeedanceProvider`.
- Supported Bragi modes are text-to-video, first-frame, first-last-frame, image reference, video reference, video extension, and video edit. First-frame inputs use `role: first_frame`; the second image in first-last-frame uses `role: last_frame`; multimodal references use `reference_image`, `reference_video`, and `reference_audio`.
- Multimodal limits are 30 images, 10 videos, and 10 audio clips (50 references total). Audio-only reference input is supported through `video-ref` mode.
- Duration defaults to Auto (`-1`) and accepts `-1` or 4–30 seconds. Video edit only accepts `-1`. Ratio defaults to `adaptive`; first-frame, first-last-frame, video-extend, and video-edit only accept `adaptive`. Text/reference generation also accepts `16:9`, `4:3`, `1:1`, `3:4`, `9:16`, and `21:9`.
- Output resolution is 480p, 720p, or 1080p. Output format is MP4 or MOV; preserve a `.mov` extension when the completed task returns a MOV URL.
- Volcengine sends local reference media through temporary HTTPS relay URLs and passes manually bound `bytedance` `asset://` IDs through unchanged. With BytePlus native asset credentials, reference media uses the existing `asset://` flow; without those credentials, Bragi falls back to relay URLs. Face-containing media may still require a provider-approved asset.

## Volcengine and BytePlus Seedream 5.0 Pro / Flash

- Bragi model IDs: `seedream-5.0-pro` and `seedream-5.0-flash`. Volcengine IDs: `doubao-seedream-5-0-pro-260628` and `doubao-seedream-5-0-flash-260915`. BytePlus IDs: `dola-seedream-5-0-pro-260628` and `dola-seedream-5-0-flash-260915`. Use `GET {host}/api/v3/models` to confirm IDs, because the prose name is not callable. A `404 ModelNotOpen` response means the account has not activated that model. Like every Volcengine / BytePlus entry, both keep the model ID editable for custom `ep-...` endpoints.
- Both go through `SeedreamProvider` on `POST {host}/api/v3/images/generations`. They make one image from text plus 0–10 reference images, and more than 10 returns `400 InvalidParameter`. Older Seedream models accept 14.
- Never send `sequential_image_generation`: Pro and Flash reject it with `400 InvalidParameter`. Leaving it out is equivalent to `disabled` for Lite, 4.5 and 4.0. Streaming and web search are unsupported too.
- `resolution` is `1K` / `1.5K` / `2K` (default `2K`). Explicit pixel sizes must stay within 921,600–4,624,220 total pixels. 1K and 1.5K use the documented Pro / Flash table in `SEEDREAM_SIZE_MAP`. The shared 2K row, which Lite and 4.5 also use, stays under the Pro / Flash ceiling. One map therefore works for custom `ep-` endpoint IDs without model detection.
- Only Pro accepts `optimize_prompt_options.mode = fast`, exposed as the `optimizeMode` Speed param. Flash accepts only `standard` and returns `400` for `fast`. `standard` is the upstream default, so Bragi omits the field unless Fast is selected.
- SVRouter offers both as `sv-seedream-5.0-pro` and `sv-seedream-5.0-flash` with the same sizes. It sends `optimize_prompt_options` only for Pro with Fast selected, which the gateway forwards. Reference images go through Bragi Relay. The gateway serves both synchronously from BytePlus, so there is no task ID to resume. Adding the route does not enable either model or change an existing active provider.
- Every Seedream 5.x model returns JPEG unless `output_format` is set. The provider names the saved file after the returned bytes (`.jpg` / `.png`).
- Layer decomposition (`layer_decomposition`, which returns a base image plus up to 16 layers) and transparent `background` output are not wired. They need multi-output canvas placement and alpha-only input validation.

## Kling 3.0 Omni

- Bragi model ID: `kling-3.0-omni`; upstream model ID on both providers: `kling-v3-omni`.
- Native Kling endpoint: `POST /v1/videos/omni-video`; Bragi tries the existing global `https://api.klingai.com` region first and falls back to the documented Beijing host when the AK is not registered globally. Task polling probes both regional hosts.
- APIMart endpoint: `POST https://api.apimart.ai/v1/videos/generations`; task status uses `GET /v1/tasks/{task_id}`.
- Supported modes are text-to-video, first-frame, first-last-frame, image reference, feature-video reference, and base-video edit.
- Native Kling uses `image_list` entries with `first_frame` / `end_frame`; APIMart uses `image_with_roles` with `first_frame` / `last_frame`.
- Reference-image mode adds missing `<<<image_N>>>` tokens so every ordered canvas image participates. Native Kling accepts up to 7 images without a video and 4 with either a feature or base video; APIMart feature-video mode accepts at most one first-frame image.
- Video reference maps to `video_list.refer_type = feature`; video edit maps to `base` and may combine the base video with ordinary reference images (`image_list` on Kling, `image_urls` on APIMart). Video edit adds missing image tokens, omits duration/aspect ratio, disables generated audio, and follows the source clip duration.
- Duration is an integer from 3 through 15. Quality values are `std`, `pro`, and `4k`. Generated audio is unavailable when `video_list` is present.
- Keep the generator bar compact: expose duration, ratio, quality, the mode-relevant audio control, and a `Multi shots` / `Single shot` toggle. `Multi shots` is the default and maps to intelligent splitting (`multi_shot = true`, `shot_type = intelligence`). Advanced callers may still pass custom `multi_prompt` shot lists and `element_list` directly.

## Pika Kling

- Base URL: `https://api.dev.pika.art`. Authenticate every request with the configured Pika key in the `X-API-Key` header.
- Bragi Kling 3.0 maps to Pika `kling-3.0`. Text-to-video and first-frame generation route through `/v1/media/kling/kling-3.0/text-to-video` and `/v1/media/kling/kling-3.0/image-to-video`; motion control uses `/v1/media/kling/kling-3.0/motion-control`.
- Pika does not expose Bragi's Kling 3.0 quality selector or first-last-frame generation, so hide the quality selector for this provider.
- Pika does not list a compatible Kling 3.0 Omni model, so Bragi does not expose Pika for Kling 3.0 Omni.
- Send Pika reference images and videos as Bragi temporary Relay HTTPS URLs.
- Poll all submitted tasks through `GET /v1/media/jobs/{id}`. On completion, use `output.video.url`, falling back to `GET /v1/media/jobs/{id}/content` when the status payload omits the content URL.
- Do not add Pika Kling O1 or map it to an existing Bragi model: Pika exposes it only as video-to-video and Bragi has no exact catalogue match. Pika also has no exact Kling 2.6 mapping.

## Pika MiniMax-H3

- Keep the stable Bragi model ID `minimax-h3`. Pika's `minimax/h3` entry is aggregated because the selected mode routes to `/v1/media/minimax/h3/text-to-video`, `/image-to-video`, or `/reference-to-video`.
- The provider connection check uses Pika's free `GET /billing/balance` endpoint, which verifies the key without creating a billable job.
- `text-to-video` sends `ratio` (Adaptive maps to `16:9`). `first-frame` and `first-last-frame` send exactly one or two ordered `first_frame_image` / `last_frame_image` URLs and omit `ratio`. `image-ref` requires images and no videos. `video-ref` accepts video references with optional image/audio, or audio-only references, through the reference endpoint.
- Pika accepts up to 9 images, 3 videos, 3 audio clips, and 12 files total. Reference videos may total at most 15 seconds; Pika validates their durations. Prompt citations use `@Image1`, `@Video1`, and `@Audio1`. Bragi relays every local reference image/video/audio to HTTPS before submission.
- Duration is 4–15 whole seconds; resolution is `768P` or `2K`; reference ratio also allows Adaptive. Map Bragi `watermark` to Pika `aigc_watermark`. Optional advanced `seed` is -1 through 4294967295. Use Pika's existing job polling and MP4 download path.

## Pika Happywan and MAGI-2

- Happywan is a new opt-in model (`happywan`), not an alias for HappyHorse. Pika's `alibaba/happywan/reference-to-video` endpoint accepts an ordered per-type list in `reference_image_urls`, `reference_video_urls`, and `reference_audio_urls`. Use `Image 1`, `Video 1`, and `Audio 1` for prompt references. Bragi requires a prompt and at least one reference for this canvas mode.
- Happywan allows up to 50 images, 10 videos, and 10 audio files; video and audio each total up to 45 seconds, with a two-second minimum per clip. Output length is 2–45 whole seconds or Auto, resolution is 480p/720p/1080p, and ratio defaults to Adaptive. Map audio to `audio`; watermark is an advanced parameter.
- MAGI-2 retains `magi-2` and its existing Higgsfield route. Pika's opt-in `sand-ai/magi-2` maps text, frames, and references to `text-to-video`, `image-to-video`, and `reference-to-video`. Frames use `image_url` and optional `end_image_url`; ordered references use `image_urls`, `video_urls`, and `audio_urls` with `@Image1`, `@Video1`, and `@Audio1` citations. Keep one and two explicitly selected reference images as references, not frame controls.
- Pika MAGI-2 uses `ratio` and `generate_audio` in all modes; output duration is 4–30 whole seconds, and output is 1080p. The prompt is optional for frames and references. Limit references to 10 images, 5 videos, and 5 audio clips; video and audio each total up to 30 seconds, with a two-second minimum per clip. Use MP4/MOV for video, WAV/MP3 for audio. Neither model accepts PDF generation inputs.
- Use configured Pika credentials, existing temporary Relay for media, and the shared Pika submit, poll, and download path. Never infer account availability from catalog metadata alone. Source: Pika API PDFs attached to [#185](https://github.com/nextbound/bragi-canvas/issues/185) and [#186](https://github.com/nextbound/bragi-canvas/issues/186).

## SuChuang Gemini Omni

- Endpoint: `POST https://api.wuyinkeji.com/api/async/video_google_omni`.
- Result status: `GET https://api.wuyinkeji.com/api/async/detail?id={task_id}`.
- Send the API key as both `Authorization` and `key` query parameter because the provider docs show both auth paths.
- Map Bragi `resolution` + `aspect_ratio` to SuChuang `size`: `1280x720` / `720x1280` for 720p, `1920x1080` / `1080x1920` for 1080p.
- SuChuang does not document 4K output for this endpoint. Reject `4k` clearly instead of silently downscaling.
- SuChuang reference images must be sent as Bragi temporary relay URLs in the comma-separated `images` field, capped at 7 images.
- SuChuang does not support reference videos for this endpoint.
- Treat status `0` / `1` as pending, `2` as success, and `3` as failure.

## Seedance 2.5 Draft Mode (BytePlus 1.44.0; SVRouter 1.46.0)

BytePlus and SVRouter extend the existing `resolution` parameter through `providerOverrides` with `draft`. BytePlus also offers `4k` for direct generation. Other providers and Seedance versions keep their current choices. The default remains `720p`; ordinary `480p` is not a draft. Submission maps `draft` to `resolution: "480p"` plus `draft: true`, retaining the normal generation controls.

The accepted task snapshot carries `seedanceDraft`; completion stores the validated marker as `bragiSeedanceDraft` on the video file node. It contains the provider, catalog model, task ID, original API model ID, local submission timestamp, and output format. It contains no credentials. Task restoration and result-save retries retain this marker.

### BytePlus

When Seedance 2.5 is enabled and its active configured provider is BytePlus, a marked BytePlus video node offers **Generate 1080p** and **Generate 4K**. The action creates a separate normal placeholder connected to the draft, retains the source, and uses the current BytePlus configuration with the original task and API model IDs. It submits only `model`, `content: [{ type: "draft_task", draft_task: { id } }]`, `resolution: "1080p"` or `"4k"`, `output_format`, and `watermark: false`. It must not resend prompt, references, duration, ratio, seed, audio, or task-type fields. Pending submissions for the same source are deduplicated; completed outputs have no draft marker.

BytePlus owns draft validity (14 days for newly created drafts; see the provider guide for legacy drafts) and account/model validation. Do not gate the action using the local timestamp or store an API key/account fingerprint in the canvas. Rejections use ordinary failed placeholders and error details. Draft and final generations are billed separately. The final action is UI-only; MCP uses the existing `generate` tool with `params.resolution: "draft"` to make drafts.

### SVRouter

SVRouter (`svnewapi`, gateway model `sv-seedance-2.5`) offers the same `draft` choice through its own `providerOverrides` entry. A draft sends `metadata.draft: true` with `metadata.resolution: "480p"`; the gateway marks the task as a draft. The stored marker uses `providerId: "svnewapi"` and the gateway's public task ID. **Generate 1080p** sends only `model` and `metadata: { draft_task_id, resolution: "1080p", output_format, watermark: false }`. The gateway checks ownership, success status and model, then builds the upstream `draft_task` request; it rejects prompt, references, duration, ratio, seed, audio and raw `draft_task` content, so the plugin must not send them.

A draft can only be finalized on the provider that created it: the action requires the marker's provider to remain configured for Seedance 2.5, even if a different provider is selected by default.

Reference: [BytePlus Draft Mode](https://docs.byteplus.com/en/docs/ModelArk/seedance-2-5).

## Wan 3.0 Prime and Vidu Q4 Preview (unreleased)

Wan retains the stable catalog ID `wan-3.0`. DashScope is aggregated: `variant: standard` (the default) routes to `wan3.0-video`; `variant: prime` routes to `wan3.0-video-prime`. Both use the existing five modes and video-synthesis endpoint. Persist the actual API model ID in the accepted task snapshot. A Singapore workspace endpoint and same-region key are required for international accounts.

Vidu Q4 Preview is an opt-in APIMart pairing: catalog ID `vidu-q4-preview`, API ID `viduq4-preview`, submission at `/v1/videos/generations`, polling at `/v1/tasks/{id}`. It exposes only `first-frame` and `image-ref`:

- First-frame requires exactly one image and no audio. The prompt may be empty; omit it and `aspect_ratio` when appropriate. Send `first_frame_image` explicitly.
- Image-ref requires a prompt and 1–15 images, with up to three MP3 clips of 3–12 seconds each. Send every image through `image_with_roles` with `role: reference_image`, including a single image. Send audio in `audio_urls`. The provider validates audio duration; local checks reject non-MP3 audio and files larger than 50 MB.
- Duration is 3–16 whole seconds; resolution is 540p, 720p, 1080p, 2K, or 4K. Audio defaults on; `false` requests silent output. Seed 0 requests randomness. Only image-ref exposes ratio.
- Validate mode and reference combinations before uploading or submitting. Video and PDF references, end frames, and text-only generation are unsupported. Local references use the existing temporary Relay.
- For Vidu, UI, core generation, and MCP allow empty prompts only in first-frame with exactly one image and no other media. Kling 4.0 retains its separate frame-mode exceptions. MCP infers Vidu's mode from references when omitted; other models retain their existing first-mode default. Explicit mode selection takes precedence.

Sources: [Wan 3.0 API](https://www.alibabacloud.com/help/en/model-studio/wan3-video-generation-api-reference), [Wan Prime](https://www.alibabacloud.com/help/en/model-studio/wan3-0-video-prime), [APIMart Vidu](https://docs.apimart.ai/en/api-reference/videos/vidu-q4-preview/generation).

## Kling 4.0 (APIMart)

- Keep Bragi ID `kling-4.0` with APIMart ID `kling-v4`. Submit to `/v1/videos/generations`, poll the existing `/v1/tasks/{task_id}` endpoint, and download through the shared APIMart path.
- Offer text, first-frame, first-last-frame, independent `keyframes`, image reference, video/audio reference, editing, and extension. Keep the mode selector explicit; image count must not override a selected frame workflow.
- `parseKlingKeyframes` converts `[Keyframes]` entries into `first_frame`, `keyframe`, and optional `last_frame` roles. The first ordinary entry starts the video. Only the final entry may be bracketed as `[@ImageN]`; permit at most one. Preserve line order, allow blank descriptions/full-width colons, and remap prompt citations to submission order. Do not forward the structural markers as a substitute for image roles.
- Snapshot image bindings before submitting and reject changed numbered references until the user explicitly binds reviewed thumbnails. Capture the ordered input paths before asynchronous preparation. Repeated frame references can reuse an image for a loop.
- First-frame and first-last-frame allow an empty prompt across the generator, batch path, and MCP. Keyframes needs its structural block; descriptions can be empty. Other workflows require combined prompt text. Validate malformed frame requests before creating a placeholder or uploading assets, and keep generator errors visible.
- Duration is 3–30 whole seconds, resolution 720p/1080p, and every output has stereo audio. Editing uses `edit_duration` with Source length by default. Ratios default to Auto; extension always inherits source framing and omits `audio_setting`.
- References allow ten images, five videos totaling at most 30 seconds, three audio clips of 5–30 seconds each, and fifteen files overall. Editing requires one source video of at least three seconds and may add reference images; upstream trims beyond 30 seconds. Extension requires one source video plus at most one target last-frame image and returns the original followed by the new segment.
- Probe local media metadata on an unattached element created with global `createEl`, not `Document.createEl` (which appends a new document root). Upload image/video/audio through Bragi Relay. Reject unsupported V3 controls and audio-off fields.
- Run `npm run test:kling4` for offline coverage. `scripts/verify-kling4-live.mjs` is an explicit billable acceptance runner for a dedicated synthetic QA vault, and is deliberately excluded from `npm test`.

## Muse Video 2.0 Ext (APIMart)

Keep the opt-in catalog and API ID `muse-video-2-ext` separate from legacy `muse-video-ext`. Use explicit generation types: `text_to_video`, `first_frame` (one image), `first_last` (two images ordered opening then ending), and `reference` (1–10 images). Require a prompt in every mode, submit 4–30 whole seconds, use the 720p target, and accept Auto or the eight documented ratios. Audio defaults on; send the boolean `generate_audio`. Local image inputs use the same validated Bragi Relay path and 11 MiB combined original-file limit. Video, audio and PDF inputs, editing and extension are not exposed in Bragi. Use one idempotency key per submission and reuse the standard APIMart task poll. Do not change legacy request defaults.

Source: [APIMart Muse Video 2.0 Ext API](https://docs.apimart.ai/en/api-reference/videos/muse-video-ext/generation).

## PixVerse V7 (APIMart)

The opt-in PixVerse V7 entry sends model ID pixverse-v7 to the existing async APIMart video endpoint. Text input requires a prompt and no media; first-frame sends exactly one image and follows its framing. Fusion accepts image, video, and audio references. Explicitly select reference-to-video to use one image as a reference rather than a first frame. Use @Image1, @Video1, and @Audio1 to address the ordered media. Fusion with images or video needs a prompt; audio-only Fusion does not. Auto omits the ratio and lets the provider choose the mode-specific default. Select 3–60 whole seconds, 480p through 2K, and optional output audio. Local references use the temporary Bragi Relay. Each clip must be at least 3 seconds and total at most 30 seconds per media type.

Source: [APIMart PixVerse V7](https://docs.apimart.ai/en/api-reference/videos/pixverse-v7/generation).

### MachGen MAGI-2 and MAGI-2.5

MachGen is an opt-in provider. Use the exact catalog IDs `Magi-2` and `Magi-2.5`, not the Sand AI, Pika, or Higgsfield IDs. The authenticated models endpoint confirms 540p/720p/1080p for MAGI-2 and 1080p for MAGI-2.5. Lower tiers require a nonempty prompt, a fixed 4–30 second duration, and an image for adaptive ratio. Smart duration uses -1 at 1080p. T2V has no references, I2V has one or two source frames, and R2V accepts ordered image/video/audio references with optional named subject indices. Only 1080p I2V permits an empty prompt. MAGI-2 supports 10 images, 5 videos, and 5 audio clips; MAGI-2.5 supports 50/10/10. Both use authenticated task polling and the canonical asset endpoint. Never automatically resubmit an unconfirmed generation. Do not expose credentials in URLs, logs, or public docs.

Provider API: https://www.machgen.ai/docs/rest_api/models/magi-2 and https://www.machgen.ai/docs/rest_api.

MAGI-2.5 image references are limited to 16 million pixels per image. Before relay upload Bragi downsizes only over-limit image references proportionally, using temporary encoded bytes, without changing the original vault file. MAGI-2 and other routes retain existing reference preparation.
