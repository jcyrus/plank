export const WORKSPACE_ROLES = ["admin", "member", "viewer"] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

export const ACCENTS = ["harbor", "kelp", "signal", "brass", "plum", "slate"] as const;
export type Accent = (typeof ACCENTS)[number];
