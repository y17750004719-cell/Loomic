import { describe, expect, it } from "vitest";
import { sanitizeSvg } from "../../../apps/server/src/lib/svg-sanitizer.js";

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
      /script|foreignObject|iframe|href=|onload|onclick|https:/i,
    );
    expect(result).toContain("<path");
  });

  it("preserves SVG layers, large embedded raster images and a missing root namespace", () => {
    const png = `data:image/png;base64,${"A".repeat(70_000)}`;
    const result = sanitizeSvg(
      `<svg xmlns:xlink="http://www.w3.org/1999/xlink">
         <defs><clipPath id="clip"><rect width="10"/></clipPath><mask id="mask"><rect width="10"/></mask>
         <radialGradient fx="3" fy="4" fr="5"/></defs>
         <g clip-path="url(#clip)" mask="url(#mask)">
           <image href="${png}"/><image xlink:href="data:image/jpeg;base64,YQ=="/>
           <image href="data:image/webp;base64,YQ=="/>
           <text letter-spacing="1" word-spacing="2" text-decoration="underline">Layer</text>
         </g></svg>`,
    ).toString("utf8");
    for (const attribute of [
      'xmlns="http://www.w3.org/2000/svg"',
      `href="${png}"`,
      'xlink:href="data:image/jpeg;base64,YQ=="',
      'href="data:image/webp;base64,YQ=="',
      'clip-path="url(#clip)"',
      'mask="url(#mask)"',
      'fx="3"',
      'fy="4"',
      'fr="5"',
      'letter-spacing="1"',
      'word-spacing="2"',
      'text-decoration="underline"',
    ])
      expect(result).toContain(attribute);
  });

  it.each([
    "data:image/svg+xml;base64,PHN2Zy8+",
    "data:image/png;base64,YQ-_",
    "data:image/gif;base64,YQ==",
    "data:image/png;base64,",
    "javascript:void(0)",
    "http://example.test/photo.png",
    "file:///test.png",
    "blob:test",
    "#internal",
  ])("removes non-allowlisted image references %s", (href) => {
    const result = sanitizeSvg(
      `<svg xmlns:xlink="http://www.w3.org/1999/xlink"><image href="${href}" xlink:href="${href}"/></svg>`,
    ).toString("utf8");
    expect(result).not.toContain("href=");
  });

  it("permits raster data URIs only on image nodes and limits the full SVG size", () => {
    const result = sanitizeSvg(
      '<svg><textPath href="data:image/png;base64,YQ==">Layer</textPath></svg>',
    );
    expect(result.toString()).not.toContain("href=");
    const huge = "A".repeat(16 * 1024 * 1024);
    expect(() =>
      sanitizeSvg(`<svg><image href="data:image/png;base64,${huge}"/></svg>`),
    ).toThrow("oversized");
  });

  it("removes attribute values containing XML control characters", () => {
    const result = sanitizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0\u000c"/></svg>',
    ).toString("utf8");
    expect(result).not.toContain("\u000c");
    expect(result).not.toContain('d="');
  });

  it("accepts a UTF-8 BOM before an XML declaration", () => {
    const input = Buffer.from('\uFEFF<?xml version="1.0"?><svg><rect/></svg>');
    expect(sanitizeSvg(input).toString()).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>',
    );
  });

  it("checks control characters on raster and fragment references", () => {
    const result = sanitizeSvg(
      '<svg><image href="\u000cdata:image/png;base64,YQ=="/><text><textPath href="\u000b#id">Label</textPath></text></svg>',
    ).toString();
    expect(result).toContain("Label");
    expect(result).not.toContain("href=");
  });

  it("serializes CDATA as escaped text and limits its length", () => {
    expect(
      sanitizeSvg(
        "<svg><text><![CDATA[<script>example</script>]]></text></svg>",
      ).toString(),
    ).toContain("&lt;script&gt;example&lt;/script&gt;");
    expect(() =>
      sanitizeSvg(`<svg><text><![CDATA[${"x".repeat(100_001)}]]></text></svg>`),
    ).toThrow("SVG text exceeds the supported limit.");
  });

  it("rejects oversized buffers before decoding", () => {
    const input = Buffer.alloc(16 * 1024 * 1024 + 1);
    input.toString = () => {
      throw new Error("Unexpected decoding");
    };
    expect(() => sanitizeSvg(input)).toThrow("oversized SVG document");
  });

  it.each([
    '<!DOCTYPE svg [<!ENTITY x "bad">]><svg xmlns="http://www.w3.org/2000/svg"/>',
    "<html><svg/></html>",
    '<svg xmlns="https://example.test"/>',
    '<svg xmlns=""/>',
    '<svg xmlns="http://www.w3.org/2000/svg"><path></svg>',
  ])("rejects malformed or prohibited XML", (value) => {
    expect(() => sanitizeSvg(value)).toThrow();
  });
});
