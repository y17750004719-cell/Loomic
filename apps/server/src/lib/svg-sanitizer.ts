import { DOMParser, type Element, XMLSerializer } from "@xmldom/xmldom";

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_NODES = 20_000;
const MAX_DEPTH = 128;
const MAX_ATTRIBUTE_LENGTH = 65_536;
const ELEMENTS = new Set([
  "svg",
  "g",
  "defs",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "textPath",
  "title",
  "desc",
  "linearGradient",
  "radialGradient",
  "stop",
  "clipPath",
  "mask",
  "pattern",
  "marker",
  "symbol",
]);
const ATTRIBUTES = new Set([
  "xmlns",
  "xmlns:xlink",
  "xml:space",
  "id",
  "href",
  "xlink:href",
  "viewbox",
  "preserveaspectratio",
  "version",
  "width",
  "height",
  "x",
  "y",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "x1",
  "y1",
  "x2",
  "y2",
  "d",
  "points",
  "transform",
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-miterlimit",
  "opacity",
  "color",
  "display",
  "visibility",
  "font-family",
  "font-size",
  "font-style",
  "font-weight",
  "text-anchor",
  "dominant-baseline",
  "textlength",
  "lengthadjust",
  "gradientunits",
  "gradienttransform",
  "spreadmethod",
  "offset",
  "stop-color",
  "stop-opacity",
  "clippathunits",
  "maskunits",
  "maskcontentunits",
  "patternunits",
  "patterncontentunits",
  "patterntransform",
  "markerwidth",
  "markerheight",
  "markerunits",
  "refx",
  "refy",
  "orient",
  "vector-effect",
  "shape-rendering",
]);
const LOCAL_URL = /^url\(\s*(['"]?)#[\w:.-]+\1\s*\)$/i;
const LOCAL_FRAGMENT = /^#[\w:.-]+$/;

function hasUnsafeControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d)
      return true;
  }
  return false;
}

export function sanitizeSvg(input: Buffer | string): Buffer {
  const source = typeof input === "string" ? input : input.toString("utf8");
  const byteLength = Buffer.byteLength(source);
  if (!byteLength || byteLength > MAX_BYTES || /<!DOCTYPE\b/i.test(source))
    throw new Error("Invalid or oversized SVG document.");

  const document = new DOMParser({
    onError(_level, message) {
      throw new Error(`Invalid SVG document: ${message}`);
    },
  }).parseFromString(source, "image/svg+xml");
  const root = document.documentElement;
  if (
    !root ||
    root.localName !== "svg" ||
    root.namespaceURI !== SVG_NS ||
    document.doctype
  )
    throw new Error("Invalid SVG root element.");

  const stack = [{ element: root, depth: 0 }];
  let visited = 0;
  while (stack.length) {
    const current = stack.pop();
    if (!current) continue;
    const { element, depth } = current;
    if (++visited > MAX_NODES || depth > MAX_DEPTH)
      throw new Error("SVG document exceeds the supported complexity.");
    if (
      element.namespaceURI !== SVG_NS ||
      !ELEMENTS.has(element.localName ?? element.tagName)
    ) {
      element.parentNode?.removeChild(element);
      continue;
    }

    for (let index = element.attributes.length - 1; index >= 0; index--) {
      const attribute = element.attributes.item(index);
      if (!attribute) continue;
      const name = attribute.name.toLowerCase();
      const rawValue = attribute.value;
      const value = rawValue.trim();
      const namespaceAllowed =
        (name === "xmlns" && value === SVG_NS) ||
        (name === "xmlns:xlink" && value === XLINK_NS) ||
        (name === "xml:space" &&
          attribute.namespaceURI === "http://www.w3.org/XML/1998/namespace");
      const localReference =
        (name === "href" || name === "xlink:href") &&
        LOCAL_FRAGMENT.test(value);
      const safeValue =
        rawValue.length <= MAX_ATTRIBUTE_LENGTH &&
        !hasUnsafeControlCharacters(rawValue) &&
        !/javascript:|data:|https?:|file:|blob:|@import|expression\s*\(/i.test(
          value,
        ) &&
        (!/url\s*\(/i.test(value) || LOCAL_URL.test(value));
      const safeName = ATTRIBUTES.has(name);
      const safeNamespace =
        !attribute.namespaceURI ||
        namespaceAllowed ||
        (name === "xlink:href" && attribute.namespaceURI === XLINK_NS);
      if (
        !safeName ||
        !safeNamespace ||
        (!namespaceAllowed && !localReference && !safeValue) ||
        ((name === "href" || name === "xlink:href") && !localReference)
      )
        element.removeAttributeNode(attribute);
    }

    if (element === root && !root.hasAttribute("xmlns"))
      root.setAttribute("xmlns", SVG_NS);

    for (let index = element.childNodes.length - 1; index >= 0; index--) {
      const child = element.childNodes.item(index);
      if (!child) continue;
      if (child.nodeType === 8 || child.nodeType === 7) {
        element.removeChild(child);
      } else if (child.nodeType === 1) {
        stack.push({ element: child as Element, depth: depth + 1 });
      } else if (
        child.nodeType === 3 &&
        (child.nodeValue?.length ?? 0) > 100_000
      ) {
        throw new Error("SVG text exceeds the supported limit.");
      }
    }
  }

  const sanitized = Buffer.from(new XMLSerializer().serializeToString(root));
  if (!sanitized.length || sanitized.length > MAX_BYTES)
    throw new Error("Sanitized SVG exceeds the supported size.");
  return sanitized;
}
