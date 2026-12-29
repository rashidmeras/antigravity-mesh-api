import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const DEFAULT_MESH_BASE_URL = "https://api.meshapi.ai/v1";

export interface MeshConfig {
  apiKey: string;
  baseURL: string;
}

export interface MeshConfigOverrides {
  apiKey?: string;
  baseURL?: string;
}

/**
 * Loads KEY=VALUE pairs from a local `.env` file into `process.env` without
 * overwriting variables that are already set in the environment.
 */
export function loadDotEnv(envPath = path.resolve(process.cwd(), ".env")): void {
  if (!existsSync(envPath)) return;
  const raw = readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let value = trimmed.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

/**
 * Resolves Mesh API credentials from explicit overrides or environment variables.
 * Never logs or exposes the API key value in error messages.
 */
export function loadMeshConfig(overrides: MeshConfigOverrides = {}): MeshConfig {
  const apiKey = (overrides.apiKey ?? process.env.MESH_API_KEY ?? "").trim();
  if (!apiKey) {
    throw new Error(
      "Missing Mesh API key. Set the MESH_API_KEY environment variable (starts with rsk_) or pass apiKey explicitly."
    );
  }

  const rawBaseURL = (
    overrides.baseURL ??
    process.env.MESH_BASE_URL ??
    DEFAULT_MESH_BASE_URL
  ).trim();
  const baseURL = rawBaseURL.replace(/\/+$/, "");

  return { apiKey, baseURL };
}
