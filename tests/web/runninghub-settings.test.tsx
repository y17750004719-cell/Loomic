import "@testing-library/jest-dom/vitest";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  SettingsForm,
  type WorkflowApi,
} from "../../addons/runninghub/web/settings";
import type { Definition, Preview } from "../../addons/runninghub/workflow";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type WorkflowDefinition = Extract<Definition, { workflowId: string }>;
type AppDefinition = Extract<Definition, { webappId: string }>;

function workflowDefinition(
  overrides: Partial<WorkflowDefinition>,
): WorkflowDefinition {
  return {
    id: "3c615948-a31d-4b1f-8535-fcc4db863b47",
    connectionId: "runninghub",
    workflowId: "123456",
    revision: 2,
    name: "工作流 A",
    fields: [],
    signature: "a".repeat(64),
    archived: false,
    ...overrides,
  };
}

function appDefinition(overrides: Partial<AppDefinition>): AppDefinition {
  return {
    id: "8ec663de-9e59-4993-8754-537362170da0",
    connectionId: "runninghub",
    sourceType: "app",
    webappId: "654321",
    revision: 2,
    name: "应用 B",
    fields: [],
    signature: "b".repeat(64),
    archived: true,
    ...overrides,
  };
}

const workflowPreview: Preview = {
  workflowId: "123456",
  signature: "a".repeat(64),
  nodes: [],
  edges: [],
  fields: [],
};

function HostedSettings(props: ComponentProps<typeof SettingsForm>) {
  const { confirm, dialog } = useConfirmDialog();
  return (
    <>
      {dialog}
      <SettingsForm {...props} confirm={confirm} />
    </>
  );
}

function renderSettings(definitions: Definition[], hosted = false) {
  const requestMock = vi.fn(
    async (path: string, _body?: unknown): Promise<unknown> =>
      path === "definitions"
        ? { definitions }
        : path === "preview"
          ? workflowPreview
          : { ok: true },
  );
  const request = requestMock as unknown as WorkflowApi;
  const Form = hosted ? HostedSettings : SettingsForm;
  render(
    <Form
      connections={[{ hasKey: true, keyPreview: "fixture", enabled: true }]}
      onSave={vi.fn(async () => {})}
      request={request}
    />,
  );
  return requestMock;
}

it("shows delete alongside active and archived definition actions", async () => {
  renderSettings([
    workflowDefinition({ name: "工作流 A" }),
    appDefinition({ name: "应用 B" }),
  ]);

  const active = await screen.findByRole("article", { name: "工作流 A" });
  const archived = screen.getByRole("article", { name: "应用 B" });
  expect(within(active).getByRole("button", { name: "编辑" })).toBeVisible();
  expect(within(active).getByRole("button", { name: "刷新" })).toBeVisible();
  expect(within(active).getByRole("button", { name: "删除" })).toBeVisible();
  expect(within(active).queryByRole("button", { name: "归档" })).toBeNull();
  expect(
    within(archived).getByRole("button", { name: "重新导入" }),
  ).toBeVisible();
  expect(within(archived).getByRole("button", { name: "删除" })).toBeVisible();
});

it("requires confirmation and removes the definition after a successful delete", async () => {
  const request = renderSettings([workflowDefinition({ name: "工作流 A" })]);
  const user = userEvent.setup();
  const article = await screen.findByRole("article", { name: "工作流 A" });

  const trigger = within(article).getByRole("button", { name: "删除" });
  await user.click(trigger);
  const prompt = screen.getByRole("alertdialog");
  expect(prompt).toHaveTextContent("删除工作流");
  expect(prompt).toHaveClass("relative", "z-10");
  expect(within(prompt).getByRole("button", { name: "取消" })).toHaveFocus();
  expect(screen.getByRole("alertdialog")).toHaveTextContent(
    "确定删除「工作流 A」吗？画布上引用它的节点和工具来源绑定将无法继续运行它。",
  );
  await user.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "取消",
    }),
  );
  expect(request).not.toHaveBeenCalledWith("delete", expect.anything());
  expect(article).toBeInTheDocument();
  expect(trigger).toHaveFocus();

  await user.click(within(article).getByRole("button", { name: "删除" }));
  await user.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "删除",
    }),
  );
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith("delete", {
      id: "3c615948-a31d-4b1f-8535-fcc4db863b47",
      revision: 2,
    }),
  );
  await waitFor(() =>
    expect(screen.queryByRole("article", { name: "工作流 A" })).toBeNull(),
  );
  expect(screen.getByText("工作流已删除。")).toBeVisible();
});

const editorName = "RunningHub 工作流编辑器";

it.each(["host", "fallback"])(
  "keeps the dirty editor open on Escape in the %s confirmation and closes it on confirm",
  async (mode) => {
    const hosted = mode === "host";
    const user = userEvent.setup();
    renderSettings([workflowDefinition({})], hosted);
    const trigger = within(
      await screen.findByRole("article", { name: "工作流 A" }),
    ).getByRole("button", { name: "编辑" });
    await user.click(trigger);
    const editor = await screen.findByRole("dialog", { name: editorName });
    expect(editor.tagName).toBe("DIV");
    expect(editor.parentElement).toHaveClass("z-40");
    expect(editor).toHaveFocus();
    const name = within(editor).getByLabelText("工作流名称");
    await user.type(name, " 草稿");
    await user.keyboard("{Escape}");
    const prompt = () =>
      screen.getByRole(hosted ? "dialog" : "alertdialog", {
        name: "放弃未保存修改",
      });
    expect(prompt()).toHaveTextContent("放弃未保存修改");
    if (!hosted) {
      expect(
        within(prompt()).getByRole("button", { name: "取消" }),
      ).toHaveFocus();
      await user.tab({ shift: true });
      expect(
        within(prompt()).getByRole("button", { name: "放弃并关闭" }),
      ).toHaveFocus();
    }
    await user.keyboard("{Escape}");
    expect(screen.queryByText("放弃未保存修改")).not.toBeInTheDocument();
    expect(editor).toBeVisible();
    expect(name).toHaveValue("工作流 A 草稿");
    if (!hosted) expect(name).toHaveFocus();
    await user.click(within(editor).getByRole("button", { name: "关闭" }));
    await user.click(
      within(prompt()).getByRole("button", { name: "放弃并关闭" }),
    );
    expect(
      screen.queryByRole("dialog", { name: editorName }),
    ).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  },
);

it.each(["host", "fallback"])(
  "releases the busy state after cancelling or accepting the %s conflict confirmation",
  async (mode) => {
    const hosted = mode === "host";
    const user = userEvent.setup();
    const request = renderSettings([workflowDefinition({})], hosted);
    await user.click(await screen.findByRole("button", { name: "编辑" }));
    const editor = await screen.findByRole("dialog", { name: editorName });
    const name = within(editor).getByLabelText("工作流名称");
    await user.type(name, " 草稿");
    request.mockRejectedValueOnce(
      Object.assign(new Error("版本冲突"), { status: 409 }),
    );
    const save = within(editor).getByRole("button", { name: "保存工作流" });
    await user.click(save);
    expect(await within(editor).findByRole("alert")).toHaveTextContent(
      "版本冲突",
    );
    expect(save).toBeDisabled();

    const refresh = async () => {
      request.mockResolvedValueOnce(workflowPreview).mockResolvedValueOnce({
        definitions: [workflowDefinition({ revision: 3, name: "最新工作流" })],
      });
      await user.click(
        within(editor).getByRole("button", { name: "重新读取" }),
      );
      return screen.findByRole(hosted ? "dialog" : "alertdialog", {
        name: "载入最新保存版本",
      });
    };
    expect(await refresh()).toBeVisible();
    expect(name).toBeDisabled();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(name).toBeEnabled());
    expect(name).toHaveValue("工作流 A 草稿");
    expect(save).toBeDisabled();

    await user.click(
      within(await refresh()).getByRole("button", { name: "继续载入" }),
    );
    await waitFor(() => expect(save).toBeEnabled());
    expect(name).toHaveValue("最新工作流");
  },
);

it("sets API key autofill hints on the RunningHub credential field", () => {
  renderSettings([]);
  const field = screen.getByLabelText("API 密钥");
  expect(field).toHaveAttribute("type", "password");
  expect(field).toHaveAttribute("name", "runninghub-api-key");
  expect(field).toHaveAttribute("autocomplete", "new-password");
  expect(field).toHaveAttribute("spellcheck", "false");
  expect(field).toHaveAttribute("data-1p-ignore");
  expect(field).toHaveAttribute("data-lpignore", "true");
  expect(field).toHaveValue("");
});
