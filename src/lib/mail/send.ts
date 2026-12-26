import "server-only";
import { createTransport, type Transporter } from "nodemailer";
import { env } from "../env";
import type { Message } from "./templates";

let transport: Transporter | undefined;

export async function sendMail(to: string, message: Message): Promise<void> {
  transport ??= createTransport(
    { url: env().SMTP_URL, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 },
    { from: env().MAIL_FROM },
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
    console.error(`Could not send ${kind} email (${code}). Check SMTP_URL and MAIL_FROM.`);
    return false;
  }
}
