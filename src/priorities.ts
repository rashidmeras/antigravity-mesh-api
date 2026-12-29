import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  TASK_PROFILES,
  type PriorityConfig,
  type TaskProfile,
  type WeightProfile,
} from "./types.ts";

export const DEFAULT_PRIORITY_FILE = "mesh-priorities.json";

const VALID_WEIGHT_PROFILES = new Set<WeightProfile>([
  "balanced",
  "quality_first",
  "cost_first",
  "latency_first",
]);

export const TASK_PROFILE_LABELS: Record<
  TaskProfile,
  { title: string; description: string }
> = {
  coding: {
    title: "Coding & Architecture",
    description: "Code generation, refactoring, debugging, and design reviews",
  },
  fast: {
    title: "Fast & Low Cost",
    description: "Quick summaries, rewrites, classification, and high-volume tasks",
  },
  reasoning: {
    title: "Deep Reasoning",
    description: "Complex planning, math, security audits, and multi-step analysis",
  },
  image: {
    title: "Image Generation",
    description: "Text-to-image generation and creative visual assets",
  },
  vision: {
    title: "Vision & Image QA",
    description: "Analyzing screenshots, diagrams, photos, and visual verification",
  },
};

export function createDefaultPriorityConfig(): PriorityConfig {
  return {
    version: 1,
    defaultWeightProfile: "balanced",
    spendAlertUsd: 5,
    profiles: {
      coding: [
        "anthropic/claude-sonnet-5.5",
        "openai/gpt-5.1-codex",
        "google/gemini-3.1-pro",
      ],
      fast: [
        "openai/gpt-4o-mini",
        "anthropic/claude-haiku-4.5",
        "google/gemini-2.5-flash",
      ],
      reasoning: [
        "anthropic/claude-opus-4.8",
        "openai/gpt-5",
        "google/gemini-4-neon",
      ],
      image: [
        "openai/gpt-image-1.5",
        "openai/gpt-image-2",
        "google/gemini-3.1-flash-image",
      ],
      vision: [
        "openai/gpt-4o-mini",
        "openai/gpt-4o",
        "google/gemini-2.5-flash",
      ],
    },
    blocked: [],
    updatedAt: new Date().toISOString(),
  };
}

function dedupeStrings(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

/**
 * Validates and normalizes arbitrary input into a clean PriorityConfig.
 */
export function normalizePriorityConfig(input: unknown): PriorityConfig {
  const defaults = createDefaultPriorityConfig();
  if (!input || typeof input !== "object") {
    return defaults;
  }

  const raw = input as Record<string, unknown>;
  const weightProfile =
    typeof raw.defaultWeightProfile === "string" &&
    VALID_WEIGHT_PROFILES.has(raw.defaultWeightProfile as WeightProfile)
      ? (raw.defaultWeightProfile as WeightProfile)
      : defaults.defaultWeightProfile;

  const spendAlertNum = Number(raw.spendAlertUsd);
  const spendAlertUsd =
    Number.isFinite(spendAlertNum) && spendAlertNum >= 0
      ? Math.round(spendAlertNum * 100) / 100
      : defaults.spendAlertUsd;

  const blocked = dedupeStrings(raw.blocked);
  const blockedSet = new Set(blocked);

  const rawProfiles =
    raw.profiles && typeof raw.profiles === "object"
      ? (raw.profiles as Record<string, unknown>)
      : {};

  const profiles = {} as Record<TaskProfile, string[]>;
  for (const task of TASK_PROFILES) {
    const provided =
      rawProfiles[task] !== undefined
        ? dedupeStrings(rawProfiles[task])
        : defaults.profiles[task];
    profiles[task] = provided.filter((id) => !blockedSet.has(id));
  }

  return {
    version: 1,
    defaultWeightProfile: weightProfile,
    spendAlertUsd,
    profiles,
    blocked,
    updatedAt:
      typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
  };
}

export async function loadPriorityConfig(
  filePath = path.resolve(process.cwd(), DEFAULT_PRIORITY_FILE)
): Promise<PriorityConfig> {
  if (!existsSync(filePath)) {
    return createDefaultPriorityConfig();
  }

  try {
    const raw = await readFile(filePath, "utf8");
    return normalizePriorityConfig(JSON.parse(raw));
  } catch {
    return createDefaultPriorityConfig();
  }
}

export async function savePriorityConfig(
  config: unknown,
  filePath = path.resolve(process.cwd(), DEFAULT_PRIORITY_FILE)
): Promise<PriorityConfig> {
  const normalized = normalizePriorityConfig(config);
  normalized.updatedAt = new Date().toISOString();
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
  return normalized;
}

/**
 * Resolves the ordered, non-blocked candidate model IDs for a given task profile.
 */
export function resolveModelsForTask(
  config: PriorityConfig,
  task: TaskProfile
): string[] {
  const blockedSet = new Set(config.blocked);
  return (config.profiles[task] ?? []).filter((id) => !blockedSet.has(id));
}

/**
 * Generates an Antigravity Rule Markdown file (`mesh-api.md`) encoding the user's
 * Mesh model priorities, Auto Router weight profile, and blocked models.
 */
export function renderAntigravityRule(config: PriorityConfig): string {
  const lines: string[] = [
    "# Mesh API Model Priorities (Synced from Mesh Dashboard)",
    "",
    "When the user asks to use Mesh API (via the `mesh-api` MCP server or this workspace's CLI), follow these ranked model priorities and fallback order:",
    "",
    `- **Default Auto Router Weight Profile:** \`${config.defaultWeightProfile}\``,
    `- **Soft Spend Alert Threshold:** $${config.spendAlertUsd.toFixed(2)} USD`,
    "",
    "## Priority Order by Task",
    "",
  ];

  for (const task of TASK_PROFILES) {
    const meta = TASK_PROFILE_LABELS[task];
    const models = resolveModelsForTask(config, task);
    lines.push(`### ${meta.title} (\`${task}\`)`);
    if (models.length === 0) {
      lines.push(`- Use \`model: "auto"\` with \`weight_profile: "${config.defaultWeightProfile}"\`.`);
    } else {
      models.forEach((modelId, idx) => {
        const label = idx === 0 ? "Primary" : `Fallback #${idx}`;
        lines.push(`${idx + 1}. \`${modelId}\` _(${label})_`);
      });
    }
    lines.push("");
  }

  if (config.blocked.length > 0) {
    lines.push("## Blocked / Never Use");
    lines.push("");
    for (const modelId of config.blocked) {
      lines.push(`- \`${modelId}\``);
    }
    lines.push("");
  }

  lines.push("## Invocation Hints");
  lines.push("");
  lines.push(
    "- If the primary model returns a rate limit (`429`) or provider error (`503`), automatically fall back to the next ranked model in that task list."
  );
  lines.push(
    "- Prefer `mesh-api` MCP tools (`chat`, `compare`, `generate_image`, `list_models`, `router_select`) on Desktop/CLI, or `npm run dev -- <command>` in Mobile/Remote sessions."
  );
  lines.push("");

  return lines.join("\n");
}

export async function syncAntigravityRule(
  config: PriorityConfig,
  target: "workspace" | "global",
  workspaceRoot = process.cwd()
): Promise<{ targetPath: string; content: string }> {
  const content = renderAntigravityRule(config);
  const targetPath =
    target === "global"
      ? path.join(os.homedir(), ".gemini", "config", "rules", "mesh-api.md")
      : path.join(workspaceRoot, ".agents", "rules", "mesh-api.md");

  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeFile(targetPath, content, "utf8");
  return { targetPath, content };
}
