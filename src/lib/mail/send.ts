import "server-only";
import { createTransport, type Transporter } from "nodemailer";
import { env } from "../env";
import type { Message } from "./templates";

let transport: Transporter | undefined;

/** Errors carry only a code, because the provider's own text can include addresses. */
class MailError extends Error {
  constructor(readonly code: string) {
    super(`Email provider answered ${code}`);
  }
}

async function sendWithResend(apiKey: string, to: string, message: Message): Promise<void> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "User-Agent": "plank" },
    body: JSON.stringify({ from: env().MAIL_FROM, to: [to], ...message }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (response.ok) return;
  const { name } = (await response.json().catch(() => ({}))) as { name?: unknown };
  throw new MailError(typeof name === "string" && /^\w{1,50}$/.test(name) ? `${response.status} ${name}` : `${response.status}`);
}

export async function sendMail(to: string, message: Message): Promise<void> {
  const { RESEND_API_KEY, SMTP_URL, MAIL_FROM } = env();
  if (RESEND_API_KEY) return sendWithResend(RESEND_API_KEY, to, message);
  transport ??= createTransport(
    { url: SMTP_URL, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 },
    { from: MAIL_FROM },
  );
  await transport.sendMail({ to, ...message });
}

/** Returns whether the server accepted the message, and logs failures without the recipient's address. */
export async function sendMailLogged(kind: string, to: string, message: Message): Promise<boolean> {
  try {
    await sendMail(to, message);
    return true;
  } catch (error) {
    const code = error instanceof Error && "code" in error ? String(error.code) : "unknown";
    console.error(`Could not send ${kind} email (${code}). Check MAIL_FROM and the email provider's settings.`);
    return false;
  }
}
