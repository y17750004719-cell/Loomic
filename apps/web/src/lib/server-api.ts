import type {
  ImageEraseRequest,
  ImageModelCapabilities,
  ImageOutputOptions,
} from "@loomic/shared";
import type { ImageGenerationOptions } from "@loomic/shared";
import { sessionStatsSchema } from "@loomic/shared";
import type {
  AssetSignedUrlResponse,
  ChatMessageCreateRequest,
  CreateImageJobRequest,
  CreateVideoJobRequest,
  JobResponse,
  MarketplaceDetail,
  MarketplaceSearchResponse,
  MessageCreateResponse,
  MessageListResponse,
  ModelListResponse,
  ProfileUpdateResponse,
  ProjectCreateRequest,
  ProjectCreateResponse,
  ProjectListResponse,
  ProjectUpdateRequest,
  RunCreateRequest,
  RunCreateResponse,
  SessionCreateResponse,
  SessionListResponse,
  SessionStats,
  SkillCreateRequest,
  SkillDetailResponse,
  SkillListResponse,
  SkillUpdateRequest,
  UploadResponse,
  ViewerResponse,
  WorkflowCanvasContent,
  WorkflowCanvasDetail,
  WorkspaceSettingsResponse,
  WorkspaceSkillListResponse,
} from "@loomic/shared";

import { dedupeRequest } from "./dedupe-request";
import { getServerBaseUrl } from "./env";

// --- Error types ---

export class ApiAuthError extends Error {
  constructor(message = "unauthorized") {
    super(message);
    this.name = "ApiAuthError";
  }
}

export class ApiApplicationError extends Error {
  code: string;
  constructor(code: string, message: string, readonly status?: number) {
    super(message);
    this.name = "ApiApplicationError";
    this.code = code;
  }
}

// --- Existing ---

export async function createRun(
  payload: RunCreateRequest,
  options?: { accessToken?: string },
) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (options?.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }

  const response = await fetch(`${getServerBaseUrl()}/api/agent/runs`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`Run creation failed with status ${response.status}`);
  }

  return (await response.json()) as RunCreateResponse;
}

// --- Authenticated API ---

function authHeaders(accessToken: string): Record<string, string> {
  return { Authorization: `Bearer ${accessToken}` };
}

function authJsonHeaders(accessToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    "content-type": "application/json",
  };
}

async function handleErrorResponse(response: Response): Promise<never> {
  if (response.status === 401) {
    throw new ApiAuthError();
  }
  const body = await response.json().catch(() => null);
  const code = body?.error?.code ?? "application_error";
  const message =
    body?.error?.message ?? `Request failed (HTTP ${response.status})`;
  throw new ApiApplicationError(code, message, response.status);
}

export async function fetchViewer(
  accessToken: string,
): Promise<ViewerResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/viewer`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as ViewerResponse;
}

export async function fetchProjects(
  accessToken: string,
): Promise<ProjectListResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/projects`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as ProjectListResponse;
}

export async function createProject(
  accessToken: string,
  data: ProjectCreateRequest,
): Promise<ProjectCreateResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/projects`, {
    method: "POST",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(data),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as ProjectCreateResponse;
}

export async function deleteProject(
  accessToken: string,
  projectId: string,
  permanent = false,
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/projects/${projectId}${permanent ? "?permanent=true" : ""}`,
    {
      method: "DELETE",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

export async function fetchProject(
  accessToken: string,
  projectId: string,
): Promise<{
  project: { id: string; name: string };
}> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/projects/${projectId}`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as {
    project: { id: string; name: string };
  };
}

export async function updateProject(
  accessToken: string,
  projectId: string,
  data: ProjectUpdateRequest,
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/projects/${projectId}`,
    {
      method: "PATCH",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify(data),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

// --- Canvas API ---

export async function fetchWorkflowCanvas(
  accessToken: string,
  canvasId: string,
  recoverJobs = false,
): Promise<{ canvas: WorkflowCanvasDetail }> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/workflow-canvases/${canvasId}${recoverJobs ? "?recoverJobs=true" : ""}`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as { canvas: WorkflowCanvasDetail };
}

export async function saveWorkflowCanvas(
  accessToken: string,
  canvasId: string,
  content: WorkflowCanvasContent,
  expectedVersion: number,
): Promise<{ version: number }> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/workflow-canvases/${canvasId}`,
    {
      method: "PUT",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify({ content, expectedVersion }),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as { version: number };
}

export async function createImageGenerationJob(
  accessToken: string,
  request: CreateImageJobRequest,
): Promise<JobResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/jobs/image-generation`,
    {
      method: "POST",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify(request),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as JobResponse;
}

export async function createVideoGenerationJob(
  accessToken: string,
  request: CreateVideoJobRequest,
): Promise<JobResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/jobs/video-generation`,
    {
      method: "POST",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify(request),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as JobResponse;
}

export async function uploadThumbnail(
  accessToken: string,
  projectId: string,
  blob: Blob,
): Promise<void> {
  const formData = new FormData();
  formData.append("file", blob, "thumbnail.webp");
  const response = await fetch(
    `${getServerBaseUrl()}/api/projects/${projectId}/thumbnail`,
    {
      method: "PUT",
      headers: authHeaders(accessToken),
      body: formData,
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

// --- Settings API ---

export async function updateProfile(
  accessToken: string,
  data: { displayName: string },
): Promise<ProfileUpdateResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/viewer/profile`, {
    method: "PATCH",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(data),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as ProfileUpdateResponse;
}

export async function fetchWorkspaceSettings(
  accessToken: string,
): Promise<WorkspaceSettingsResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/workspace/settings`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as WorkspaceSettingsResponse;
}

export async function updateWorkspaceSettings(
  accessToken: string,
  data: { defaultModel: string },
): Promise<WorkspaceSettingsResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/workspace/settings`, {
    method: "PUT",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(data),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as WorkspaceSettingsResponse;
}

export async function fetchModels(): Promise<ModelListResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/models`);
  if (!response.ok) {
    throw new Error(`Failed to fetch models: ${response.status}`);
  }
  return (await response.json()) as ModelListResponse;
}

// --- Chat Session API ---

export function fetchSessions(
  accessToken: string,
  canvasId: string,
): Promise<SessionListResponse> {
  return dedupeRequest(`sessions:${canvasId}`, async () => {
    const response = await fetch(
      `${getServerBaseUrl()}/api/canvases/${canvasId}/sessions`,
      { headers: authHeaders(accessToken) },
    );
    if (!response.ok) return handleErrorResponse(response);
    return (await response.json()) as SessionListResponse;
  });
}

export async function createSession(
  accessToken: string,
  canvasId: string,
  title?: string,
): Promise<SessionCreateResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/canvases/${canvasId}/sessions`,
    {
      method: "POST",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify(title ? { title } : {}),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as SessionCreateResponse;
}

export async function updateSessionTitle(
  accessToken: string,
  sessionId: string,
  title: string,
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/sessions/${sessionId}`,
    {
      method: "PATCH",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify({ title }),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

export async function deleteSession(
  accessToken: string,
  sessionId: string,
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/sessions/${sessionId}`,
    {
      method: "DELETE",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

export async function fetchMessages(
  accessToken: string,
  sessionId: string,
): Promise<MessageListResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/sessions/${sessionId}/messages`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as MessageListResponse;
}

export async function fetchSessionStats(
  accessToken: string,
  sessionId: string,
): Promise<SessionStats> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/sessions/${sessionId}/stats`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return sessionStatsSchema.parse(await response.json());
}

export async function saveMessage(
  accessToken: string,
  sessionId: string,
  data: ChatMessageCreateRequest,
): Promise<MessageCreateResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/sessions/${sessionId}/messages`,
    {
      method: "POST",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify(data),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as MessageCreateResponse;
}

// --- Upload API ---

export async function uploadFile(
  accessToken: string,
  file: File,
  projectId?: string,
  canvasId?: string,
): Promise<UploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  if (projectId) {
    formData.append("projectId", projectId);
  }
  if (canvasId) {
    formData.append("canvasId", canvasId);
  }

  const response = await fetch(`${getServerBaseUrl()}/api/uploads`, {
    method: "POST",
    headers: authHeaders(accessToken),
    body: formData,
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as UploadResponse;
}

export async function getAssetUrl(
  accessToken: string,
  assetId: string,
  signal?: AbortSignal,
): Promise<AssetSignedUrlResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/uploads/${assetId}/url`,
    {
      headers: authHeaders(accessToken),
      ...(signal ? { signal } : {}),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as AssetSignedUrlResponse;
}

export async function deleteAsset(
  accessToken: string,
  assetId: string,
): Promise<void> {
  const response = await fetch(`${getServerBaseUrl()}/api/uploads/${assetId}`, {
    method: "DELETE",
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
}

// --- Canvas-Native Generation API ---

export type GenerateImageResponse = {
  url: string;
  assetId: string;
  prompt: string;
  mimeType: string;
  width: number;
  height: number;
};

export type ImageModelInfo = {
  capabilityModel?: string;
  id: string;
  model?: string;
  displayName: string;
  description: string;
  provider: string;
  providerId?: string;
  connectionId?: string;
  protocol?: string;
  capabilities?: string[];
  imageCapabilities?: ImageModelCapabilities;
  supportsOutputFormat?: boolean;
  supportsSvgOutput?: boolean;
  optionsProvider?: string;
  supportsGifAnimation?: boolean;
  iconUrl?: string;
};

export async function fetchImageModels(): Promise<{
  models: ImageModelInfo[];
}> {
  const response = await fetch(`${getServerBaseUrl()}/api/image-models`);
  if (!response.ok) {
    throw new Error(`Failed to fetch image models: ${response.status}`);
  }
  return (await response.json()) as { models: ImageModelInfo[] };
}

export type VideoModelInfo = {
  addonId?: string;
  rules?: unknown;
  id: string;
  model?: string;
  displayName: string;
  description: string;
  provider: string;
  providerId?: string;
  connectionId?: string;
  protocol?: string;
  iconUrl?: string;
  capabilities?: {
    textToVideo: boolean;
    imageToVideo: boolean;
    videoToVideo: boolean;
    audio: boolean;
  };
  limits?: {
    maxDuration: number;
    allowedDurations?: number[];
    defaultDuration?: number;
    durationMode?: "auto";
    allowedResolutions?: string[];
    allowedAspectRatios?: string[];
    maxResolution: "480p" | "720p" | "1080p" | "2160p";
    maxInputImages: number;
  };
  pricing?: {
    currency: "CNY";
    billingUnit: "generated_second";
    providerPointsName: string;
    evidenceDate: string;
    rates: Array<{
      resolution: "720p" | "1080p";
      displayResolution: string;
      providerPointsPerSecond: number;
      cnyPerSecond: { min: number; max: number };
    }>;
  };
};

export async function fetchVideoModels(): Promise<{
  models: VideoModelInfo[];
}> {
  const response = await fetch(`${getServerBaseUrl()}/api/video-models`);
  if (!response.ok) {
    throw new Error(`Failed to fetch video models: ${response.status}`);
  }
  return (await response.json()) as { models: VideoModelInfo[] };
}

export async function generateImageDirect(
  accessToken: string,
  prompt: string,
  options?: ImageGenerationOptions &
    ImageOutputOptions & {
      model?: string;
      connectionId?: string;
      inputImages?: string[];
      signal?: AbortSignal;
    },
): Promise<GenerateImageResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/agent/generate-image`,
    {
      method: "POST",
      ...(options?.signal ? { signal: options.signal } : {}),
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify({
        prompt,
        ...(options?.model ? { model: options.model } : {}),
        ...(options?.connectionId
          ? { connectionId: options.connectionId }
          : {}),
        ...(options?.quality ? { quality: options.quality } : {}),
        ...(options?.thinkingLevel
          ? { thinkingLevel: options.thinkingLevel }
          : {}),
        ...(options?.ratio ? { ratio: options.ratio } : {}),
        ...(options?.resolution ? { resolution: options.resolution } : {}),
        ...(options?.customRatio ? { customRatio: options.customRatio } : {}),
        ...(options?.apiVersion ? { apiVersion: options.apiVersion } : {}),
        ...(options?.outputFormat
          ? { outputFormat: options.outputFormat }
          : {}),
        ...(options?.background ? { background: options.background } : {}),
        ...(options?.outputCompression !== undefined
          ? { outputCompression: options.outputCompression }
          : {}),
        ...(options?.complexity ? { complexity: options.complexity } : {}),
        ...(options?.moderation ? { moderation: options.moderation } : {}),
        ...(options?.frameCount !== undefined
          ? { frameCount: options.frameCount }
          : {}),
        ...(options?.frameDurationMs !== undefined
          ? { frameDurationMs: options.frameDurationMs }
          : {}),
        ...(options?.svg ? { svg: options.svg } : {}),
        ...(options?.providerOptions
          ? { providerOptions: options.providerOptions }
          : {}),
        ...(options?.inputImages?.length
          ? { inputImages: options.inputImages }
          : {}),
      }),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  if (response.status === 202) {
    const { jobId } = (await response.json()) as { jobId: string };
    const deadline = Date.now() + 30 * 60 * 1000;
    while (Date.now() < deadline) {
      options?.signal?.throwIfAborted();
      const { job } = await fetchJob(accessToken, jobId, options?.signal);
      if (job.status === "succeeded") {
        const result = job.result;
        if (
          !result ||
          typeof result.signed_url !== "string" ||
          typeof result.asset_id !== "string" ||
          typeof result.mime_type !== "string" ||
          typeof result.width !== "number" ||
          typeof result.height !== "number"
        ) {
          throw new ApiApplicationError(
            "provider_result_missing",
            "图片任务已完成，但结果不完整。",
          );
        }
        return {
          url: result.signed_url,
          assetId: result.asset_id,
          prompt,
          mimeType: result.mime_type,
          width: result.width,
          height: result.height,
        };
      }
      if (
        job.status === "dead_letter" ||
        job.status === "canceled" ||
        (job.status === "failed" && job.attempt_count >= job.max_attempts)
      ) {
        throw new ApiApplicationError(
          job.error_code ?? "provider_generation_failed",
          job.error_message ??
            `图片任务${job.status === "canceled" ? "已取消" : "失败"}`,
        );
      }
      await waitForJobPoll(options?.signal);
    }
    throw new ApiApplicationError(
      "provider_timeout",
      "图片任务在 30 分钟内未完成，请在任务记录中查看状态。",
    );
  }
  return (await response.json()) as GenerateImageResponse;
}

function waitForJobPoll(signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, 5_000);
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", abort, { once: true });
  });
}

export type GenerateVideoResponse = {
  url: string;
  assetId: string;
  prompt: string;
  mimeType: string;
  width: number;
  height: number;
  durationSeconds: number;
};

export async function generateVideoDirect(
  accessToken: string,
  prompt: string,
  options?: {
    model?: string;
    duration?: number;
    resolution?: string;
    aspectRatio?: string;
    inputImages?: string[];
    inputVideo?: string;
    signal?: AbortSignal;
  },
): Promise<GenerateVideoResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/agent/generate-video`,
    {
      method: "POST",
      ...(options?.signal ? { signal: options.signal } : {}),
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify({
        prompt,
        ...(options?.model ? { model: options.model } : {}),
        ...(options?.duration != null ? { duration: options.duration } : {}),
        ...(options?.resolution ? { resolution: options.resolution } : {}),
        ...(options?.aspectRatio ? { aspectRatio: options.aspectRatio } : {}),
        ...(options?.inputVideo ? { inputVideo: options.inputVideo } : {}),
        ...(options?.inputImages?.length
          ? { inputImages: options.inputImages }
          : {}),
      }),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  if (response.status === 202) {
    const { jobId } = (await response.json()) as { jobId: string };
    const deadline = Date.now() + 30 * 60_000;
    while (Date.now() < deadline) {
      options?.signal?.throwIfAborted();
      const { job } = await fetchJob(accessToken, jobId, options?.signal);
      if (job.status === "succeeded") {
        const result = job.result;
        if (
          !result ||
          typeof result.signed_url !== "string" ||
          typeof result.asset_id !== "string" ||
          typeof result.mime_type !== "string" ||
          typeof result.width !== "number" ||
          typeof result.height !== "number"
        )
          throw new ApiApplicationError(
            "provider_result_missing",
            "视频任务已完成，但结果不完整。",
          );
        return {
          url: result.signed_url,
          assetId: result.asset_id,
          mimeType: result.mime_type,
          width: result.width,
          height: result.height,
          durationSeconds: Number(result.duration_seconds ?? 0),
          prompt,
        };
      }
      if (
        job.status === "dead_letter" ||
        job.status === "canceled" ||
        (job.status === "failed" && job.attempt_count >= job.max_attempts)
      )
        throw new ApiApplicationError(
          job.error_code ?? "provider_generation_failed",
          job.error_message ?? "视频生成失败。",
        );
      await waitForJobPoll(options?.signal);
    }
    throw new ApiApplicationError(
      "provider_timeout",
      "视频仍在后台生成，请在任务记录中查看状态。",
    );
  }
  return (await response.json()) as GenerateVideoResponse;
}

// --- Jobs API ---

export async function createImageEraseJob(
  accessToken: string,
  request: ImageEraseRequest,
  signal: AbortSignal,
): Promise<JobResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/jobs/image-erase`, {
    method: "POST",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(request),
    signal,
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as JobResponse;
}

export async function fetchJob(
  accessToken: string,
  jobId: string,
  signal?: AbortSignal,
): Promise<JobResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/jobs/${jobId}`, {
    headers: authHeaders(accessToken),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as JobResponse;
}

export async function cancelJob(
  accessToken: string,
  jobId: string,
): Promise<JobResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/jobs/${jobId}/cancel`,
    {
      method: "POST",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as JobResponse;
}

// --- Skills API ---

export async function fetchSkills(
  accessToken: string,
): Promise<SkillListResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/skills`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as SkillListResponse;
}

export async function fetchSkillDetail(
  accessToken: string,
  id: string,
): Promise<SkillDetailResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/skills/${id}`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as SkillDetailResponse;
}

export async function createSkill(
  accessToken: string,
  data: SkillCreateRequest,
): Promise<SkillDetailResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/skills`, {
    method: "POST",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(data),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as SkillDetailResponse;
}

export async function updateSkill(
  accessToken: string,
  id: string,
  data: SkillUpdateRequest,
): Promise<SkillDetailResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/skills/${id}`, {
    method: "PUT",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify(data),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as SkillDetailResponse;
}

export async function deleteSkill(
  accessToken: string,
  id: string,
): Promise<void> {
  const response = await fetch(`${getServerBaseUrl()}/api/skills/${id}`, {
    method: "DELETE",
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
}

export async function fetchSkillFiles(
  accessToken: string,
  skillId: string,
): Promise<{
  files: Array<{
    id: string;
    filePath: string;
    content: string;
    mimeType: string;
    createdAt: string;
    updatedAt: string;
  }>;
}> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/skills/${skillId}/files`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as {
    files: Array<{
      id: string;
      filePath: string;
      content: string;
      mimeType: string;
      createdAt: string;
      updatedAt: string;
    }>;
  };
}

// --- Workspace Skills API ---

export async function fetchWorkspaceSkills(
  accessToken: string,
): Promise<WorkspaceSkillListResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/workspaces/skills`, {
    headers: authHeaders(accessToken),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as WorkspaceSkillListResponse;
}

export async function installSkill(
  accessToken: string,
  skillId: string,
): Promise<void> {
  const response = await fetch(`${getServerBaseUrl()}/api/workspaces/skills`, {
    method: "POST",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify({ skillId }),
  });
  if (!response.ok) return handleErrorResponse(response);
}

export async function uninstallSkill(
  accessToken: string,
  skillId: string,
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/workspaces/skills/${skillId}`,
    {
      method: "DELETE",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

export async function toggleSkill(
  accessToken: string,
  skillId: string,
  enabled: boolean,
): Promise<void> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/workspaces/skills/${skillId}`,
    {
      method: "PATCH",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify({ enabled }),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
}

// --- Marketplace API ---

export async function searchMarketplace(
  accessToken: string,
  query: string,
  page = 1,
  limit = 20,
): Promise<MarketplaceSearchResponse> {
  const params = new URLSearchParams({
    q: query,
    page: String(page),
    limit: String(limit),
  });
  const response = await fetch(
    `${getServerBaseUrl()}/api/skills/marketplace/search?${params}`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as MarketplaceSearchResponse;
}

export async function getMarketplaceDetail(
  accessToken: string,
  packageName: string,
): Promise<MarketplaceDetail> {
  const params = new URLSearchParams({ name: packageName });
  const response = await fetch(
    `${getServerBaseUrl()}/api/skills/marketplace/detail?${params}`,
    { headers: authHeaders(accessToken) },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as MarketplaceDetail;
}

export async function installMarketplaceSkill(
  accessToken: string,
  packageName: string,
): Promise<SkillDetailResponse> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/skills/marketplace/install`,
    {
      method: "POST",
      headers: authJsonHeaders(accessToken),
      body: JSON.stringify({ packageName }),
    },
  );
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as SkillDetailResponse;
}

export async function importSkillFromUrl(
  accessToken: string,
  url: string,
): Promise<SkillDetailResponse> {
  const response = await fetch(`${getServerBaseUrl()}/api/skills/import`, {
    method: "POST",
    headers: authJsonHeaders(accessToken),
    body: JSON.stringify({ url }),
  });
  if (!response.ok) return handleErrorResponse(response);
  return (await response.json()) as SkillDetailResponse;
}
