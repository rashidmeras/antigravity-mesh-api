import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadMeshConfig, type MeshConfigOverrides } from "./config.ts";
import { resolveModelsForTask } from "./priorities.ts";
import type {
  AutoRoutingMetadata,
  BalanceInfo,
  ChatMessage,
  ChatOptions,
  ChatResult,
  ClassifierUsageEntry,
  CompareOptions,
  CompareResponse,
  GeneratedImageItem,
  GenerateImageOptions,
  GenerateImageResult,
  MeshModel,
  PriorityChatAttempt,
  PriorityChatResult,
  PriorityConfig,
  RateLimitsInfo,
  RouterSelectOptions,
  RouterSelectResult,
  StreamChatResult,
  TaskProfile,
  UsageEventsOptions,
  UsageEventsResponse,
  UsageSummary,
  UsageSummaryOptions,
  VisionOptions,
} from "./types.ts";

export interface MeshClientOptions extends MeshConfigOverrides {
  /** Optional custom fetch implementation (useful for tests or custom proxies). */
  fetch?: typeof globalThis.fetch;
}

interface RawChatCompletionResponse {
  id: string;
  model: string;
  choices?: Array<{
    message?: { content?: string | null };
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    classifier_tokens?: number;
  };
  x_auto_routed?: boolean;
  x_resolved_model_id?: string;
  x_auto_routed_fallback?: boolean;
  x_auto_routed_fallback_reason?: string;
  x_classifier_usage?: ClassifierUsageEntry[];
}

interface RawChatChunk {
  model?: string;
  choices?: Array<{
    delta?: { content?: string | null };
  }>;
}

interface RawModelsResponse {
  data?: MeshModel[];
}

interface RawImagesResponse {
  created?: number;
  data?: Array<{
    url?: string;
    b64_json?: string;
    revised_prompt?: string;
  }>;
}

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

function prependSystemPrompt(
  messages: ChatMessage[],
  systemPrompt?: string
): ChatMessage[] {
  if (!systemPrompt) return messages;
  return [{ role: "system", content: systemPrompt }, ...messages];
}

function parseRoutingFromHeaders(headers: Headers): AutoRoutingMetadata | undefined {
  const autoRoutedHeader = headers.get("x-auto-routed");
  const resolvedModelId = headers.get("x-resolved-model-id") ?? undefined;
  const routerVersion = headers.get("x-mesh-router-version") ?? undefined;
  const fallbackHeader = headers.get("x-auto-routed-fallback");
  const fallbackReason = headers.get("x-auto-routed-fallback-reason") ?? undefined;

  if (!autoRoutedHeader && !resolvedModelId && !routerVersion) {
    return undefined;
  }

  return {
    autoRouted: autoRoutedHeader === "true",
    resolvedModelId,
    routerVersion,
    fallbackUsed: fallbackHeader === "true" ? true : undefined,
    fallbackReason,
  };
}

function parseRoutingFromBody(
  body: RawChatCompletionResponse,
  headers: Headers
): AutoRoutingMetadata | undefined {
  const routerVersion = headers.get("x-mesh-router-version") ?? undefined;
  if (!body.x_auto_routed && !body.x_resolved_model_id && !routerVersion) {
    return undefined;
  }

  return {
    autoRouted: Boolean(body.x_auto_routed),
    resolvedModelId: body.x_resolved_model_id,
    routerVersion,
    fallbackUsed: body.x_auto_routed_fallback,
    fallbackReason: body.x_auto_routed_fallback_reason,
    classifierUsage: body.x_classifier_usage,
  };
}

/**
 * Zero-dependency typed client for the Mesh API gateway (https://api.meshapi.ai/v1).
 * Covers OpenAI-compatible chat, streaming, images, and vision alongside
 * Mesh-native Auto Routing, Router Select preview, Model Compare, and Usage/Billing APIs.
 */
export class MeshClient {
  readonly baseURL: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof globalThis.fetch;

  constructor(options: MeshClientOptions = {}) {
    const config = loadMeshConfig(options);
    this.apiKey = config.apiKey;
    this.baseURL = config.baseURL;
    this.fetchImpl = options.fetch ?? globalThis.fetch;
  }

  /** Lists available catalog models (`GET /v1/models`), with optional substring filter. */
  async listModels(filter?: string): Promise<MeshModel[]> {
    const { data } = await this.requestJson<MeshModel[] | RawModelsResponse>(
      "GET",
      "/models"
    );
    const models = Array.isArray(data) ? data : (data.data ?? []);
    if (!filter) return models;
    const needle = filter.toLowerCase();
    return models.filter(
      (m) =>
        m.id.toLowerCase().includes(needle) ||
        (m.name?.toLowerCase().includes(needle) ?? false)
    );
  }

  /** Fetches current prepaid credit balance (`GET /v1/balance`). */
  async getBalance(): Promise<BalanceInfo> {
    const { data } = await this.requestJson<BalanceInfo>("GET", "/balance");
    return data;
  }

  /** Fetches live RPM/RPD/TPM rate limit utilization (`GET /v1/usage/rate-limits`). */
  async getRateLimits(): Promise<RateLimitsInfo> {
    const { data } = await this.requestJson<RateLimitsInfo>(
      "GET",
      "/usage/rate-limits"
    );
    return data;
  }

  /** Fetches usage summary and per-model cost breakdown (`POST /v1/usage`). */
  async getUsageSummary(
    options: UsageSummaryOptions = {}
  ): Promise<UsageSummary> {
    const payload: Record<string, unknown> = {
      org_id: options.orgId ?? "self",
      ...(options.startDate ? { start_date: options.startDate } : {}),
      ...(options.endDate ? { end_date: options.endDate } : {}),
    };
    const { data } = await this.requestJson<UsageSummary>(
      "POST",
      "/usage",
      payload
    );
    return data;
  }

  /** Fetches per-request billing & latency history (`POST /v1/usage/events`). */
  async getUsageEvents(
    options: UsageEventsOptions = {}
  ): Promise<UsageEventsResponse> {
    const payload: Record<string, unknown> = {
      org_id: options.orgId ?? "self",
      limit: options.limit ?? 25,
      ...(options.offset !== undefined ? { offset: options.offset } : {}),
      ...(options.model ? { model: options.model } : {}),
      ...(options.status ? { status: options.status } : {}),
    };
    const { data } = await this.requestJson<UsageEventsResponse>(
      "POST",
      "/usage/events",
      payload
    );
    return data;
  }

  /**
   * Runs a non-streaming chat completion (`POST /v1/chat/completions`).
   * Set `model: "auto"` to let Mesh Auto Routing select the optimal model.
   */
  async chat(options: ChatOptions): Promise<ChatResult> {
    const model = options.model ?? "openai/gpt-4o-mini";
    const messages = prependSystemPrompt(options.messages, options.systemPrompt);

    const requestBody: Record<string, unknown> = {
      model,
      messages,
      ...(options.temperature !== undefined
        ? { temperature: options.temperature }
        : {}),
      ...(options.maxTokens !== undefined
        ? { max_tokens: options.maxTokens }
        : {}),
      ...(options.weightProfile
        ? { weight_profile: options.weightProfile }
        : {}),
      ...(options.routerVersion
        ? { router_version: options.routerVersion }
        : {}),
    };

    const { data, headers } = await this.requestJson<RawChatCompletionResponse>(
      "POST",
      "/chat/completions",
      requestBody
    );

    const content = data.choices?.[0]?.message?.content ?? "";
    return {
      id: data.id,
      model: data.model,
      content,
      usage: data.usage
        ? {
            promptTokens: data.usage.prompt_tokens,
            completionTokens: data.usage.completion_tokens,
            totalTokens: data.usage.total_tokens,
            classifierTokens: data.usage.classifier_tokens,
          }
        : undefined,
      routing: parseRoutingFromBody(data, headers),
    };
  }

  /**
   * Runs a chat completion trying models in the ranked priority order for `task`,
   * automatically falling back to the next prioritized model if one fails.
   */
  async chatWithPriority(
    task: TaskProfile,
    options: Omit<ChatOptions, "model">,
    priorityConfig: PriorityConfig
  ): Promise<PriorityChatResult> {
    const candidates = resolveModelsForTask(priorityConfig, task);
    const modelsToTry = candidates.length > 0 ? candidates : ["auto"];
    const attempts: PriorityChatAttempt[] = [];
    let lastError: unknown;

    for (let i = 0; i < modelsToTry.length; i++) {
      const modelId = modelsToTry[i];
      try {
        const result = await this.chat({
          ...options,
          model: modelId,
          weightProfile:
            modelId === "auto"
              ? (options.weightProfile ?? priorityConfig.defaultWeightProfile)
              : options.weightProfile,
        });
        attempts.push({ model: modelId, priorityIndex: i, ok: true });
        return {
          ...result,
          task,
          priorityIndex: i,
          attempts,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        attempts.push({
          model: modelId,
          priorityIndex: i,
          ok: false,
          error: message,
        });
        lastError = err;
      }
    }

    const summary = attempts
      .map((a) => `${a.model}: ${a.error ?? "failed"}`)
      .join(" | ");
    throw new Error(
      `All prioritized models failed for task "${task}": ${summary}`,
      { cause: lastError }
    );
  }

  /**
   * Streams chat completion tokens via Server-Sent Events (`POST /v1/chat/completions`, `stream: true`).
   * Reads Auto Routing headers (`X-Auto-Routed`, `X-Resolved-Model-Id`, `X-Mesh-Router-Version`)
   * before tokens arrive.
   */
  async streamChat(
    options: ChatOptions,
    onToken?: (delta: string) => void
  ): Promise<StreamChatResult> {
    const model = options.model ?? "openai/gpt-4o-mini";
    const messages = prependSystemPrompt(options.messages, options.systemPrompt);

    const requestBody: Record<string, unknown> = {
      model,
      messages,
      stream: true,
      ...(options.temperature !== undefined
        ? { temperature: options.temperature }
        : {}),
      ...(options.maxTokens !== undefined
        ? { max_tokens: options.maxTokens }
        : {}),
      ...(options.weightProfile
        ? { weight_profile: options.weightProfile }
        : {}),
      ...(options.routerVersion
        ? { router_version: options.routerVersion }
        : {}),
    };

    const res = await this.rawRequest("POST", "/chat/completions", requestBody);
    const routing = parseRoutingFromHeaders(res.headers);
    let content = "";
    let resolvedModel = routing?.resolvedModelId;

    if (!res.body) {
      return { content, model: resolvedModel, routing };
    }

    const decoder = new TextDecoder();
    let buffer = "";

    for await (const rawChunk of res.body as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(rawChunk, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === "[DONE]") {
          return { content, model: resolvedModel, routing };
        }
        try {
          const parsed = JSON.parse(payload) as RawChatChunk;
          if (parsed.model && !resolvedModel) {
            resolvedModel = parsed.model;
          }
          const delta = parsed.choices?.[0]?.delta?.content ?? "";
          if (delta) {
            content += delta;
            onToken?.(delta);
          }
        } catch {
          // Ignore malformed or keep-alive SSE payloads.
        }
      }
    }

    return { content, model: resolvedModel, routing };
  }

  /**
   * Previews which model Mesh's Auto Router would select without running inference
   * or billing inference tokens (`POST /v1/router/select`).
   */
  async previewAutoRoute(
    options: RouterSelectOptions
  ): Promise<RouterSelectResult> {
    const payload: Record<string, unknown> = {
      messages: options.messages,
      ...(options.weightProfile
        ? { weight_profile: options.weightProfile }
        : {}),
      ...(options.routerVersion
        ? { router_version: options.routerVersion }
        : {}),
      ...(options.candidateModels
        ? { candidate_models: options.candidateModels }
        : {}),
      ...(options.excludeModels
        ? { exclude_models: options.excludeModels }
        : {}),
    };

    const { data } = await this.requestJson<RouterSelectResult>(
      "POST",
      "/router/select",
      payload
    );
    return data;
  }

  /**
   * Sends the same prompt to 1–10 models in parallel and optionally synthesizes
   * a side-by-side evaluation (`POST /v1/chat/compare`).
   */
  async compareModels(options: CompareOptions): Promise<CompareResponse> {
    if (options.models.length < 1 || options.models.length > 10) {
      throw new Error("compareModels requires between 1 and 10 models.");
    }

    const messages = prependSystemPrompt(options.messages, options.systemPrompt);
    const payload: Record<string, unknown> = {
      models: options.models,
      messages,
      ...(options.temperature !== undefined
        ? { temperature: options.temperature }
        : {}),
      ...(options.maxTokens !== undefined
        ? { max_tokens: options.maxTokens }
        : {}),
      ...(options.modelOverrides
        ? { model_overrides: options.modelOverrides }
        : {}),
      ...(options.comparisonModel
        ? { comparison_model: options.comparisonModel }
        : {}),
      ...(options.comparisonInstructions
        ? { comparison_instructions: options.comparisonInstructions }
        : {}),
      ...(options.skipComparison !== undefined
        ? { skip_comparison: options.skipComparison }
        : {}),
      ...(options.tags ? { tags: options.tags } : {}),
    };

    const { data } = await this.requestJson<CompareResponse>(
      "POST",
      "/chat/compare",
      payload
    );
    return data;
  }

  /**
   * Generates one or more images (`POST /v1/images/generations`).
   * GPT Image and Vertex AI models often return base64 `data:image/...` URIs inside `url`.
   */
  async generateImage(
    options: GenerateImageOptions
  ): Promise<GenerateImageResult> {
    const requestBody: Record<string, unknown> = {
      model: options.model ?? "openai/gpt-image-1.5",
      prompt: options.prompt,
      ...(options.n !== undefined ? { n: options.n } : {}),
      ...(options.size ? { size: options.size } : {}),
      ...(options.quality ? { quality: options.quality } : {}),
      ...(options.aspectRatio ? { aspect_ratio: options.aspectRatio } : {}),
      response_format: options.responseFormat ?? "url",
      ...(options.outputFormat ? { output_format: options.outputFormat } : {}),
      ...(options.background ? { background: options.background } : {}),
    };

    const { data } = await this.requestJson<RawImagesResponse>(
      "POST",
      "/images/generations",
      requestBody
    );

    const images: GeneratedImageItem[] = (data.data ?? []).map((item) => ({
      url: item.url,
      b64Json: item.b64_json,
      revisedPrompt: item.revised_prompt,
    }));

    return {
      created: data.created ?? Math.floor(Date.now() / 1000),
      images,
    };
  }

  /**
   * Saves a generated image (`b64Json`, `data:` URI, or remote `https://` URL) to disk.
   */
  async saveGeneratedImage(
    image: GeneratedImageItem,
    outputPath: string
  ): Promise<string> {
    if (image.b64Json) {
      await writeFile(outputPath, Buffer.from(image.b64Json, "base64"));
      return outputPath;
    }

    if (image.url?.startsWith("data:")) {
      const commaIdx = image.url.indexOf(",");
      if (commaIdx === -1) {
        throw new Error("Invalid data URI returned by image endpoint.");
      }
      const base64Data = image.url.slice(commaIdx + 1);
      await writeFile(outputPath, Buffer.from(base64Data, "base64"));
      return outputPath;
    }

    if (image.url && /^https?:\/\//i.test(image.url)) {
      const res = await this.fetchImpl(image.url);
      if (!res.ok) {
        throw new Error(
          `Failed to download generated image (${res.status} ${res.statusText})`
        );
      }
      const buffer = Buffer.from(await res.arrayBuffer());
      await writeFile(outputPath, buffer);
      return outputPath;
    }

    throw new Error("Generated image item did not contain url or b64Json data.");
  }

  /**
   * Analyzes an image with a multimodal model (`POST /v1/chat/completions`).
   * Accepts an `https://` URL, a `data:` URI, or a local file path.
   */
  async analyzeImage(options: VisionOptions): Promise<ChatResult> {
    const imageUrl = await resolveImageInput(options.image);
    const messages: ChatMessage[] = [
      {
        role: "user",
        content: [
          { type: "text", text: options.prompt },
          {
            type: "image_url",
            image_url: {
              url: imageUrl,
              detail: options.detail ?? "auto",
            },
          },
        ],
      },
    ];

    return this.chat({
      model: options.model ?? "openai/gpt-4o-mini",
      messages,
      maxTokens: options.maxTokens,
      temperature: options.temperature,
    });
  }

  private async rawRequest(
    method: "GET" | "POST",
    endpointPath: string,
    body?: Record<string, unknown>
  ): Promise<Response> {
    const url = `${this.baseURL}${endpointPath}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const res = await this.fetchImpl(url, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    if (!res.ok) {
      const rawText = await res.text();
      let detail = rawText;
      try {
        const parsed = JSON.parse(rawText) as {
          error?: { message?: string };
          detail?: string;
        };
        detail = parsed.error?.message ?? parsed.detail ?? rawText;
      } catch {
        // Keep rawText if response body isn't JSON.
      }
      throw new Error(`Mesh API ${endpointPath} failed (${res.status}): ${detail}`);
    }

    return res;
  }

  private async requestJson<T>(
    method: "GET" | "POST",
    endpointPath: string,
    body?: Record<string, unknown>
  ): Promise<{ data: T; headers: Headers }> {
    const res = await this.rawRequest(method, endpointPath, body);
    const data = (await res.json()) as T;
    return { data, headers: res.headers };
  }
}

/**
 * Resolves a remote URL, data URI, or local image file into a URL/data-URI
 * acceptable by Mesh's multimodal chat completions endpoint.
 */
export async function resolveImageInput(imageInput: string): Promise<string> {
  if (/^(https?:\/\/|data:)/i.test(imageInput)) {
    return imageInput;
  }

  const ext = path.extname(imageInput).toLowerCase();
  const mime = MIME_BY_EXT[ext] ?? "image/png";
  const fileBytes = await readFile(imageInput);
  return `data:${mime};base64,${fileBytes.toString("base64")}`;
}
