import "server-only";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { env } from "./env";

export interface ChatModel {
  model: LanguageModel;
  /** The provider's name for the model, which usage is counted under. */
  name: string;
}

const PROVIDERS = { anthropic: "Anthropic", openai: "OpenAI", google: "Google" };

/** Who receives what people type, or null if the instance has no AI service. */
export function aiService(): string | null {
  const { AI_PROVIDER, AI_BASE_URL } = env();
  if (!AI_PROVIDER) return null;
  return AI_BASE_URL ? new URL(AI_BASE_URL).host : PROVIDERS[AI_PROVIDER];
}

export function chatModel(): ChatModel | null {
  const { AI_PROVIDER, AI_API_KEY: apiKey, AI_MODEL: name, AI_BASE_URL: baseURL } = env();
  if (!AI_PROVIDER || !apiKey || !name) return null;
  const options = { apiKey, baseURL };
  if (AI_PROVIDER === "anthropic") return { name, model: createAnthropic(options)(name) };
  if (AI_PROVIDER === "google") return { name, model: createGoogle(options)(name) };
  const openai = createOpenAI(options);
  // Other services copy the older Chat Completions API.
  return { name, model: baseURL ? openai.chat(name) : openai(name) };
}
