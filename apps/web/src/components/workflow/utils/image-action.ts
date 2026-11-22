import type { ImageActionKind } from "@loomic/addon-sdk";

export type ImageAction = ImageActionKind | "repaint";
export const actionLabels = { cutout: "抠图", erase: "擦除", repaint: "重绘" };
