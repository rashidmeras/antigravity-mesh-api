import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { startDashboardServer } from "../src/dashboard/server.ts";
import {
  MeshClient,
  createDefaultPriorityConfig,
  loadPriorityConfig,
  renderAntigravityRule,
  savePriorityConfig,
  syncAntigravityRule,
} from "../src/index.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function createMockMeshFetch(): typeof fetch {
  return async (input, init) => {
    const url = String(input);
    if (url.endsWith("/balance")) {
      return jsonResponse({
        balance_usd: "4.2500",
        reserved_usd: "0.0000",
        available_usd: "4.2500",
        updated_at: "2026-12-29T07:00:00Z",
      });
    }
    if (url.endsWith("/usage/rate-limits")) {
      return jsonResponse({
        key: {
          rpm: { current: 2, limit: 100, pct: 2 },
          rpd: { current: 12, limit: 10000, pct: 0.12 },
          tpm: { current: 1500, limit: 1000000, pct: 0.15 },
        },
      });
    }
    if (url.endsWith("/usage")) {
      return jsonResponse({
        total_requests: 12,
        successful_requests: 11,
        error_requests: 1,
        prompt_tokens: 12000,
        completion_tokens: 3000,
        total_tokens: 15000,
        total_cost_usd: "0.2450",
        by_model: [
          {
            model: "openai/gpt-4o-mini",
            requests: 10,
            total_tokens: 12000,
            cost_usd: "0.0450",
          },
          {
            model: "openai/gpt-image-1.5",
            requests: 2,
            total_tokens: 3000,
            cost_usd: "0.2000",
          },
        ],
      });
    }
    if (url.endsWith("/usage/events")) {
      return jsonResponse({
        events: [
          {
            id: "evt_1",
            model: "openai/gpt-4o-mini",
            model_provider: "openai",
            prompt_tokens: 100,
            completion_tokens: 40,
            total_tokens: 140,
            cost_usd: "0.00012",
            latency_ms: 420,
            tokens_per_second: 95.2,
            status: "success",
            created_at: "2026-12-29T07:00:00Z",
          },
        ],
      });
    }
    if (url.endsWith("/models")) {
      return jsonResponse([
        {
          id: "anthropic/claude-sonnet-5.5",
          name: "Claude Sonnet 5.5",
          brand: "anthropic",
          context_length: 1000000,
          is_free: false,
          model_type: "text",
          supports_thinking: true,
          supports_tools: true,
          pricing: { prompt_usd_per_1m: "3.00", completion_usd_per_1m: "15.00" },
        },
        {
          id: "openai/gpt-4o-mini",
          name: "GPT-4o Mini",
          brand: "openai",
          context_length: 128000,
          is_free: false,
          model_type: "text",
          supports_tools: true,
          pricing: { prompt_usd_per_1m: "0.15", completion_usd_per_1m: "0.60" },
        },
      ]);
    }
    if (url.endsWith("/router/select")) {
      return jsonResponse({
        model: "anthropic/claude-sonnet-5.5",
        reasoning_effort: "high",
        auto_router: { fallback_used: false, router_version: "v15" },
      });
    }
    if (url.endsWith("/chat/compare")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as { models?: string[] };
      return jsonResponse({
        comparison_id: "cmp_dash_1",
        object: "compare.completion",
        created: 1781636687,
        models: body.models ?? [],
        results: (body.models ?? []).map((m) => ({
          model: m,
          content: `Reply from ${m}`,
          latency_ms: 350,
          error: null,
          error_code: null,
          usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
        })),
        comparison: null,
        comparison_model: null,
        total_latency_ms: 350,
        partial: false,
        skip_comparison: true,
      });
    }
    return jsonResponse({ error: { message: `Unhandled URL ${url}` } }, 404);
  };
}

describe("MeshClient billing & priority fallback", () => {
  it("fetches balance, rate limits, usage summary, and events", async () => {
    const client = new MeshClient({
      apiKey: "rsk_test",
      fetch: createMockMeshFetch(),
    });

    const [bal, rl, usage, events] = await Promise.all([
      client.getBalance(),
      client.getRateLimits(),
      client.getUsageSummary(),
      client.getUsageEvents({ limit: 5 }),
    ]);

    assert.equal(bal.available_usd, "4.2500");
    assert.equal(rl.key?.rpm?.limit, 100);
    assert.equal(usage.total_cost_usd, "0.2450");
    assert.equal(usage.by_model?.length, 2);
    assert.equal(events.events.length, 1);
  });

  it("falls back to Priority #2 when Priority #1 fails and skips blocked models", async () => {
    const attempted: string[] = [];
    const mockFetch: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { model: string };
      attempted.push(body.model);
      if (body.model === "anthropic/claude-sonnet-5.5") {
        return jsonResponse({ error: { message: "Upstream 503" } }, 503);
      }
      return jsonResponse({
        id: "chatcmpl-fallback",
        model: body.model,
        choices: [{ message: { content: "Fallback succeeded!" } }],
      });
    };

    const config = createDefaultPriorityConfig();
    config.profiles.coding = [
      "blocked/model",
      "anthropic/claude-sonnet-5.5",
      "openai/gpt-5.1-codex",
    ];
    config.blocked = ["blocked/model"];

    const client = new MeshClient({ apiKey: "rsk_test", fetch: mockFetch });
    const result = await client.chatWithPriority(
      "coding",
      { messages: [{ role: "user", content: "Hello" }] },
      config
    );

    assert.deepEqual(attempted, [
      "anthropic/claude-sonnet-5.5",
      "openai/gpt-5.1-codex",
    ]);
    assert.equal(result.model, "openai/gpt-5.1-codex");
    assert.equal(result.priorityIndex, 1);
    assert.equal(result.attempts.length, 2);
    assert.equal(result.attempts[0]?.ok, false);
    assert.equal(result.attempts[1]?.ok, true);
  });
});

describe("Priority persistence & Antigravity rule sync", () => {
  it("persists priorities, strips blocked models from profiles, and syncs workspace rule", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "mesh-prio-"));
    try {
      const prioPath = path.join(tmpDir, "mesh-priorities.json");
      const saved = await savePriorityConfig(
        {
          defaultWeightProfile: "cost_first",
          spendAlertUsd: 12.5,
          profiles: {
            coding: ["openai/gpt-5.1-codex", "bad/model"],
            fast: ["openai/gpt-4o-mini"],
          },
          blocked: ["bad/model"],
        },
        prioPath
      );

      assert.deepEqual(saved.profiles.coding, ["openai/gpt-5.1-codex"]);
      const reloaded = await loadPriorityConfig(prioPath);
      assert.equal(reloaded.defaultWeightProfile, "cost_first");
      assert.equal(reloaded.spendAlertUsd, 12.5);

      const ruleMd = renderAntigravityRule(reloaded);
      assert.match(ruleMd, /cost_first/);
      assert.match(ruleMd, /openai\/gpt-5\.1-codex/);
      assert.match(ruleMd, /bad\/model/);

      const synced = await syncAntigravityRule(reloaded, "workspace", tmpDir);
      const written = await readFile(synced.targetPath, "utf8");
      assert.equal(written, ruleMd);
      assert.ok(synced.targetPath.endsWith(path.join(".agents", "rules", "mesh-api.md")));
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("Dashboard HTTP server", () => {
  it("serves static UI and all /api/* endpoints cleanly", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "mesh-dash-"));
    const client = new MeshClient({
      apiKey: "rsk_test",
      fetch: createMockMeshFetch(),
    });
    const { server, url } = await startDashboardServer({
      client,
      workspaceRoot: tmpDir,
      priorityFilePath: path.join(tmpDir, "mesh-priorities.json"),
      port: 0,
    });

    try {
      const htmlRes = await fetch(`${url}/`);
      assert.equal(htmlRes.status, 200);
      assert.match(await htmlRes.text(), /Mesh Control/);

      const overview = (await (await fetch(`${url}/api/overview`)).json()) as {
        balance: { ok: boolean; data: { available_usd: string } };
        usage: { ok: boolean; data: { total_cost_usd: string } };
      };
      assert.equal(overview.balance.ok, true);
      assert.equal(overview.balance.data.available_usd, "4.2500");
      assert.equal(overview.usage.data.total_cost_usd, "0.2450");

      const catalog = (await (await fetch(`${url}/api/models`)).json()) as {
        count: number;
      };
      assert.equal(catalog.count, 2);

      const putRes = await fetch(`${url}/api/priorities`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          defaultWeightProfile: "quality_first",
          spendAlertUsd: 10,
          profiles: { fast: ["openai/gpt-4o-mini"] },
          blocked: [],
        }),
      });
      assert.equal(putRes.status, 200);

      const syncRes = (await (
        await fetch(`${url}/api/sync-rule`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ target: "workspace" }),
        })
      ).json()) as { ok: boolean; targetPath: string };
      assert.equal(syncRes.ok, true);
      assert.ok(syncRes.targetPath.includes(".agents/rules/mesh-api.md"));

      const routeRes = (await (
        await fetch(`${url}/api/route-preview`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            prompt: "Build a cache",
            task: "coding",
            weightProfile: "quality_first",
          }),
        })
      ).json()) as { decision: { model: string }; priorityPrimary: string };
      assert.equal(routeRes.decision.model, "anthropic/claude-sonnet-5.5");
      assert.ok(routeRes.priorityPrimary.length > 0);

      const cmpRes = (await (
        await fetch(`${url}/api/compare`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            prompt: "Compare test",
            models: ["openai/gpt-4o-mini", "anthropic/claude-sonnet-5.5"],
            skipComparison: true,
          }),
        })
      ).json()) as { results: Array<{ model: string }> };
      assert.equal(cmpRes.results.length, 2);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("Live HTML Dashboard Snapshot", () => {
  it("generates a self-contained HTML snapshot without leaking API keys", async () => {
    const { generateDashboardSnapshot } = await import(
      "../src/dashboard/snapshot.ts"
    );
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "mesh-snap-"));
    try {
      const secretKey = "rsk_super_secret_should_never_appear";
      const client = new MeshClient({
        apiKey: secretKey,
        fetch: createMockMeshFetch(),
      });
      const outPath = path.join(tmpDir, "mesh_control_dashboard.html");
      const res = await generateDashboardSnapshot({
        client,
        priorityFilePath: path.join(tmpDir, "mesh-priorities.json"),
        outputPath: outPath,
      });

      assert.equal(res.modelCount, 2);
      assert.ok(res.bytes > 1000);
      const html = await readFile(outPath, "utf8");
      assert.match(html, /Mesh API Control Center/);
      assert.match(html, /anthropic\/claude-sonnet-5\.5/);
      assert.match(html, /4\.25/);
      assert.equal(html.includes(secretKey), false);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
