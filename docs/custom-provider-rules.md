# Custom provider model rules

Custom connections keep their own URL, credentials, protocol and original model IDs. `modelRules[modelId]` optionally selects a category, an official `baseModel` whose parameter rules apply, and Gemini thinking support. The original ID is still sent to the gateway. Official-domain checks do not gate these capabilities.

- `packages/shared/src/providers/openai-image.ts`: GPT Image quality, size, fidelity and reference-count rules. OpenAI-only request fields live under `providerOptions.openai`; exact `size` overrides the resolution presets without resizing the specified dimensions.
- `packages/shared/src/providers/gemini.ts`: Gemini image ratios, resolution labels, dimensions and chat thinking defaults. Unsupported explicit ratios are reported, rather than rounded. Gemini 2.5 Flash Image omits `imageSize`; Gemini 3.1 Flash Image maps `0.5k` to `512`.
- Model discovery follows Gemini `nextPageToken` and exposes only whitelisted metadata. Importing selected models preserves explicit context overrides and can initialize absent token limits and thinking support from that metadata. OpenAI `/models` does not supply a complete parameter schema.
- The canvas, Agent tools and queued requests dispatch through the same provider rules. Older canvas parameters remain editable when incompatible with a newly selected profile.

Official references checked on 2026-11-09:

- https://developers.openai.com/api/docs/guides/image-generation
- https://developers.openai.com/api/reference/resources/images/methods/generate
- https://developers.openai.com/api/reference/resources/images/methods/edit
- https://aistudio.google.com/api-reference/generate-content
- https://aistudio.google.com/docs/image-generation
- https://aistudio.google.com/api-reference/models

This change does not add video protocols, image masks, multiple generated outputs, image streaming, or Google's Interactions API. Relay implementations can differ from the selected official profile; choose a reference model that matches the gateway's documented contract.
