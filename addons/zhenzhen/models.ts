/** Vendor-owned discovery rules also retain media categories for unknown upstream IDs. */
export function classifyZhenzhenModel(
  model: string,
): "chat" | "image" | "video" {
  const id = model.toLowerCase();
  if (id === "minimax-h3-image") return "image";
  if (
    /^(seedance-|wan-.*(?:i2v|r2v|t2v)|happyhorse-|kling-|hailuo-|minimax-h3|flux-3-video-|vidu-|zhenzhen-video-|zhenzhen\/motion-video|animate-motion-transfer|flashvsr_video_upscale|vosr2-video-upscale|topaz-upscale-|zhenzhen-upscaler)/.test(
      id,
    )
  )
    return "video";
  if (
    /^(zhenzhen-image-|seedream-|dola-seedream-|qwen-image-|wan-.*(?:t2i|i2i)|vosr2-image-upscale)/.test(
      id,
    )
  )
    return "image";
  // Relay aliases retain their category even when no generation adapter exists yet.
  if (
    /video|sora|veo|kling|runway|pika|motion|movie|film|hailuo|wan2|wanx|t2v|i2v|r2v|s2v/.test(
      id,
    )
  )
    return "video";
  if (
    /image|img|dalle|dall-e|imagen|flux|stable|sdxl|midjourney|ideogram|seedream|klein|banana|fal-ai|firefly|draw|paint|^(sd-|sd3-|playground-)/.test(
      id,
    )
  )
    return "image";
  return "chat";
}
