# antigravity-mesh-api

Zero-dependency Node.js 22+ TypeScript starter integrating the [Mesh API](https://developers.meshapi.ai) gateway (`https://api.meshapi.ai/v1`) with:

- **Chat Completions & Streaming** (`POST /v1/chat/completions`, SSE streaming) across 1,000+ models
- **Auto Routing** (`model: "auto"`, `weight_profile`, response header/body metadata, and free preview via `POST /v1/router/select`)
- **Model Compare** (`POST /v1/chat/compare`) for parallel multi-model evaluation + synthesis
- **Image Generation** (`POST /v1/images/generations`) with automatic saving of `data:` URIs, `b64_json`, or remote URLs
- **Vision** (`POST /v1/chat/completions`) accepting remote URLs or local image files

## Setup

No `npm install` is required on Node.js 22.18+ (uses native TypeScript execution, `fetch`, and `node:test`).

Set your `MESH_API_KEY` (`rsk_...` from https://meshapi.ai) in your environment or copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

## CLI Usage

```bash
# Show help
npm run dev -- --help

# List catalog models (optional substring filter)
npm run dev -- models claude

# Single chat completion
npm run dev -- chat "Explain WebSockets in two sentences" --model openai/gpt-4o-mini

# Streaming chat with Mesh Auto Routing
npm run dev -- stream "Write a haiku about TypeScript" --model auto --profile cost_first

# Preview Auto Routing decision (no inference billed)
npm run dev -- route "Design a distributed rate limiter" --profile quality_first

# Compare multiple models side by side
npm run dev -- compare "Explain vector search in two sentences" --models openai/gpt-4o-mini,anthropic/claude-haiku-4.5

# Generate an image and save to disk
npm run dev -- image "A cozy minimalist desk setup" --model openai/gpt-image-1.5 --out desk.png

# Analyze a local image or URL with Vision
npm run dev -- vision ./desk.png "Describe what is on this desk" --model openai/gpt-4o-mini
```

## Library Usage

```ts
import { MeshClient } from "./src/index.ts";

const mesh = new MeshClient(); // reads MESH_API_KEY from env

const reply = await mesh.chat({
  model: "auto",
  weightProfile: "balanced",
  messages: [{ role: "user", content: "Summarize CQRS in 2 sentences." }],
});

console.log(reply.routing?.resolvedModelId, reply.content);
```

## Using with the Official OpenAI SDK (Optional)

If you prefer the `openai` npm package in your own app, point `baseURL` to Mesh:

```ts
import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.MESH_API_KEY,
  baseURL: "https://api.meshapi.ai/v1",
});
```

## Running Tests

```bash
npm test
```
