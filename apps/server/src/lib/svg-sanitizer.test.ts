import { describe, expect, it } from "vitest";
import { sanitizeSvg } from "./svg-sanitizer.js";

describe("sanitizeSvg", () => {
  it("preserves safe vector shapes and internal gradients", () => {
    const result = sanitizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs><path d="M0 0h20v10H0z" fill="url(#g)"/></svg>',
    ).toString("utf8");
    expect(result).toContain("<path");
    expect(result).toContain("url(#g)");
    expect(result).not.toContain("script");
  });

  it("removes active content, event handlers, and external references", () => {
    const result = sanitizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script><foreignObject><iframe src="https://bad.test"/></foreignObject><image href="https://bad.test/a.png"/><path d="M0 0" fill="url(https://bad.test/x)" onclick="alert(1)"/></svg>',
    ).toString("utf8");
    expect(result).not.toMatch(
      /script|foreignObject|iframe|image|onload|onclick|https:/i,
    );
    expect(result).toContain("<path");
  });

  it("removes attribute values containing XML control characters", () => {
    const result = sanitizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0\u000c"/></svg>',
    ).toString("utf8");
    expect(result).not.toContain("\u000c");
    expect(result).not.toContain('d="');
  });

  it.each([
    '<!DOCTYPE svg [<!ENTITY x "bad">]><svg xmlns="http://www.w3.org/2000/svg"/>',
    "<html><svg/></html>",
    '<svg xmlns="http://www.w3.org/2000/svg"><path></svg>',
  ])("rejects malformed or prohibited XML", (value) => {
    expect(() => sanitizeSvg(value)).toThrow();
  });
});
