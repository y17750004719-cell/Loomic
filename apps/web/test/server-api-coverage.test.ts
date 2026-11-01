// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createProject,
  createRun,
  createSession,
  createSkill,
  deleteAsset,
  deleteProject,
  deleteSession,
  deleteSkill,
  fetchCanvas,
  fetchImageModels,
  fetchJob,
  fetchMessages,
  fetchModels,
  fetchProject,
  fetchSessions,
  fetchSkillDetail,
  fetchSkillFiles,
  fetchSkills,
  fetchViewer,
  fetchWorkspaceSettings,
  fetchWorkspaceSkills,
  generateImageDirect,
  generateVideoDirect,
  getAssetUrl,
  getMarketplaceDetail,
  importSkillFromUrl,
  installMarketplaceSkill,
  installSkill,
  saveCanvas,
  saveMessage,
  searchMarketplace,
  toggleSkill,
  uninstallSkill,
  updateProfile,
  updateProject,
  updateSessionTitle,
  updateSkill,
  updateWorkspaceSettings,
  uploadFile,
  uploadThumbnail,
} from "../src/lib/server-api";

const mockFetch = vi.fn();
globalThis.fetch = mockFetch;

describe("server API request contracts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SERVER_BASE_URL", "http://localhost:3001");
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
    });
  });

  it("covers project, canvas, settings, session, upload and generation requests", async () => {
    await createRun({ sessionId: "s", conversationId: "c", prompt: "p" });
    await createProject("token", { name: "Project" });
    await deleteProject("token", "p1");
    await fetchProject("token", "p1");
    await updateProject("token", "p1", { name: "Renamed" });
    await fetchCanvas("token", "c1");
    await saveCanvas(
      "token",
      "c1",
      {
        elements: [],
        appState: {},
        files: {},
      },
      3,
    );
    await saveCanvas(
      "token",
      "c1",
      { elements: [], appState: {}, files: {} },
      3,
      true,
    );
    await uploadThumbnail(
      "token",
      "p1",
      new Blob(["image"], { type: "image/webp" }),
    );
    await updateProfile("token", { displayName: "User" });
    await fetchWorkspaceSettings("token");
    await updateWorkspaceSettings("token", { defaultModel: "model" });
    await fetchModels();
    await fetchSessions("token", "canvas-unique");
    await createSession("token", "c1", "Session");
    await updateSessionTitle("token", "s1", "Renamed");
    await deleteSession("token", "s1");
    await fetchMessages("token", "s1");
    await saveMessage("token", "s1", {
      role: "user",
      content: "Hello",
    } as never);
    await uploadFile(
      "token",
      new File(["file"], "note.txt", { type: "text/plain" }),
      "p1",
      "c1",
    );
    const assetUrlSignal = new AbortController().signal;
    await getAssetUrl("token", "asset-1", assetUrlSignal);
    expect(mockFetch).toHaveBeenCalledWith(
      "http://localhost:3001/api/uploads/asset-1/url",
      expect.objectContaining({ signal: assetUrlSignal }),
    );
    await deleteAsset("token", "asset-1");
    await fetchImageModels();
    await generateImageDirect("token", "A poster", {
      model: "image:model",
      connectionId: "connection-1",
      ratio: "wide",
      resolution: "1k",
      quality: "high",
      inputImages: ["data:image/png;base64,AQID"],
    });
    await generateVideoDirect("token", "A clip", {
      model: "video:model",
      duration: 5,
      resolution: "1080p",
      aspectRatio: "16:9",
      inputImages: ["asset-1"],
    });
    await fetchJob("token", "job-1");

    const imageRequest = mockFetch.mock.calls.find(([url]) =>
      String(url).endsWith("/api/agent/generate-image"),
    );
    const canvasBodies = mockFetch.mock.calls
      .filter(
        ([url, init]) =>
          String(url).endsWith("/api/canvases/c1") && init?.method === "PUT",
      )
      .map(([, init]) => JSON.parse(String(init?.body)) as object);
    expect(JSON.parse(imageRequest?.[1].body)).toMatchObject({
      inputImages: ["data:image/png;base64,AQID"],
    });
    expect(canvasBodies).toHaveLength(2);
    const [defaultSaveBody, broadcastSaveBody] = canvasBodies;
    expect(defaultSaveBody).not.toHaveProperty("notifySync");
    expect(broadcastSaveBody).toMatchObject({ notifySync: true });
    const urls = mockFetch.mock.calls.map(([url]) => String(url));
    expect(urls).toEqual(
      expect.arrayContaining([
        "http://localhost:3001/api/projects/p1",
        "http://localhost:3001/api/canvases/c1",
        "http://localhost:3001/api/agent/generate-image",
        "http://localhost:3001/api/agent/generate-video",
        "http://localhost:3001/api/jobs/job-1",
      ]),
    );
    expect(mockFetch).toHaveBeenCalledWith(
      "http://localhost:3001/api/agent/generate-video",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer token" }),
      }),
    );
  });

  it("covers skills, workspace skills and marketplace requests", async () => {
    await fetchSkills("token");
    await fetchSkillDetail("token", "skill-1");
    await createSkill("token", { name: "Demo", slug: "demo" } as never);
    await updateSkill("token", "skill-1", { name: "Updated" } as never);
    await deleteSkill("token", "skill-1");
    await fetchSkillFiles("token", "skill-1");
    await fetchWorkspaceSkills("token");
    await installSkill("token", "skill-1");
    await uninstallSkill("token", "skill-1");
    await toggleSkill("token", "skill-1", true);
    await searchMarketplace("token", "poster", 2, 10);
    await getMarketplaceDetail("token", "demo-skill");
    await installMarketplaceSkill("token", "demo-skill");
    await importSkillFromUrl("token", "https://github.com/example/skill");

    expect(mockFetch).toHaveBeenCalledWith(
      "http://localhost:3001/api/skills/marketplace/search?q=poster&page=2&limit=10",
      expect.objectContaining({ headers: { Authorization: "Bearer token" } }),
    );
    expect(mockFetch).toHaveBeenCalledWith(
      "http://localhost:3001/api/workspaces/skills/skill-1",
      expect.objectContaining({ method: "PATCH" }),
    );
  });

  it("maps structured application errors and auth failures", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 422,
      json: async () => ({
        error: { code: "invalid_input", message: "Bad input" },
      }),
    });
    await expect(fetchViewer("token")).rejects.toMatchObject({
      name: "ApiApplicationError",
      code: "invalid_input",
      message: "Bad input",
    });

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ error: { message: "Expired" } }),
    });
    await expect(fetchWorkspaceSkills("expired")).rejects.toMatchObject({
      name: "ApiAuthError",
    });
  });
});
