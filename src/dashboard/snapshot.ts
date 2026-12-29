import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadDotEnv } from "../config.ts";
import { MeshClient } from "../meshClient.ts";
import {
  DEFAULT_PRIORITY_FILE,
  TASK_PROFILE_LABELS,
  loadPriorityConfig,
} from "../priorities.ts";
import type {
  BalanceInfo,
  MeshModel,
  PriorityConfig,
  RateLimitsInfo,
  UsageEvent,
  UsageSummary,
} from "../types.ts";

export interface DashboardSnapshotPayload {
  fetchedAt: string;
  balance: BalanceInfo | null;
  rateLimits: RateLimitsInfo | null;
  usage: UsageSummary | null;
  events: UsageEvent[];
  models: MeshModel[];
  priorities: PriorityConfig;
}

export interface GenerateSnapshotOptions {
  client?: MeshClient;
  priorityFilePath?: string;
  outputPath?: string;
}

function escapeScriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

function compactModels(models: MeshModel[]): Array<{
  id: string;
  b: string;
  t: string;
  c: number | null;
  i: number | null;
  o: number | null;
  img?: boolean;
  f?: boolean;
}> {
  return models.map((m) => {
    const brand = m.brand || (m.id.includes("/") ? m.id.split("/")[0] : "other");
    const inP = Number(m.pricing?.prompt_usd_per_1m);
    const compP = Number(m.pricing?.completion_usd_per_1m);
    const imgP = Number(m.pricing?.image_output_usd_per_image);
    const hasComp = Number.isFinite(compP) && m.pricing?.completion_usd_per_1m != null;
    const hasImg = !hasComp && Number.isFinite(imgP) && m.pricing?.image_output_usd_per_image != null;

    return {
      id: m.id,
      b: brand,
      t: m.model_type || "text",
      c: typeof m.context_length === "number" ? m.context_length : null,
      i: Number.isFinite(inP) && m.pricing?.prompt_usd_per_1m != null ? inP : null,
      o: hasComp ? compP : hasImg ? imgP : null,
      ...(hasImg ? { img: true } : {}),
      ...(m.is_free ? { f: true } : {}),
    };
  });
}

/**
 * Renders a self-contained interactive HTML Control Center populated with a
 * live Mesh API snapshot (never embeds any API keys or credentials).
 */
export function buildDashboardSnapshotHtml(
  payload: DashboardSnapshotPayload
): string {
  const embedded = {
    fetchedAt: payload.fetchedAt,
    balanceUsd: Number(payload.balance?.available_usd ?? 0),
    reservedUsd: Number(payload.balance?.reserved_usd ?? 0),
    totalSpendUsd: Number(payload.usage?.total_cost_usd ?? 0),
    totalRequests: Number(payload.usage?.total_requests ?? 0),
    successfulRequests: Number(payload.usage?.successful_requests ?? 0),
    promptTokens: Number(payload.usage?.prompt_tokens ?? 0),
    completionTokens: Number(payload.usage?.completion_tokens ?? 0),
    totalTokens: Number(payload.usage?.total_tokens ?? 0),
    rateLimits: payload.rateLimits?.key ?? null,
    byModel: (payload.usage?.by_model ?? []).map((r) => ({
      model: r.model,
      requests: Number(r.requests ?? 0),
      tokens: Number(r.total_tokens ?? 0),
      err: Number(r.error_requests ?? 0),
      cost: Number(r.cost_usd ?? 0),
    })),
    events: payload.events.slice(0, 25).map((e) => ({
      model: e.model,
      provider: e.model_provider ?? "—",
      inTok: Number(e.prompt_tokens ?? 0),
      outTok: Number(e.completion_tokens ?? 0),
      latency: e.latency_ms ?? null,
      status: e.status === "success" ? "success" : (e.error_code || e.status || "error"),
      cost: Number(e.cost_usd ?? 0),
    })),
    models: compactModels(payload.models),
    priorities: payload.priorities,
    taskLabels: TASK_PROFILE_LABELS,
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Mesh API Control Center — Google Antigravity</title>
  <script src="https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js"></script>
</head>
<body class="bg-[var(--background)] text-[var(--foreground)] antialiased m-0 p-0">
  <div class="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5 min-w-0">
    <header class="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border)]">
      <div class="flex items-center gap-3 min-w-0">
        <div class="w-9 h-9 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-bold text-base flex items-center justify-center shrink-0">M</div>
        <div class="min-w-0">
          <h1 class="text-lg sm:text-xl font-semibold tracking-tight leading-tight">Mesh API Control Center</h1>
          <p id="snap-meta" class="text-xs text-[var(--muted-foreground)]">Live Mesh snapshot · Interactive Priority Manager &amp; Antigravity Rule Sync</p>
        </div>
      </div>

      <div class="flex items-center gap-2 shrink-0">
        <div class="inline-flex rounded-md border border-[var(--border)] bg-[var(--card)] p-0.5 text-xs">
          <button id="cur-usd" class="px-2.5 py-1 rounded font-medium bg-[var(--primary)] text-[var(--primary-foreground)]" data-cur="USD">USD</button>
          <button id="cur-inr" class="px-2.5 py-1 rounded font-medium text-[var(--muted-foreground)]" data-cur="INR">INR</button>
        </div>
        <span class="text-xs font-mono tabular-nums px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] text-[var(--success)]" id="hdr-balance">—</span>
      </div>
    </header>

    <nav class="flex gap-2 overflow-x-auto whitespace-nowrap pb-1" role="tablist" aria-label="Dashboard tabs">
      <button class="tab-btn px-3.5 py-2 rounded-md text-xs sm:text-sm font-medium bg-[var(--primary)] text-[var(--primary-foreground)]" data-tab="overview">Usage &amp; Charges</button>
      <button class="tab-btn px-3.5 py-2 rounded-md text-xs sm:text-sm font-medium bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)]" data-tab="catalog">Model Catalog <span class="ml-1 font-mono text-xs opacity-75" id="catalog-badge">—</span></button>
      <button class="tab-btn px-3.5 py-2 rounded-md text-xs sm:text-sm font-medium bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)]" data-tab="priorities">Priority &amp; Antigravity Rule</button>
    </nav>

    <section id="panel-overview" class="space-y-4">
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-1.5">
          <div class="text-xs uppercase tracking-wider text-[var(--muted-foreground)] font-medium">Available Balance</div>
          <div id="kpi-bal" class="text-2xl font-bold font-mono tabular-nums text-[var(--success)]">—</div>
          <div id="kpi-bal-sub" class="text-xs text-[var(--muted-foreground)]">Reserved: —</div>
        </div>
        <div class="rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-1.5">
          <div class="text-xs uppercase tracking-wider text-[var(--muted-foreground)] font-medium">Total Spend (Key)</div>
          <div id="kpi-spend" class="text-2xl font-bold font-mono tabular-nums">—</div>
          <div class="w-full h-1.5 rounded-full bg-[var(--border)] overflow-hidden">
            <div id="kpi-spend-bar" class="h-full bg-[var(--primary)]" style="width: 0%"></div>
          </div>
          <div id="kpi-spend-sub" class="text-xs text-[var(--muted-foreground)]">Alert threshold: —</div>
        </div>
        <div class="rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-1.5">
          <div class="text-xs uppercase tracking-wider text-[var(--muted-foreground)] font-medium">Requests &amp; Reliability</div>
          <div id="kpi-req" class="text-2xl font-bold font-mono tabular-nums">—</div>
          <div id="kpi-tok" class="text-xs text-[var(--muted-foreground)] font-mono">—</div>
        </div>
        <div class="rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-2">
          <div class="text-xs uppercase tracking-wider text-[var(--muted-foreground)] font-medium">Key Rate Limits</div>
          <div id="kpi-rates" class="space-y-1.5 text-xs font-mono tabular-nums"></div>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div class="lg:col-span-7 rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3">
          <div>
            <h2 class="text-sm font-semibold">Spend by Model</h2>
            <p class="text-xs text-[var(--muted-foreground)]">Live cost share from POST /v1/usage</p>
          </div>
          <div id="spend-bars" class="space-y-3"></div>
        </div>

        <div class="lg:col-span-5 rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h2 class="text-sm font-semibold">Active Priority Primaries</h2>
              <p class="text-xs text-[var(--muted-foreground)]">#1 ranked model per Antigravity task</p>
            </div>
            <button id="goto-prio" class="text-xs font-medium text-[var(--link)] hover:underline shrink-0">Edit →</button>
          </div>
          <div id="prio-summary" class="space-y-2"></div>
        </div>
      </div>

      <div class="rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3">
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-sm font-semibold">Recent Request Charges</h2>
            <p class="text-xs text-[var(--muted-foreground)]">Per-request billing log from POST /v1/usage/events</p>
          </div>
          <span id="ev-count" class="text-xs font-mono text-[var(--muted-foreground)]"></span>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-xs text-left border-collapse">
            <thead>
              <tr class="border-b border-[var(--border)] text-[var(--muted-foreground)] uppercase">
                <th class="py-2 pr-3 font-medium">Model</th>
                <th class="py-2 pr-3 font-medium">Provider</th>
                <th class="py-2 pr-3 font-medium text-right">Tokens</th>
                <th class="py-2 pr-3 font-medium text-right">Latency</th>
                <th class="py-2 pr-3 font-medium">Status</th>
                <th class="py-2 font-medium text-right">Charge</th>
              </tr>
            </thead>
            <tbody id="events-body" class="divide-y divide-[var(--border)]"></tbody>
          </table>
        </div>
      </div>
    </section>

    <section id="panel-catalog" class="hidden space-y-4">
      <div class="rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <input id="cat-search" type="search" placeholder="Search all models (deepseek, mistral, qwen, claude)…" class="sm:col-span-2 w-full px-3 py-2 rounded-md text-xs bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)] placeholder:text-[var(--placeholder)]" />
          <select id="cat-brand" class="w-full px-3 py-2 rounded-md text-xs bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)]">
            <option value="">All Brands</option>
          </select>
          <select id="cat-type" class="w-full px-3 py-2 rounded-md text-xs bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)]">
            <option value="">All Types</option>
            <option value="text">Text / Chat</option>
            <option value="image">Image</option>
            <option value="embedding">Embedding</option>
            <option value="tts">TTS</option>
            <option value="video">Video</option>
          </select>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted-foreground)]">
          <span id="cat-match" class="font-mono"></span>
          <div class="flex items-center gap-2">
            <button id="cat-prev" class="px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--background)] disabled:opacity-40">← Prev</button>
            <span id="cat-page" class="font-mono">Page 1</span>
            <button id="cat-next" class="px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--background)] disabled:opacity-40">Next →</button>
          </div>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-xs text-left border-collapse">
            <thead>
              <tr class="border-b border-[var(--border)] text-[var(--muted-foreground)] uppercase">
                <th class="py-2 pr-3 font-medium">Model</th>
                <th class="py-2 pr-3 font-medium">Type</th>
                <th class="py-2 pr-3 font-medium text-right">Context</th>
                <th class="py-2 pr-3 font-medium text-right">Input / 1M</th>
                <th class="py-2 pr-3 font-medium text-right">Output / 1M</th>
                <th class="py-2 font-medium text-right">Assign</th>
              </tr>
            </thead>
            <tbody id="cat-body" class="divide-y divide-[var(--border)]"></tbody>
          </table>
        </div>
      </div>
    </section>

    <section id="panel-priorities" class="hidden grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      <div class="lg:col-span-6 rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-4">
        <div>
          <h2 class="text-sm font-semibold">Task Priority Chains</h2>
          <p class="text-xs text-[var(--muted-foreground)]">Reorder models (#1 Primary → Fallback) and see the Antigravity Rule update live</p>
        </div>
        <div id="task-pills" class="flex flex-wrap gap-1.5"></div>
        <div id="prio-items" class="space-y-2"></div>
        <form id="add-form" class="flex gap-2">
          <input id="add-input" list="models-dl" placeholder="Add any model ID (e.g. deepseek-ai/deepseek-v4-flash-0731)…" class="flex-1 min-w-0 px-3 py-2 rounded-md text-xs bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)]" />
          <datalist id="models-dl"></datalist>
          <button type="submit" class="px-3 py-2 rounded-md text-xs font-medium bg-[var(--primary)] text-[var(--primary-foreground)] shrink-0">Add</button>
        </form>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <label class="space-y-1 text-xs">
            <span class="text-[var(--muted-foreground)]">Default Auto Router Profile</span>
            <select id="weight-sel" class="w-full px-3 py-2 rounded-md text-xs bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)]">
              <option value="balanced">balanced</option>
              <option value="quality_first">quality_first</option>
              <option value="cost_first">cost_first</option>
              <option value="latency_first">latency_first</option>
            </select>
          </label>
          <label class="space-y-1 text-xs">
            <span class="text-[var(--muted-foreground)]">Spend Alert (USD)</span>
            <input id="alert-inp" type="number" step="0.5" min="0" value="5" class="w-full px-3 py-2 rounded-md text-xs font-mono bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)]" />
          </label>
        </div>
      </div>

      <div class="lg:col-span-6 rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-sm font-semibold">Generated Antigravity Rule</h2>
            <p class="text-xs text-[var(--muted-foreground)]">Save as <code class="font-mono">.agents/rules/mesh-api.md</code> or <code class="font-mono">~/.gemini/config/rules/mesh-api.md</code></p>
          </div>
          <div class="flex gap-2">
            <button id="copy-md" class="px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--primary)] text-[var(--primary-foreground)]">Copy Rule</button>
            <button id="dl-md" class="px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--secondary)] text-[var(--secondary-foreground)] border border-[var(--border)]">Download .md</button>
          </div>
        </div>
        <pre id="rule-md" class="p-3 rounded-lg bg-[var(--background)] border border-[var(--border)] text-xs font-mono whitespace-pre-wrap overflow-x-auto max-h-96"></pre>
      </div>
    </section>

    <div id="toast" class="hidden fixed right-4 bottom-4 px-3.5 py-2 rounded-md bg-[var(--card)] border border-[var(--primary)] text-xs font-medium shadow-lg"></div>
  </div>

  <script>
    const INR_RATE = 85;
    const PAGE_SIZE = 30;
    const SNAPSHOT = ${escapeScriptJson(embedded)};

    const TASK_NAMES = {
      coding: SNAPSHOT.taskLabels?.coding?.title || "Coding & Architecture",
      fast: SNAPSHOT.taskLabels?.fast?.title || "Fast & Low Cost",
      reasoning: SNAPSHOT.taskLabels?.reasoning?.title || "Deep Reasoning",
      image: SNAPSHOT.taskLabels?.image?.title || "Image Generation",
      vision: SNAPSHOT.taskLabels?.vision?.title || "Vision & Image QA",
      blocked: "Blocked"
    };

    const state = {
      currency: "USD",
      tab: "overview",
      page: 1,
      activeTask: "coding",
      priorities: JSON.parse(JSON.stringify(SNAPSHOT.priorities))
    };

    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
    const fmt = (usd, dec = 4) => {
      if (usd == null || Number.isNaN(Number(usd))) return "—";
      const v = Number(usd);
      if (state.currency === "INR") {
        const r = v * INR_RATE;
        return "₹" + r.toFixed(r >= 10 ? 2 : Math.min(dec, 4));
      }
      return "$" + v.toFixed(v >= 10 ? 2 : dec);
    };
    const fmtK = (n) => {
      const v = Number(n);
      if (!Number.isFinite(v)) return "—";
      if (v >= 1e6) return (v / 1e6).toFixed(2) + "M";
      if (v >= 1e3) return (v / 1e3).toFixed(1) + "k";
      return String(Math.round(v));
    };
    const toast = (msg) => {
      const el = $("toast");
      el.textContent = msg;
      el.classList.remove("hidden");
      clearTimeout(toast._t);
      toast._t = setTimeout(() => el.classList.add("hidden"), 2500);
    };

    function renderRule() {
      const p = state.priorities;
      const lines = [
        "# Mesh API Model Priorities (Synced from Mesh Dashboard)",
        "",
        "- **Default Auto Router Weight Profile:** \`" + p.defaultWeightProfile + "\`",
        "- **Soft Spend Alert Threshold:** $" + Number(p.spendAlertUsd).toFixed(2) + " USD",
        "",
        "## Priority Order by Task",
        ""
      ];
      for (const t of ["coding", "fast", "reasoning", "image", "vision"]) {
        lines.push("### " + TASK_NAMES[t] + " (\`" + t + "\`)");
        const list = p.profiles[t] || [];
        if (!list.length) lines.push('- Use \`model: "auto"\`');
        else list.forEach((m, i) => lines.push((i + 1) + ". \`" + m + "\` _(" + (i === 0 ? "Primary" : "Fallback #" + i) + ")_"));
        lines.push("");
      }
      if (p.blocked.length) {
        lines.push("## Blocked / Never Use", "");
        p.blocked.forEach((m) => lines.push("- \`" + m + "\`"));
        lines.push("");
      }
      return lines.join("\\n");
    }

    function renderOverview() {
      const snapDate = new Date(SNAPSHOT.fetchedAt);
      $("snap-meta").textContent = "Snapshot captured " + (Number.isNaN(snapDate.getTime()) ? SNAPSHOT.fetchedAt : snapDate.toLocaleString()) + " · " + SNAPSHOT.models.length + " live models";
      $("hdr-balance").textContent = fmt(SNAPSHOT.balanceUsd, 4);
      $("kpi-bal").textContent = fmt(SNAPSHOT.balanceUsd, 4);
      $("kpi-bal-sub").textContent = "Reserved: " + fmt(SNAPSHOT.reservedUsd, 4);
      $("kpi-spend").textContent = fmt(SNAPSHOT.totalSpendUsd, 4);
      $("kpi-spend-sub").textContent = "Alert threshold: " + fmt(state.priorities.spendAlertUsd, 2);
      const pct = state.priorities.spendAlertUsd > 0 ? Math.min(100, (SNAPSHOT.totalSpendUsd / state.priorities.spendAlertUsd) * 100) : 0;
      $("kpi-spend-bar").style.width = pct.toFixed(1) + "%";

      const ratePct = SNAPSHOT.totalRequests > 0 ? ((SNAPSHOT.successfulRequests / SNAPSHOT.totalRequests) * 100).toFixed(1) + "% ok" : "0 req";
      $("kpi-req").innerHTML = SNAPSHOT.totalRequests + ' <span class="text-sm font-medium text-[var(--muted-foreground)]">(' + ratePct + ')</span>';
      $("kpi-tok").textContent = fmtK(SNAPSHOT.totalTokens) + " tok (" + fmtK(SNAPSHOT.promptTokens) + " in / " + fmtK(SNAPSHOT.completionTokens) + " out)";

      const rl = SNAPSHOT.rateLimits || {};
      $("kpi-rates").innerHTML = [["RPM", rl.rpm], ["RPD", rl.rpd], ["TPM", rl.tpm]].map(([label, b]) =>
        '<div class="flex items-center justify-between gap-2"><span class="text-[var(--muted-foreground)]">' + label + '</span><span>' + (b ? fmtK(b.current) + " / " + fmtK(b.limit) : "—") + '</span></div>'
      ).join("");

      const sortedModels = [...SNAPSHOT.byModel].sort((a, b) => b.cost - a.cost);
      const maxCost = Math.max(...sortedModels.map((r) => r.cost), 0.0001);
      $("spend-bars").innerHTML = sortedModels.length ? sortedModels.map((r) => {
        const w = Math.max(2, (r.cost / maxCost) * 100);
        return '<div class="space-y-1"><div class="flex justify-between text-xs font-mono"><span class="truncate pr-2">' + esc(r.model) + '</span><span class="font-semibold shrink-0">' + fmt(r.cost, 5) + '</span></div><div class="w-full h-2 rounded-full bg-[var(--border)] overflow-hidden"><div class="h-full bg-[var(--primary)] rounded-full" style="width:' + w.toFixed(1) + '%"></div></div><div class="text-xs text-[var(--muted-foreground)]">' + r.requests + ' req · ' + r.tokens.toLocaleString() + ' tok' + (r.err ? ' · ' + r.err + ' err' : '') + '</div></div>';
      }).join("") : '<div class="text-xs text-[var(--muted-foreground)]">No spend recorded yet.</div>';

      $("prio-summary").innerHTML = ["coding", "fast", "reasoning", "image", "vision"].map((t) => {
        const list = state.priorities.profiles[t] || [];
        return '<div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--background)] border border-[var(--border)] text-xs"><span class="font-medium shrink-0">' + esc(TASK_NAMES[t]) + '</span><span class="font-mono text-[var(--success)] truncate">' + esc(list[0] || "auto") + '</span></div>';
      }).join("");

      $("ev-count").textContent = SNAPSHOT.events.length + " events";
      $("events-body").innerHTML = SNAPSHOT.events.length ? SNAPSHOT.events.map((e) =>
        '<tr><td class="py-2 pr-3 font-mono">' + esc(e.model) + '</td><td class="py-2 pr-3 text-[var(--muted-foreground)]">' + esc(e.provider) + '</td><td class="py-2 pr-3 font-mono text-right">' + e.inTok.toLocaleString() + ' / ' + e.outTok.toLocaleString() + '</td><td class="py-2 pr-3 font-mono text-right">' + (e.latency != null ? e.latency + ' ms' : '—') + '</td><td class="py-2 pr-3"><span class="px-1.5 py-0.5 rounded font-medium ' + (e.status === "success" ? "text-[var(--success)]" : "text-[var(--error)]") + '">' + esc(e.status) + '</span></td><td class="py-2 font-mono text-right">' + fmt(e.cost, 6) + '</td></tr>'
      ).join("") : '<tr><td colspan="6" class="py-4 text-center text-[var(--muted-foreground)]">No recent events.</td></tr>';
    }

    function renderCatalog() {
      const q = $("cat-search").value.trim().toLowerCase();
      const b = $("cat-brand").value;
      const t = $("cat-type").value;
      const filtered = SNAPSHOT.models.filter((m) => (!q || m.id.toLowerCase().includes(q) || m.b.toLowerCase().includes(q)) && (!b || m.b === b) && (!t || m.t === t));
      const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
      if (state.page > totalPages) state.page = totalPages;
      const slice = filtered.slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE);

      $("catalog-badge").textContent = String(SNAPSHOT.models.length);
      $("cat-match").textContent = filtered.length + " matching of " + SNAPSHOT.models.length + " models";
      $("cat-page").textContent = "Page " + state.page + " / " + totalPages;
      $("cat-prev").disabled = state.page <= 1;
      $("cat-next").disabled = state.page >= totalPages;

      $("cat-body").innerHTML = slice.length ? slice.map((m) =>
        '<tr><td class="py-2 pr-3 font-mono">' + esc(m.id) + '</td><td class="py-2 pr-3 text-[var(--muted-foreground)]">' + esc(m.t) + '</td><td class="py-2 pr-3 font-mono text-right">' + (m.c ? Math.round(m.c / 1000) + 'k' : '—') + '</td><td class="py-2 pr-3 font-mono text-right">' + (m.f ? 'Free' : fmt(m.i, 2)) + '</td><td class="py-2 pr-3 font-mono text-right">' + (m.f ? 'Free' : (m.o != null ? fmt(m.o, 3) + (m.img ? '/img' : '') : '—')) + '</td><td class="py-2 text-right"><select data-assign="' + esc(m.id) + '" class="px-2 py-1 rounded text-xs bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)]"><option value="">+ Prioritize</option><option value="coding">Coding</option><option value="fast">Fast</option><option value="reasoning">Reasoning</option><option value="image">Image</option><option value="vision">Vision</option><option value="blocked">Block</option></select></td></tr>'
      ).join("") : '<tr><td colspan="6" class="py-6 text-center text-[var(--muted-foreground)]">No models match those filters.</td></tr>';
    }

    function renderPriorities() {
      const p = state.priorities;
      const keys = ["coding", "fast", "reasoning", "image", "vision", "blocked"];
      $("task-pills").innerHTML = keys.map((k) => {
        const count = k === "blocked" ? p.blocked.length : p.profiles[k].length;
        const active = state.activeTask === k;
        return '<button data-task="' + k + '" class="px-2.5 py-1.5 rounded-md text-xs font-medium border ' + (active ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-transparent' : 'bg-[var(--background)] text-[var(--muted-foreground)] border-[var(--border)]') + '">' + esc(TASK_NAMES[k]) + ' (' + count + ')</button>';
      }).join("");

      const list = state.activeTask === "blocked" ? p.blocked : p.profiles[state.activeTask];
      $("prio-items").innerHTML = list.length ? list.map((m, i) =>
        '<div class="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--background)] border border-[var(--border)] text-xs"><span class="w-5 h-5 rounded flex items-center justify-center font-bold ' + (i === 0 && state.activeTask !== "blocked" ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'border border-[var(--border)] text-[var(--muted-foreground)]') + '">' + (state.activeTask === "blocked" ? '✕' : i + 1) + '</span><span class="flex-1 font-mono truncate">' + esc(m) + '</span>' + (state.activeTask !== "blocked" ? '<button data-mv="up" data-i="' + i + '" ' + (i === 0 ? 'disabled' : '') + ' class="px-1.5 py-0.5 rounded border border-[var(--border)] disabled:opacity-40">↑</button><button data-mv="dn" data-i="' + i + '" ' + (i === list.length - 1 ? 'disabled' : '') + ' class="px-1.5 py-0.5 rounded border border-[var(--border)] disabled:opacity-40">↓</button>' : '') + '<button data-rm="' + i + '" class="px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--error)]">✕</button></div>'
      ).join("") : '<div class="text-xs text-[var(--muted-foreground)] py-4 text-center">No models in this list yet.</div>';

      $("weight-sel").value = p.defaultWeightProfile;
      $("alert-inp").value = p.spendAlertUsd;
      $("rule-md").textContent = renderRule();
      renderOverview();
    }

    function switchTab(t) {
      state.tab = t;
      document.querySelectorAll(".tab-btn").forEach((b) => {
        const on = b.dataset.tab === t;
        b.className = "tab-btn px-3.5 py-2 rounded-md text-xs sm:text-sm font-medium " + (on ? "bg-[var(--primary)] text-[var(--primary-foreground)]" : "bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)]");
      });
      ["overview", "catalog", "priorities"].forEach((k) => $("panel-" + k).classList.toggle("hidden", k !== t));
    }

    const brands = [...new Set(SNAPSHOT.models.map((m) => m.b))].sort();
    $("cat-brand").innerHTML += brands.map((b) => '<option value="' + esc(b) + '">' + esc(b) + '</option>').join("");
    $("models-dl").innerHTML = SNAPSHOT.models.map((m) => '<option value="' + esc(m.id) + '"></option>').join("");

    document.querySelectorAll(".tab-btn").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));
    $("goto-prio").addEventListener("click", () => switchTab("priorities"));
    ["cur-usd", "cur-inr"].forEach((id) => $(id).addEventListener("click", (e) => {
      state.currency = e.target.dataset.cur;
      ["cur-usd", "cur-inr"].forEach((cid) => {
        const on = $(cid).dataset.cur === state.currency;
        $(cid).className = "px-2.5 py-1 rounded font-medium " + (on ? "bg-[var(--primary)] text-[var(--primary-foreground)]" : "text-[var(--muted-foreground)]");
      });
      renderOverview();
      renderCatalog();
    }));

    ["cat-search", "cat-brand", "cat-type"].forEach((id) => $(id).addEventListener("input", () => { state.page = 1; renderCatalog(); }));
    $("cat-prev").addEventListener("click", () => { state.page = Math.max(1, state.page - 1); renderCatalog(); });
    $("cat-next").addEventListener("click", () => { state.page += 1; renderCatalog(); });

    $("cat-body").addEventListener("change", (e) => {
      const sel = e.target.closest("select[data-assign]");
      if (!sel || !sel.value) return;
      const m = sel.dataset.assign, target = sel.value;
      sel.value = "";
      if (target === "blocked") {
        if (!state.priorities.blocked.includes(m)) state.priorities.blocked.push(m);
      } else {
        if (!state.priorities.profiles[target].includes(m)) state.priorities.profiles[target].push(m);
      }
      renderPriorities();
      toast("Added " + m + " to " + target);
    });

    $("task-pills").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-task]");
      if (!btn) return;
      state.activeTask = btn.dataset.task;
      renderPriorities();
    });

    $("prio-items").addEventListener("click", (e) => {
      const list = state.activeTask === "blocked" ? state.priorities.blocked : state.priorities.profiles[state.activeTask];
      const mv = e.target.closest("button[data-mv]");
      const rm = e.target.closest("button[data-rm]");
      if (mv) {
        const i = Number(mv.dataset.i), j = mv.dataset.mv === "up" ? i - 1 : i + 1;
        if (j >= 0 && j < list.length) [list[i], list[j]] = [list[j], list[i]];
        renderPriorities();
      } else if (rm) {
        list.splice(Number(rm.dataset.rm), 1);
        renderPriorities();
      }
    });

    $("add-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const val = $("add-input").value.trim();
      if (!val) return;
      const list = state.activeTask === "blocked" ? state.priorities.blocked : state.priorities.profiles[state.activeTask];
      if (!list.includes(val)) list.push(val);
      $("add-input").value = "";
      renderPriorities();
      toast("Added " + val);
    });

    $("weight-sel").addEventListener("change", (e) => { state.priorities.defaultWeightProfile = e.target.value; renderPriorities(); });
    $("alert-inp").addEventListener("input", (e) => { state.priorities.spendAlertUsd = Number(e.target.value || 0); renderPriorities(); });

    $("copy-md").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(renderRule()); toast("Copied mesh-api.md rule!"); }
      catch { toast("Select & copy from the preview box."); }
    });
    $("dl-md").addEventListener("click", () => {
      const blob = new Blob([renderRule()], { type: "text/markdown" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "mesh-api.md";
      a.click();
      toast("Downloaded mesh-api.md");
    });

    renderOverview();
    renderCatalog();
    renderPriorities();
  </script>
</body>
</html>
`;
}

export async function generateDashboardSnapshot(
  options: GenerateSnapshotOptions = {}
): Promise<{ outputPath: string; modelCount: number; bytes: number }> {
  const client = options.client ?? new MeshClient();
  const priorityFilePath =
    options.priorityFilePath ?? path.resolve(process.cwd(), DEFAULT_PRIORITY_FILE);
  const outputPath = path.resolve(
    options.outputPath ?? "mesh_control_dashboard.html"
  );

  const [balance, rateLimits, usage, eventsRes, models, priorities] =
    await Promise.all([
      client.getBalance().catch(() => null),
      client.getRateLimits().catch(() => null),
      client.getUsageSummary().catch(() => null),
      client.getUsageEvents({ limit: 25 }).catch(() => ({ events: [] })),
      client.listModels().catch(() => []),
      loadPriorityConfig(priorityFilePath),
    ]);

  const html = buildDashboardSnapshotHtml({
    fetchedAt: new Date().toISOString(),
    balance,
    rateLimits,
    usage,
    events: eventsRes.events ?? [],
    models,
    priorities,
  });

  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, html, "utf8");
  return {
    outputPath,
    modelCount: models.length,
    bytes: Buffer.byteLength(html, "utf8"),
  };
}

function parseOutArg(argv: string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out" && argv[i + 1]) {
      return argv[i + 1];
    }
  }
  return undefined;
}

const isMainEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainEntry) {
  loadDotEnv();
  const outputPath = parseOutArg(process.argv.slice(2));
  generateDashboardSnapshot({ outputPath })
    .then(({ outputPath: saved, modelCount, bytes }) => {
      console.log(
        `Generated live Mesh Control Center snapshot at ${saved} (${modelCount} models, ${(bytes / 1024).toFixed(1)} KB)`
      );
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Failed to generate dashboard snapshot: ${message}`);
      process.exitCode = 1;
    });
}
