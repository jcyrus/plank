export const WORKSPACE_ROLES = ["admin", "member", "viewer"] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

export const ACCENTS = ["harbor", "kelp", "signal", "brass", "plum", "slate"] as const;
export type Accent = (typeof ACCENTS)[number];

export const PRIORITIES = ["none", "low", "medium", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const NOTIFICATION_KINDS = ["assigned", "mentioned"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];
export type BoardRole = WorkspaceRole;
