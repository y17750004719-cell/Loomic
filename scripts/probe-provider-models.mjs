#!/usr/bin/env node

/**
 * Probe configured change2pro connections without exposing API keys.
 * Run with `--write` only after reviewing the returned model IDs.
 */
import { readFileSync, writeFileSync } from "node:fs";

const envPath = new URL("../.env.local", import.meta.url);
const writeBack = process.argv.includes("--write");
const connections = [
  ["chat-responses", "responses", "LOOMIC_PROVIDER_CHANGE2PRO_CHAT_RESPONSES"],
  ["image-openai", "openai-image", "LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_OPENAI"],
  ["chat-gemini", "gemini", "LOOMIC_PROVIDER_CHANGE2PRO_CHAT_GEMINI"],
  ["image-gemini", "gemini", "LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_GEMINI"],
];

function value(name) {
  return process.env[name]?.trim() || "";
}

function endpoint(baseUrl, suffix) {
  return `${baseUrl.replace(/\/$/, "")}/${suffix.replace(/^\//, "")}`;
}

async function probe([connectionId, protocol, prefix]) {
  const key = value(`${prefix}_API_KEY`);
  const baseUrl =
    value(`${prefix}_BASE_URL`) || value("LOOMIC_PROVIDER_CHANGE2PRO_BASE_URL");
  if (!key || !baseUrl) return { connectionId, skipped: true, models: [] };

  const headers = { Authorization: `Bearer ${key}`, "x-goog-api-key": key };
  const url =
    protocol === "gemini"
      ? endpoint(baseUrl, "v1beta/models")
      : endpoint(baseUrl, "models");
  try {
    const response = await fetch(url, { headers });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      return {
        connectionId,
        skipped: false,
        models: [],
        error: `HTTP ${response.status}`,
      };
    }
    let models = Array.isArray(body?.data)
      ? body.data.map((item) => item?.id).filter((id) => typeof id === "string")
      : Array.isArray(body?.models)
        ? body.models
            .map((item) => item?.name?.replace(/^models\//, "") ?? item?.id)
            .filter((id) => typeof id === "string")
        : [];
    // Gemini's list endpoint may return image-only preview models for a chat
    // key. Do not let --write register those as chat models.
    if (connectionId === "chat-gemini") {
      models = models.filter((model) => !/(^|[-/])image([-/.]|$)/i.test(model));
    }
    return { connectionId, skipped: false, models };
  } catch (error) {
    return {
      connectionId,
      skipped: false,
      models: [],
      error: error instanceof Error ? error.message : "request failed",
    };
  }
}

function replaceModels(source, key, models) {
  const value = models.join(",");
  const pattern = new RegExp(`(^${key}=).*?$`, "m");
  if (pattern.test(source)) return source.replace(pattern, `$1${value}`);
  return `${source.replace(/\s*$/, "")}\n${key}=${value}\n`;
}

const results = await Promise.all(connections.map(probe));
let envText = readFileSync(envPath, "utf8");
for (const result of results) {
  if (result.skipped) {
    console.log(`${result.connectionId}: skipped (missing key or URL)`);
    continue;
  }
  if (result.error) {
    console.log(`${result.connectionId}: ${result.error}`);
    continue;
  }
  console.log(`${result.connectionId}: ${result.models.length} model(s)`);
  for (const model of result.models) console.log(`  ${model}`);
  if (writeBack && result.models.length > 0) {
    const prefix = connections.find(([id]) => id === result.connectionId)?.[2];
    envText = replaceModels(envText, `${prefix}_MODELS`, result.models);
  }
}

if (writeBack) {
  writeFileSync(envPath, envText);
  console.log("Updated .env.local model lists.");
}
