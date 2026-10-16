# 🛠️ 代码审查修复计划

**项目**: Loomic Canvas Feature  
**审查日期**: 2026-10-16  
**预计总工时**: 5-7 个工作日  
**优先级**: P0（必须修复）→ P1（短期改进）→ P2（长期优化）

---

## 📋 修复任务清单

### P0 - 关键问题（必须修复，预计 2-3 天）

#### ✅ Task 1: 实现文件上传补偿事务
**文件**: `apps/server/src/features/canvas/canvas-service.ts`  
**工时**: 4-6 小时  
**负责人**: Backend Developer

**当前问题**:
```typescript
// 行 161: 文件上传失败时不回滚，产生孤儿文件
await Promise.all(
  Object.entries(files).map(async ([fileId, fileData]) => {
    await client.storage.from(CANVAS_FILES_BUCKET).upload(...);
  })
);
```

**修复方案**:

```typescript
// 步骤 1: 在 saveCanvasContent 方法开头添加追踪数组
async saveCanvasContent(
  userId: string,
  canvasId: string,
  content: CanvasContent,
): Promise<void> {
  const uploadedFiles: string[] = []; // 追踪已上传的文件
  
  try {
    // 现有查询逻辑...
    const { data: canvas } = await client.from("canvases")...
    
    // 步骤 2: 修改文件上传部分
    const { files, removedFileIds } = await this.extractFilesToStorage(
      client,
      content.files,
      workspaceId,
      canvasId,
      uploadedFiles, // 传递追踪数组
    );
    
    // 步骤 3: 更新数据库
    const { error } = await client
      .from("canvases")
      .update({ content: leanContent })
      .eq("id", canvasId);
      
    if (error) throw error;
    
  } catch (error) {
    // 步骤 4: 失败时回滚已上传的文件
    if (uploadedFiles.length > 0) {
      this.logger?.warn(
        { canvasId, fileCount: uploadedFiles.length },
        "Rolling back uploaded files due to error"
      );
      
      await client.storage
        .from(CANVAS_FILES_BUCKET)
        .remove(uploadedFiles)
        .catch(cleanupError => {
          this.logger?.error(
            { canvasId, cleanupError },
            "Failed to cleanup files during rollback"
          );
        });
    }
    throw error;
  }
}

// 步骤 5: 修改 extractFilesToStorage 签名
private async extractFilesToStorage(
  client: SupabaseClient,
  filesData: Record<string, Record<string, unknown>>,
  workspaceId: string,
  canvasId: string,
  uploadedFiles: string[], // 新增参数
): Promise<{
  files: Record<string, Record<string, unknown>>;
  removedFileIds: Set<string>;
}> {
  // ... 现有逻辑 ...
  
  await Promise.all(
    Object.entries(files).map(async ([fileId, fileData]) => {
      // ... dataURL 解析逻辑 ...
      
      const objectPath = `${workspaceId}/canvas-files/${canvasId}/${fileId}.${ext}`;
      
      const { error: uploadError } = await client.storage
        .from(CANVAS_FILES_BUCKET)
        .upload(objectPath, buffer, { upsert: true });
        
      if (uploadError) throw uploadError;
      
      // 步骤 6: 记录成功上传的文件
      uploadedFiles.push(objectPath);
      
      // ... 剩余逻辑 ...
    })
  );
  
  return { files: updatedFiles, removedFileIds };
}
```

**测试计划**:
```typescript
// apps/server/src/features/canvas/canvas-service.test.ts
describe('saveCanvasContent - transaction rollback', () => {
  it('should rollback uploaded files when database update fails', async () => {
    const mockStorageRemove = jest.fn().mockResolvedValue({ error: null });
    
    // Mock: 文件上传成功，但数据库更新失败
    mockClient.from.mockReturnValueOnce({
      update: jest.fn().mockReturnValue({
        eq: jest.fn().mockResolvedValue({ error: new Error('DB error') })
      })
    });
    
    await expect(
      service.saveCanvasContent(userId, canvasId, content)
    ).rejects.toThrow();
    
    // 验证回滚被调用
    expect(mockStorageRemove).toHaveBeenCalledWith(
      expect.arrayContaining([expect.stringMatching(/canvas-files/)])
    );
  });
});
```

**验收标准**:
- ✅ 数据库更新失败时，所有已上传文件被删除
- ✅ 回滚失败时记录错误日志但不抛出异常
- ✅ 新增单元测试覆盖回滚逻辑
- ✅ 集成测试验证端到端事务性

---

#### ✅ Task 2: 添加乐观锁防止并发冲突
**文件**: `apps/server/src/features/canvas/canvas-service.ts`  
**工时**: 3-4 小时  
**负责人**: Backend Developer

**当前问题**: 两个用户同时保存 canvas，后者覆盖前者的更改

**修复方案**:

```typescript
// 步骤 1: 数据库迁移 - 添加 version 字段
// supabase/migrations/YYYYMMDDHHMMSS_add_canvas_version.sql

-- Add version column
ALTER TABLE canvases 
ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

-- Create index for version queries
CREATE INDEX idx_canvases_version ON canvases(id, version);

-- Add comment
COMMENT ON COLUMN canvases.version IS 'Optimistic lock version for concurrent updates';
```

```typescript
// 步骤 2: 更新类型定义
// apps/server/src/features/canvas/types.ts
export interface Canvas {
  id: string;
  project_id: string;
  name: string;
  content: Json;
  version: number; // 新增
  created_at: string;
  updated_at: string;
}
```

```typescript
// 步骤 3: 修改 saveCanvasContent 方法
async saveCanvasContent(
  userId: string,
  canvasId: string,
  content: CanvasContent,
  expectedVersion?: number, // 新增可选参数
): Promise<{ version: number }> { // 返回新版本号
  
  // ... 现有查询逻辑 ...
  
  const { data: canvas, error: fetchError } = await client
    .from("canvases")
    .select("id, project_id, version") // 查询版本号
    .eq("id", canvasId)
    .single();
    
  if (fetchError || !canvas) {
    throw new CanvasServiceError(
      "canvas_not_found",
      "Canvas not found",
      404
    );
  }
  
  // 步骤 4: 验证版本号（如果提供）
  if (expectedVersion !== undefined && canvas.version !== expectedVersion) {
    throw new CanvasServiceError(
      "canvas_version_conflict",
      `Canvas has been modified by another user. Expected version ${expectedVersion}, but current is ${canvas.version}.`,
      409 // Conflict
    );
  }
  
  // ... 文件处理逻辑 ...
  
  // 步骤 5: 更新时递增版本号并检查
  const newVersion = canvas.version + 1;
  
  const { data: updateData, error: updateError } = await client
    .from("canvases")
    .update({ 
      content: leanContent,
      version: newVersion,
      updated_at: new Date().toISOString()
    })
    .eq("id", canvasId)
    .eq("version", canvas.version) // 乐观锁检查
    .select("version")
    .single();
    
  if (updateError) {
    throw new CanvasServiceError(
      "canvas_save_failed",
      "Failed to save canvas",
      500,
      { originalError: updateError }
    );
  }
  
  // 步骤 6: 如果没有返回数据，说明版本冲突
  if (!updateData) {
    throw new CanvasServiceError(
      "canvas_version_conflict",
      "Canvas was modified by another user during save",
      409
    );
  }
  
  return { version: newVersion };
}
```

```typescript
// 步骤 7: 更新 HTTP 层
// apps/server/src/http/canvases.ts
fastify.put<{ Params: { canvasId: string }; Body: { 
  content: CanvasContent;
  expectedVersion?: number; // 新增
} }>(
  "/canvases/:canvasId",
  { bodyLimit: 50 * 1024 * 1024 },
  async (request, reply) => {
    const { canvasId } = request.params;
    const { content, expectedVersion } = request.body;
    
    try {
      const result = await canvasService.saveCanvasContent(
        request.userId,
        canvasId,
        content,
        expectedVersion // 传递版本号
      );
      
      return reply.status(200).send({ 
        success: true,
        version: result.version // 返回新版本号
      });
    } catch (error) {
      if (error instanceof CanvasServiceError && error.code === "canvas_version_conflict") {
        return reply.status(409).send({
          error: "version_conflict",
          message: error.message
        });
      }
      // ... 现有错误处理 ...
    }
  }
);
```

```typescript
// 步骤 8: 前端更新
// apps/web/src/components/canvas-editor.tsx
const [canvasVersion, setCanvasVersion] = useState<number>(1);

// 初始化时获取版本号
useEffect(() => {
  fetchCanvas(token, canvasId).then(data => {
    setCanvasData(data.canvas);
    setCanvasVersion(data.canvas.version || 1);
  });
}, [canvasId]);

// 保存时传递版本号
const content = { elements, appState, files };
saveCanvas(accessToken, canvasId, content, canvasVersion)
  .then(response => {
    setCanvasVersion(response.version); // 更新本地版本号
  })
  .catch(error => {
    if (error.code === "version_conflict") {
      // 提示用户刷新
      alert("Canvas has been modified by another user. Please refresh.");
    }
  });
```

**测试计划**:
```typescript
// apps/server/src/features/canvas/canvas-service.test.ts
describe('saveCanvasContent - optimistic locking', () => {
  it('should increment version on successful save', async () => {
    const result = await service.saveCanvasContent(userId, canvasId, content);
    expect(result.version).toBe(2);
  });
  
  it('should reject save when expectedVersion does not match', async () => {
    await expect(
      service.saveCanvasContent(userId, canvasId, content, 99)
    ).rejects.toThrow('version_conflict');
  });
  
  it('should handle concurrent saves gracefully', async () => {
    // 模拟两个并发保存请求
    const [result1, result2] = await Promise.allSettled([
      service.saveCanvasContent(user1, canvasId, content1),
      service.saveCanvasContent(user2, canvasId, content2)
    ]);
    
    // 一个成功，一个因版本冲突失败
    expect(
      (result1.status === 'fulfilled' && result2.status === 'rejected') ||
      (result1.status === 'rejected' && result2.status === 'fulfilled')
    ).toBe(true);
  });
});
```

**验收标准**:
- ✅ 数据库添加 version 字段并创建索引
- ✅ 并发保存时只有一个成功，其他返回 409 错误
- ✅ 前端处理版本冲突并提示用户
- ✅ 单元测试和集成测试覆盖并发场景

---

#### ✅ Task 3: 修复文件路径注入漏洞
**文件**: `apps/server/src/features/canvas/canvas-service.ts`  
**工时**: 2-3 小时  
**负责人**: Backend Developer

**当前问题**:
```typescript
// 行 187: fileId 来自用户输入，可能包含 ../
const objectPath = `${workspaceId}/canvas-files/${canvasId}/${fileId}.${ext}`;
```

**修复方案**:

```typescript
// 步骤 1: 创建验证工具函数
// apps/server/src/lib/path-utils.ts
const SAFE_FILENAME_REGEX = /^[a-zA-Z0-9_-]+$/;
const MAX_FILENAME_LENGTH = 255;

export class PathValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PathValidationError";
  }
}

/**
 * 清理文件ID，移除所有非字母数字字符
 */
export function sanitizeFileId(fileId: string): string {
  if (typeof fileId !== "string" || fileId.length === 0) {
    throw new PathValidationError("File ID must be a non-empty string");
  }
  
  if (fileId.length > MAX_FILENAME_LENGTH) {
    throw new PathValidationError(
      `File ID exceeds maximum length of ${MAX_FILENAME_LENGTH}`
    );
  }
  
  // 替换不安全字符为下划线
  const sanitized = fileId.replace(/[^a-zA-Z0-9_-]/g, '_');
  
  // 防止以点开头（隐藏文件）
  if (sanitized.startsWith('.')) {
    return '_' + sanitized.slice(1);
  }
  
  return sanitized;
}

/**
 * 验证文件扩展名是否在允许列表中
 */
const ALLOWED_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg',
  'mp4', 'webm', 'mov'
]);

export function validateFileExtension(ext: string): void {
  const normalized = ext.toLowerCase().replace(/^\./, '');
  
  if (!ALLOWED_EXTENSIONS.has(normalized)) {
    throw new PathValidationError(
      `File extension .${ext} is not allowed`
    );
  }
}

/**
 * 构建安全的存储路径
 */
export function buildSafeStoragePath(
  workspaceId: string,
  canvasId: string,
  fileId: string,
  extension: string
): string {
  // 验证所有组件
  const safeWorkspaceId = sanitizeFileId(workspaceId);
  const safeCanvasId = sanitizeFileId(canvasId);
  const safeFileId = sanitizeFileId(fileId);
  
  validateFileExtension(extension);
  const safeExt = extension.toLowerCase().replace(/^\./, '');
  
  return `${safeWorkspaceId}/canvas-files/${safeCanvasId}/${safeFileId}.${safeExt}`;
}
```

```typescript
// 步骤 2: 添加 MIME type 验证
// apps/server/src/lib/file-validation.ts
import { fileTypeFromBuffer } from 'file-type';

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  'video/mp4',
  'video/webm',
  'video/quicktime'
]);

export class FileValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FileValidationError";
  }
}

/**
 * 验证文件内容的真实类型（基于 magic bytes）
 */
export async function validateFileType(
  buffer: Buffer,
  declaredMimeType: string
): Promise<void> {
  // 检查声明的 MIME type 是否在允许列表中
  if (!ALLOWED_MIME_TYPES.has(declaredMimeType)) {
    throw new FileValidationError(
      `MIME type ${declaredMimeType} is not allowed`
    );
  }
  
  // SVG 特殊处理（file-type 无法识别 SVG）
  if (declaredMimeType === 'image/svg+xml') {
    const content = buffer.toString('utf8', 0, Math.min(buffer.length, 512));
    if (!content.trim().startsWith('<svg') && !content.includes('<svg')) {
      throw new FileValidationError('File is not a valid SVG');
    }
    return;
  }
  
  // 验证真实文件类型
  const detectedType = await fileTypeFromBuffer(buffer);
  
  if (!detectedType) {
    throw new FileValidationError('Could not detect file type');
  }
  
  if (detectedType.mime !== declaredMimeType) {
    throw new FileValidationError(
      `File type mismatch: declared ${declaredMimeType}, detected ${detectedType.mime}`
    );
  }
}

/**
 * 验证文件大小
 */
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

export function validateFileSize(size: number): void {
  if (size > MAX_FILE_SIZE) {
    throw new FileValidationError(
      `File size ${size} exceeds maximum of ${MAX_FILE_SIZE} bytes`
    );
  }
}
```

```typescript
// 步骤 3: 更新 canvas-service.ts
import { buildSafeStoragePath } from '../lib/path-utils';
import { validateFileType, validateFileSize } from '../lib/file-validation';

private async extractFilesToStorage(
  client: SupabaseClient,
  filesData: Record<string, Record<string, unknown>>,
  workspaceId: string,
  canvasId: string,
  uploadedFiles: string[],
): Promise<{
  files: Record<string, Record<string, unknown>>;
  removedFileIds: Set<string>;
}> {
  // ... 现有逻辑 ...
  
  await Promise.all(
    Object.entries(files).map(async ([fileId, fileData]) => {
      const dataURL = fileData.dataURL;
      
      if (typeof dataURL !== "string" || dataURL.startsWith(OSS_MARKER_PREFIX)) {
        updatedFiles[fileId] = fileData;
        return;
      }
      
      let parsed: { mimeType: string; buffer: Buffer };
      try {
        parsed = parseDataURL(dataURL);
      } catch {
        updatedFiles[fileId] = fileData;
        return;
      }
      
      const { mimeType, buffer } = parsed;
      
      // 步骤 4: 验证文件大小
      try {
        validateFileSize(buffer.length);
      } catch (error) {
        this.logger?.warn(
          { fileId, size: buffer.length },
          "File size validation failed"
        );
        updatedFiles[fileId] = fileData;
        return;
      }
      
      // 步骤 5: 验证文件类型
      try {
        await validateFileType(buffer, mimeType);
      } catch (error) {
        this.logger?.warn(
          { fileId, mimeType, error: error.message },
          "File type validation failed"
        );
        updatedFiles[fileId] = fileData;
        return;
      }
      
      const ext = mimeToExt(mimeType);
      
      // 步骤 6: 构建安全路径
      const objectPath = buildSafeStoragePath(
        workspaceId,
        canvasId,
        fileId,
        ext
      );
      
      // ... 剩余上传逻辑 ...
    })
  );
  
  return { files: updatedFiles, removedFileIds };
}
```

```typescript
// 步骤 7: 添加包依赖
// apps/server/package.json
{
  "dependencies": {
    "file-type": "^19.0.0"
  }
}
```

**测试计划**:
```typescript
// apps/server/src/lib/path-utils.test.ts
describe('sanitizeFileId', () => {
  it('should allow safe characters', () => {
    expect(sanitizeFileId('abc123_-')).toBe('abc123_-');
  });
  
  it('should replace path traversal attempts', () => {
    expect(sanitizeFileId('../../../etc/passwd')).toBe('_____etc_passwd');
  });
  
  it('should prevent null bytes', () => {
    expect(sanitizeFileId('file\x00.txt')).toBe('file_.txt');
  });
  
  it('should reject empty strings', () => {
    expect(() => sanitizeFileId('')).toThrow(PathValidationError);
  });
});

// apps/server/src/lib/file-validation.test.ts
describe('validateFileType', () => {
  it('should accept valid PNG file', async () => {
    const pngBuffer = Buffer.from([0x89, 0x50, 0x4E, 0x47, ...]);
    await expect(
      validateFileType(pngBuffer, 'image/png')
    ).resolves.not.toThrow();
  });
  
  it('should reject type mismatch', async () => {
    const pngBuffer = Buffer.from([0x89, 0x50, 0x4E, 0x47, ...]);
    await expect(
      validateFileType(pngBuffer, 'image/jpeg')
    ).rejects.toThrow('File type mismatch');
  });
  
  it('should reject disallowed MIME types', async () => {
    const buffer = Buffer.from('test');
    await expect(
      validateFileType(buffer, 'application/x-executable')
    ).rejects.toThrow('is not allowed');
  });
});
```

**验收标准**:
- ✅ 所有文件路径通过 `sanitizeFileId` 清理
- ✅ 文件类型基于 magic bytes 验证，防止伪装
- ✅ 单元测试覆盖路径遍历、null bytes、类型伪装等攻击
- ✅ 失败的文件跳过上传并记录日志

---

#### ✅ Task 4: 强化类型定义
**文件**: `apps/server/src/features/canvas/canvas-service.ts`  
**工时**: 2-3 小时  
**负责人**: Backend Developer

**当前问题**:
```typescript
type CanvasFileRecord = Record<string, Record<string, unknown>>;
```

**修复方案**:

```typescript
// 步骤 1: 定义精确的类型
// apps/server/src/features/canvas/types.ts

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
```

```typescript
// 步骤 2: 添加类型守卫
// apps/server/src/features/canvas/type-guards.ts

import type { CanvasFile, CanvasContent } from './types';

/**
 * 检查值是否为有效的 CanvasFile
 */
export function isCanvasFile(value: unknown): value is CanvasFile {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  
  const file = value as Record<string, unknown>;
  
  // 至少需要 dataURL 或 storageUrl 之一
  const hasDataURL = typeof file.dataURL === "string" && file.dataURL.length > 0;
  const hasStorageURL = typeof file.storageUrl === "string" && file.storageUrl.length > 0;
  
  if (!hasDataURL && !hasStorageURL) {
    return false;
  }
  
  // 如果存在 mimeType，必须是字符串
  if (file.mimeType !== undefined && typeof file.mimeType !== "string") {
    return false;
  }
  
  return true;
}

/**
 * 验证 Canvas 内容结构
 */
export function validateCanvasContent(content: unknown): content is CanvasContent {
  if (typeof content !== "object" || content === null) {
    throw new TypeError("Content must be an object");
  }
  
  const c = content as Record<string, unknown>;
  
  // 验证 elements
  if (!Array.isArray(c.elements)) {
    throw new TypeError("Content.elements must be an array");
  }
  
  // 验证 appState
  if (typeof c.appState !== "object" || c.appState === null) {
    throw new TypeError("Content.appState must be an object");
  }
  
  // 验证 files
  if (typeof c.files !== "object" || c.files === null) {
    throw new TypeError("Content.files must be an object");
  }
  
  // 验证每个文件
  const files = c.files as Record<string, unknown>;
  for (const [fileId, fileData] of Object.entries(files)) {
    if (!isCanvasFile(fileData)) {
      throw new TypeError(`Invalid file data for fileId: ${fileId}`);
    }
  }
  
  return true;
}
```

```typescript
// 步骤 3: 更新 canvas-service.ts 使用新类型
import type { CanvasContent, CanvasFileRecord, CanvasFile } from './types';
import { validateCanvasContent, isCanvasFile } from './type-guards';

export class CanvasService {
  async saveCanvasContent(
    userId: string,
    canvasId: string,
    content: CanvasContent, // 使用精确类型
  ): Promise<{ version: number }> {
    // 步骤 4: 入口验证
    try {
      validateCanvasContent(content);
    } catch (error) {
      throw new CanvasServiceError(
        "invalid_content",
        `Invalid canvas content: ${error.message}`,
        400
      );
    }
    
    // ... 现有逻辑，现在所有类型都是精确的 ...
  }
  
  private async extractFilesToStorage(
    client: SupabaseClient,
    filesData: CanvasFileRecord, // 使用精确类型
    workspaceId: string,
    canvasId: string,
    uploadedFiles: string[],
  ): Promise<{
    files: CanvasFileRecord;
    removedFileIds: Set<string>;
  }> {
    const updatedFiles: CanvasFileRecord = {};
    const removedFileIds = new Set<string>();
    
    // ... 现有逻辑，TypeScript 现在会捕获类型错误 ...
  }
}
```

```typescript
// 步骤 5: 更新 HTTP 层的类型验证
// apps/server/src/http/canvases.ts

// 使用 Zod schema 进行运行时验证
import { z } from 'zod';

const CanvasFileSchema = z.object({
  id: z.string().optional(),
  dataURL: z.string().optional(),
  storageUrl: z.string().optional(),
  mimeType: z.string().optional(),
  created: z.number().optional(),
}).passthrough(); // 允许额外字段

const CanvasContentSchema = z.object({
  elements: z.array(z.record(z.unknown())),
  appState: z.record(z.unknown()),
  files: z.record(CanvasFileSchema),
});

fastify.put<{ 
  Params: { canvasId: string }; 
  Body: { 
    content: unknown; // 先接收为 unknown
    expectedVersion?: number;
  } 
}>(
  "/canvases/:canvasId",
  async (request, reply) => {
    const { canvasId } = request.params;
    const { content: rawContent, expectedVersion } = request.body;
    
    // 步骤 6: Zod 运行时验证
    let content: CanvasContent;
    try {
      content = CanvasContentSchema.parse(rawContent) as CanvasContent;
    } catch (error) {
      return reply.status(400).send({
        error: "invalid_content",
        message: "Invalid canvas content structure",
        details: error.errors
      });
    }
    
    // ... 剩余逻辑 ...
  }
);
```

**测试计划**:
```typescript
// apps/server/src/features/canvas/type-guards.test.ts
describe('isCanvasFile', () => {
  it('should accept valid file with dataURL', () => {
    expect(isCanvasFile({
      id: 'file1',
      dataURL: 'data:image/png;base64,xxx',
      mimeType: 'image/png'
    })).toBe(true);
  });
  
  it('should accept valid file with storageUrl', () => {
    expect(isCanvasFile({
      id: 'file1',
      storageUrl: 'https://storage.com/file.png',
      mimeType: 'image/png'
    })).toBe(true);
  });
  
  it('should reject file without dataURL or storageUrl', () => {
    expect(isCanvasFile({
      id: 'file1',
      mimeType: 'image/png'
    })).toBe(false);
  });
  
  it('should reject non-object values', () => {
    expect(isCanvasFile(null)).toBe(false);
    expect(isCanvasFile('string')).toBe(false);
    expect(isCanvasFile(123)).toBe(false);
  });
});

describe('validateCanvasContent', () => {
  it('should accept valid content', () => {
    expect(() => validateCanvasContent({
      elements: [],
      appState: {},
      files: {}
    })).not.toThrow();
  });
  
  it('should reject missing elements', () => {
    expect(() => validateCanvasContent({
      appState: {},
      files: {}
    })).toThrow('elements must be an array');
  });
  
  it('should reject invalid file data', () => {
    expect(() => validateCanvasContent({
      elements: [],
      appState: {},
      files: {
        file1: { mimeType: 'image/png' } // 缺少 dataURL/storageUrl
      }
    })).toThrow('Invalid file data');
  });
});
```

**验收标准**:
- ✅ 所有 `Record<string, unknown>` 替换为精确接口
- ✅ 添加运行时类型验证（Zod schema）
- ✅ TypeScript 编译时捕获类型错误
- ✅ 单元测试覆盖类型守卫和验证逻辑

---

### 📌 P0 任务检查清单

| 任务 | 工时 | 测试 | 文档 | 状态 |
|------|------|------|------|------|
| Task 1: 文件上传补偿事务 | 4-6h | ✅ | ✅ | ⬜ TODO |
| Task 2: 乐观锁防并发冲突 | 3-4h | ✅ | ✅ | ⬜ TODO |
| Task 3: 文件路径注入修复 | 2-3h | ✅ | ✅ | ⬜ TODO |
| Task 4: 强化类型定义 | 2-3h | ✅ | ✅ | ⬜ TODO |

**P0 总计**: 11-16 小时（约 2-3 个工作日）

---

## 🔄 持续集成

### Pre-commit Hooks
```bash
# .husky/pre-commit
#!/bin/sh
. "$(dirname "$0")/_/husky.sh"

# 运行类型检查
pnpm --filter @loomic/server typecheck

# 运行单元测试（仅修改的文件）
pnpm --filter @loomic/server test -- --findRelatedTests

# 运行 lint
pnpm --filter @loomic/server lint
```

### CI Pipeline 更新
```yaml
# .github/workflows/canvas-service-tests.yml
name: Canvas Service Tests

on:
  pull_request:
    paths:
      - 'apps/server/src/features/canvas/**'
      - 'apps/server/src/http/canvases.ts'

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      
      - name: Setup Node
        uses: actions/setup-node@v3
        with:
          node-version: '20'
      
      - name: Install dependencies
        run: pnpm install
      
      - name: Type check
        run: pnpm --filter @loomic/server typecheck
      
      - name: Unit tests
        run: pnpm --filter @loomic/server test
      
      - name: Integration tests
        run: pnpm --filter @loomic/server test:integration
        env:
          SUPABASE_URL: ${{ secrets.SUPABASE_TEST_URL }}
          SUPABASE_ANON_KEY: ${{ secrets.SUPABASE_TEST_KEY }}
      
      - name: Security scan
        run: pnpm --filter @loomic/server audit
```

---

## 📚 相关文档

### 需要更新的文档
1. **API 文档**: 更新 `/canvases/:canvasId` PUT 接口，添加 `expectedVersion` 参数说明
2. **架构文档**: 说明文件上传事务机制和乐观锁策略
3. **错误码文档**: 添加 `canvas_version_conflict` (409) 错误说明
4. **安全审计报告**: 记录修复的路径注入漏洞

---

## 🎯 验收标准

### P0 任务通过标准
- ✅ 所有单元测试通过（覆盖率 ≥ 80%）
- ✅ 所有集成测试通过
- ✅ TypeScript 编译无错误
- ✅ 无 ESLint 错误
- ✅ 代码审查通过（至少 2 名评审者）
- ✅ 安全扫描无高危漏洞
- ✅ 性能测试无回归（保存耗时 < 2 秒）

---

## 📅 时间线

| 阶段 | 时间 | 负责人 | 交付物 |
|------|------|--------|--------|
| **Day 1** | 8h | Backend Dev | Task 1 (事务) + Task 2 (乐观锁) |
| **Day 2** | 6h | Backend Dev | Task 3 (安全) + Task 4 (类型) |
| **Day 3** | 4h | QA + Team | 集成测试 + 代码审查 |

**预计完成日期**: 2026-10-19 (3 个工作日后)

---

## 🔔 风险提示

1. **数据库迁移风险**: 添加 `version` 字段需要锁表，建议在低峰期执行
2. **API 兼容性**: 前端需要同步更新，协调发布顺序
3. **存储清理**: 补偿事务可能增加存储 API 调用量，关注配额
4. **性能影响**: 乐观锁增加一次数据库查询，需监控保存耗时

---

**文档版本**: 1.0  
**最后更新**: 2026-10-16  
**维护者**: Loomic Engineering Team
