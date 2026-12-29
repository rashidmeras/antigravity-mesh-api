export type WeightProfile =
  | "balanced"
  | "quality_first"
  | "cost_first"
  | "latency_first";

export type ChatContentPart =
  | { type: "text"; text: string }
  | {
      type: "image_url";
      image_url: {
        url: string;
        detail?: "auto" | "low" | "high";
      };
    };

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | ChatContentPart[];
}

export interface MeshModel {
  id: string;
  name?: string;
  brand?: string;
  context_length?: number;
  is_free?: boolean;
  pricing?: {
    pricing_unit?: string;
    prompt_usd_per_1m?: string;
    completion_usd_per_1m?: string;
    [key: string]: unknown;
  };
  model_type?: string;
  input_modalities?: string[];
  output_modalities?: string[];
  image_operations?: string[];
  [key: string]: unknown;
}

export interface ClassifierUsageEntry {
  model_id: string;
  prompt_tokens: number;
  completion_tokens: number;
}

export interface AutoRoutingMetadata {
  autoRouted: boolean;
  resolvedModelId?: string;
  routerVersion?: string;
  fallbackUsed?: boolean;
  fallbackReason?: string;
  classifierUsage?: ClassifierUsageEntry[];
}

export interface ChatOptions {
  /** Model ID in `brand/model-name` format, or `"auto"` for Mesh Auto Routing. */
  model?: string;
  messages: ChatMessage[];
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  /** Optional Auto Routing preference when `model` is `"auto"`. */
  weightProfile?: WeightProfile;
  /** Optional router data version pin (e.g. `"v10"` or `"v12"`). */
  routerVersion?: string;
}

export interface ChatResult {
  id: string;
  model: string;
  content: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    classifierTokens?: number;
  };
  routing?: AutoRoutingMetadata;
}

export interface StreamChatResult {
  content: string;
  model?: string;
  routing?: AutoRoutingMetadata;
}

export interface RouterSelectOptions {
  messages: ChatMessage[];
  weightProfile?: WeightProfile;
  routerVersion?: string;
  candidateModels?: string[];
  excludeModels?: string[];
}

export interface RouterSelectResult {
  model?: string;
  resolved_model_id?: string;
  reasoning_effort?: string | null;
  auto_router?: {
    fallback_used?: boolean;
    fallback_reason?: string | null;
    router_version?: string;
  };
  [key: string]: unknown;
}

export interface CompareModelOverride {
  model: string;
  temperature?: number;
  max_tokens?: number;
  system_prompt?: string;
}

export interface CompareOptions {
  /** 1 to 10 model IDs to compare in parallel. */
  models: string[];
  messages: ChatMessage[];
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  modelOverrides?: CompareModelOverride[];
  comparisonModel?: string;
  comparisonInstructions?: string;
  skipComparison?: boolean;
  tags?: Record<string, string>;
}

export interface CompareModelResult {
  model: string;
  content: string | null;
  latency_ms: number;
  error: string | null;
  error_code: string | null;
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  } | null;
  request_id?: string;
  response_body?: unknown;
}

export interface CompareResponse {
  comparison_id: string;
  object: string;
  created: number;
  models: string[];
  results: CompareModelResult[];
  comparison: string | null;
  comparison_model: string | null;
  comparison_usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  } | null;
  comparison_fallback_used?: boolean;
  total_latency_ms: number;
  partial: boolean;
  skip_comparison: boolean;
}

export interface GenerateImageOptions {
  prompt: string;
  /** Default: `"openai/gpt-image-1.5"`. */
  model?: string;
  n?: number;
  size?: string;
  quality?: string;
  aspectRatio?: string;
  responseFormat?: "url" | "b64_json";
  outputFormat?: "png" | "jpeg" | "webp";
  background?: "transparent" | "opaque" | "auto";
}

export interface GeneratedImageItem {
  url?: string;
  b64Json?: string;
  revisedPrompt?: string;
}

export interface GenerateImageResult {
  created: number;
  images: GeneratedImageItem[];
}

export interface VisionOptions {
  /** HTTPS URL, `data:image/...;base64,...` URI, or path to a local image file. */
  image: string;
  prompt: string;
  /** Default: `"openai/gpt-4o-mini"`. */
  model?: string;
  detail?: "auto" | "low" | "high";
  maxTokens?: number;
  temperature?: number;
}
