import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const settings = {
  APP_URL: "https://plank.example.com",
  AUTH_SECRET: "unit-test-secret-unit-test-secret-unit",
  DATABASE_URL: "postgres://a:a@localhost/a",
  AUTH_DATABASE_URL: "postgres://a:a@localhost/a",
  WORKER_DATABASE_URL: "postgres://a:a@localhost/a",
  MAIL_FROM: "Plank <plank@mail.example.com>",
  RESEND_API_KEY: "re_test",
  SMTP_URL: "",
};
const message = { subject: "Hi", text: "Text", html: "<p>Html</p>" };
const request = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.resetModules();
  request.mockReset();
  vi.stubGlobal("fetch", request);
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Resend", () => {
  it("sends one message to one person", async () => {
    request.mockResolvedValue(Response.json({ id: "1" }));
    const { sendMail } = await import("@/lib/mail/send");
    await sendMail("pat@example.test", message);
    const [url, options] = request.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(options!.headers).toMatchObject({ Authorization: "Bearer re_test" });
    expect(JSON.parse(options!.body as string)).toEqual({ from: settings.MAIL_FROM, to: ["pat@example.test"], ...message });
  });

  it("reports a refusal without logging the address or key", async () => {
    request.mockResolvedValue(Response.json({ name: "validation_error", message: "pat@example.test re_test" }, { status: 403 }));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { sendMailLogged } = await import("@/lib/mail/send");
    expect(await sendMailLogged("sign-in", "pat@example.test", message)).toBe(false);
    expect(log.mock.calls).toEqual([["Could not send sign-in email (403 validation_error). Check MAIL_FROM and the email provider's settings."]]);
    request.mockResolvedValue(new Response("<html>", { status: 502 }));
    expect(await sendMailLogged("sign-in", "pat@example.test", message)).toBe(false);
    expect(log.mock.calls[1]![0]).toContain("(502)");
  });
});

it("writes one email about many assigned tasks, and keeps titles harmless", async () => {
  const { notificationEmail } = await import("@/lib/mail/templates");
  const about = Array.from({ length: 12 }, (_, index) => ({
    kind: "assigned" as const, actor_name: "Mia", workspace_name: "Deck", workspace_slug: "deck", board_key: "WEB",
    task_number: index + 1, task_title: "<b>Copy</b>",
  }));
  const one = notificationEmail("https://plank.example.com", about.slice(0, 1));
  expect(one.subject).toBe("WEB-1 was assigned to you");
  expect(one.text).toBe("Mia assigned you a task in Deck.\n\nWEB-1: <b>Copy</b>\nhttps://plank.example.com/w/deck/b/WEB?task=WEB-1");
  const many = notificationEmail("https://plank.example.com", about);
  expect(many.subject).toBe("12 tasks were assigned to you");
  expect(many.text).toContain("WEB-10: <b>Copy</b>\nand 2 more\nhttps://plank.example.com/w/deck/b/WEB?view=list");
  expect(many.html).not.toContain("<b>Copy");
});

it.each([
  ["neither", "", ""],
  ["both", "re_test", "smtp://localhost:1026"],
])("refuses to start with %s email settings", async (_, key, smtp) => {
  vi.stubEnv("RESEND_API_KEY", key);
  vi.stubEnv("SMTP_URL", smtp);
  const { env } = await import("@/lib/env");
  expect(() => env()).toThrow("Set either RESEND_API_KEY or SMTP_URL");
});
