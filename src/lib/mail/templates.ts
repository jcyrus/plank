import type { NotificationKind } from "../roles";

export interface Message {
  subject: string;
  text: string;
  html: string;
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
const singleLine = (value: string): string => value.replace(/\s+/g, " ").trim();

function layout(body: string, action: { label: string; url: string }): string {
  return `<!doctype html><html><body style="margin:0;padding:32px 16px;background:#eef2f4;font-family:Helvetica,Arial,sans-serif;color:#14222c">
<div style="max-width:440px;margin:0 auto;padding:28px;background:#fff;border-radius:8px;font-size:15px;line-height:1.5">
${body}
<p style="margin:24px 0 0"><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:10px 16px;border-radius:6px;background:#0d5470;color:#fff;text-decoration:none;font-weight:600">${escapeHtml(action.label)}</a></p>
</div></body></html>`;
}

export function signInCodeEmail(input: { appUrl: string; email: string; code: string }): Message {
  // In the fragment, so the code never reaches server logs, and mail scanners cannot use it up.
  const url = `${input.appUrl}/login#${new URLSearchParams({ email: input.email, code: input.code })}`;
  return {
    subject: `${input.code} is your Plank sign-in code`,
    text: `Your Plank sign-in code is ${input.code}\n\nIt works once, for 10 minutes. Or open:\n${url}\n\nIf you did not ask for this, ignore this email.`,
    html: layout(
      `<p style="margin:0">Your sign-in code:</p>
<p style="margin:8px 0;font-size:30px;font-weight:700;letter-spacing:4px">${escapeHtml(input.code)}</p>
<p style="margin:0;color:#566774">It works once, for 10 minutes. If you did not ask for this, ignore this email.</p>`,
      { label: "Sign in to Plank", url },
    ),
  };
}

export function invitationEmail(input: { board?: string; workspace: string; inviter: { name: string; email: string }; url: string }): Message {
  const workspace = singleLine(input.board ?? input.workspace);
  const scope = input.board ? "board on Plank. You can manage tasks on this board only" : "workspace on Plank";
  // The address is verified; the names are whatever people typed, so they stay out of the subject.
  const inviter = `${singleLine(input.inviter.name)} (${input.inviter.email})`;
  return {
    subject: input.board ? "You have been invited to a board on Plank" : "You have been invited to a workspace on Plank",
    text: `${inviter} invited you to the ${workspace} ${scope}.\n\nAccept within 7 days:\n${input.url}`,
    html: layout(
      `<p style="margin:0">${escapeHtml(inviter)} invited you to the <strong>${escapeHtml(workspace)}</strong> ${scope}.</p>
<p style="margin:8px 0 0;color:#566774">This invitation expires in 7 days.</p>`,
      { label: "Accept invitation", url: input.url },
    ),
  };
}

interface Notified {
  kind: NotificationKind;
  actor_name: string;
  workspace_name: string;
  workspace_slug: string;
  board_key: string;
  task_number: number;
  task_title: string;
}
const LISTED = 10;

/** One email about one notification, or about several tasks on a board that the same person assigned. */
export function notificationEmail(appUrl: string, about: Notified[]): Message {
  const input = about[0]!;
  const many = about.length > 1;
  const tasks = about.slice(0, LISTED).map((one) => ({ key: `${one.board_key}-${one.task_number}`, title: singleLine(one.task_title) }));
  const { key } = tasks[0]!;
  const did = input.kind === "mentioned" ? "mentioned you" : many ? `assigned you ${about.length} tasks` : "assigned you a task";
  const actor = singleLine(input.actor_name);
  const workspace = singleLine(input.workspace_name);
  const more = about.length > LISTED ? `and ${about.length - LISTED} more` : "";
  const url = `${appUrl}/w/${input.workspace_slug}/b/${input.board_key}?${many ? "view=list" : `task=${key}`}`;
  const lines = [...tasks.map((task) => `${task.key}: ${task.title}`), ...(more ? [more] : [])];
  return {
    subject: many
      ? `${about.length} tasks were assigned to you`
      : input.kind === "assigned"
        ? `${key} was assigned to you`
        : `You were mentioned in ${key}`,
    text: `${actor} ${did} in ${workspace}.\n\n${lines.join("\n")}\n${url}`,
    html: layout(
      `<p style="margin:0">${escapeHtml(actor)} ${did} in ${escapeHtml(workspace)}.</p>
<p style="margin:12px 0 0">${tasks
        .map((task) => `<span style="color:#566774">${escapeHtml(task.key)}</span> <strong>${escapeHtml(task.title)}</strong>`)
        .concat(more || [])
        .join("<br>\n")}</p>`,
      { label: many ? "Open board" : "Open task", url },
    ),
  };
}
