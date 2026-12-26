import "server-only";
import { createTransport, type Transporter } from "nodemailer";
import { env } from "../env";
import type { Message } from "./templates";

let transport: Transporter | undefined;

export async function sendMail(to: string, message: Message): Promise<void> {
  transport ??= createTransport(env().SMTP_URL, { from: env().MAIL_FROM });
  await transport.sendMail({ to, ...message });
}

/** For background sends: reports failure without the recipient's address. */
export async function sendMailLogged(kind: string, to: string, message: Message): Promise<void> {
  try {
    await sendMail(to, message);
  } catch (error) {
    const code = error instanceof Error && "code" in error ? String(error.code) : "unknown";
    console.error(`Could not send ${kind} email (${code}). Check SMTP_URL and MAIL_FROM.`);
  }
}
