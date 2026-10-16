/**
 * Excalidraw 文件数据结构
 */
export interface CanvasFile {
  /** 文件唯一标识 */
  id?: string;

  /** Base64 编码的 dataURL */
  dataURL?: string;

  /** Supabase Storage 的公共 URL */
  storageUrl?: string;

  /** MIME 类型 */
  mimeType?: string;

  /** 创建时间戳 */
  created?: number;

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
  elements: ExcalidrawElement[];

  /** 应用状态 */
  appState: {
    viewBackgroundColor?: string;
    gridModeEnabled?: boolean;
    [key: string]: unknown;
  };

  /** 文件映射 */
  files: CanvasFileRecord;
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
  isDeleted?: boolean;
  [key: string]: unknown;
}
