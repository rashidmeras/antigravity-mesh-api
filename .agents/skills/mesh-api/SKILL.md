---
name: mesh-api
description: >-
  Use this skill when the user asks to call, query, stream, or compare external
  AI models via Mesh API, discover Mesh catalog models, preview Mesh Auto Routing
  decisions, generate images, or run vision analysis through Mesh API—especially
  in Antigravity Mobile (Remote/cloud) or any session where the Mesh MCP server
  is not configured.
---

# Mesh API Workspace Skill

Run Mesh API (`https://api.meshapi.ai/v1`) directly through this repository's zero-dependency Node.js 22+ TypeScript CLI (`src/cli.ts`), requiring no `npm install` and no MCP setup.

## Prerequisites & Credential Check

1. Check whether `MESH_API_KEY` is already configured (never print or echo the key value):
   ```bash
   test -n "$MESH_API_KEY" -o -f .env && echo "configured" || echo "missing"
   ```
2. If `missing`:
   * **On Antigravity Remote / Mobile:** Emit a credential prompt for `api.meshapi.ai` (`env-var="MESH_API_KEY"`) so the user can save their `rsk_...` key securely—never ask them to paste secrets in chat.
   * **Locally (Desktop / CLI):** Ask the user to copy `.env.example` to `.env` and set `MESH_API_KEY=rsk_...`.

## Command Reference

Run commands from the repository root using `npm run dev -- <command>`:

| Goal | Command | Cost |
| :--- | :--- | :--- |
| Discover active model IDs | `npm run dev -- models [filter]` | Free |
| Check credit balance & rate limits | `npm run dev -- balance` | Free |
| Check spend & per-model usage | `npm run dev -- usage` | Free |
| Generate live interactive HTML dashboard | `npm run dashboard:snapshot -- --out <path>` | Free |
| Launch local live dashboard server | `npm run dashboard` | Free |
| Preview Auto Router pick | `npm run dev -- route "<prompt>" [--profile quality_first\|balanced\|cost_first\|latency_first]` | Free |
| Single chat completion | `npm run dev -- chat "<prompt>" [--model <brand/model-name\|auto>] [--task <coding\|fast\|reasoning\|image\|vision>] [--profile <profile>] [--system "<text>"]` | Billed |
| Streaming chat completion | `npm run dev -- stream "<prompt>" [--model <brand/model-name\|auto>] [--profile <profile>]` | Billed |
| Compare 2–10 models side by side | `npm run dev -- compare "<prompt>" --models m1,m2 [--judge <id>] [--skip-comparison]` | Billed |
| Generate an image | `npm run dev -- image "<prompt>" [--model openai/gpt-image-1.5] [--size 1024x1024] [--out output.png]` | Billed |
| Analyze an image (URL or local file) | `npm run dev -- vision <url-or-path> "<prompt>" [--model openai/gpt-4o-mini]` | Billed |

## Opening the Live Mesh Dashboard in Any Session (Mobile / Web / Cloud / Desktop)

When the user asks to **"open Mesh dashboard"**, **"show Mesh usage"**, or **"refresh Mesh dashboard"** inside a remote/cloud or mobile conversation:

1. Generate a fresh self-contained interactive HTML snapshot to a scratch file:
   ```bash
   npm run dashboard:snapshot -- --out <artifact-dir>/scratch/mesh_control_dashboard.html
   ```
2. Save it as a user-facing standalone HTML artifact at `<artifact-dir>/mesh_control_dashboard.html` using `write_to_file` with `ArtifactMetadata` (`UserFacing: true`, `RequestFeedback: false`) so it renders interactively in Antigravity's artifact viewer (never embed `MESH_API_KEY` and never tell remote users to open `localhost`).
3. On a local desktop session, the user can also run `npm run dashboard` for live auto-refresh and one-click local rule file sync.

## Workflow Guidelines

1. **Discover before guessing model IDs:** If the user names a model family (e.g., "Claude", "Gemini", "Flux") rather than an exact ID, run `npm run dev -- models <keyword>` first (free) to pick a valid `brand/model-name` ID.
2. **Use Auto Routing when the user doesn't specify a model:** Pass `--model auto` with `--profile cost_first`, `balanced`, `quality_first`, or `latency_first`. Use `route` first if the user just wants to inspect which model would be chosen.
3. **Save generated images outside tracked files:** `*.png`, `*.jpg`, `*.jpeg`, and `*.webp` are gitignored, or write outputs to a scratch/artifact path when inspecting results.
4. **Verify after edits:** Run `npm test` to verify all unit tests pass (runs offline with mocked `fetch`).

## Troubleshooting

* **`401 Unauthorized`:** `MESH_API_KEY` is missing, malformed, or revoked. Verify it starts with `rsk_` without printing it.
* **`402 Insufficient balance`:** The Mesh account needs prepaid credits at https://meshapi.ai.
* **`404 Model not supported`:** Run `npm run dev -- models <keyword>` to pick a currently active model ID from the live catalog.
* **`503` from an upstream provider:** Retry with an alternate model from the catalog (for image generation, `openai/gpt-image-1.5` is verified live).
