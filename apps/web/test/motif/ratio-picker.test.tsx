import "@testing-library/jest-dom/vitest";
import { RatioIcon, RatioPicker } from "@/components/ui/motif/ratio-picker";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

afterEach(cleanup);

it("draws to-scale thumbnails in equal-sized windows with a selected reference box", () => {
  const { container } = render(
    <>
      <RatioIcon ratio="16:9" size={18} showReferenceBox />
      <RatioIcon ratio="9:16" size={18} />
    </>,
  );
  const [wide, tall] = container.children;
  expect(wide).toHaveStyle({ width: "18px", height: "18px" });
  expect(tall).toHaveStyle({ width: "18px", height: "18px" });
  expect(wide?.lastElementChild).toHaveStyle({ width: "16px", height: "9px" });
  expect(tall?.lastElementChild).toHaveStyle({ width: "9px", height: "16px" });
  expect(wide?.querySelector(".border-dashed")).toBeInTheDocument();
  expect(tall?.querySelector(".border-dashed")).toBeNull();
});

it.each(["auto", "adaptive", "自动", "自适应"])(
  "uses the Scan icon for %s",
  (ratio) => {
    const { container } = render(<RatioIcon ratio={ratio} />);
    expect(container.querySelector("svg.lucide-scan")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  },
);

it("uses a named group only when labeled and respects option and group disabled states", () => {
  const onChange = vi.fn();
  const options = [
    "16:9",
    { value: "auto", label: "自动", disabled: true, title: "不可用" },
  ];
  const picker = (disabled: boolean) => (
    <RatioPicker
      aria-label="宽高比"
      disabled={disabled}
      options={options}
      value="16:9"
      onChange={onChange}
    />
  );
  const { rerender } = render(picker(false));
  expect(screen.getByRole("group", { name: "宽高比" })).toHaveStyle({
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  });
  const automatic = screen.getByRole("button", { name: "自动" });
  expect(automatic).toBeDisabled();
  expect(automatic).toHaveAttribute("title", "不可用");
  fireEvent.click(automatic);
  const wide = screen.getByRole("button", { name: "16:9" });
  expect(wide).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(wide);
  expect(onChange).toHaveBeenCalledExactlyOnceWith("16:9");
  rerender(picker(true));
  expect(wide).toBeDisabled();
  fireEvent.click(wide);
  expect(onChange).toHaveBeenCalledOnce();
  rerender(
    <fieldset>
      <legend>宽高比</legend>
      <RatioPicker options={options} value="16:9" onChange={onChange} />
    </fieldset>,
  );
  expect(screen.getAllByRole("group")).toEqual([
    screen.getByRole("group", { name: "宽高比" }),
  ]);
});
