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
    SMTP_URL: z.url({ protocol: /^smtps?$/ }),
    MAIL_FROM: z.string().min(3),
    GOOGLE_CLIENT_ID: optional,
    GOOGLE_CLIENT_SECRET: optional,
    CLIENT_IP_HEADER: optional,
  })
  .refine((env) => !env.GOOGLE_CLIENT_ID === !env.GOOGLE_CLIENT_SECRET, {
    message: "Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither",
  })
  .refine((env) => !env.APP_URL.startsWith("https:") || !env.AUTH_SECRET.startsWith("local-development"), {
    message: "AUTH_SECRET is the public example value; generate one with: openssl rand -base64 32",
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
