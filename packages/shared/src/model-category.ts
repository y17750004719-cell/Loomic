export function classifyModel(modelId: string): "chat" | "image" | "video" {
  const lower = modelId.toLowerCase();
  // shortcut: Infer categories from names; use provider capability metadata when available.
  // Video wins for names such as image-to-video.
  if (
    [
      "video",
      "sora",
      "veo",
      "kling",
      "runway",
      "pika",
      "motion",
      "movie",
      "film",
      "hailuo",
      "wan2",
      "wanx",
      "t2v",
      "i2v",
      "r2v",
      "s2v",
      "seedance",
      "minimax-h3",
      "zhenzhen-upscaler",
    ].some((keyword) => lower.includes(keyword))
  ) {
    return "video";
  }
  if (
    [
      "image",
      "img",
      "dalle",
      "dall-e",
      "imagen",
      "flux",
      "stable",
      "sdxl",
      "midjourney",
      "ideogram",
      "seedream",
      "klein",
      "banana",
      "fal-ai",
      "firefly",
      "draw",
      "paint",
    ].some((keyword) => lower.includes(keyword)) ||
    /^(sd-|sd3-|playground-)/.test(lower)
  ) {
    return "image";
  }
  return "chat";
}
