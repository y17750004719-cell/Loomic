import { describe, expect, it } from "vitest";
import {
  hasProxyUrlCredentials,
  redactProxyUrl,
  stripProxyUrlCredentials,
  validateProxyUrl,
} from "../../../packages/shared/src/providers/proxy.js";

describe("provider proxy URLs", () => {
  it("accepts HTTP and HTTPS origins and keeps credentials out of display values", () => {
    expect(validateProxyUrl(" http://alice:secret@127.0.0.1:7897 ")).toBe(
      "http://alice:secret@127.0.0.1:7897/",
    );
    expect(hasProxyUrlCredentials("http://alice:secret@127.0.0.1:7897")).toBe(
      true,
    );
    expect(stripProxyUrlCredentials("http://alice:secret@127.0.0.1:7897")).toBe(
      "http://127.0.0.1:7897",
    );
    expect(redactProxyUrl("http://alice:secret@127.0.0.1:7897")).toBe(
      "http://***@127.0.0.1:7897",
    );
  });

  it.each([
    "socks5://127.0.0.1:1080",
    "http://proxy.test/path",
    "http://proxy.test?q=x",
    "http://proxy.test:0",
    "http://proxy.test\r\nX: y",
  ])("rejects unsupported or unsafe proxy URL %s", (value) => {
    expect(() => validateProxyUrl(value)).toThrow();
  });
});
