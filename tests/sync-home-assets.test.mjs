import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  collectHomeAssetUrls,
  downloadAsset,
  extractUrlsFromSource,
  getHomeAssetPath,
  loadEnv,
  syncHomeAssets,
} from "../scripts/sync-home-assets.mjs";

const assetUrl =
  "https://assets.example.com/storage/v1/object/public/project-assets/home-seeds/discovery/cover.webp";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVR4nGPwWLoYAALJAZFQ9oHDAAAAAElFTkSuQmCC",
  "base64",
);
const jpeg = Buffer.from(
  "/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABQb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCwAiin/9k=",
  "base64",
);
const webp = Buffer.from(
  "UklGRjQAAABXRUJQVlA4ICgAAACQAQCdASoBAAEAAUAmJaACdLoAA5gA/si/5GQ26Of/Owf2b+9HrAAA",
  "base64",
);
const gif = Buffer.from(
  "R0lGODlhAQABAIAAAExpcUiloyH5BAUAAAAALAAAAAABAAEAAAICTAEAOw==",
  "base64",
);
const svg = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><path d="M0 0h1v1H0z"/></svg>',
);
const samples = new Map([
  ["image/png", png],
  ["image/jpeg", jpeg],
  ["image/webp", webp],
  ["image/gif", gif],
  ["image/svg+xml", svg],
]);

async function envFixture(t, content) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "loomic-home-env-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const envFile = path.join(directory, ".env.local");
  if (content !== undefined) await writeFile(envFile, content);
  return { directory, envFile };
}

test("loads quoted values and comments, preserves environment and ignores other keys", async (t) => {
  const { envFile } = await envFixture(
    t,
    "# Config\nSUPABASE_URL=\"http://127.0.0.1:54321\" # local\nSUPABASE_SERVICE_ROLE_KEY='key#with-hash'\nIGNORED_SECRET=unused\n",
  );
  const env = {};
  await loadEnv({ envFile, env });
  assert.deepEqual(env, {
    SUPABASE_URL: "http://127.0.0.1:54321",
    SUPABASE_SERVICE_ROLE_KEY: "key#with-hash",
  });

  const existing = { SUPABASE_URL: "https://configured.example.com" };
  await loadEnv({ envFile, env: existing });
  assert.deepEqual(existing, {
    SUPABASE_URL: "https://configured.example.com",
    SUPABASE_SERVICE_ROLE_KEY: "key#with-hash",
  });
});

test("keeps supplied environment when the env file is missing", async (t) => {
  const { envFile } = await envFixture(t);
  const env = { SUPABASE_SERVICE_ROLE_KEY: "existing" };
  await loadEnv({ envFile, env });
  assert.deepEqual(env, { SUPABASE_SERVICE_ROLE_KEY: "existing" });
});

test("reports env file read failures other than a missing file", async (t) => {
  const { directory } = await envFixture(t);
  await assert.rejects(loadEnv({ envFile: directory, env: {} }), (error) => {
    assert.ok(error.message.includes(directory));
    assert.equal(error.cause.code, "EISDIR");
    return true;
  });
});

test("source collection parses literals and ignores comments", () => {
  const source = `
    // "${assetUrl.replace("cover.webp", "obsolete.webp")}"
    const category = {image: "${assetUrl}"};
    const second = '${assetUrl}';
  `;
  assert.deepEqual(extractUrlsFromSource(source), [assetUrl]);
});

test("collectHomeAssetUrls keeps only safe project home asset URLs", () => {
  const urls = collectHomeAssetUrls([
    "https://assets.example.com/storage/v1/object/public/project-assets/home-seeds/discovery/cover.webp",
    "https://assets.example.com/storage/v1/object/public/project-assets/home-seeds/discovery/cover.webp",
    "https://assets.example.com/storage/v1/object/public/project-assets/workspace/private.png",
    "https://assets.example.com/storage/v1/object/public/project-assets/home-seeds/../private.png",
    "https://example.com/not-a-project-asset.png",
  ]);

  assert.deepEqual(urls, [
    "https://assets.example.com/storage/v1/object/public/project-assets/home-seeds/discovery/cover.webp",
  ]);
});

test("extracts decoded paths and rejects encoded traversal or credentials", () => {
  assert.equal(getHomeAssetPath(assetUrl), "home-seeds/discovery/cover.webp");
  assert.equal(
    getHomeAssetPath(assetUrl.replace("cover.webp", "cover%20image.webp")),
    "home-seeds/discovery/cover image.webp",
  );
  for (const url of [
    assetUrl.replace("cover.webp", "%2e%2e%2fprivate.png"),
    assetUrl.replace("cover.webp", "%252e%252e%252fprivate.png"),
    assetUrl.replace("cover.webp", "%5cprivate.png"),
    assetUrl.replace("cover.webp", "%00private.png"),
    assetUrl.replace("https://", "file://"),
    assetUrl.replace("https://", "https://user:password@"),
  ])
    assert.equal(getHomeAssetPath(url), null, url);
});

for (const [contentType, body] of samples) {
  test(`accepts a complete ${contentType} with or without Content-Length`, async () => {
    for (const length of [null, body.length]) {
      const asset = await downloadAsset(assetUrl, async () => {
        const headers = { "content-type": contentType };
        if (length !== null) headers["content-length"] = String(length);
        return new Response(body, { headers });
      });
      assert.deepEqual(asset.body, body);
      assert.equal(asset.contentType, contentType);
    }
  });
}

test("uses actual image MIME type when the filename extension is different", async () => {
  const asset = await downloadAsset(
    assetUrl,
    async () =>
      new Response(jpeg, {
        headers: { "content-type": "image/jpeg; charset=binary" },
      }),
  );
  assert.equal(asset.contentType, "image/jpeg");
  assert.deepEqual(asset.body, jpeg);
});

test("accepts SVG XML declarations, BOM, comments, and self-closing roots", async () => {
  const variants = [
    Buffer.from(`\uFEFF<?xml version="1.0"?>\n<!-- avatar -->\n${svg}`),
    Buffer.from(
      '<!-- first --><!-- second --><svg xmlns="http://www.w3.org/2000/svg"/>',
    ),
  ];
  for (const body of variants) {
    const asset = await downloadAsset(
      assetUrl,
      async () =>
        new Response(body, { headers: { "content-type": "image/svg+xml" } }),
    );
    assert.deepEqual(asset.body, body);
  }
});

test("rejects partial or non-200 responses and cancels unread bodies", async () => {
  for (const [status, headers] of [
    [206, { "content-range": "bytes 0-9/1000" }],
    [200, { "content-range": "bytes 0-9/1000" }],
    [202, {}],
    [404, {}],
  ]) {
    let cancelled = false;
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(webp);
      },
      cancel() {
        cancelled = true;
      },
    });
    await assert.rejects(
      downloadAsset(
        assetUrl,
        async () => new Response(body, { status, headers }),
      ),
      /cover.webp.*HTTP/,
    );
    assert.equal(cancelled, true);
  }
});

test("rejects invalid or mismatching Content-Length", async () => {
  for (const length of [
    "invalid",
    "-1",
    "1.5",
    "9007199254740992",
    "0",
    String(webp.length + 1),
  ]) {
    await assert.rejects(
      downloadAsset(
        assetUrl,
        async () =>
          new Response(webp, {
            headers: { "content-type": "image/webp", "content-length": length },
          }),
      ),
      /cover.webp.*Content-Length/,
    );
  }
});

test("does not compare compressed wire length with decoded image size", async () => {
  const asset = await downloadAsset(assetUrl, async (_url, options) => {
    assert.equal(options.headers["Accept-Encoding"], "identity");
    return new Response(webp, {
      headers: {
        "content-type": "image/webp",
        "content-encoding": "gzip",
        "content-length": "30",
      },
    });
  });
  assert.deepEqual(asset.body, webp);
});

test("rejects corrupt content, truncated files and MIME mismatches", async () => {
  for (const [contentType, sample] of samples) {
    for (const body of [
      Buffer.from("<html>upstream failed</html>"),
      sample.subarray(0, sample.length - 1),
      Buffer.from("x"),
    ]) {
      await assert.rejects(
        downloadAsset(
          assetUrl,
          async () =>
            new Response(body, { headers: { "content-type": contentType } }),
        ),
        /cover.webp.*invalid or truncated image/,
      );
    }
  }
  await assert.rejects(
    downloadAsset(
      assetUrl,
      async () =>
        new Response(jpeg, { headers: { "content-type": "image/webp" } }),
    ),
    /does not match image\/webp/,
  );
});

test("rejects PNG chunk overflows and trailing bytes", async () => {
  const overflow = Buffer.from(png);
  overflow.writeUInt32BE(0xffffffff, 33);
  for (const body of [overflow, Buffer.concat([png, Buffer.from("extra")])]) {
    await assert.rejects(
      downloadAsset(
        assetUrl,
        async () =>
          new Response(body, { headers: { "content-type": "image/png" } }),
      ),
      /invalid or truncated image/,
    );
  }
});

test("rejects SVG wrappers, incomplete roots and invalid UTF-8", async () => {
  for (const body of [
    Buffer.from("<html><svg></svg></html>"),
    Buffer.from("<svg>"),
    Buffer.from("<svg"),
    Buffer.from("<svg-other></svg>"),
    Buffer.concat([
      Buffer.from("<svg>"),
      Buffer.from([0xff]),
      Buffer.from("</svg>"),
    ]),
  ]) {
    await assert.rejects(
      downloadAsset(
        assetUrl,
        async () =>
          new Response(body, { headers: { "content-type": "image/svg+xml" } }),
      ),
      /invalid or truncated image/,
    );
  }
});

test("rejects failed responses, HTML, empty files and oversized files", async () => {
  const responses = [
    [new Response("missing", { status: 404 }), /HTTP 404/],
    [
      new Response("<html>", { headers: { "content-type": "text/html" } }),
      /MIME/,
    ],
    [
      new Response("", { headers: { "content-type": "image/webp" } }),
      /empty file/,
    ],
    [
      new Response(webp, {
        headers: {
          "content-type": "image/webp",
          "content-length": String(50 * 1024 * 1024 + 1),
        },
      }),
      /50 MiB/,
    ],
  ];
  for (const [response, expectedError] of responses) {
    await assert.rejects(
      downloadAsset(assetUrl, async () => response),
      expectedError,
    );
  }
});

test("enforces the actual streaming size limit and cancels oversized streams", async () => {
  let cancelled = false;
  const chunk = new Uint8Array(26 * 1024 * 1024);
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(chunk);
      controller.enqueue(chunk);
    },
    cancel() {
      cancelled = true;
    },
  });
  await assert.rejects(
    downloadAsset(
      assetUrl,
      async () =>
        new Response(stream, { headers: { "content-type": "image/webp" } }),
    ),
    /cover.webp.*50 MiB/,
  );
  assert.equal(cancelled, true);
});

test("does not upload any assets when one download fails", async () => {
  let uploads = 0;
  const admin = {
    storage: {
      from: () => ({
        upload: async () => {
          uploads++;
          return { error: null };
        },
      }),
    },
  };
  await assert.rejects(
    syncHomeAssets(
      admin,
      [assetUrl, assetUrl.replace("cover.webp", "missing.webp")],
      {
        fetchImpl: async (url) =>
          url.includes("missing")
            ? new Response("missing", { status: 404 })
            : new Response(webp, {
                headers: { "content-type": "image/webp" },
              }),
        log: () => {},
      },
    ),
    /missing.webp/,
  );
  assert.equal(uploads, 0);
});

test("keeps existing resources untouched when a downloaded image fails validation", async () => {
  const assetPath = "home-seeds/discovery/cover.webp";
  for (const broken of [
    () => new Response(webp, { status: 206 }),
    () =>
      new Response(webp.subarray(0, 20), {
        headers: { "content-type": "image/webp" },
      }),
    () =>
      new Response("<html>error</html>", {
        headers: { "content-type": "image/webp" },
      }),
  ]) {
    let uploads = 0;
    const stored = new Map([[assetPath, png]]);
    const admin = {
      storage: {
        from: () => ({
          upload: async (name, body) => {
            uploads++;
            stored.set(name, body);
            return { error: null };
          },
        }),
      },
    };
    await assert.rejects(
      syncHomeAssets(
        admin,
        [assetUrl, assetUrl.replace("cover.webp", "valid.webp")],
        {
          fetchImpl: async (url) =>
            url === assetUrl
              ? broken()
              : new Response(webp, {
                  headers: { "content-type": "image/webp" },
                }),
          log: () => {},
        },
      ),
      /Downloads failed; no assets uploaded:.*\n.*cover.webp/,
    );
    assert.equal(uploads, 0);
    assert.equal(stored.size, 1);
    assert.deepEqual(stored.get(assetPath), png);
  }
});

test("deduplicates URLs and repeated syncs upsert the same path", async () => {
  const stored = new Map();
  const admin = {
    storage: {
      from: (bucket) => ({
        upload: async (assetPath, body, options) => {
          assert.equal(bucket, "project-assets");
          assert.equal(options.upsert, true);
          assert.equal(options.contentType, "image/webp");
          stored.set(assetPath, body);
          return { error: null };
        },
      }),
    },
  };
  const options = {
    fetchImpl: async () =>
      new Response(webp, { headers: { "content-type": "image/webp" } }),
    log: () => {},
  };
  assert.equal(await syncHomeAssets(admin, [assetUrl, assetUrl], options), 1);
  assert.equal(await syncHomeAssets(admin, [assetUrl], options), 1);
  assert.equal(stored.size, 1);
});

test("reports upload failures and source path conflicts", async () => {
  const admin = {
    storage: {
      from: () => ({
        upload: async () => ({ error: { message: "Storage unavailable" } }),
      }),
    },
  };
  const options = {
    fetchImpl: async () =>
      new Response(webp, { headers: { "content-type": "image/webp" } }),
    log: () => {},
  };
  await assert.rejects(
    syncHomeAssets(admin, [assetUrl], options),
    /cover.webp.*Storage unavailable/,
  );
  await assert.rejects(
    syncHomeAssets(
      admin,
      [assetUrl, assetUrl.replace("assets.example.com", "other.example.com")],
      options,
    ),
    /Conflicting sources/,
  );
});

test("collectHomeAssetUrls recursively scans database-shaped values", () => {
  const urls = collectHomeAssetUrls({
    image_urls: [
      "https://assets.example.com/storage/v1/object/public/project-assets/home-seeds/examples/one.webp",
    ],
    input_mentions: [
      {
        imgSrc:
          "https://assets.example.com/storage/v1/object/public/project-assets/home-seeds/icons/tool.svg",
      },
    ],
  });

  assert.deepEqual(urls, [
    "https://assets.example.com/storage/v1/object/public/project-assets/home-seeds/examples/one.webp",
    "https://assets.example.com/storage/v1/object/public/project-assets/home-seeds/icons/tool.svg",
  ]);
});
