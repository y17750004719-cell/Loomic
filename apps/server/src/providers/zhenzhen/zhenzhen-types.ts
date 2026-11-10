export interface ZhenzhenImageRequest {
  model: string;
  prompt: string;
  n: 1;
  images?: string[];
  size?: string;
  resolution?: string;
  quality?: string;
  output_format?: "png" | "jpeg" | "webp" | "gif";
  frame_count?: number;
  frame_duration_ms?: number;
  background?: "auto" | "opaque" | "transparent";
  output_compression?: number;
  complexity?: "low" | "medium" | "high";
  moderation?: "low" | "auto";
  metadata?: { resolution: string };
}
