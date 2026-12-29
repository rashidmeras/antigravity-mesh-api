import { loadDotEnv } from "./config.ts";
import { startDashboardServer } from "./dashboard/server.ts";
import { MeshClient } from "./meshClient.ts";
import { loadPriorityConfig } from "./priorities.ts";
import {
  TASK_PROFILES,
  type TaskProfile,
  type WeightProfile,
} from "./types.ts";

loadDotEnv();

const USAGE = `
Mesh API TypeScript Starter CLI (zero-dependency Node 22+)

Commands:
  dashboard [--port <4321>]
      Launch the local Antigravity x Mesh API Control Center web dashboard.

  balance
      Show available Mesh credit balance and key rate limits (RPM/RPD/TPM).

  usage
      Show total spend, requests, tokens, and per-model cost breakdown.

  models [filter]
      List available models (optional substring filter, e.g. "gemini" or "claude").

  chat "<prompt>" [--model <id>] [--task <coding|fast|reasoning|image|vision>] [--profile <balanced|quality_first|cost_first|latency_first>] [--system "<text>"]
      Run a chat completion (use --task to route via your Dashboard priorities, or --model auto).

  stream "<prompt>" [--model <id>] [--profile <balanced|quality_first|cost_first|latency_first>]
      Stream tokens in real time (prints resolved model when using --model auto).

  route "<prompt>" [--profile <balanced|quality_first|cost_first|latency_first>]
      Preview which model Auto Routing would select (free, no inference billed).

  compare "<prompt>" [--models m1,m2,...] [--judge <id>] [--skip-comparison]
      Compare multiple models side by side via POST /v1/chat/compare.

  image "<prompt>" [--model <id>] [--size <1024x1024>] [--out <file.png>]
      Generate an image via POST /v1/images/generations and optionally save it.

  vision <image-url-or-path> "<prompt>" [--model <id>]
      Analyze a remote image URL or local image file with a multimodal model.
`.trim();

function parseArgs(argv: string[]): {
  command?: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
} {
  const [command, ...rest] = argv;
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = rest[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(token);
    }
  }

  return { command, positionals, flags };
}

function getStringFlag(
  flags: Record<string, string | boolean>,
  name: string
): string | undefined {
  const val = flags[name];
  return typeof val === "string" ? val : undefined;
}

async function main(): Promise<void> {
  const { command, positionals, flags } = parseArgs(process.argv.slice(2));

  if (
    !command ||
    command === "help" ||
    command === "--help" ||
    command === "-h" ||
    flags.help
  ) {
    console.log(USAGE);
    return;
  }

  if (command === "dashboard") {
    const portFlag = getStringFlag(flags, "port");
    const port = portFlag ? Number(portFlag) : undefined;
    const { url } = await startDashboardServer({ port });
    console.log(`Mesh API Dashboard for Antigravity running at ${url}`);
    return;
  }

  const client = new MeshClient();

  switch (command) {
    case "balance": {
      const [balance, limits] = await Promise.all([
        client.getBalance(),
        client.getRateLimits(),
      ]);
      console.log(`Available Balance : $${Number(balance.available_usd).toFixed(4)} USD`);
      console.log(`Total Balance     : $${Number(balance.balance_usd).toFixed(4)} USD`);
      console.log(`Reserved          : $${Number(balance.reserved_usd).toFixed(4)} USD`);
      if (limits.key) {
        const { rpm, rpd, tpm } = limits.key;
        if (rpm) console.log(`RPM               : ${rpm.current} / ${rpm.limit} (${rpm.pct}%)`);
        if (rpd) console.log(`RPD               : ${rpd.current} / ${rpd.limit} (${rpd.pct}%)`);
        if (tpm) console.log(`TPM               : ${tpm.current} / ${tpm.limit} (${tpm.pct}%)`);
      }
      break;
    }

    case "usage": {
      const summary = await client.getUsageSummary();
      console.log(`Total Cost     : $${Number(summary.total_cost_usd).toFixed(6)} USD`);
      console.log(
        `Requests       : ${summary.total_requests} (${summary.successful_requests} ok / ${summary.error_requests} error)`
      );
      console.log(
        `Tokens         : ${summary.total_tokens} (${summary.prompt_tokens} in / ${summary.completion_tokens} out)`
      );
      if (summary.by_model?.length) {
        console.log("\nSpend by model:");
        const sorted = [...summary.by_model].sort(
          (a, b) => Number(b.cost_usd ?? 0) - Number(a.cost_usd ?? 0)
        );
        for (const m of sorted) {
          console.log(
            `  - ${m.model}: $${Number(m.cost_usd ?? 0).toFixed(6)} (${m.requests} req, ${m.total_tokens ?? 0} tok)`
          );
        }
      }
      break;
    }

    case "models": {
      const filter = positionals[0];
      const models = await client.listModels(filter);
      console.log(
        `Found ${models.length} model(s)${filter ? ` matching "${filter}"` : ""}:`
      );
      for (const m of models.slice(0, 40)) {
        console.log(`  - ${m.id}`);
      }
      if (models.length > 40) {
        console.log(
          `  ...and ${models.length - 40} more (pass a filter to narrow results).`
        );
      }
      break;
    }

    case "chat": {
      const prompt = positionals.join(" ").trim();
      if (!prompt) throw new Error('Usage: chat "<prompt>" [--model <id>] [--task <profile>]');

      const taskFlag = getStringFlag(flags, "task");
      if (taskFlag) {
        if (!(TASK_PROFILES as readonly string[]).includes(taskFlag)) {
          throw new Error(
            `Unknown task "${taskFlag}". Valid tasks: ${TASK_PROFILES.join(", ")}`
          );
        }
        const priorities = await loadPriorityConfig();
        const result = await client.chatWithPriority(
          taskFlag as TaskProfile,
          {
            systemPrompt: getStringFlag(flags, "system"),
            weightProfile: getStringFlag(flags, "profile") as WeightProfile | undefined,
            messages: [{ role: "user", content: prompt }],
          },
          priorities
        );
        console.error(
          `[task:${result.task} -> priority #${result.priorityIndex + 1} (${result.model})]`
        );
        console.log(result.content);
        break;
      }

      const result = await client.chat({
        model: getStringFlag(flags, "model") ?? "openai/gpt-4o-mini",
        systemPrompt: getStringFlag(flags, "system"),
        weightProfile: getStringFlag(flags, "profile") as WeightProfile | undefined,
        messages: [{ role: "user", content: prompt }],
      });

      if (result.routing?.autoRouted) {
        console.error(
          `[auto-routed -> ${result.routing.resolvedModelId ?? result.model}]`
        );
      }
      console.log(result.content);
      if (result.usage) {
        console.error(
          `\n[model: ${result.model} | tokens: ${result.usage.totalTokens} total]`
        );
      }
      break;
    }

    case "stream": {
      const prompt = positionals.join(" ").trim();
      if (!prompt) throw new Error('Usage: stream "<prompt>" [--model <id>]');

      const result = await client.streamChat(
        {
          model: getStringFlag(flags, "model") ?? "auto",
          weightProfile: getStringFlag(flags, "profile") as WeightProfile | undefined,
          messages: [{ role: "user", content: prompt }],
        },
        (token) => {
          process.stdout.write(token);
        }
      );

      process.stdout.write("\n");
      if (result.routing?.autoRouted || result.model) {
        console.error(
          `[model: ${result.routing?.resolvedModelId ?? result.model ?? "unknown"}]`
        );
      }
      break;
    }

    case "route": {
      const prompt = positionals.join(" ").trim();
      if (!prompt) throw new Error('Usage: route "<prompt>" [--profile <profile>]');

      const decision = await client.previewAutoRoute({
        messages: [{ role: "user", content: prompt }],
        weightProfile: getStringFlag(flags, "profile") as WeightProfile | undefined,
      });

      console.log(JSON.stringify(decision, null, 2));
      break;
    }

    case "compare": {
      const prompt = positionals.join(" ").trim();
      if (!prompt) {
        throw new Error('Usage: compare "<prompt>" [--models m1,m2]');
      }
      const modelsRaw =
        getStringFlag(flags, "models") ??
        "openai/gpt-4o-mini,anthropic/claude-haiku-4.5";
      const models = modelsRaw
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean);

      const comparison = await client.compareModels({
        models,
        messages: [{ role: "user", content: prompt }],
        comparisonModel: getStringFlag(flags, "judge"),
        skipComparison: Boolean(flags["skip-comparison"]),
      });

      for (const r of comparison.results) {
        console.log(`\n=== ${r.model} (${r.latency_ms}ms) ===`);
        if (r.error) {
          console.log(`ERROR (${r.error_code ?? "unknown"}): ${r.error}`);
        } else {
          console.log(r.content ?? "(empty)");
        }
      }

      if (comparison.comparison) {
        console.log(
          `\n=== Synthesis (${comparison.comparison_model ?? "judge"}) ===`
        );
        console.log(comparison.comparison);
      }
      break;
    }

    case "image": {
      const prompt = positionals.join(" ").trim();
      if (!prompt) throw new Error('Usage: image "<prompt>" [--out file.png]');

      const outPath = getStringFlag(flags, "out") ?? "mesh-output.png";
      const result = await client.generateImage({
        prompt,
        model: getStringFlag(flags, "model") ?? "openai/gpt-image-1.5",
        size: getStringFlag(flags, "size") ?? "1024x1024",
      });

      const first = result.images[0];
      if (!first) {
        throw new Error("No image was returned by Mesh API.");
      }

      await client.saveGeneratedImage(first, outPath);
      console.log(`Saved generated image to ${outPath}`);
      break;
    }

    case "vision": {
      const [imageInput, ...promptParts] = positionals;
      const prompt = promptParts.join(" ").trim();
      if (!imageInput || !prompt) {
        throw new Error('Usage: vision <image-url-or-path> "<prompt>" [--model <id>]');
      }

      const result = await client.analyzeImage({
        image: imageInput,
        prompt,
        model: getStringFlag(flags, "model") ?? "openai/gpt-4o-mini",
      });
      console.log(result.content);
      break;
    }

    default:
      throw new Error(`Unknown command "${command}". Run with --help to see usage.`);
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Error: ${message}`);
  process.exitCode = 1;
});
