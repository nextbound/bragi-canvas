# Estimated generation cost

The result node's Information panel displays an approximate total for one
generation request, not per output and not the time spent waiting. All results
of a single request share the same saved amount. It is not a billing ledger:
discounts, free quotas, regional/account pricing, retries and settlement can
differ. Older results are not retroactively priced from current model settings.
Unknown, invalid or incomplete estimates are hidden.

The plugin captures a list-rate estimate at submission, persists it through
polling/recovery, and prefers a documented completed-task cost or measured-token
estimate if available. No separate billing calls, credentials, prompts, URLs
or raw accounting responses enter canvas metadata. Custom model IDs are not
priced using the catalog default. Values retain the provider's currency.

## Verified sources (2026-12-30)

- APIMart: [public pricing catalog](https://api.apimart.ai/api/pricing/models/all),
  [account pricing](https://docs.apimart.ai/en/api-reference/account/request-logs),
  [Seedance billing](https://docs.apimart.ai/en/api-reference/videos/seedance-2-5/generation).
  Public standard-account discounted fixed prices for explicitly mapped routes;
  completed task data.cost when present. Token-priced GPT 5.5 uses public
  input, cached-input and output tiers.
- BeatAPI: [task usage](https://docs.beatapi.io/api-reference/video-api/seedance-2-6).
  Read data.usage.credits_settled in USD only on successful completion.
- Pika: [job response and pricing](https://dev.pika.art/models/alibaba/happywan/text-to-video),
  [MAGI-2 prices](https://dev.pika.art/models/sand-ai/magi-2). Read terminal
  billing.charge_micro_usd, in millionths of a dollar.
- Black Forest Labs: [settled task cost](https://docs.bfl.ai/api-reference/utility/get-result),
  [credit conversion](https://help.bfl.ai/articles/7986977817-what-are-the-costs-associated-with-using-our-models).
- BytePlus: [ModelArk rate card](https://console.byteplus.com/ark/region:ap-southeast-1/docs/model-pricing).
  Seedream output pixel tier plus applicable input image fees; Seedance uses
  returned completion tokens and the captured list-rate tier, including input
  video. Temporary promotional discounts are excluded.
- Volcengine: [Ark rate card](https://console.volcengine.com/ark/region:cn-beijing/docs/model-pricing).
  CNY is kept separate from BytePlus USD. Only exact known model IDs.
- Alibaba Model Studio: [Happywan](https://docs.modelstudio.console.alibabacloud.com/en/model-studio/happywan),
  [Happywan Prime](https://docs.modelstudio.console.alibabacloud.com/en/model-studio/happywan-prime),
  [Wan and HappyHorse prices](https://docs.modelstudio.console.alibabacloud.com/en/model-studio/model-pricing).
  International endpoint only; other deployment scopes cannot inherit those
  rates. Input-video and output-video costs are separate where documented.
- MachGen: [pricebook](https://www.machgen.ai/pricing),
  [MAGI-2](https://www.machgen.ai/docs/rest_api/models/magi-2). MAGI-2 uses the
  published pre-promotion output tier; MAGI-2.5 adds paid video references.
- Sand AI: [real-time MAGI-2 rate](https://platform.sand.ai/docs/model-pricing/).
- Google Gemini: [pricing](https://ai.google.dev/gemini-api/docs/pricing).
  Nano Banana 3, 2 and Pro use explicit response token counts by modality,
  including thinking; inconsistent or absent modality usage is not guessed.
- OpenAI: [GPT-5.5](https://developers.openai.com/api/docs/models/gpt-5.5),
  [standard pricing](https://developers.openai.com/api/docs/pricing).
  Use actual input/output and cached tokens for the explicit context tier.
- Anthropic: [standard rate card](https://platform.claude.com/docs/en/about-claude/pricing?m=1).
  Claude Sonnet 4.6 and Opus 4.7 use direct API input/output counters.
- fal: [Grok Imagine Image](https://fal.ai/models/xai/grok-imagine-image),
  [sound effects](https://fal.ai/models/fal-ai/elevenlabs/sound-effects/v2).
  Only supported, exact request shapes are priced.
- Sonilo: [rates](https://platform.sonilo.com/pricing),
  [billing floor](https://platform.sonilo.com/docs/api).

## Maintenance

When adding a model/provider, verify its own price and unit rather than using
another reseller's pricing. Use completed request usage when possible. Handle
resolution, version, references, count, audio settings, context/tokens, and
auto-duration accurately. Add a regression example and date the sources.
Subscription/enterprise/custom pricing without a verified conversion, unknown
model IDs, and unavailable usage remain hidden. Pricing must never change the
generation payload or prevent generation.
