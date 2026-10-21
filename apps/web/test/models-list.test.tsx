// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ModelsList } from "@/components/models-list";

afterEach(cleanup);

describe("ModelsList", () => {
  it("shows how to add models when empty", () => {
    render(<ModelsList models={[]} />);
    expect(screen.getByText(/No models configured/)).toHaveTextContent(
      "Use Fetch Models or edit models manually below.",
    );
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("groups unique model IDs using the shared categories", () => {
    render(
      <ModelsList
        models={[
          "gpt-4",
          "dall-e-3",
          "sora-turbo",
          "gpt-4-turbo",
          "nano-banana-2.1",
          "gpt-4",
        ]}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Chat Models (2)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Image Models (2)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Video Models (1)" }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Chat Models" })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(2);
    expect(
      within(screen.getByRole("list", { name: "Image Models" })).getByText(
        "nano-banana-2.1",
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Video Models" })).getByText(
        "sora-turbo",
      ),
    ).toBeInTheDocument();
  });

  it("hides empty categories and updates when models change", () => {
    const { rerender } = render(<ModelsList models={["gpt-4"]} />);
    expect(
      screen.queryByRole("list", { name: "Image Models" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: "Video Models" }),
    ).not.toBeInTheDocument();
    rerender(<ModelsList models={["sd3-medium"]} />);
    expect(
      screen.queryByRole("list", { name: "Chat Models" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("list", { name: "Image Models" }),
    ).toHaveTextContent("sd3-medium");
  });
});
