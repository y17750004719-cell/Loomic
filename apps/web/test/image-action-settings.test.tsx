// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ImageToolsSection } from "@/components/image-tools-section";
import { ImageActionSettings } from "@/components/workflow/nodes/image-action-settings";
import type { ImageModelInfo } from "@/lib/server-api";
import type { Definition } from "@loomic/addon-runninghub/workflow";
import type { WorkflowActionSource, WorkflowActions } from "@loomic/shared";

vi.mock("@/providers/addons", async () => {
  const { providerPlugin } = await import("@loomic/addon-runninghub/web");
  return { imageActionAdapters: [providerPlugin.imageActions] };
});

const imageModels: ImageModelInfo[] = [
  {
    id: "relay/images:gpt-image-2.6-flare",
    displayName: "Flare",
    providerId: "relay",
    connectionId: "images",
    model: "gpt-image-2.6-flare",
    imageCapabilities: {
      regionEdit: "mask",
      transparentBackground: true,
      outputFormats: ["png"],
      qualities: [],
      resolutions: [],
      inputModes: ["image-to-image"],
      maxOutputs: 1,
    },
    description: "fixture",
    provider: "relay",
  },
];

describe("ImageActionSettings", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  function combo(index: number): HTMLElement {
    const value = screen.getAllByRole("combobox")[index];
    if (!value) throw new Error(`Missing combobox ${index}`);
    return value;
  }

  it.each(["cutout", "erase", "repaint"] as const)(
    "shows all three source choices for %s",
    (action) => {
      render(
        <ImageActionSettings
          action={action}
          token="fixture"
          saved={undefined}
          imageModels={imageModels}
          onSave={vi.fn().mockResolvedValue(undefined)}
        />,
      );
      const select = combo(0);
      const workflow = within(select).getByRole("option", {
        name: "RunningHub 工作流",
      });
      const app = within(select).getByRole("option", {
        name: "RunningHub 人工智能应用",
      });
      const models = within(select).getByRole("option", {
        name: "已接入的模型",
      });
      expect([
        workflow.textContent,
        app.textContent,
        models.textContent,
      ]).toEqual([
        "RunningHub 工作流",
        "RunningHub 人工智能应用",
        "已接入的模型",
      ]);
      expect(workflow).toBeEnabled();
      expect(app).toBeEnabled();
      expect(models).toBeEnabled();
    },
  );

  it("restores the actual RunningHub app and its fields after saving and reloading global settings", async () => {
    const definition: Definition = {
      id: "00000000-0000-4000-8000-000000000002",
      connectionId: "runninghub",
      sourceType: "app",
      webappId: "123",
      revision: 1,
      name: "主体提取",
      archived: false,
      signature: "fixture",
      fields: [
        {
          slotId: "image",
          nodeId: "1",
          fieldName: "image",
          classType: "LoadImage",
          kind: "image",
          label: "上传处理的图片",
          required: true,
        },
        {
          slotId: "resolution",
          nodeId: "2",
          fieldName: "resolution",
          classType: "Number",
          kind: "number",
          label: "处理分辨率",
          required: false,
          defaultValue: 1024,
        },
      ],
    };
    let imageActions: WorkflowActions = {};
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      const path = new URL(input).pathname;
      if (path === "/api/runninghub/definitions") {
        return Response.json({ definitions: [definition] });
      }
      if (path === "/api/image-models") return Response.json({ models: [] });
      if (path === "/api/workspace/settings") {
        if (init?.method === "PUT") {
          imageActions = JSON.parse(String(init.body)).imageActions;
        }
        return Response.json({ settings: { imageActions } });
      }
      throw new Error(`Unexpected request: ${path}`);
    });

    const tools = <ImageToolsSection token="fixture" action="cutout" />;
    const first = render(tools);
    const appSource = "runninghub:app";
    const appValue = `${definition.id}:${definition.revision}`;
    fireEvent.change(await screen.findByRole("combobox", { name: /^来源/ }), {
      target: { value: appSource },
    });
    await screen.findByRole("option", { name: "主体提取 · v1" });
    fireEvent.change(screen.getByRole("combobox", { name: /^AI 应用/ }), {
      target: { value: appValue },
    });
    fireEvent.change(screen.getByRole("combobox", { name: /^原图字段/ }), {
      target: { value: "image" },
    });
    fireEvent.change(screen.getByRole("spinbutton", { name: "处理分辨率" }), {
      target: { value: "2048" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存绑定" }));
    await screen.findByText("已保存绑定");
    expect(imageActions.cutout).toEqual({
      type: "runninghub",
      variant: "app",
      definitionId: definition.id,
      revision: 1,
      map: { image: "image", params: { resolution: 2048 } },
    });

    async function expectSavedApp() {
      expect(
        await screen.findByRole("combobox", { name: /^来源/ }),
      ).toHaveValue(appSource);
      await screen.findByRole("option", { name: "主体提取 · v1" });
      expect(screen.getByRole("combobox", { name: /^AI 应用/ })).toHaveValue(
        appValue,
      );
      expect(screen.getByRole("combobox", { name: /^原图字段/ })).toHaveValue(
        "image",
      );
      expect(
        screen.getByRole("spinbutton", { name: "处理分辨率" }),
      ).toHaveValue(2048);
    }
    await expectSavedApp();
    first.unmount();
    const reopened = render(tools);
    await expectSavedApp();
    reopened.unmount();

    // Older bindings have the definition ID but did not store the variant.
    imageActions = {
      cutout: {
        ...imageActions.cutout,
        type: "runninghub",
        variant: undefined,
      },
    };
    render(tools);
    await waitFor(expectSavedApp);
  });

  it.each(["cutout", "erase", "repaint"] as const)(
    "saves a model binding for %s",
    async (action) => {
      const onSave = vi.fn().mockResolvedValue(undefined);
      render(
        <ImageActionSettings
          action={action}
          token="fixture"
          saved={undefined}
          imageModels={imageModels}
          onSave={onSave}
        />,
      );
      fireEvent.change(combo(0), { target: { value: "model" } });
      fireEvent.change(combo(1), {
        target: { value: "relay/images:gpt-image-2.6-flare" },
      });
      fireEvent.click(screen.getByRole("button", { name: "保存绑定" }));
      await waitFor(() =>
        expect(onSave).toHaveBeenCalledWith({
          type: "model",
          connectionId: "relay/images",
          modelId: "gpt-image-2.6-flare",
        }),
      );
    },
  );

  it("keeps the saved binding visible immediately after saving", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <ImageActionSettings
        action="erase"
        token="fixture"
        saved={undefined}
        imageModels={imageModels}
        onSave={onSave}
      />,
    );
    fireEvent.change(combo(0), {
      target: { value: "model" },
    });
    fireEvent.change(combo(1), {
      target: { value: "relay/images:gpt-image-2.6-flare" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存绑定" }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        type: "model",
        connectionId: "relay/images",
        modelId: "gpt-image-2.6-flare",
      }),
    );
    expect(screen.getAllByRole("combobox")[0]).toHaveValue("model");
    expect(screen.getByText("已保存绑定")).toBeInTheDocument();
  });

  it.each(["global", "canvas"] as const)(
    "keeps the parent-saved %s binding after closing and reopening",
    async (scope) => {
      const inherited = { type: "runninghub", variant: "workflow" } as const;
      function Parent() {
        const [globalSource, setGlobalSource] =
          useState<WorkflowActionSource>();
        const [canvasSource, setCanvasSource] =
          useState<WorkflowActionSource>();
        const [open, setOpen] = useState(true);
        const saved = scope === "canvas" ? canvasSource : globalSource;
        return (
          <>
            <button type="button" onClick={() => setOpen(!open)}>
              {open ? "关闭面板" : "打开面板"}
            </button>
            {open && (
              <ImageActionSettings
                action="erase"
                token="fixture"
                saved={saved}
                inherited={scope === "canvas" ? inherited : undefined}
                isOverridden={
                  scope === "canvas" ? Boolean(canvasSource) : undefined
                }
                imageModels={imageModels}
                onSave={async (source) => {
                  if (scope === "canvas") setCanvasSource(source);
                  else if (source) setGlobalSource(source);
                }}
              />
            )}
          </>
        );
      }

      render(<Parent />);
      fireEvent.change(combo(0), { target: { value: "model" } });
      fireEvent.change(combo(1), {
        target: { value: "relay/images:gpt-image-2.6-flare" },
      });
      fireEvent.click(screen.getByRole("button", { name: "保存绑定" }));

      await waitFor(() => expect(combo(0)).toHaveValue("model"));
      expect(combo(1)).toHaveValue("relay/images:gpt-image-2.6-flare");

      fireEvent.click(screen.getByRole("button", { name: "关闭面板" }));
      fireEvent.click(screen.getByRole("button", { name: "打开面板" }));
      await waitFor(() => expect(combo(0)).toHaveValue("model"));
      expect(combo(1)).toHaveValue("relay/images:gpt-image-2.6-flare");
    },
  );
});
