import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText, Output, type LanguageModel } from "ai";
import type { z } from "zod";

export interface StructuredModel {
  name: string;
  model: LanguageModel;
}

/**
 * Open-source-first model chain:
 * 1. Ollama local open-weight model (zero API cost, unlimited, data never leaves your server)
 * 2. Groq free tier (open-weight Meta Llama models)
 * 3. Google Gemini free tier (optional backup)
 * If none are configured or reachable, callers gracefully degrade to deterministic rules-only output.
 */
export function configuredStructuredModels(
  env: Record<string, string | undefined> = process.env,
): StructuredModel[] {
  const models: StructuredModel[] = [];

  if (env.OLLAMA_BASE_URL && env.OLLAMA_MODEL) {
    const ollama = createOpenAICompatible({
      name: "ollama",
      baseURL: env.OLLAMA_BASE_URL,
    });
    models.push({
      name: `Local ${env.OLLAMA_MODEL}`,
      model: ollama.chatModel(env.OLLAMA_MODEL),
    });
  }

  if (env.GROQ_API_KEY && env.GROQ_MODEL) {
    models.push({
      name: `Groq ${env.GROQ_MODEL}`,
      model: createGroq({ apiKey: env.GROQ_API_KEY })(env.GROQ_MODEL),
    });
  }

  if (env.GOOGLE_GENERATIVE_AI_API_KEY && env.GEMINI_MODEL) {
    models.push({
      name: `Gemini ${env.GEMINI_MODEL}`,
      model: createGoogleGenerativeAI({ apiKey: env.GOOGLE_GENERATIVE_AI_API_KEY })(env.GEMINI_MODEL),
    });
  }

  return models;
}

/**
 * Structured JSON generation with one bounded attempt per configured provider.
 * Never logs prompts, keys, or raw provider errors.
 */
export async function structuredOutput<T>({
  schema,
  system,
  prompt,
  models,
  maxOutputTokens = 700,
  timeoutMs = 20_000,
  temperature = 0,
}: {
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
  models: StructuredModel[];
  maxOutputTokens?: number;
  timeoutMs?: number;
  /** 0 for fixed reports; a little higher for natural chat wording. */
  temperature?: number;
}): Promise<{ ok: true; output: T; model: string } | { ok: false; reason: "no-keys" | "model-failed" }> {
  if (models.length === 0) return { ok: false, reason: "no-keys" };

  for (const { name, model } of models) {
    try {
      const { output } = await generateText({
        model,
        system,
        prompt,
        output: Output.object({ schema }),
        temperature,
        maxOutputTokens,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(timeoutMs),
      });
      if (output) return { ok: true, output, model: name };
    } catch {
      // Try next configured provider; never leak prompts or API keys into logs.
    }
  }
  return { ok: false, reason: "model-failed" };
}
