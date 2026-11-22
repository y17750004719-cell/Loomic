export interface ZhenzhenImageRequest {
  model: string;
  prompt: string;
  n: number;
  images?: string[];
  mask_url?: string;
  size?: string;
  resolution?: string;
  quality?: string;
  output_format?: "png" | "jpeg" | "webp" | "gif" | "svg";
  svg?: {
    model?: string;
    reasoning?: {
      effort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
    };
  };
  frame_count?: number;
  frame_duration_ms?: number;
  background?: "auto" | "opaque" | "transparent";
  output_compression?: number;
  complexity?: "low" | "medium" | "high";
  moderation?: "low" | "auto";
  metadata?: { resolution: string };
}
