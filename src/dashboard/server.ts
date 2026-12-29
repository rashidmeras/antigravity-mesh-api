import { readFile } from "node:fs/promises";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadDotEnv } from "../config.ts";
import { MeshClient } from "../meshClient.ts";
import {
  DEFAULT_PRIORITY_FILE,
  TASK_PROFILE_LABELS,
  createDefaultPriorityConfig,
  loadPriorityConfig,
  renderAntigravityRule,
  resolveModelsForTask,
  savePriorityConfig,
  syncAntigravityRule,
} from "../priorities.ts";
import {
  TASK_PROFILES,
  type MeshModel,
  type TaskProfile,
  type WeightProfile,
} from "../types.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");

const STATIC_MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};

const MODEL_CACHE_TTL_MS = 5 * 60 * 1000;

export interface DashboardServerOptions {
  client?: MeshClient;
  priorityFilePath?: string;
  workspaceRoot?: string;
  host?: string;
  port?: number;
}

function sendJson(
  res: ServerResponse,
  status: number,
  payload: unknown
): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    totalBytes += buf.length;
    if (totalBytes > 1024 * 1024) {
      throw new Error("Request body exceeds 1 MB limit.");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Expected a JSON object body.");
  }
  return parsed as Record<string, unknown>;
}

function isValidTaskProfile(value: unknown): value is TaskProfile {
  return (
    typeof value === "string" &&
    (TASK_PROFILES as readonly string[]).includes(value)
  );
}

export function createDashboardServer(
  options: DashboardServerOptions = {}
): http.Server {
  const workspaceRoot = options.workspaceRoot ?? process.cwd();
  const priorityFilePath =
    options.priorityFilePath ?? path.join(workspaceRoot, DEFAULT_PRIORITY_FILE);

  let clientInstance: MeshClient | undefined = options.client;
  function getClient(): MeshClient {
    if (!clientInstance) {
      clientInstance = new MeshClient();
    }
    return clientInstance;
  }

  let cachedModels: MeshModel[] | null = null;
  let modelsCachedAt = 0;

  async function getCatalogModels(forceRefresh = false): Promise<MeshModel[]> {
    const now = Date.now();
    if (
      !forceRefresh &&
      cachedModels &&
      now - modelsCachedAt < MODEL_CACHE_TTL_MS
    ) {
      return cachedModels;
    }
    const models = await getClient().listModels();
    cachedModels = models;
    modelsCachedAt = now;
    return models;
  }

  return http.createServer(async (req, res) => {
    const method = req.method ?? "GET";
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = reqUrl.pathname;

    try {
      // --- API routes ---
      if (pathname === "/api/health" && method === "GET") {
        sendJson(res, 200, { ok: true, timestamp: new Date().toISOString() });
        return;
      }

      if (pathname === "/api/overview" && method === "GET") {
        const client = getClient();
        const limit = Math.min(
          100,
          Math.max(5, Number(reqUrl.searchParams.get("limit")) || 25)
        );
        const [balanceRes, rateLimitsRes, usageRes, eventsRes, priorities] =
          await Promise.all([
            client.getBalance().then(
              (data) => ({ ok: true as const, data }),
              (err: unknown) => ({
                ok: false as const,
                error: err instanceof Error ? err.message : String(err),
              })
            ),
            client.getRateLimits().then(
              (data) => ({ ok: true as const, data }),
              (err: unknown) => ({
                ok: false as const,
                error: err instanceof Error ? err.message : String(err),
              })
            ),
            client.getUsageSummary().then(
              (data) => ({ ok: true as const, data }),
              (err: unknown) => ({
                ok: false as const,
                error: err instanceof Error ? err.message : String(err),
              })
            ),
            client.getUsageEvents({ limit }).then(
              (data) => ({ ok: true as const, data }),
              (err: unknown) => ({
                ok: false as const,
                error: err instanceof Error ? err.message : String(err),
              })
            ),
            loadPriorityConfig(priorityFilePath),
          ]);

        sendJson(res, 200, {
          balance: balanceRes,
          rateLimits: rateLimitsRes,
          usage: usageRes,
          events: eventsRes,
          priorities,
          taskLabels: TASK_PROFILE_LABELS,
          rulePreview: renderAntigravityRule(priorities),
          fetchedAt: new Date().toISOString(),
        });
        return;
      }

      if (pathname === "/api/models" && method === "GET") {
        const forceRefresh = reqUrl.searchParams.get("refresh") === "1";
        const models = await getCatalogModels(forceRefresh);
        sendJson(res, 200, {
          count: models.length,
          cachedAt: new Date(modelsCachedAt).toISOString(),
          models,
        });
        return;
      }

      if (pathname === "/api/priorities" && method === "GET") {
        const priorities = await loadPriorityConfig(priorityFilePath);
        sendJson(res, 200, {
          priorities,
          taskLabels: TASK_PROFILE_LABELS,
          rulePreview: renderAntigravityRule(priorities),
        });
        return;
      }

      if (pathname === "/api/priorities" && method === "PUT") {
        const body = await readJsonBody(req);
        const saved = await savePriorityConfig(body, priorityFilePath);
        sendJson(res, 200, {
          priorities: saved,
          taskLabels: TASK_PROFILE_LABELS,
          rulePreview: renderAntigravityRule(saved),
        });
        return;
      }

      if (pathname === "/api/priorities/reset" && method === "POST") {
        const defaults = createDefaultPriorityConfig();
        const saved = await savePriorityConfig(defaults, priorityFilePath);
        sendJson(res, 200, {
          priorities: saved,
          taskLabels: TASK_PROFILE_LABELS,
          rulePreview: renderAntigravityRule(saved),
        });
        return;
      }

      if (pathname === "/api/sync-rule" && method === "POST") {
        const body = await readJsonBody(req);
        const target = body.target === "global" ? "global" : "workspace";
        const priorities = body.priorities
          ? await savePriorityConfig(body.priorities, priorityFilePath)
          : await loadPriorityConfig(priorityFilePath);
        const synced = await syncAntigravityRule(
          priorities,
          target,
          workspaceRoot
        );
        sendJson(res, 200, {
          ok: true,
          target,
          targetPath: synced.targetPath,
          rulePreview: synced.content,
        });
        return;
      }

      if (pathname === "/api/route-preview" && method === "POST") {
        const body = await readJsonBody(req);
        const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
        if (!prompt) {
          sendJson(res, 400, { error: "Prompt is required." });
          return;
        }
        const task: TaskProfile = isValidTaskProfile(body.task)
          ? body.task
          : "coding";
        const priorities = await loadPriorityConfig(priorityFilePath);
        const weightProfile = (
          typeof body.weightProfile === "string"
            ? body.weightProfile
            : priorities.defaultWeightProfile
        ) as WeightProfile;

        const decision = await getClient().previewAutoRoute({
          messages: [{ role: "user", content: prompt }],
          weightProfile,
          excludeModels:
            priorities.blocked.length > 0 ? priorities.blocked : undefined,
        });

        const taskModels = resolveModelsForTask(priorities, task);
        sendJson(res, 200, {
          decision,
          task,
          weightProfile,
          priorityPrimary: taskModels[0] ?? "auto",
          priorityChain: taskModels,
        });
        return;
      }

      if (pathname === "/api/compare" && method === "POST") {
        const body = await readJsonBody(req);
        const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
        const models = Array.isArray(body.models)
          ? body.models
              .filter((m): m is string => typeof m === "string" && m.trim().length > 0)
              .map((m) => m.trim())
          : [];
        if (!prompt || models.length === 0) {
          sendJson(res, 400, {
            error: "Both prompt and at least one model are required.",
          });
          return;
        }

        const result = await getClient().compareModels({
          models: models.slice(0, 5),
          messages: [{ role: "user", content: prompt }],
          skipComparison: Boolean(body.skipComparison),
        });
        sendJson(res, 200, result);
        return;
      }

      if (pathname.startsWith("/api/")) {
        sendJson(res, 404, { error: `Unknown API route: ${method} ${pathname}` });
        return;
      }

      // --- Static frontend assets ---
      const safeRelative =
        pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const resolvedPath = path.resolve(PUBLIC_DIR, safeRelative);
      if (!resolvedPath.startsWith(PUBLIC_DIR)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }

      const content = await readFile(resolvedPath);
      const ext = path.extname(resolvedPath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": STATIC_MIME[ext] ?? "application/octet-stream",
        "Cache-Control": "no-cache",
      });
      res.end(content);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (pathname.startsWith("/api/")) {
        sendJson(res, 500, { error: message });
      } else {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not found");
      }
    }
  });
}

export async function startDashboardServer(
  options: DashboardServerOptions = {}
): Promise<{ server: http.Server; url: string; port: number }> {
  loadDotEnv();
  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? (Number(process.env.PORT) || 4321);
  const server = createDashboardServer(options);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  const url = `http://localhost:${actualPort}`;
  return { server, url, port: actualPort };
}

function parsePortArg(argv: string[]): number | undefined {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--port" && argv[i + 1]) {
      const parsed = Number(argv[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }
  return undefined;
}

const isMainEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainEntry) {
  const port = parsePortArg(process.argv.slice(2));
  startDashboardServer({ port })
    .then(({ url }) => {
      console.log(`Mesh API Dashboard for Antigravity running at ${url}`);
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Failed to start dashboard: ${message}`);
      process.exitCode = 1;
    });
}
