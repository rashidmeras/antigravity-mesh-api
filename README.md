# antigravity-mesh-api

**Zero-dependency Node.js 22+ TypeScript starter & CLI for integrating [Mesh API](https://meshapi.ai) (`https://api.meshapi.ai/v1`) with [Google Antigravity](https://antigravity.google).**

[![CI](https://github.com/rashidmeras/antigravity-mesh-api/actions/workflows/ci.yml/badge.svg)](https://github.com/rashidmeras/antigravity-mesh-api/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-Native_Execution-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Dependencies](https://img.shields.io/badge/Dependencies-Zero-brightgreen)](#zero-dependency-design)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

[Overview](#overview) · [Why Antigravity + Mesh API](#why-integrate-mesh-api-with-google-antigravity) · [Dashboard](#mesh-control-center-dashboard) · [Use Cases](#real-world-use-cases) · [Features](#feature-matrix) · [Quickstart](#quickstart) · [Antigravity MCP Setup](#connecting-mesh-api-as-an-mcp-server-in-antigravity) · [Selecting Models](#selecting-mesh-models-inside-the-antigravity-app) · [CLI Reference](#cli-reference) · [Library API](#typescript-library-api) · [Architecture](#project-structure)

---

## Overview

`antigravity-mesh-api` gives developers a production-ready, zero-dependency TypeScript client and CLI for the **Mesh API** unified AI gateway (`https://api.meshapi.ai/v1`) alongside a verified setup guide for connecting Mesh's hosted **MCP server** (`https://api.meshapi.ai/mcp/`) inside **Google Antigravity**.

With a single Mesh API key (`rsk_...`), your codebase and Antigravity workflows gain unified access to **1,200+ AI models** across OpenAI, Anthropic, Google, Black Forest Labs, Alibaba, and more—covering **Chat Completions**, **SSE Streaming**, **Auto Routing**, **Parallel Model Compare**, **Image Generation**, **Multimodal Vision**, and **Live Catalog Discovery**.

```mermaid
flowchart LR
    Dev["Developer / CI / App"] --> REST["antigravity-mesh-api (TypeScript Client & CLI)"]
    Agy["Google Antigravity (App / IDE / CLI / Remote Agents)"] -->|"Streamable HTTP + OAuth / Key"| MCP["Mesh MCP Server (/mcp/)"]
    Agy -->|"Runs code & tests"| REST
    REST -->|"OpenAI-compatible & Native REST (/v1/*)"| GW["Mesh API Gateway (api.meshapi.ai)"]
    MCP --> GW
    GW --> Router["Auto Router (balanced / quality / cost / latency)"]
    GW --> Compare["Parallel Model Compare + Judge"]
    GW --> Media["Image Generation & Vision"]
    Router --> Models["1,200+ Upstream Models (OpenAI, Anthropic, Google, Flux, Qwen...)"]
    Compare --> Models
    Media --> Models
```

---

## Why Integrate Mesh API with Google Antigravity?

Pairing **Google Antigravity** (your agentic coding environment) with **Mesh API** (a unified multi-model gateway) gives you the best of both worlds:

| Advantage | What it unlocks |
| :--- | :--- |
| **1,200+ Models Alongside Antigravity** | Keep Antigravity's native agentic workflow for planning, editing, and verification while delegating specialized calls—multi-model second opinions, image generation, vision QA, or cost-optimized inference—to any model in Mesh's catalog. |
| **Two Complementary Integration Paths** | Use **Mesh MCP** (`https://api.meshapi.ai/mcp/`) so the Antigravity agent can invoke Mesh tools directly inside chat, **and** use this **REST API starter** (`https://api.meshapi.ai/v1`) inside your application code, scripts, and CI pipelines. |
| **Unified Billing, Spend Caps & Governance** | Manage one prepaid balance and API key instead of juggling separate accounts across OpenAI, Anthropic, Google, and Flux—complete with per-key rate limits, spend caps, model allowlists, and centralized usage logs. |
| **Intelligent Auto Routing & Zero-Downtime Fallback** | Pass `model: "auto"` with a `weight_profile` (`balanced`, `quality_first`, `cost_first`, `latency_first`) to automatically route each prompt to the best model, inspect routing decisions for free via `POST /v1/router/select`, and fall back automatically on provider outages. |
| **Zero-Dependency & Remote-Agent Friendly** | Built purely on Node.js 22+ built-ins (`fetch`, native `.ts` execution, SSE parsing, `node:test`). Works immediately in air-gapped or restricted-registry cloud environments (such as Antigravity Remote Agents) without running `npm install`. |

> **Good to know:** Connecting Mesh API via MCP exposes Mesh's models and capabilities as **tools** the Antigravity agent can call (`chat`, `responses`, `compare`, `generate_image`, `web_search`, `file_search`, `list_models`, `get_balance`). It does **not** replace Antigravity's main agent model selector (Antigravity's BYOK setting only accepts a personal Gemini API key).

---

## Real-World Use Cases

1. **Side-by-Side Model Evaluation & Prompt Engineering (`compareModels`)**
   Fan out a single prompt to 2–10 models concurrently (`POST /v1/chat/compare`), inspect per-model latency and token usage, and optionally have a judge model synthesize the best answer—great for model selection, regression testing, and internal evals.
2. **Cost- & Latency-Aware AI Backends (`chat` / `streamChat` + `previewAutoRoute`)**
   Send simple queries to fast, inexpensive models (`--profile cost_first`) and complex architecture or reasoning prompts to frontier models (`--profile quality_first`) without maintaining custom routing heuristics.
3. **End-to-End Multimodal Content & Vision QA Pipelines (`generateImage` + `analyzeImage`)**
   Generate visual assets with frontier image models (`openai/gpt-image-1.5`), save `data:` URIs / `b64_json` / remote URLs to disk automatically, and verify or describe local images with multimodal vision models in the same pipeline.
4. **Live Catalog Discovery & Model Governance (`listModels`)**
   Query Mesh's live catalog (`GET /v1/models`) to discover available models, filter by provider or capability, and inspect context windows and pricing metadata programmatically.
5. **Drop-In Prototyping & OpenAI SDK Migration**
   Clone and run immediately on Node 22+ with zero dependencies—or reuse the exact same `MESH_API_KEY` and `https://api.meshapi.ai/v1` base URL with the official `openai` SDK in any existing service.

---

## Feature Matrix

| Capability | Mesh Endpoint | `MeshClient` Method | CLI Command | Billing |
| :--- | :--- | :--- | :--- | :--- |
| **Catalog Discovery** | `GET /v1/models` | `listModels(filter?)` | `npm run dev -- models [filter]` | Free |
| **Balance & Rate Limits** | `GET /v1/balance`, `/v1/usage/rate-limits` | `getBalance()`, `getRateLimits()` | `npm run dev -- balance` | Free |
| **Usage & Cost Telemetry** | `POST /v1/usage`, `/v1/usage/events` | `getUsageSummary()`, `getUsageEvents()` | `npm run dev -- usage` | Free |
| **Auto Router Preview** | `POST /v1/router/select` | `previewAutoRoute(opts)` | `npm run dev -- route "<prompt>"` | Free |
| **Chat Completions & Priority Fallback** | `POST /v1/chat/completions` | `chat(opts)`, `chatWithPriority(task, ...)` | `npm run dev -- chat "<prompt>" [--task coding]` | Billed |
| **Real-Time SSE Streaming** | `POST /v1/chat/completions` | `streamChat(opts, onToken)` | `npm run dev -- stream "<prompt>"` | Billed |
| **Parallel Model Compare** | `POST /v1/chat/compare` | `compareModels(opts)` | `npm run dev -- compare "<prompt>"` | Billed |
| **Image Generation & Save** | `POST /v1/images/generations` | `generateImage(opts)` + `saveGeneratedImage(...)` | `npm run dev -- image "<prompt>"` | Billed |
| **Multimodal Vision** | `POST /v1/chat/completions` | `analyzeImage(opts)` | `npm run dev -- vision <img-or-url> "<prompt>"` | Billed |
| **Local Control Dashboard** | Local UI + `/api/*` proxy | `startDashboardServer(opts)` | `npm run dashboard` | Free UI |

---

## Quickstart

### Prerequisites
* **Node.js `>= 22.18.0`** (uses native TypeScript execution, built-in `fetch`, and `node:test` — **no `npm install` required**)
* A **Mesh API key** (`rsk_...`) from [meshapi.ai](https://meshapi.ai) with prepaid credits for inference calls

### 1. Clone and configure

```bash
git clone https://github.com/rashidmeras/antigravity-mesh-api.git
cd antigravity-mesh-api
cp .env.example .env
```

Edit `.env` and add your Mesh API key:

```env
MESH_API_KEY=rsk_your_api_key_here
MESH_BASE_URL=https://api.meshapi.ai/v1
```

### 2. Verify with unit tests (free, offline)

```bash
npm test
```

### 3. Launch the Dashboard or run CLI commands

```bash
# Launch the local Antigravity x Mesh Control Center Dashboard (http://localhost:4321)
npm run dashboard

# Free: check live credit balance & RPM/RPD/TPM limits
npm run dev -- balance

# Free: view total spend and per-model cost breakdown
npm run dev -- usage

# Free: search the live Mesh catalog for Gemini models
npm run dev -- models gemini

# Free: preview which model Auto Routing selects for a hard architecture prompt
npm run dev -- route "Design a distributed rate limiter in TypeScript" --profile quality_first

# Stream a response using cost-optimized Auto Routing
npm run dev -- stream "Say hello from Mesh API in one short sentence." --model auto --profile cost_first
```

---

## Mesh Control Center Dashboard

Since Mesh models don't appear in Antigravity's built-in model dropdown, `antigravity-mesh-api` ships a **zero-dependency local Web Dashboard** (`npm run dashboard`, default `http://localhost:4321`) that keeps `MESH_API_KEY` strictly server-side:

![Mesh API Control Center Dashboard](./docs/screenshots/mesh-control-center.png)

* **Usage & Charges:** Live available balance, spend alert gauge, RPM/RPD/TPM rate-limit bars, visual **Spend by Model** breakdown, and a live **Recent Request Charges** table (`tokens`, `latency_ms`, `tok/s`, exact `cost_usd`). Includes **USD / INR** and **Dark / Light** toggles.
* **Model Catalog (1,274+ models):** Instant search, brand & modality filters (`Text`, `Image`, `Embedding`, `TTS`, `Video`), capability chips (`Thinking`, `Tools`, `Free`), price/context sorting, and an inline **`+ Prioritize…`** selector on every row.
* **Priority & Antigravity Sync:** Rank ordered fallback chains (`#1 Primary → #2 Fallback → #3 Fallback`) across 5 task profiles (`coding`, `fast`, `reasoning`, `image`, `vision`) plus a `blocked` list, configure your default Auto Router `weight_profile` and soft spend alert, and sync directly to:
  1. `mesh-priorities.json` (used automatically by `npm run dev -- chat "..." --task coding` with automatic fallback on errors), and
  2. **Antigravity Rules** in one click (`.agents/rules/mesh-api.md` for workspace or `~/.gemini/config/rules/mesh-api.md` globally).
* **Route & Compare Playground:** Test Mesh's Auto Router for free (`POST /v1/router/select`) side-by-side against your Priority #1 pick, or run live parallel model comparisons (`POST /v1/chat/compare`).
* **On-Demand Interactive Snapshot (`npm run dashboard:snapshot`):** Generate a self-contained `mesh_control_dashboard.html` artifact containing all 1,275+ live models, balance, spend breakdown, and Priority Rule exporter—ideal for Antigravity Mobile / Cloud sessions (just ask Antigravity to *"open Mesh dashboard"*).

---

## Connecting Mesh API as an MCP Server in Antigravity

In addition to using this REST starter in code, you can connect Mesh's hosted **Streamable HTTP MCP server** directly inside Google Antigravity—**no `npx mcp-remote` wrapper required**.

> **Important tips:**
> * Always include the **trailing slash** (`https://api.meshapi.ai/mcp/`) with no leading/trailing spaces so POST requests don't hit a `307` redirect.
> * In the Antigravity App UI, do **not** paste the URL into the catalog search box (that causes `"No MCP servers found for https://api.meshapi.ai/mcp/"`). Click **`+ Custom`** next to the search field instead.

### Option A — Antigravity App UI (Easiest)
1. Open **Plugins → Installed → MCP Servers**.
   *(If **MCP Servers** isn't visible, switch **Settings → General → Interface Layout** from **Knowledge Work** to **Software Engineering**.)*
2. Click **Add MCP Server (+)** → **`+ Custom`** (next to the search box).
3. Enter `https://api.meshapi.ai/mcp/` as the **Server URL** and click **Continue**.
4. Name it `mesh-api`, then authenticate using either method:
   * **OAuth ("Sign in with Mesh", recommended):** Leave **OAuth client** on **Automatic**, click **Add**, then click **Authenticate** next to `mesh-api`.
   * **API Key:** Click **+ Add extra header**, set key `Authorization` and value `Bearer rsk_YOUR_MESH_API_KEY`, then click **Add**.

### Option B — Direct `mcp_config.json` (App, Antigravity IDE, or CLI)
Edit `~/.gemini/config/mcp_config.json` globally (or `.agents/mcp_config.json` for a single workspace):

**With API Key:**
```json
{
  "mcpServers": {
    "mesh-api": {
      "serverUrl": "https://api.meshapi.ai/mcp/",
      "headers": {
        "Authorization": "Bearer rsk_YOUR_MESH_API_KEY"
      }
    }
  }
}
```

**With OAuth (no API key required):**
```json
{
  "mcpServers": {
    "mesh-api": {
      "serverUrl": "https://api.meshapi.ai/mcp/"
    }
  }
}
```

### Option C — Antigravity CLI (`agy`) *(configures CLI, Desktop App & Mobile Remote Control at once)*
Both the **Antigravity Desktop App** and **CLI** share `~/.gemini/config/mcp_config.json`, so this single command sets up both (and any **Mobile Remote Control** session paired to your desktop):

```bash
# With a static API key header (fastest, no browser auth needed)
agy mcp add --type http -H "Authorization: Bearer rsk_YOUR_MESH_API_KEY" mesh-api https://api.meshapi.ai/mcp/

# Or OAuth ("Sign in with Mesh") — then run /mcp to Authenticate
agy mcp add --type http mesh-api https://api.meshapi.ai/mcp/
```

### Option D — Built-in Workspace Skill *(No MCP Needed — Works on Mobile Cloud / Remote, Web, Desktop & CLI)*
Standalone **Antigravity Mobile (Remote / cloud)** sessions run in cloud sandboxes and don't read your desktop's `~/.gemini/config/mcp_config.json`. This repository ships a ready-to-use Antigravity Skill at [`.agents/skills/mesh-api/SKILL.md`](./.agents/skills/mesh-api/SKILL.md):

1. Attach `rashidmeras/antigravity-mesh-api` to your Antigravity project.
2. Save `MESH_API_KEY` (`rsk_...`, allowed host `api.meshapi.ai`) in Antigravity's environment secrets (or `.env` locally).
3. Ask Antigravity in natural language on **Mobile, Web, Desktop, or CLI** (e.g., *"Use Mesh to compare Claude Haiku and GPT-4o-mini"* or *"Ask Mesh to generate an icon"*), and it will automatically activate the `mesh-api` skill and run this repo's CLI.

#### Quick Summary by Antigravity Surface

| Surface | Recommended Integration |
| :--- | :--- |
| **CLI (`agy`)** | `agy mcp add ...` (MCP) + `antigravity-mesh-api` CLI / Skill |
| **Desktop App** | Automatically inherits `~/.gemini/config/mcp_config.json` from `agy mcp add` (or edit JSON directly) |
| **Mobile (Remote Control)** | Inherits your paired desktop's `mesh-api` MCP server automatically |
| **Mobile (Cloud / Remote) & Web** | Built-in [`.agents/skills/mesh-api/SKILL.md`](./.agents/skills/mesh-api/SKILL.md) + `MESH_API_KEY` secret |

### Selecting Mesh Models Inside the Antigravity App

Mesh API models **do not appear in Antigravity's built-in model dropdown** under the chat composer—that picker only controls Antigravity's own agent model (plan models, or local Gemini models when using a personal Gemini API key in **Settings → Models → API Keys**).

Once `mesh-api` is connected as an MCP server, select and call Mesh models directly in chat, through a persistent Antigravity Rule, or via this repo's CLI:

#### 1. Select Mesh models directly in chat (via MCP tools)
Name any Mesh model ID (`brand/model-name`) or Mesh MCP tool in your prompt:

* **Browse available model IDs (free):**
  > *"Use `mesh-api` `list_models` to show available Claude and OpenAI models."*
* **Call a specific model:**
  > *"Use `mesh-api` with `anthropic/claude-sonnet-4.5` to review this architecture and suggest improvements."*
  > *"Use `mesh-api` with `openai/gpt-4o-mini` to summarize this file in 3 bullets."*
* **Let Mesh Auto Routing pick the model:**
  > *"Use `mesh-api` `router_select` to pick the best model for this task, then run it with `chat`."*
* **Compare multiple models side by side:**
  > *"Use `mesh-api` `compare` with `openai/gpt-4o-mini` and `anthropic/claude-haiku-4.5` to answer this prompt and synthesize the best response."*
* **Generate an image with a specific image model:**
  > *"Use `mesh-api` `generate_image` with `openai/gpt-image-1.5` to create a minimalist icon."*

#### 2. Set default Mesh models with an Antigravity Rule (optional)
To avoid typing model IDs every time, create a rule at `~/.gemini/config/rules/mesh-api.md` (applies globally) or `.agents/rules/mesh-api.md` (workspace-only):

```markdown
When I ask to "ask Mesh" or "use Mesh":
- Default to `anthropic/claude-sonnet-4.5` for coding/architecture questions via `mesh-api` `chat`.
- Use `openai/gpt-4o-mini` for quick summaries.
- Use `openai/gpt-image-1.5` for image generation via `mesh-api` `generate_image`.
```

#### 3. Select models via this repo's CLI inside a workspace
Inside a cloned `antigravity-mesh-api` workspace in the Antigravity App, you can also run (or ask Antigravity to run) the CLI directly:

```bash
npm run dev -- models claude
npm run dev -- chat "Your prompt" --model anthropic/claude-sonnet-4.5
npm run dev -- stream "Your prompt" --model auto --profile cost_first
npm run dev -- compare "Your prompt" --models openai/gpt-4o-mini,anthropic/claude-haiku-4.5
```

---

## CLI Reference

Run `npm run dev -- --help` anytime to see all supported commands:

```bash
# List catalog models (optional substring filter)
npm run dev -- models claude

# Non-streaming chat completion (supports --model auto and --profile)
npm run dev -- chat "Explain WebSockets in two sentences" --model openai/gpt-4o-mini

# Streaming chat with Auto Routing metadata
npm run dev -- stream "Write a haiku about TypeScript" --model auto --profile cost_first

# Free Auto Router decision preview (no inference tokens billed)
npm run dev -- route "Design a distributed rate limiter" --profile quality_first

# Parallel side-by-side model comparison (+ optional judge synthesis)
npm run dev -- compare "Explain vector search in two sentences" \
  --models openai/gpt-4o-mini,anthropic/claude-haiku-4.5

# Skip judge synthesis for faster raw comparisons
npm run dev -- compare "Explain WebSockets in one sentence." \
  --models openai/gpt-4o-mini,anthropic/claude-haiku-4.5 --skip-comparison

# Generate an image and save it locally
npm run dev -- image "A minimalist watercolor of a blue coffee mug on a wooden desk" \
  --model openai/gpt-image-1.5 --size 1024x1024 --out mug.png

# Analyze a local image file or remote HTTPS image URL with Vision
npm run dev -- vision ./mug.png "Describe the main objects and art style in 1-2 sentences." \
  --model openai/gpt-4o-mini
```

### Sample Verified Output

**Auto Router preview (`route`):**
```json
{
  "model": "anthropic/claude-sonnet-5.5",
  "auto_router": {
    "fallback_used": false,
    "fallback_reason": null,
    "router_version": "v15"
  },
  "reasoning_effort": "high"
}
```

**Parallel comparison (`compare`):**
```text
=== openai/gpt-4o-mini (942ms) ===
WebSockets are a communication protocol that enables persistent, bidirectional connections...

=== anthropic/claude-haiku-4.5 (638ms) ===
WebSockets enable persistent, bidirectional communication between a client and server...
```

---

## TypeScript Library API

Import [`MeshClient`](./src/meshClient.ts) directly into any Node.js 22+ TypeScript module:

### Chat & Auto Routing

```ts
import { MeshClient } from "./src/index.ts";

const mesh = new MeshClient(); // reads MESH_API_KEY and MESH_BASE_URL from env

const reply = await mesh.chat({
  model: "auto",
  weightProfile: "balanced", // "balanced" | "quality_first" | "cost_first" | "latency_first"
  systemPrompt: "Answer concisely.",
  messages: [{ role: "user", content: "Summarize CQRS in two sentences." }],
});

console.log("Resolved model:", reply.routing?.resolvedModelId);
console.log("Answer:", reply.content);
```

### Streaming with Routing Header Inspection

```ts
const streamed = await mesh.streamChat(
  {
    model: "auto",
    weightProfile: "cost_first",
    messages: [{ role: "user", content: "Write a 3-line poem about APIs." }],
  },
  (token) => process.stdout.write(token)
);

console.log("\nServed by:", streamed.routing?.resolvedModelId ?? streamed.model);
```

### Parallel Model Compare

```ts
const comparison = await mesh.compareModels({
  models: ["openai/gpt-4o-mini", "anthropic/claude-haiku-4.5"],
  messages: [{ role: "user", content: "Explain event sourcing in 2 sentences." }],
  comparisonInstructions: "Focus on technical precision and conciseness.",
});

for (const result of comparison.results) {
  console.log(result.model, `${result.latency_ms}ms`, result.content);
}
console.log("Judge synthesis:", comparison.comparison);
```

### Image Generation & Local-File Vision

```ts
const generated = await mesh.generateImage({
  model: "openai/gpt-image-1.5",
  prompt: "A minimalist isometric illustration of a cloud gateway",
  size: "1024x1024",
});

// Automatically decodes data: URIs, b64_json, or downloads https:// URLs
await mesh.saveGeneratedImage(generated.images[0], "./gateway.png");

// Accepts local file paths (auto-encoded to base64 data URI), data URIs, or HTTPS URLs
const vision = await mesh.analyzeImage({
  image: "./gateway.png",
  prompt: "Describe the composition and colors in this illustration.",
  model: "openai/gpt-4o-mini",
});

console.log(vision.content);
```

### Optional: Drop-In OpenAI SDK Usage

Because Mesh's `/v1` endpoints are OpenAI-compatible, you can also point the official `openai` npm package at Mesh in any existing codebase:

```ts
import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.MESH_API_KEY,
  baseURL: "https://api.meshapi.ai/v1",
});
```

---

## Project Structure

```text
antigravity-mesh-api/
├── .agents/skills/mesh-api/
│   └── SKILL.md               # Antigravity workspace skill (works on Mobile Cloud, Web, Desktop & CLI)
├── .github/workflows/ci.yml   # GitHub Actions CI running tests & CLI check on Node 22
├── src/
│   ├── config.ts              # Zero-dependency .env loader & MeshConfig validation
│   ├── types.ts               # Strict TypeScript types for all Mesh & Dashboard endpoints
│   ├── meshClient.ts          # Typed MeshClient (chat, stream, route, compare, image, vision, billing)
│   ├── priorities.ts          # Task priority store, fallback resolver & Antigravity Rule generator
│   ├── dashboard/
│   │   ├── server.ts          # Zero-dependency Node 22 HTTP server & /api/* proxy
│   │   └── public/            # 4-tab Mesh Control Center UI (HTML, Vanilla CSS, JS)
│   ├── cli.ts                 # Command-line interface (dashboard, balance, usage, chat, compare, etc.)
│   └── index.ts               # Public library exports
├── tests/
│   ├── meshClient.test.ts     # Core MeshClient unit tests (node:test + mock fetch)
│   └── dashboard.test.ts      # Billing API, priority fallback, rule sync & Dashboard server tests
├── .env.example               # Environment variable template (never commit .env)
├── package.json               # Node 22+ scripts (zero dependencies)
├── tsconfig.json              # Strict erasable TypeScript config
└── LICENSE                    # MIT License
```

### Zero-Dependency Design
All runtime and test functionality uses built-in Node.js 22 APIs (`node:http`, `fetch`, `ReadableStream`, `TextDecoder`, `node:fs/promises`, `node:test`, `node:assert/strict`) and erasable TypeScript syntax (`erasableSyntaxOnly: true`). That means zero supply-chain bloat, sub-second test runs, and instant execution anywhere Node 22+ is available.

---

## Testing & Security

* **Run the test suite:** `npm test` executes 14 unit tests covering config validation, Mesh catalog array parsing, Auto Routing body & header metadata, SSE streaming, `/v1/router/select`, `/v1/chat/compare`, image generation + saving, local-file Vision base64 encoding, billing/usage endpoints, priority fallback execution, Antigravity rule generation, and Dashboard `/api/*` server routes—all offline via injected mock `fetch`.
* **Keep keys safe:** Never commit `.env` or hardcode `rsk_...` keys in source files. Configure per-key spend caps, rate limits, and model allowlists in the [Mesh Dashboard](https://meshapi.ai).
* **Resources:** [Mesh API Quickstart](https://developers.meshapi.ai/docs/getting-started/quickstart) · [Mesh MCP Docs](https://developers.meshapi.ai/agent/mcp) · [Model Catalog & Pricing](https://meshapi.ai/models) · [Google Antigravity MCP Docs](https://antigravity.google/docs/mcp/)

---

## License

Released under the [MIT License](./LICENSE).
