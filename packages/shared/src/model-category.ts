export function classifyModel(modelId: string): "chat" | "image" | "video" {
  // shortcut: Infer categories from names; use provider capability metadata when available.
  // Video wins for names such as image-to-video.
  if (/video|vid|sora|veo|kling|runway|pika|motion|movie|film/i.test(modelId)) {
    return "video";
  }
  if (
    /image|img|dall-e|flux|stable|midjourney|firefly|imagen|draw|paint/i.test(
      modelId,
    ) ||
    /^(nano-banana|sd-|sdxl-|sd3-|playground-|ideogram-)/i.test(modelId)
  ) {
    return "image";
  }
  return "chat";
}
