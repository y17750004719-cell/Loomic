import type { ElementConnection } from "@loomic/shared";

/**
 * Excalidraw 文件数据结构
 */
export interface CanvasFile {
  /** 文件唯一标识 */
  id?: string | undefined;

  /** Base64 编码的 dataURL */
  dataURL?: string | undefined;

  /** Supabase Storage 的公共 URL */
  storageUrl?: string | undefined;

  /** MIME 类型 */
  mimeType?: string | undefined;

  /** 创建时间戳 */
  created?: number | undefined;

  /** 允许 Excalidraw 的其他扩展字段 */
  [key: string]: unknown;
}

/**
 * Canvas 文件记录
 */
export type CanvasFileRecord = Record<string, CanvasFile>;

/**
 * Canvas 内容结构
 */
export interface CanvasContent {
  /** Excalidraw 元素数组 */
  elements: Array<Record<string, unknown>>;

  /** 应用状态 */
  appState: {
    viewBackgroundColor?: string;
    gridModeEnabled?: boolean;
    [key: string]: unknown;
  };

  /** 文件映射 */
  files: Record<string, Record<string, unknown>>;

  /** Connections between native Excalidraw elements. */
  connections?: ElementConnection[] | undefined;
}

/**
 * Excalidraw 元素基础接口
 */
export interface ExcalidrawElement {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isDeleted?: boolean | undefined;
  [key: string]: unknown;
}
