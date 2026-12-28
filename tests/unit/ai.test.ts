import { afterEach, describe, expect, it, vi } from "vitest";
import { appendMemoryEntry } from "@/services/board-memory";

const baseEnv = {
  APP_URL: "http://localhost:3000",
  AUTH_SECRET: "local-development-secret-do-not-deploy",
  DATABASE_URL: "postgres://plank_app:plank_app@localhost:54329/plank",
  AUTH_DATABASE_URL: "postgres://plank_auth:plank_auth@localhost:54329/plank",
  WORKER_DATABASE_URL: "postgres://plank_worker:plank_worker@localhost:54329/plank",
  SMTP_URL: "smtp://localhost:1026",
  MAIL_FROM: "Plank <plank@localhost.test>",
};

async function loadChatModel(overrides: Record<string, string | undefined>) {
  vi.resetModules();
  vi.unstubAllEnvs();
  for (const [key, value] of Object.entries({ ...baseEnv, ...overrides })) {
    if (value === undefined) vi.stubEnv(key, "");
    else vi.stubEnv(key, value);
  }
  const { chatModel } = await import("@/lib/ai");
  return chatModel();
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("chatModel OpenAI reasoning options", () => {
  it("defaults to medium reasoning effort with reasoningSummary null on direct OpenAI", async () => {
    const chat = await loadChatModel({
      AI_PROVIDER: "openai",
      AI_API_KEY: "test-key",
      AI_MODEL: "gpt-5",
      AI_BASE_URL: undefined,
      AI_REASONING_EFFORT: undefined,
    });
    expect(chat?.name).toBe("gpt-5");
    expect(chat?.providerOptions).toEqual({
      openai: { store: false, reasoningEffort: "medium", reasoningSummary: null },
    });
  });

  it("respects explicit AI_REASONING_EFFORT values on direct OpenAI", async () => {
    for (const effort of ["high", "none"] as const) {
      const chat = await loadChatModel({
        AI_PROVIDER: "openai",
        AI_API_KEY: "test-key",
        AI_MODEL: "gpt-5",
        AI_BASE_URL: undefined,
        AI_REASONING_EFFORT: effort,
      });
      expect(chat?.providerOptions).toEqual({
        openai: { store: false, reasoningEffort: effort, reasoningSummary: null },
      });
    }
  });

  it("omits reasoning options on custom AI_BASE_URL unless explicitly set", async () => {
    const implicit = await loadChatModel({
      AI_PROVIDER: "openai",
      AI_API_KEY: "test-key",
      AI_MODEL: "custom-model",
      AI_BASE_URL: "http://localhost:8080/v1",
      AI_REASONING_EFFORT: undefined,
    });
    expect(implicit?.providerOptions).toEqual({ openai: { store: false } });

    const explicit = await loadChatModel({
      AI_PROVIDER: "openai",
      AI_API_KEY: "test-key",
      AI_MODEL: "custom-model",
      AI_BASE_URL: "http://localhost:8080/v1",
      AI_REASONING_EFFORT: "low",
    });
    expect(explicit?.providerOptions).toEqual({ openai: { store: false, reasoningEffort: "low" } });
  });

  it("does not attach OpenAI reasoning options to Anthropic or Google", async () => {
    for (const provider of ["anthropic", "google"] as const) {
      const chat = await loadChatModel({
        AI_PROVIDER: provider,
        AI_API_KEY: "test-key",
        AI_MODEL: "test-model",
        AI_BASE_URL: undefined,
        AI_REASONING_EFFORT: "high",
      });
      expect(chat?.providerOptions).toBeUndefined();
    }
  });
});

describe("appendMemoryEntry", () => {
  it("formats empty, paragraph, list, pre-prefixed entries, and CRLF cleanly", () => {
    expect(appendMemoryEntry("", "Stack is Next.js")).toBe("- Stack is Next.js");
    expect(appendMemoryEntry("", "- Already bulleted")).toBe("- Already bulleted");
    expect(appendMemoryEntry("", "* Star bulleted")).toBe("* Star bulleted");
    expect(appendMemoryEntry("", "# Section heading")).toBe("# Section heading");
    expect(appendMemoryEntry("Overview paragraph", "Use Bug label for regressions")).toBe(
      "Overview paragraph\n\n- Use Bug label for regressions",
    );
    expect(appendMemoryEntry("- First rule\r\n- Second rule\r\n", "Third rule")).toBe(
      "- First rule\n- Second rule\n- Third rule",
    );
    expect(appendMemoryEntry("- First rule", "# Workflow")).toBe("- First rule\n# Workflow");
  });
});
