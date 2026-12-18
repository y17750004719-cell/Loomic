import { OpenAIImageProvider } from "../../../apps/server/src/generation/providers/openai-image.js";

export const ONE_PIXEL_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
export const ONE_PIXEL_PNG_URL = `data:image/png;base64,${ONE_PIXEL_PNG}`;

export function openAIImageProviderFixture(
  fetch: typeof globalThis.fetch,
  options: Omit<
    NonNullable<ConstructorParameters<typeof OpenAIImageProvider>[2]>,
    "fetch"
  > = {},
  baseURL = "https://relay.test",
  apiKey = "fixture",
) {
  return new OpenAIImageProvider(apiKey, baseURL, { ...options, fetch });
}
