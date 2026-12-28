import { z } from "zod";

const optional = z
  .string()
  .optional()
  .transform((value) => value || undefined);

const schema = z
  .object({
    APP_URL: z.url({ protocol: /^https?$/ }).transform((value) => new URL(value).origin),
    AUTH_SECRET: z.string().min(32, "must be at least 32 characters"),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    AUTH_DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    WORKER_DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    RESEND_API_KEY: optional,
    SMTP_URL: optional.refine((value) => !value || /^smtps?:\/\/./.test(value), "must be an smtp(s) URL"),
    MAIL_FROM: z.string().min(3),
    GOOGLE_CLIENT_ID: optional,
    GOOGLE_CLIENT_SECRET: optional,
    CLIENT_IP_HEADER: optional,
    AI_PROVIDER: optional.pipe(z.enum(["anthropic", "openai", "google"]).optional()),
    AI_API_KEY: optional,
    AI_MODEL: optional,
    AI_BASE_URL: optional.refine((value) => !value || /^https?:\/\//.test(value), "must be an http(s) URL"),
    AI_REASONING_EFFORT: optional.pipe(z.enum(["none", "minimal", "low", "medium", "high", "xhigh"]).optional()),
    CRON_SECRET: optional.refine((value) => !value || value.length >= 16, "must be at least 16 characters"),
    S3_ENDPOINT: optional.refine((value) => !value || /^https?:\/\//.test(value), "must be an http(s) URL"),
    S3_BUCKET: optional,
    S3_ACCESS_KEY_ID: optional,
    S3_SECRET_ACCESS_KEY: optional,
    S3_REGION: z.string().optional().transform((value) => value || "auto"),
    // A single S3 upload cannot exceed 5 GB.
    MAX_UPLOAD_MB: z.string().optional().transform((value) => Number(value || "50")).pipe(z.number().int().min(1).max(5000)),
  })
  .refine((env) => !env.RESEND_API_KEY !== !env.SMTP_URL, { message: "Set either RESEND_API_KEY or SMTP_URL" })
  .refine((env) => !env.GOOGLE_CLIENT_ID === !env.GOOGLE_CLIENT_SECRET, {
    message: "Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither",
  })
  .refine((env) => new Set([env.AI_PROVIDER, env.AI_API_KEY, env.AI_MODEL].map(Boolean)).size === 1, {
    message: "Set all of AI_PROVIDER, AI_API_KEY and AI_MODEL, or none",
  })
  .refine(
    (env) => new Set([env.S3_ENDPOINT, env.S3_BUCKET, env.S3_ACCESS_KEY_ID, env.S3_SECRET_ACCESS_KEY].map(Boolean)).size === 1,
    { message: "Set all of S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or none" },
  )
  .refine((env) => !env.APP_URL.startsWith("https:") || !env.AUTH_SECRET.startsWith("local-development"), {
    message: "AUTH_SECRET is the public example value; generate one with: openssl rand -base64 32",
  })
  .refine((env) => !env.APP_URL.startsWith("https:") || !env.CRON_SECRET?.startsWith("local-development"), {
    message: "CRON_SECRET is the public example value; generate one with: openssl rand -base64 32",
  });

export type Env = z.infer<typeof schema>;
let cached: Env | undefined;

/** Validated on first use rather than at import, so builds need no secrets. */
export function env(): Env {
  if (cached) return cached;
  const result = schema.safeParse(process.env);
  if (!result.success) throw new Error(`Invalid environment. See .env.example.\n${z.prettifyError(result.error)}`);
  return (cached = result.data);
}
