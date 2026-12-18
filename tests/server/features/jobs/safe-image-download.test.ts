import { lookup } from "node:dns/promises";
import { once } from "node:events";
import { createServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it, vi } from "vitest";
import {
  downloadRemoteImageSafely,
  openRemoteAsset,
} from "../../../../apps/server/src/features/jobs/safe-image-download.js";
import { setRuntimeGlobalOutboundProxy } from "../../../../apps/server/src/net/outbound-proxy.js";
import { structuredLogger } from "../../../../apps/server/src/utils/structured-logger.js";

vi.mock("node:dns/promises", async (importOriginal) => {
  const dns = await importOriginal<typeof import("node:dns/promises")>();
  return { ...dns, lookup: vi.fn(dns.lookup) };
});

it("allows only the explicitly configured loopback origin and checks redirect destinations", async () => {
  const server = createServer((request, response) => {
    if (request.url === "/redirect") {
      response.writeHead(302, {
        location: "/image",
      });
      response.end();
      return;
    }
    if (request.url === "/expired") response.statusCode = 410;
    response.end("image");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing fixture port");
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    await expect(
      downloadRemoteImageSafely(`${origin}/image`, { maxBytes: 10 }),
    ).rejects.toThrow("不可访问");
    await expect(
      downloadRemoteImageSafely(`${origin}/image`, {
        maxBytes: 10,
        allowOrigin: `${origin}1`,
      }),
    ).rejects.toThrow("不可访问");
    await expect(
      downloadRemoteImageSafely(`${origin}/image`, {
        maxBytes: 10,
        allowOrigin: origin,
      }),
    ).resolves.toEqual(Buffer.from("image"));
    await expect(
      downloadRemoteImageSafely(`${origin}/redirect`, {
        maxBytes: 10,
        allowOrigin: origin,
      }),
    ).rejects.toThrow("不可访问");
    const expired = await openRemoteAsset(`${origin}/expired`, {
      allowOrigin: origin,
    });
    expect(expired.status).toBe(410);
    await expired.body?.cancel();
    setRuntimeGlobalOutboundProxy(
      { managed: false, enabled: false },
      address.port,
    );
    await expect(
      downloadRemoteImageSafely(`${origin}/image`, { maxBytes: 10 }),
    ).rejects.toThrow("不可访问");
    await expect(
      downloadRemoteImageSafely(`${origin}/image`, {
        maxBytes: 10,
        allowOrigin: origin,
      }),
    ).rejects.toThrow("不可访问");
    setRuntimeGlobalOutboundProxy({ managed: false, enabled: false });
    await expect(
      downloadRemoteImageSafely(`${origin}/image`, {
        maxBytes: 2,
        allowOrigin: origin,
      }),
    ).rejects.toThrow("大小限制");
  } finally {
    setRuntimeGlobalOutboundProxy({ managed: false, enabled: false });
    server.close();
    await once(server, "close");
  }
});

it("pins HTTPS CONNECT targets to validated IPs and keeps proxy credentials on the proxy hop", async () => {
  const requests: string[] = [];
  const proxy = createTcpServer((socket) => {
    socket.on("data", (chunk) => {
      requests.push(chunk.toString("latin1"));
      socket.end(
        "HTTP/1.1 407 Proxy Authentication Required\r\nConnection: close\r\n\r\n",
      );
    });
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const address = proxy.address();
  if (!address || typeof address === "string")
    throw new Error("Missing proxy fixture port");
  const lookupAll = lookup as unknown as ReturnType<typeof vi.fn>;
  lookupAll.mockResolvedValueOnce([{ address: "93.184.216.34", family: 4 }]);
  try {
    await expect(
      downloadRemoteImageSafely("https://cdn.example.test/image.png", {
        maxBytes: 100,
        proxy: {
          mode: "custom",
          url: `http://user:secret@127.0.0.1:${address.port}`,
        },
      }),
    ).rejects.toThrow();
    expect(requests.join("")).toMatch(
      /CONNECT 93\.184\.216\.34:443 HTTP\/1\.1/i,
    );
    expect(requests.join("")).toMatch(
      /proxy-authorization: Basic dXNlcjpzZWNyZXQ=/i,
    );
    expect(requests.join("")).not.toContain("CONNECT cdn.example.test:443");
  } finally {
    proxy.close();
    await once(proxy, "close");
  }
});

it("rejects a mixed public and private DNS answer before opening the proxy", async () => {
  const requests: string[] = [];
  const proxy = createTcpServer((socket) =>
    socket.on("data", (chunk) => requests.push(chunk.toString())),
  );
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const address = proxy.address();
  if (!address || typeof address === "string")
    throw new Error("Missing proxy fixture port");
  const lookupAll = lookup as unknown as ReturnType<typeof vi.fn>;
  lookupAll.mockResolvedValueOnce([
    { address: "93.184.216.34", family: 4 },
    { address: "10.0.0.5", family: 4 },
  ]);
  try {
    await expect(
      downloadRemoteImageSafely("https://cdn.example.test/image.png", {
        maxBytes: 100,
        proxy: { mode: "custom", url: `http://127.0.0.1:${address.port}` },
      }),
    ).rejects.toThrow("不可访问");
    expect(requests).toEqual([]);
  } finally {
    proxy.close();
    await once(proxy, "close");
  }
});

it("does not cap a caller-supplied longer signal at 30 seconds", async () => {
  const server = createServer((_request, response) => response.end("image"));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing fixture port");
  const origin = `http://127.0.0.1:${address.port}`;
  const log = vi.spyOn(structuredLogger, "info");
  try {
    const controller = new AbortController();
    const response = await openRemoteAsset(`${origin}/image`, {
      allowOrigin: origin,
      signal: controller.signal,
    });
    await response.arrayBuffer();
    expect(log).toHaveBeenCalledWith(
      "remote_asset_download_attempt",
      expect.objectContaining({ totalTimeoutMs: 300_000 }),
    );
    const explicit = await openRemoteAsset(`${origin}/image`, {
      allowOrigin: origin,
      timeoutMs: 240_000,
    });
    await explicit.arrayBuffer();
    expect(log).toHaveBeenCalledWith(
      "remote_asset_download_attempt",
      expect.objectContaining({ totalTimeoutMs: 240_000 }),
    );
  } finally {
    log.mockRestore();
    server.close();
    await once(server, "close");
  }
});

it.each([
  ["slow", undefined],
  ["headers", "download_headers_timeout"],
  ["idle", "download_idle_timeout"],
  ["total", "download_total_timeout"],
  ["reset", "download_stream_reset"],
  ["cancel", undefined],
] as const)("classifies a local streaming download: %s", async (mode, code) => {
  const cancellation = new AbortController();
  const reason = new Error("local cancellation");
  const log = vi.spyOn(structuredLogger, "info");
  const warn = vi.spyOn(structuredLogger, "warn");
  const server = createServer(async (_request, response) => {
    if (mode === "headers") await delay(350);
    response.write("a");
    if (mode === "reset") {
      await delay(40);
      response.socket?.destroy();
    } else if (mode === "cancel") {
      await delay(40);
      cancellation.abort(reason);
    } else if (mode === "idle") {
      await delay(350);
      response.end("b");
    } else {
      for (let i = 0; i < 6 && !response.destroyed; i++) {
        await delay(40);
        response.write("b");
      }
      response.end("c");
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing fixture port");
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    const result = downloadRemoteImageSafely(
      `${origin}/private.png?token=signed-secret`,
      {
        maxBytes: 20,
        allowOrigin: origin,
        headersTimeoutMs: 180,
        idleTimeoutMs: 160,
        totalTimeoutMs: mode === "total" ? 190 : 1200,
        signal: cancellation.signal,
        logContext: { attempt: 1 },
      },
    );
    if (mode === "slow") {
      await expect(result).resolves.toEqual(Buffer.from("abbbbbbc"));
      expect(log).toHaveBeenCalledWith(
        "remote_asset_download_succeeded",
        expect.objectContaining({
          targetHost: new URL(origin).host,
          proxySource: "local_direct_exempt",
          bytesReceived: 8,
          dnsMs: expect.any(Number),
          headersMs: expect.any(Number),
          firstChunkMs: expect.any(Number),
          lastChunkMs: expect.any(Number),
          totalMs: expect.any(Number),
          attempt: 1,
        }),
      );
    } else if (mode === "cancel") await expect(result).rejects.toBe(reason);
    else {
      await expect(result).rejects.toMatchObject({
        name: "RemoteDownloadError",
        code,
      });
      expect(warn).toHaveBeenCalledWith(
        "remote_asset_download_failed",
        expect.objectContaining({
          errorCode: code,
          causeChain: expect.any(Array),
        }),
      );
    }
    expect(JSON.stringify([...log.mock.calls, ...warn.mock.calls])).not.toMatch(
      /private.png|signed-secret/,
    );
  } finally {
    log.mockRestore();
    warn.mockRestore();
    server.closeAllConnections();
    server.close();
    await once(server, "close");
  }
});
