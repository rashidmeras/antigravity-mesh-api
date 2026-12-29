export type WeightProfile =
  | "balanced"
  | "quality_first"
  | "cost_first"
  | "latency_first";

export type TaskProfile =
  | "coding"
  | "fast"
  | "reasoning"
  | "image"
  | "vision";

export const TASK_PROFILES: readonly TaskProfile[] = [
  "coding",
  "fast",
  "reasoning",
  "image",
  "vision",
] as const;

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
    prompt_usd_per_1m?: string | null;
    completion_usd_per_1m?: string | null;
    image_output_usd_per_image?: string | null;
    input_usd_per_unit?: string | null;
    output_usd_per_unit?: string | null;
    [key: string]: unknown;
  };
  model_type?: string;
  description?: string;
  supports_thinking?: boolean;
  supports_tools?: boolean;
  supports_structured_output?: boolean;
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

export interface PriorityChatAttempt {
  model: string;
  priorityIndex: number;
  ok: boolean;
  error?: string;
}

export interface PriorityChatResult extends ChatResult {
  task: TaskProfile;
  priorityIndex: number;
  attempts: PriorityChatAttempt[];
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

export interface BalanceInfo {
  balance_usd: string;
  reserved_usd: string;
  available_usd: string;
  reserved_breakdown?: unknown[];
  updated_at?: string | null;
  message?: string | null;
}

export interface RateLimitBucket {
  current: number;
  limit: number;
  is_default_limit?: boolean;
  pct: number;
  resets_in_seconds?: number | null;
}

export interface RateLimitsInfo {
  as_of?: string;
  key?: {
    rpm?: RateLimitBucket;
    rpd?: RateLimitBucket;
    tpm?: RateLimitBucket;
    spend_cap_usd?: number | null;
    [key: string]: unknown;
  } | null;
  org?: unknown;
  team?: unknown;
  member?: unknown;
}

export interface UsageByModelEntry {
  model: string;
  requests: number;
  error_requests?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  cost_usd?: string | number;
  [key: string]: unknown;
}

export interface UsageSummaryOptions {
  orgId?: string;
  startDate?: string;
  endDate?: string;
}

export interface UsageSummary {
  total_requests: number;
  successful_requests: number;
  error_requests: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  total_cost_usd: string;
  by_model?: UsageByModelEntry[];
  [key: string]: unknown;
}

export interface UsageEventsOptions {
  orgId?: string;
  limit?: number;
  offset?: number;
  model?: string;
  status?: string;
}

export interface UsageEvent {
  id: string;
  request_id?: string;
  key_label?: string;
  model: string;
  model_name?: string;
  model_provider?: string;
  stream?: boolean;
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  cost_usd?: string | number | null;
  latency_ms?: number | null;
  tokens_per_second?: number | null;
  status?: string;
  error_code?: string | null;
  created_at?: string;
  timestamp?: string;
  [key: string]: unknown;
}

export interface UsageEventsResponse {
  events: UsageEvent[];
  total?: number;
  has_more?: boolean;
  [key: string]: unknown;
}

export interface PriorityConfig {
  version: 1;
  defaultWeightProfile: WeightProfile;
  spendAlertUsd: number;
  profiles: Record<TaskProfile, string[]>;
  blocked: string[];
  updatedAt: string;
}
