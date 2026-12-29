import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { loadMeshConfig, MeshClient, resolveImageInput } from "../src/index.ts";

function jsonResponse(
  body: unknown,
  init: { status?: number; headers?: Record<string, string> } = {}
): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: {
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

function sseResponse(
  chunks: string[],
  headers: Record<string, string> = {}
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      ...headers,
    },
  });
}

describe("loadMeshConfig", () => {
  it("throws a clear error when MESH_API_KEY is missing", () => {
    const prev = process.env.MESH_API_KEY;
    delete process.env.MESH_API_KEY;
    try {
      assert.throws(() => loadMeshConfig(), /MESH_API_KEY/);
    } finally {
      if (prev !== undefined) process.env.MESH_API_KEY = prev;
    }
  });

  it("strips trailing slashes from baseURL", () => {
    const cfg = loadMeshConfig({
      apiKey: "rsk_test_123",
      baseURL: "https://api.meshapi.ai/v1///",
    });
    assert.deepEqual(cfg, {
      apiKey: "rsk_test_123",
      baseURL: "https://api.meshapi.ai/v1",
    });
  });
});

describe("MeshClient", () => {
  it("lists and filters catalog models from Mesh array response", async () => {
    const mockFetch: typeof fetch = async () =>
      jsonResponse([
        { id: "openai/gpt-4o-mini", name: "GPT-4o Mini" },
        { id: "anthropic/claude-haiku-4.5", name: "Claude Haiku 4.5" },
        { id: "google/gemini-3-pro-image", name: "Gemini 3 Pro Image" },
      ]);

    const client = new MeshClient({ apiKey: "rsk_test_key", fetch: mockFetch });
    const claudeModels = await client.listModels("claude");
    assert.equal(claudeModels.length, 1);
    assert.equal(claudeModels[0]?.id, "anthropic/claude-haiku-4.5");
  });

  it("runs auto-routed chat completions and parses routing metadata", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      return jsonResponse(
        {
          id: "chatcmpl-mesh-1",
          object: "chat.completion",
          created: 1781636687,
          model: "anthropic/claude-haiku-4.5",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "Hello from Mesh!" },
              finish_reason: "stop",
            },
          ],
          usage: {
            prompt_tokens: 15,
            completion_tokens: 4,
            total_tokens: 19,
            classifier_tokens: 10,
          },
          x_auto_routed: true,
          x_resolved_model_id: "anthropic/claude-haiku-4.5",
        },
        { headers: { "x-mesh-router-version": "v12" } }
      );
    };

    const client = new MeshClient({ apiKey: "rsk_test_key", fetch: mockFetch });
    const result = await client.chat({
      model: "auto",
      weightProfile: "cost_first",
      systemPrompt: "Be concise.",
      messages: [{ role: "user", content: "Say hi" }],
    });

    assert.equal(result.content, "Hello from Mesh!");
    assert.equal(result.model, "anthropic/claude-haiku-4.5");
    assert.equal(result.usage?.classifierTokens, 10);
    assert.deepEqual(result.routing, {
      autoRouted: true,
      resolvedModelId: "anthropic/claude-haiku-4.5",
      routerVersion: "v12",
      fallbackUsed: undefined,
      fallbackReason: undefined,
      classifierUsage: undefined,
    });

    assert.equal(calls[0]?.url, "https://api.meshapi.ai/v1/chat/completions");
    const sentBody = JSON.parse(String(calls[0]?.init?.body)) as Record<string, unknown>;
    assert.equal(sentBody.model, "auto");
    assert.equal(sentBody.weight_profile, "cost_first");
    assert.deepEqual(sentBody.messages, [
      { role: "system", content: "Be concise." },
      { role: "user", content: "Say hi" },
    ]);
  });

  it("streams SSE tokens and reads auto-routing headers", async () => {
    const mockFetch: typeof fetch = async () =>
      sseResponse(
        [
          `data: ${JSON.stringify({
            id: "chatcmpl-stream-1",
            object: "chat.completion.chunk",
            model: "openai/gpt-4o-mini",
            choices: [{ index: 0, delta: { content: "Mesh " } }],
          })}\n\n`,
          `data: ${JSON.stringify({
            id: "chatcmpl-stream-1",
            object: "chat.completion.chunk",
            model: "openai/gpt-4o-mini",
            choices: [{ index: 0, delta: { content: "streams!" } }],
          })}\n\n`,
          "data: [DONE]\n\n",
        ],
        {
          "x-auto-routed": "true",
          "x-resolved-model-id": "openai/gpt-4o-mini",
          "x-mesh-router-version": "v12",
        }
      );

    const client = new MeshClient({ apiKey: "rsk_test_key", fetch: mockFetch });
    const deltas: string[] = [];
    const result = await client.streamChat(
      {
        model: "auto",
        messages: [{ role: "user", content: "Stream test" }],
      },
      (d) => deltas.push(d)
    );

    assert.deepEqual(deltas, ["Mesh ", "streams!"]);
    assert.equal(result.content, "Mesh streams!");
    assert.equal(result.model, "openai/gpt-4o-mini");
    assert.deepEqual(result.routing, {
      autoRouted: true,
      resolvedModelId: "openai/gpt-4o-mini",
      routerVersion: "v12",
      fallbackUsed: undefined,
      fallbackReason: undefined,
    });
  });

  it("previews Auto Router decisions via POST /v1/router/select", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      return jsonResponse({
        resolved_model_id: "anthropic/claude-sonnet-4.5",
        reasoning_effort: "medium",
      });
    };

    const client = new MeshClient({ apiKey: "rsk_test_key", fetch: mockFetch });
    const decision = await client.previewAutoRoute({
      messages: [{ role: "user", content: "Design a distributed lock." }],
      weightProfile: "quality_first",
    });

    assert.equal(decision.resolved_model_id, "anthropic/claude-sonnet-4.5");
    assert.equal(calls[0]?.url, "https://api.meshapi.ai/v1/router/select");
    const sent = JSON.parse(String(calls[0]?.init?.body)) as Record<string, unknown>;
    assert.equal(sent.weight_profile, "quality_first");
  });

  it("compares multiple models via POST /v1/chat/compare", async () => {
    const mockFetch: typeof fetch = async () =>
      jsonResponse({
        comparison_id: "cmp_123",
        object: "compare.completion",
        created: 1781636687,
        models: ["openai/gpt-4o-mini", "anthropic/claude-haiku-4.5"],
        results: [
          {
            model: "openai/gpt-4o-mini",
            content: "Answer A",
            latency_ms: 410,
            error: null,
            error_code: null,
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
          },
          {
            model: "anthropic/claude-haiku-4.5",
            content: "Answer B",
            latency_ms: 520,
            error: null,
            error_code: null,
            usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 },
          },
        ],
        comparison: "Both answers are accurate.",
        comparison_model: "openai/gpt-4o-mini",
        total_latency_ms: 950,
        partial: false,
        skip_comparison: false,
      });

    const client = new MeshClient({ apiKey: "rsk_test_key", fetch: mockFetch });
    const result = await client.compareModels({
      models: ["openai/gpt-4o-mini", "anthropic/claude-haiku-4.5"],
      messages: [{ role: "user", content: "Explain WebSockets." }],
    });

    assert.equal(result.comparison_id, "cmp_123");
    assert.equal(result.results.length, 2);
    assert.equal(result.comparison, "Both answers are accurate.");
  });

  it("generates an image and saves a data URI to disk", async () => {
    const fakePngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
    const dataUri = `data:image/png;base64,${fakePngBytes.toString("base64")}`;

    const mockFetch: typeof fetch = async () =>
      jsonResponse({
        created: 1781636687,
        data: [{ url: dataUri }],
      });

    const client = new MeshClient({ apiKey: "rsk_test_key", fetch: mockFetch });
    const generated = await client.generateImage({
      prompt: "A minimalist desk",
      model: "openai/gpt-image-1.5",
      size: "1024x1024",
    });

    assert.equal(generated.images[0]?.url, dataUri);

    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "mesh-img-"));
    try {
      const outPath = path.join(tmpDir, "out.png");
      await client.saveGeneratedImage(generated.images[0], outPath);
      const written = await readFile(outPath);
      assert.equal(written.equals(fakePngBytes), true);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("encodes local image files as base64 data URIs for vision", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "mesh-vision-"));
    try {
      const imgPath = path.join(tmpDir, "sample.png");
      const bytes = Buffer.from("fake-image-bytes");
      await writeFile(imgPath, bytes);

      const resolved = await resolveImageInput(imgPath);
      assert.equal(resolved, `data:image/png;base64,${bytes.toString("base64")}`);
      assert.equal(
        await resolveImageInput("https://example.com/a.png"),
        "https://example.com/a.png"
      );
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("surfaces structured API errors clearly", async () => {
    const mockFetch: typeof fetch = async () =>
      jsonResponse(
        { error: { message: "Insufficient balance." } },
        { status: 402 }
      );

    const client = new MeshClient({ apiKey: "rsk_test_key", fetch: mockFetch });
    await assert.rejects(
      () =>
        client.chat({
          model: "openai/gpt-4o-mini",
          messages: [{ role: "user", content: "Hi" }],
        }),
      /402.*Insufficient balance/
    );
  });
});
