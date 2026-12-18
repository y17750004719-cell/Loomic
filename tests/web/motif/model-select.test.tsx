import "@testing-library/jest-dom/vitest";
import {
  ModelSelect,
  type ModelSelectGroup,
} from "@/components/ui/motif/model-select";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

const groups = [
  {
    id: "openai",
    label: "OpenAI",
    provider: { provider: "openai" },
    models: [
      { id: "gpt-5", name: "Studio", recommended: true },
      {
        id: "gpt-5-mini",
        name: "Compact",
        description: "Fast editing",
        keywords: ["budget"],
      },
      { id: "retired", name: "Retired", disabled: true },
    ],
  },
  {
    id: "google",
    label: "Google",
    provider: { provider: "google" },
    models: [{ id: "gemini-3", name: "Gemini Pro" }],
  },
] satisfies ModelSelectGroup[];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function open() {
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "模型" });
  await user.click(trigger);
  const search = await screen.findByRole("searchbox", { name: "搜索模型" });
  return { user, trigger, search };
}

it("keeps Home and End in the search field and stops popup input before the canvas", async () => {
  render(<ModelSelect ariaLabel="模型" groups={groups} />);
  const { search } = await open();
  await waitFor(() => expect(search).toHaveFocus());
  const popup = screen.getByRole("dialog", { name: "模型" });
  expect(popup).toHaveClass("nokey");
  const canvasEvent = vi.fn();
  document.addEventListener("keydown", canvasEvent);
  document.addEventListener("pointerdown", canvasEvent);
  try {
    for (const key of ["Home", "End", "Backspace", "Delete"])
      expect(fireEvent.keyDown(search, { key })).toBe(true);
    for (const [key, modifier] of [
      ["Shift", "shiftKey"],
      ["Meta", "metaKey"],
      ["Control", "ctrlKey"],
    ] as const)
      expect(fireEvent.keyDown(search, { key, [modifier]: true })).toBe(true);
    expect(search).toHaveFocus();
    const item = screen.getByRole("button", { name: "Studio" });
    fireEvent.pointerDown(item);
    fireEvent.keyDown(item, { key: "Delete" });
    expect(canvasEvent).not.toHaveBeenCalled();
  } finally {
    document.removeEventListener("keydown", canvasEvent);
    document.removeEventListener("pointerdown", canvasEvent);
  }
});

it.each([
  ["gemini pro", "Gemini Pro"],
  ["GOOGLE", "Gemini Pro"],
  ["gpt-5-mini", "Compact"],
  ["fast editing", "Compact"],
  ["budget", "Compact"],
])("matches %s in the model catalog", async (query, name) => {
  render(<ModelSelect ariaLabel="模型" groups={groups} />);
  const { user, search } = await open();
  await user.type(search, query);
  expect(screen.getByRole("button", { name })).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Studio" }),
  ).not.toBeInTheDocument();
});

it("deduplicates recommended models and keeps their picked state when filtering", async () => {
  render(<ModelSelect ariaLabel="模型" groups={groups} value="gpt-5" />);
  const { user, search } = await open();
  const studio = screen.getByRole("button", { name: "Studio" });
  expect(studio.closest("section")).toHaveTextContent("推荐");
  expect(studio).toHaveAttribute("aria-pressed", "true");
  expect(
    screen.getByRole("button", { name: "Compact" }).closest("section"),
  ).toHaveTextContent("OpenAI");
  await user.type(search, "OpenAI");
  expect(screen.getByRole("button", { name: "Studio" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(
    screen.getByRole("button", { name: "Studio" }).closest("section"),
  ).toHaveAttribute("data-section", "openai");
});

it("synchronizes the index on scroll and clears search when walking to a group", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  render(<ModelSelect ariaLabel="模型" groups={groups} />);
  const { user, search } = await open();
  const dialog = screen.getByRole("dialog", { name: "模型" });
  const list = dialog.querySelector<HTMLDivElement>(
    '[data-slot="model-select-list"]',
  );
  if (!list) throw new Error("Missing model list");
  const rail = within(screen.getByRole("group", { name: "供应商索引" }));
  expect(rail.getByRole("button", { name: "推荐" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  const sectionPositions = new Map([
    ["openai", 60],
    ["google", 220],
  ]);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      return DOMRect.fromRect({
        y:
          (sectionPositions.get(this.dataset.section ?? "") ?? 0) -
          (this.dataset.section ? list.scrollTop : 0),
      });
    },
  );
  Object.defineProperties(list, {
    scrollHeight: { value: 360 },
    clientHeight: { value: 130 },
  });
  list.scrollTop = 64;
  fireEvent.scroll(list);
  expect(rail.getByRole("button", { name: "OpenAI" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await user.type(search, "compact");
  expect(rail.getByRole("button", { name: "OpenAI" })).not.toHaveAttribute(
    "aria-current",
  );
  const scrollTo = vi.fn();
  Object.defineProperty(list, "scrollTo", { value: scrollTo });
  await user.click(rail.getByRole("button", { name: "Google" }));
  expect(search).toHaveValue("");
  expect(rail.getByRole("button", { name: "Google" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  expect(scrollTo).toHaveBeenCalledWith({ top: 220, behavior: "auto" });
});

it("focuses search, skips disabled options, wraps, and restores trigger focus on select and Escape", async () => {
  const selected = vi.fn();
  render(
    <ModelSelect ariaLabel="模型" groups={groups} onValueChange={selected} />,
  );
  const { user, trigger, search } = await open();
  await waitFor(() => expect(search).toHaveFocus());
  await user.keyboard("{ArrowDown}");
  expect(screen.getByRole("button", { name: "Studio" })).toHaveFocus();
  await user.keyboard("{ArrowUp}");
  expect(screen.getByRole("button", { name: "Gemini Pro" })).toHaveFocus();
  await user.keyboard("{ArrowUp}");
  expect(screen.getByRole("button", { name: "Compact" })).toHaveFocus();
  expect(screen.getByRole("button", { name: "Retired" })).toBeDisabled();
  await user.keyboard("{Home}{End}{Enter}");
  expect(selected).toHaveBeenCalledWith("gemini-3");
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(trigger).toHaveTextContent("Gemini Pro");
  expect(trigger).toHaveAccessibleDescription("Gemini Pro");
  await user.click(trigger);
  const reopened = await screen.findByRole("searchbox");
  await user.type(reopened, "compact");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  await user.click(trigger);
  expect(await screen.findByRole("searchbox")).toHaveValue("");
});

it("handles a disabled trigger, a single provider, and an empty search", async () => {
  const { rerender } = render(
    <ModelSelect ariaLabel="模型" groups={groups.slice(0, 1)} disabled />,
  );
  const trigger = screen.getByRole("button", { name: "模型" });
  expect(trigger).toBeDisabled();
  expect(trigger).toHaveAccessibleDescription("选择模型");
  fireEvent.click(trigger);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  rerender(
    <ModelSelect
      ariaLabel="模型"
      groups={groups.slice(0, 1)}
      emptyLabel="没有结果"
    />,
  );
  const { user, search } = await open();
  expect(
    screen.queryByRole("group", { name: "供应商索引" }),
  ).not.toBeInTheDocument();
  await user.type(search, "missing");
  expect(screen.getByRole("status")).toHaveTextContent("没有结果");
});
