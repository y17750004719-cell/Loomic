// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BrandKitEditor } from "@/components/brand-kit/brand-kit-editor";
import { BrandKitSidebar } from "@/components/brand-kit/brand-kit-sidebar";
import { EmptyState } from "@/components/brand-kit/empty-state";

const kit = {
  id: "kit-1",
  name: "Studio",
  is_default: false,
  guidance_text: "Keep it clean",
  cover_url: null,
  created_at: "2026-10-18T00:00:00.000Z",
  updated_at: "2026-10-18T00:00:00.000Z",
  assets: [
    {
      id: "color-1",
      asset_type: "color" as const,
      display_name: "Primary",
      role: null,
      sort_order: 0,
      text_content: "#ffffff",
      file_url: null,
      metadata: {},
      created_at: "2026-10-18T00:00:00.000Z",
      updated_at: "2026-10-18T00:00:00.000Z",
    },
    {
      id: "font-1",
      asset_type: "font" as const,
      display_name: "Inter Regular",
      role: null,
      sort_order: 1,
      text_content: "Inter",
      file_url: null,
      metadata: { weight: "400" },
      created_at: "2026-10-18T00:00:00.000Z",
      updated_at: "2026-10-18T00:00:00.000Z",
    },
  ],
};

afterEach(cleanup);

function item<T>(items: T[], index: number): T {
  const value = items[index];
  if (!value) throw new Error(`Missing test item at index ${index}`);
  return value;
}

describe("brand kit component coverage", () => {
  it("renders editor sections and exercises the local controls", () => {
    const onUpdateKit = vi.fn();
    const onDeleteKit = vi.fn();
    const onDuplicateKit = vi.fn();
    const onAddAsset = vi.fn();
    const onUpdateAsset = vi.fn();
    const onDeleteAsset = vi.fn();
    const onUploadAsset = vi.fn();
    render(
      <BrandKitEditor
        kit={kit}
        onUpdateKit={onUpdateKit}
        onDeleteKit={onDeleteKit}
        onDuplicateKit={onDuplicateKit}
        onAddAsset={onAddAsset}
        onUpdateAsset={onUpdateAsset}
        onDeleteAsset={onDeleteAsset}
        onUploadAsset={onUploadAsset}
      />,
    );

    expect(screen.getByText("Colors")).toBeInTheDocument();
    expect(screen.getByText("Fonts")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(screen.getByRole("button", { name: "复制" }));
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(screen.getByRole("button", { name: "删除" }));
    fireEvent.change(screen.getByPlaceholderText(/Describe your brand voice/), {
      target: { value: "Updated guidance" },
    });
    fireEvent.blur(screen.getByPlaceholderText(/Describe your brand voice/));
    fireEvent.click(screen.getByRole("button", { name: "Add color" }));
    expect(onUpdateKit).toHaveBeenCalled();
    expect(onDuplicateKit).toHaveBeenCalled();
    expect(onDeleteKit).toHaveBeenCalled();
  });

  it("renders sidebar and empty state actions", () => {
    const onCreateKit = vi.fn();
    const onSelectKit = vi.fn();
    const onDeleteKit = vi.fn();
    render(
      <>
        <BrandKitSidebar
          kits={[
            {
              id: "kit-1",
              name: "Studio",
              is_default: true,
              cover_url: null,
              asset_counts: { color: 0, font: 0, logo: 0, image: 0 },
              created_at: "2026-10-18T00:00:00.000Z",
              updated_at: "2026-10-18T00:00:00.000Z",
            },
          ]}
          selectedKitId="kit-1"
          onSelectKit={onSelectKit}
          onCreateKit={onCreateKit}
          onDeleteKit={onDeleteKit}
        />
        <EmptyState onCreateKit={onCreateKit} />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "New Kit" }));
    fireEvent.click(item(screen.getAllByRole("button", { name: /Studio/ }), 0));
    fireEvent.click(screen.getByRole("button", { name: "Delete Studio" }));
    fireEvent.click(screen.getByRole("button", { name: "Create Brand Kit" }));
    expect(onCreateKit).toHaveBeenCalledTimes(2);
    expect(onSelectKit).toHaveBeenCalledWith("kit-1");
    expect(onDeleteKit).toHaveBeenCalledWith("kit-1");
  });
});
