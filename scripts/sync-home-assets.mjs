#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { createClient } from "@supabase/supabase-js";
import { parse } from "dotenv";
import ts from "typescript";

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const ASSET_PREFIX = "home-seeds/";
const BUCKET = "project-assets";
const MAX_ASSET_BYTES = 50 * 1024 * 1024;
const DOWNLOAD_CONCURRENCY = 6;
const IMAGE_TYPES = new Set([
  "image/svg+xml",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);
const SOURCE_FILES = [
  "apps/web/src/lib/home-discovery-seeds.ts",
  "apps/web/src/lib/home-example-seeds.ts",
];

export async function loadEnv({
  envFile = path.join(ROOT_DIR, ".env.local"),
  env = process.env,
} = {}) {
  try {
    const values = parse(await readFile(envFile, "utf8"));
    for (const key of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
      if (!env[key] && values[key]) env[key] = values[key];
    }
  } catch (error) {
    if (error.code !== "ENOENT")
      throw new Error(`Could not read ${envFile}: ${error.message}`, {
        cause: error,
      });
  }
}

function getRequiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value)
    throw new Error(`Missing ${name} in .env.local or the environment.`);
  return value;
}

export function getHomeAssetPath(value) {
  if (typeof value !== "string") return null;

  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      return null;
    const marker = "/storage/v1/object/public/project-assets/";
    if (!url.pathname.startsWith(marker)) return null;

    const assetPath = decodeURIComponent(url.pathname.slice(marker.length));
    if (!assetPath.startsWith(ASSET_PREFIX)) return null;
    if (assetPath.length > 512 || assetPath === ASSET_PREFIX) return null;
    if (
      assetPath.includes("..") ||
      assetPath.includes("\\") ||
      assetPath.includes("%") ||
      [...assetPath].some((character) => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127;
      })
    )
      return null;
    if (assetPath.split("/").some((segment) => !segment || segment === "."))
      return null;
    return assetPath;
  } catch {
    return null;
  }
}

function collectStrings(value, urls) {
  if (typeof value === "string") {
    if (getHomeAssetPath(value)) urls.add(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, urls);
    return;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) collectStrings(item, urls);
  }
}

export function collectHomeAssetUrls(values) {
  const urls = new Set();
  collectStrings(values, urls);
  return [...urls].sort();
}

export function extractUrlsFromSource(source) {
  const tree = ts.createSourceFile(
    "seeds.ts",
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const urls = [];
  const visit = (node) => {
    if (ts.isStringLiteralLike(node)) urls.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return collectHomeAssetUrls(urls);
}

async function collectSourceUrls() {
  const urls = new Set();
  for (const relativePath of SOURCE_FILES) {
    const source = await readFile(path.join(ROOT_DIR, relativePath), "utf8");
    for (const url of extractUrlsFromSource(source)) urls.add(url);
  }
  return urls;
}

async function collectDatabaseUrls(admin) {
  const urls = new Set();
  const tables = [
    ["home_example_examples", "image_urls, input_mentions"],
    ["home_discovery_cases", "cover_image_url, author_avatar_url"],
  ];
  for (const [table, fields] of tables) {
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await admin
        .from(table)
        .select(fields)
        .order("id")
        .range(offset, offset + pageSize - 1);
      if (error) throw new Error(`Could not read ${table}: ${error.message}`);
      collectStrings(data ?? [], urls);
      if ((data?.length ?? 0) < pageSize) break;
    }
  }
  return urls;
}

function isCompletePng(body) {
  if (
    body.length < 57 ||
    !body.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) ||
    body.readUInt32BE(8) !== 13 ||
    body.toString("latin1", 12, 16) !== "IHDR" ||
    body.readUInt32BE(16) === 0 ||
    body.readUInt32BE(20) === 0
  )
    return false;

  let hasImageData = false;
  for (let offset = 8; offset + 12 <= body.length; ) {
    const size = body.readUInt32BE(offset);
    const type = body.toString("latin1", offset + 4, offset + 8);
    const next = offset + size + 12;
    if (next > body.length) return false;
    if (type === "IDAT" && size > 0) hasImageData = true;
    if (type === "IEND")
      return size === 0 && next === body.length && hasImageData;
    offset = next;
  }
  return false;
}

function isCompleteSvg(body) {
  let source;
  try {
    source = new TextDecoder("utf-8", { fatal: true }).decode(body).trim();
  } catch {
    return false;
  }
  source = source.replace(
    /^(?:<\?xml\s[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*/,
    "",
  );
  const root = source.match(/^<svg(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/);
  if (!root) return false;
  if (root[0].endsWith("/>")) return root[0].length === source.length;
  return /<\/svg\s*>$/.test(source.slice(root[0].length));
}

// Check format boundaries without decoding pixels or rewriting the source bytes.
function validateImage(body, contentType, assetPath) {
  let valid = false;
  switch (contentType) {
    case "image/png":
      valid = isCompletePng(body);
      break;
    case "image/jpeg":
      valid =
        body.length >= 4 &&
        body.readUInt16BE(0) === 0xffd8 &&
        body.readUInt16BE(body.length - 2) === 0xffd9;
      break;
    case "image/webp":
      valid =
        body.length >= 20 &&
        body.toString("latin1", 0, 4) === "RIFF" &&
        body.toString("latin1", 8, 12) === "WEBP" &&
        body.readUInt32LE(4) + 8 === body.length;
      break;
    case "image/gif":
      valid =
        body.length >= 14 &&
        ["GIF87a", "GIF89a"].includes(body.toString("latin1", 0, 6)) &&
        body.readUInt16LE(6) > 0 &&
        body.readUInt16LE(8) > 0 &&
        body[body.length - 1] === 0x3b;
      break;
    case "image/svg+xml":
      valid = isCompleteSvg(body);
      break;
  }
  if (!valid)
    throw new Error(
      `${assetPath}: invalid or truncated image; content does not match ${contentType}`,
    );
}

export async function downloadAsset(url, fetchImpl = fetch) {
  const assetPath = getHomeAssetPath(url);
  if (!assetPath) throw new Error(`Invalid home asset URL: ${url}`);

  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(30_000),
    headers: { "Accept-Encoding": "identity" },
  });
  if (response.status !== 200 || response.headers.has("content-range")) {
    await response.body?.cancel();
    throw new Error(
      `${assetPath}: returned HTTP ${response.status}${response.headers.has("content-range") ? " with unexpected Content-Range" : ""}; expected a complete HTTP 200 response`,
    );
  }

  const contentType = response.headers
    .get("content-type")
    ?.split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (!IMAGE_TYPES.has(contentType)) {
    await response.body?.cancel();
    throw new Error(
      `${assetPath}: returned invalid image MIME type: ${contentType ?? "missing"}`,
    );
  }

  const lengthHeader = response.headers.get("content-length");
  const declaredSize = lengthHeader === null ? null : Number(lengthHeader);
  if (
    lengthHeader !== null &&
    (!/^\d+$/.test(lengthHeader) || !Number.isSafeInteger(declaredSize))
  ) {
    await response.body?.cancel();
    throw new Error(`${assetPath}: invalid Content-Length: ${lengthHeader}`);
  }
  if (declaredSize > MAX_ASSET_BYTES) {
    await response.body?.cancel();
    throw new Error(`${assetPath}: file exceeds 50 MiB`);
  }
  const chunks = [];
  let size = 0;
  if (response.body) {
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > MAX_ASSET_BYTES)
        throw new Error(`${assetPath}: file exceeds 50 MiB`);
      chunks.push(chunk);
    }
  }
  const body = Buffer.concat(chunks);
  if (body.length === 0)
    throw new Error(`${assetPath}: returned an empty file`);

  // fetch decompresses encoded responses, whose Content-Length measures wire bytes.
  const encoding = response.headers
    .get("content-encoding")
    ?.trim()
    .toLowerCase();
  if (
    declaredSize !== null &&
    (!encoding || encoding === "identity") &&
    declaredSize !== body.length
  )
    throw new Error(
      `${assetPath}: Content-Length ${declaredSize} does not match received size ${body.length}`,
    );
  validateImage(body, contentType, assetPath);

  return { assetPath, body, contentType };
}

export async function syncHomeAssets(
  admin,
  urls,
  { fetchImpl = fetch, log = console.log } = {},
) {
  const assetsByPath = new Map();
  for (const url of collectHomeAssetUrls(urls)) {
    const assetPath = getHomeAssetPath(url);
    const existing = assetsByPath.get(assetPath);
    if (existing && existing !== url)
      throw new Error(`Conflicting sources for ${assetPath}`);
    assetsByPath.set(assetPath, url);
  }
  if (assetsByPath.size === 0)
    throw new Error(
      "No home-seeds assets were found in source files or Supabase.",
    );

  const pending = [...assetsByPath.entries()];
  const downloads = [];
  const failures = [];
  log(`Downloading and validating ${pending.length} home assets...`);
  const worker = async () => {
    while (pending.length) {
      const [assetPath, url] = pending.shift();
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          downloads.push(await downloadAsset(url, fetchImpl));
          break;
        } catch (error) {
          const retryable =
            error instanceof TypeError || error.name === "TimeoutError";
          if (!retryable || attempt === 3) {
            failures.push(
              `${assetPath}: ${error.message}${error.cause?.code ? ` (${error.cause.code})` : ""}`,
            );
            break;
          }
          await delay(attempt * 500);
        }
      }
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.min(DOWNLOAD_CONCURRENCY, pending.length) },
      worker,
    ),
  );
  if (failures.length)
    throw new Error(
      `Downloads failed; no assets uploaded:\n${failures.join("\n")}`,
    );

  log(`Uploading ${downloads.length} assets to ${BUCKET}...`);
  for (const asset of downloads.sort((a, b) =>
    a.assetPath.localeCompare(b.assetPath),
  )) {
    const { error } = await admin.storage
      .from(BUCKET)
      .upload(asset.assetPath, asset.body, {
        contentType: asset.contentType,
        cacheControl: "3600",
        upsert: true,
      });
    if (error)
      throw new Error(
        `Could not upload ${asset.assetPath}: ${error.message}. Re-run to finish safely.`,
      );
  }
  log(`Done. Synchronized ${downloads.length} home assets.`);
  return downloads.length;
}

async function syncAssets() {
  await loadEnv();
  const supabaseUrl = getRequiredEnv("SUPABASE_URL");
  const serviceRoleKey = getRequiredEnv("SUPABASE_SERVICE_ROLE_KEY");
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const urls = await collectSourceUrls();
  for (const url of await collectDatabaseUrls(admin)) urls.add(url);
  await syncHomeAssets(admin, [...urls]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  syncAssets().catch((error) => {
    console.error(`Home asset sync failed: ${error.message}`);
    process.exitCode = 1;
  });
}
