import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { SavedDraft, SavedSuggestion, Source } from "../drafts";
import type { Filters } from "../filters";
import { type CellValue, COLUMN_TYPES, type Option } from "../page-table";
import { ACCENTS, NOTIFICATION_KINDS, PRIORITIES, WORKSPACE_ROLES } from "../roles";

/*
 * Tables only. Grants, RLS policies, functions and triggers are SQL migrations in /drizzle.
 * Tenant tables carry workspace_id, and references between them include it.
 */

/** A fractional index. Its keys sort by byte value, which language collations do not follow. */
const orderKey = customType<{ data: string }>({ dataType: () => 'text COLLATE "C"' });

const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => at("created_at").notNull().defaultNow();
const updatedAt = () => at("updated_at").notNull().defaultNow();

export const workspaceRole = pgEnum("workspace_role", WORKSPACE_ROLES);
export const workspaceAccent = pgEnum("workspace_accent", ACCENTS);

// ---- Identity (global) ----

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().default(""),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    /** Notifications created from then on are also emailed. Null, the default, means none are. */
    emailSince: at("email_since"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("users_email_lowercase", sql`${t.email} = lower(${t.email})`),
    check("users_name_length", sql`char_length(${t.name}) <= 100`),
  ],
).enableRLS();

// Keep the IDs even when an account is deleted.
export const operatorEvents = pgTable("operator_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorId: uuid("actor_id"),
  targetId: uuid("target_id").notNull(),
  action: text("action").notNull(),
  createdAt: createdAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    passkeyVerified: boolean("passkey_verified").notNull().default(false),
    token: text("token").notNull().unique(),
    expiresAt: at("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

export const passkeys = pgTable(
  "passkeys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    credentialID: text("credential_id").notNull().unique(),
    counter: bigint("counter", { mode: "number" }).notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    aaguid: text("aaguid"),
    createdAt: createdAt(),
  },
  (t) => [index("passkeys_user_id_idx").on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: at("access_token_expires_at"),
    refreshTokenExpiresAt: at("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("accounts_user_id_idx").on(t.userId),
    uniqueIndex("accounts_provider_account_idx").on(t.providerId, t.accountId),
  ],
);

export const verifications = pgTable(
  "verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: at("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);

export const rateLimits = pgTable("rate_limits", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

/** People who may create workspaces. Grants no access to workspaces they do not belong to. */
export const instanceOperators = pgTable("instance_operators", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
});

// ---- Outside assistants, such as Claude (global; the sign-in library's own records) ----

/** Keys that sign access tokens. The private half is encrypted with AUTH_SECRET. */
export const jwks = pgTable("jwks", {
  id: uuid("id").primaryKey().defaultRandom(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: createdAt(),
  expiresAt: at("expires_at"),
  alg: text("alg"),
  crv: text("crv"),
});

/** An assistant that has introduced itself. Everything it says about itself is unverified. */
export const oauthClients = pgTable("oauth_clients", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: text("client_id").notNull().unique(),
  clientSecret: text("client_secret"),
  clientDiscoveryId: text("client_discovery_id"),
  disabled: boolean("disabled").default(false),
  skipConsent: boolean("skip_consent"),
  enableEndSession: boolean("enable_end_session"),
  subjectType: text("subject_type"),
  scopes: text("scopes").array(),
  clientCredentialsScopes: text("client_credentials_scopes").array(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  name: text("name"),
  uri: text("uri"),
  icon: text("icon"),
  contacts: text("contacts").array(),
  tos: text("tos"),
  policy: text("policy"),
  softwareId: text("software_id"),
  softwareVersion: text("software_version"),
  softwareStatement: text("software_statement"),
  redirectUris: text("redirect_uris").array().notNull(),
  postLogoutRedirectUris: text("post_logout_redirect_uris").array(),
  backchannelLogoutUri: text("backchannel_logout_uri"),
  backchannelLogoutSessionRequired: boolean("backchannel_logout_session_required"),
  tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
  applicationType: text("application_type"),
  jwks: text("jwks"),
  jwksUri: text("jwks_uri"),
  grantTypes: text("grant_types").array(),
  responseTypes: text("response_types").array(),
  requirePKCE: boolean("require_pkce"),
  dpopBoundAccessTokens: boolean("dpop_bound_access_tokens"),
  referenceId: text("reference_id"),
  metadata: jsonb("metadata"),
  /** When someone first approved it. Plank's own column: the sign-in library does not know it. */
  approvedAt: timestamp("approved_at", { withTimezone: true }),
});

/** What tokens can be for: only Plank's own /api/mcp. */
export const oauthResources = pgTable("oauth_resources", {
  id: uuid("id").primaryKey().defaultRandom(),
  identifier: text("identifier").notNull().unique(),
  name: text("name").notNull(),
  accessTokenTtl: integer("access_token_ttl"),
  refreshTokenTtl: integer("refresh_token_ttl"),
  signingAlgorithm: text("signing_algorithm"),
  signingKeyId: text("signing_key_id"),
  allowedScopes: text("allowed_scopes").array(),
  customClaims: jsonb("custom_claims"),
  dpopBoundAccessTokensRequired: boolean("dpop_bound_access_tokens_required"),
  disabled: boolean("disabled").default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  policyVersion: integer("policy_version"),
  metadata: jsonb("metadata"),
});

const oauthClientId = () =>
  text("client_id")
    .notNull()
    .references(() => oauthClients.clientId, { onDelete: "cascade" });

export const oauthClientResources = pgTable(
  "oauth_client_resources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: oauthClientId(),
    resourceId: text("resource_id")
      .notNull()
      .references(() => oauthResources.identifier, { onDelete: "cascade" }),
    metadata: jsonb("metadata"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("oauth_client_resources_pair_idx").on(t.clientId, t.resourceId)],
);

export const oauthRefreshTokens = pgTable(
  "oauth_refresh_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: text("token").notNull().unique(),
    clientId: oauthClientId(),
    sessionId: uuid("session_id").references(() => sessions.id, { onDelete: "set null" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    expiresAt: at("expires_at").notNull(),
    createdAt: createdAt(),
    revoked: at("revoked"),
    rotatedAt: at("rotated_at"),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: at("rotation_replay_expires_at"),
    authTime: at("auth_time"),
    confirmation: jsonb("confirmation"),
    scopes: text("scopes").array().notNull(),
  },
  (t) => [
    index("oauth_refresh_tokens_user_client_idx").on(t.userId, t.clientId),
    index("oauth_refresh_tokens_client_idx").on(t.clientId),
    index("oauth_refresh_tokens_session_idx").on(t.sessionId),
    index("oauth_refresh_tokens_code_idx").on(t.authorizationCodeId),
  ],
);

/** Unused while access tokens are signed rather than stored, but the library reads it. */
export const oauthAccessTokens = pgTable(
  "oauth_access_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: text("token").notNull().unique(),
    clientId: oauthClientId(),
    sessionId: uuid("session_id").references(() => sessions.id, { onDelete: "set null" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    refreshId: uuid("refresh_id").references(() => oauthRefreshTokens.id, { onDelete: "cascade" }),
    expiresAt: at("expires_at").notNull(),
    createdAt: createdAt(),
    revoked: at("revoked"),
    confirmation: jsonb("confirmation"),
    scopes: text("scopes").array().notNull(),
  },
  (t) => [
    index("oauth_access_tokens_user_client_idx").on(t.userId, t.clientId),
    index("oauth_access_tokens_client_idx").on(t.clientId),
    index("oauth_access_tokens_session_idx").on(t.sessionId),
    index("oauth_access_tokens_refresh_idx").on(t.refreshId),
  ],
);

export const oauthConsents = pgTable(
  "oauth_consents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: oauthClientId(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    scopes: text("scopes").array().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("oauth_consents_user_client_idx").on(t.userId, t.clientId),
    index("oauth_consents_client_idx").on(t.clientId),
  ],
);

/** Stops a client's signed proof of identity from being used twice. */
export const oauthClientAssertions = pgTable("oauth_client_assertions", {
  id: uuid("id").primaryKey().defaultRandom(),
  expiresAt: at("expires_at").notNull(),
});

// ---- Tenancy ----

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    accent: workspaceAccent("accent").notNull().default("harbor"),
    createdAt: createdAt(),
    /** Invitations created on invitationDay, maintained by a trigger that caps them. */
    invitationDay: date("invitation_day"),
    invitationCount: integer("invitation_count").notNull().default(0),
    /** Whether people may connect outside assistants, such as Claude. Turning it off removes their connections. */
    assistantsAllowed: boolean("assistants_allowed").notNull().default(false),
    assistantWrites: boolean("assistant_writes").notNull().default(false),
    /** Whether people may use the chat in Plank, which sends what they type to the instance's AI service. */
    chatAllowed: boolean("chat_allowed").notNull().default(false),
    /** Whether that chat may also read, and so send, descriptions, comments and the knowledgebase. */
    chatReadsContent: boolean("chat_reads_content").notNull().default(false),
  },
  (t) => [
    check("workspaces_slug_format", sql`${t.slug} ~ '^[a-z0-9](-?[a-z0-9]){1,39}$'`),
    check("workspaces_name_length", sql`char_length(${t.name}) between 1 and 80`),
  ],
).enableRLS();

export const memberships = pgTable(
  "memberships",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    role: workspaceRole("role").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.userId] }),
    index("memberships_user_id_idx").on(t.userId),
  ],
).enableRLS();

/**
 * A workspace that someone lets their assistant use. Checked on every request, because a signed access
 * token cannot be taken back.
 */
export const assistantGrants = pgTable(
  "assistant_grants",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    clientId: oauthClientId(),
    createdAt: createdAt(),
    lastUsedAt: at("last_used_at"),
    writeScopes: text("write_scopes").array().notNull().default([]),
    /** Requests since windowStart, which app.count_assistant_call limits. */
    windowStart: at("window_start").notNull().defaultNow(),
    calls: integer("calls").notNull().default(0),
    created: integer("created").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.userId, t.clientId] }),
    index("assistant_grants_user_client_idx").on(t.userId, t.clientId),
    index("assistant_grants_client_idx").on(t.clientId),
    foreignKey({
      name: "assistant_grants_member_fk",
      columns: [t.workspaceId, t.userId],
      foreignColumns: [memberships.workspaceId, memberships.userId],
    }).onDelete("cascade"),
  ],
).enableRLS();

/**
 * What AI was used for, added up per person and day. Holds counts only, never what was asked or answered.
 * Written only by functions, which also enforce the limits.
 */
export const aiUsage = pgTable(
  "ai_usage",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    // Not tied to the membership: what someone used still counts after they leave.
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** In UTC, as are the months that limits apply to. */
    day: date("day").notNull(),
    source: text("source").$type<"chat" | "assistant">().notNull(),
    /** The model for a chat, or the name of an outside assistant. */
    label: text("label").notNull(),
    requests: integer("requests").notNull().default(0),
    failed: integer("failed").notNull().default(0),
    inputTokens: bigint("input_tokens", { mode: "number" }).notNull().default(0),
    outputTokens: bigint("output_tokens", { mode: "number" }).notNull().default(0),
    /** Held for requests that are still running. One that is cut off keeps it, as its real use is unknown. */
    reservedTokens: bigint("reserved_tokens", { mode: "number" }).notNull().default(0),
    /** Tasks created. */
    cards: integer("cards").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.userId, t.day, t.source, t.label] }),
    index("ai_usage_day_user_idx").on(t.day, t.userId),
    check("ai_usage_source_check", sql`${t.source} in ('chat', 'assistant')`),
  ],
).enableRLS();

/** The instance's limits for chat, in one row. Without it, chat stays off. */
export const aiSettings = pgTable(
  "ai_settings",
  {
    singleton: boolean("singleton").primaryKey().default(true),
    instanceTokens: bigint("instance_tokens", { mode: "number" }).notNull(),
    personTokens: bigint("person_tokens", { mode: "number" }).notNull(),
    /** US dollars per million tokens, for the estimate on the usage page. */
    inputPrice: numeric("input_price", { precision: 10, scale: 4, mode: "number" }),
    outputPrice: numeric("output_price", { precision: 10, scale: 4, mode: "number" }),
  },
  (t) => [
    check("ai_settings_singleton_check", sql`${t.singleton}`),
    check("ai_settings_limits_check", sql`${t.personTokens} > 0 and ${t.instanceTokens} >= ${t.personTokens}`),
  ],
);

export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: workspaceRole("role").notNull(),
    /** SHA-256 of the emailed token. The token itself is never stored. */
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: at("expires_at").notNull(),
    acceptedAt: at("accepted_at"),
    boardId: uuid("board_id"),
    invitedBy: uuid("invited_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (t) => [
    check("invitations_email_lowercase", sql`${t.email} = lower(${t.email})`),
    foreignKey({ name: "invitation_board_fk", columns: [t.workspaceId, t.boardId], foreignColumns: [boards.workspaceId, boards.id] }).onDelete("cascade"),
    check("guest_role", sql`${t.boardId} is null or ${t.role} = 'member'`),
    uniqueIndex("pending_guest_idx").on(t.workspaceId, t.boardId, t.email)
      .where(sql`${t.acceptedAt} is null and ${t.boardId} is not null`),
    uniqueIndex("invitations_one_pending_idx")
      .on(t.workspaceId, t.email)
      .where(sql`${t.acceptedAt} is null and ${t.boardId} is null`),
    index("invitations_pending_email_idx")
      .on(t.email)
      .where(sql`${t.acceptedAt} is null`),
  ],
).enableRLS();

// ---- Boards and tasks ----

export const taskPriority = pgEnum("task_priority", PRIORITIES);

const workspaceId = () =>
  uuid("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" });

export const visibility = pgEnum("board_visibility", ["workspace", "restricted"]);
export const boards = pgTable(
  "boards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    visibility: visibility("visibility").notNull().default("workspace"),
    /** Prefix of task keys, such as WEB in WEB-42. Fixed, because people share those keys. */
    key: text("key").notNull(),
    name: text("name").notNull(),
    position: orderKey("position").notNull(),
    /** Advanced by a trigger when a task is created. */
    nextTaskNumber: integer("next_task_number").notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    unique("boards_workspace_id_id_key").on(t.workspaceId, t.id),
    unique("boards_key_unique").on(t.workspaceId, t.key),
    unique("boards_position_unique").on(t.workspaceId, t.position),
    check("boards_key_format", sql`${t.key} ~ '^[A-Z][A-Z0-9]{1,9}$'`),
    check("boards_name_length", sql`char_length(${t.name}) between 1 and 80`),
  ],
).enableRLS();

export const columns = pgTable(
  "columns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    boardId: uuid("board_id").notNull(),
    name: text("name").notNull(),
    position: orderKey("position").notNull(),
  },
  (t) => [
    foreignKey({
      name: "columns_board_fk",
      columns: [t.workspaceId, t.boardId],
      foreignColumns: [boards.workspaceId, boards.id],
    }).onDelete("cascade"),
    unique("columns_workspace_id_board_id_id_key").on(t.workspaceId, t.boardId, t.id),
    unique("columns_position_unique").on(t.workspaceId, t.boardId, t.position),
    check("columns_name_length", sql`char_length(${t.name}) between 1 and 50`),
  ],
).enableRLS();

/** One run of the importer. Deleting it deletes the tasks it brought in. */
export const imports = pgTable(
  "imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    boardId: uuid("board_id").notNull(),
    fileName: text("file_name").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "imports_board_fk",
      columns: [t.workspaceId, t.boardId],
      foreignColumns: [boards.workspaceId, boards.id],
    }).onDelete("cascade"),
    unique("imports_workspace_id_board_id_id_key").on(t.workspaceId, t.boardId, t.id),
    check("imports_file_name_length", sql`char_length(${t.fileName}) between 1 and 255`),
  ],
).enableRLS();

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    boardId: uuid("board_id").notNull(),
    columnId: uuid("column_id").notNull(),
    /** Assigned by a trigger. Only an imported task may ask for a number. */
    number: integer("number").notNull().default(0),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    /** Lets a stale description edit be refused instead of overwriting someone's work. */
    descriptionVersion: integer("description_version").notNull().default(1),
    priority: taskPriority("priority").notNull().default("none"),
    dueDate: date("due_date"),
    position: orderKey("position").notNull(),
    archivedAt: at("archived_at"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    /** Set by a trigger, except on imported tasks, which keep their original date. */
    createdAt: createdAt(),
    importId: uuid("import_id"),
    /** The key it had where it came from, such as WEB-42. Stops a repeated import from duplicating it. */
    sourceId: text("source_id"),
  },
  (t) => [
    foreignKey({
      name: "tasks_board_fk",
      columns: [t.workspaceId, t.boardId],
      foreignColumns: [boards.workspaceId, boards.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "tasks_column_fk",
      columns: [t.workspaceId, t.boardId, t.columnId],
      foreignColumns: [columns.workspaceId, columns.boardId, columns.id],
    }),
    foreignKey({
      name: "tasks_import_fk",
      columns: [t.workspaceId, t.boardId, t.importId],
      foreignColumns: [imports.workspaceId, imports.boardId, imports.id],
    }).onDelete("cascade"),
    unique("tasks_source_unique").on(t.workspaceId, t.boardId, t.sourceId),
    index("tasks_import_idx").on(t.workspaceId, t.importId),
    check("tasks_import_source", sql`(${t.importId} is null) = (${t.sourceId} is null)`),
    unique("tasks_workspace_id_id_key").on(t.workspaceId, t.id),
    unique("tasks_number_unique").on(t.workspaceId, t.boardId, t.number),
    uniqueIndex("tasks_position_unique")
      .on(t.workspaceId, t.columnId, t.position)
      .where(sql`${t.archivedAt} is null`),
    index("tasks_column_idx").on(t.workspaceId, t.boardId, t.columnId),
    check("tasks_title_length", sql`char_length(${t.title}) between 1 and 500`),
    check("tasks_description_length", sql`char_length(${t.description}) <= 100000`),
  ],
).enableRLS();

export const labels = pgTable(
  "labels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    name: text("name").notNull(),
    color: workspaceAccent("color").notNull(),
  },
  (t) => [
    unique("labels_workspace_id_id_key").on(t.workspaceId, t.id),
    uniqueIndex("labels_name_unique").on(t.workspaceId, sql`lower(${t.name})`),
    check("labels_name_length", sql`char_length(${t.name}) between 1 and 40`),
  ],
).enableRLS();

export const taskLabels = pgTable(
  "task_labels",
  {
    workspaceId: workspaceId(),
    taskId: uuid("task_id").notNull(),
    labelId: uuid("label_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.taskId, t.labelId] }),
    foreignKey({
      name: "task_labels_task_fk",
      columns: [t.workspaceId, t.taskId],
      foreignColumns: [tasks.workspaceId, tasks.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "task_labels_label_fk",
      columns: [t.workspaceId, t.labelId],
      foreignColumns: [labels.workspaceId, labels.id],
    }).onDelete("cascade"),
    index("task_labels_label_idx").on(t.workspaceId, t.labelId),
  ],
).enableRLS();

/** Each person's own. They go when the person leaves the workspace. */
export const savedFilters = pgTable(
  "saved_filters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    boardId: uuid("board_id").notNull(),
    userId: uuid("user_id").notNull(),
    name: text("name").notNull(),
    /** May name people and labels that no longer exist. */
    filters: jsonb("filters").$type<Filters>().notNull(),
  },
  (t) => [
    foreignKey({
      name: "saved_filters_board_fk",
      columns: [t.workspaceId, t.boardId],
      foreignColumns: [boards.workspaceId, boards.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "saved_filters_member_fk",
      columns: [t.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    uniqueIndex("saved_filters_name_unique").on(t.workspaceId, t.boardId, t.userId, sql`lower(${t.name})`),
    index("saved_filters_member_idx").on(t.workspaceId, t.userId),
    check("saved_filters_name_length", sql`char_length(${t.name}) between 1 and 40`),
    check("saved_filters_size", sql`char_length(${t.filters}::text) <= 20000`),
  ],
).enableRLS();

/** Members only: the second key clears a person's assignments when they leave the workspace. */
export const taskAssignees = pgTable(
  "task_assignees",
  {
    workspaceId: workspaceId(),
    taskId: uuid("task_id").notNull(),
    userId: uuid("user_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.taskId, t.userId] }),
    foreignKey({
      name: "task_assignees_task_fk",
      columns: [t.workspaceId, t.taskId],
      foreignColumns: [tasks.workspaceId, tasks.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "task_assignees_member_fk",
      columns: [t.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    index("task_assignees_user_idx").on(t.workspaceId, t.userId),
  ],
).enableRLS();

export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    taskId: uuid("task_id").notNull(),
    /** Null for an imported comment, which no one here wrote. */
    authorId: uuid("author_id").references(() => users.id, { onDelete: "restrict" }),
    /** Set by a trigger, or by the import. Still names the author after they leave the workspace. */
    authorName: text("author_name").notNull().default(""),
    body: text("body").notNull(),
    createdAt: createdAt(),
    editedAt: at("edited_at"),
  },
  (t) => [
    foreignKey({
      name: "comments_task_fk",
      columns: [t.workspaceId, t.taskId],
      foreignColumns: [tasks.workspaceId, tasks.id],
    }).onDelete("cascade"),
    // Lets a notification name a comment together with its task.
    unique("comments_workspace_id_task_id_id_key").on(t.workspaceId, t.taskId, t.id),
    index("comments_task_idx").on(t.workspaceId, t.taskId, t.createdAt),
    check("comments_body_length", sql`char_length(${t.body}) between 1 and 20000`),
  ],
).enableRLS();

// ---- Files ----

/** The stored object's key is always `{workspace_id}/{id}`, so it is not repeated here. */
export const attachments = pgTable(
  "attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    taskId: uuid("task_id").notNull(),
    uploadedBy: uuid("uploaded_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    createdAt: createdAt(),
    /** Set once storage confirms the upload. Until then only the uploader sees the row. */
    readyAt: at("ready_at"),
  },
  (t) => [
    foreignKey({
      name: "attachments_task_fk",
      columns: [t.workspaceId, t.taskId],
      foreignColumns: [tasks.workspaceId, tasks.id],
    }).onDelete("cascade"),
    index("attachments_task_idx").on(t.workspaceId, t.taskId, t.createdAt),
    index("attachments_abandoned_idx")
      .on(t.createdAt)
      .where(sql`${t.readyAt} is null`),
    check("attachments_name_length", sql`char_length(${t.name}) between 1 and 255`),
    check("attachments_size_positive", sql`${t.size} > 0`),
  ],
).enableRLS();

/**
 * Stored objects to delete, queued by a trigger however the attachment went away. No foreign key: the
 * queue has to outlive the workspace. Only the worker's functions touch it.
 */
export const storageDeletions = pgTable(
  "storage_deletions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    objectKey: text("object_key").notNull(),
    attempts: integer("attempts").notNull().default(0),
    dueAt: at("due_at").notNull().defaultNow(),
  },
  (t) => [index("storage_deletions_due_idx").on(t.dueAt)],
).enableRLS();

// ---- Notifications ----

export const notificationKind = pgEnum("notification_kind", NOTIFICATION_KINDS);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    /** Access cleanup clears the inbox on removal. */
    recipientId: uuid("recipient_id").notNull(),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    kind: notificationKind("kind").notNull(),
    taskId: uuid("task_id").notNull(),
    /** The comment holding a mention; null for a mention in a description. */
    commentId: uuid("comment_id"),
    createdAt: createdAt(),
    readAt: at("read_at"),
    emailedAt: at("emailed_at"),
    emailAttempts: integer("email_attempts").notNull().default(0),
    emailDueAt: at("email_due_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "notifications_recipient_fk",
      columns: [t.recipientId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "notifications_task_fk",
      columns: [t.workspaceId, t.taskId],
      foreignColumns: [tasks.workspaceId, tasks.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "notifications_comment_fk",
      columns: [t.workspaceId, t.taskId, t.commentId],
      foreignColumns: [comments.workspaceId, comments.taskId, comments.id],
    }).onDelete("cascade"),
    check("notifications_not_to_self", sql`${t.recipientId} <> ${t.actorId}`),
    index("notifications_inbox_idx").on(t.workspaceId, t.recipientId, t.createdAt),
    index("notifications_task_idx").on(t.workspaceId, t.taskId),
    index("notifications_email_idx")
      .on(t.emailDueAt)
      .where(sql`${t.emailedAt} is null and ${t.readAt} is null`),
  ],
).enableRLS();

export const boardMemberships = pgTable(
  "board_memberships",
  {
    workspaceId: workspaceId(),
    boardId: uuid("board_id").notNull(),
    userId: uuid("user_id").notNull(),
    role: workspaceRole("role").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.boardId, t.userId] }),
    foreignKey({ columns: [t.workspaceId, t.boardId], foreignColumns: [boards.workspaceId, boards.id] }).onDelete(
      "cascade",
    ),
    foreignKey({
      columns: [t.workspaceId, t.userId],
      foreignColumns: [memberships.workspaceId, memberships.userId],
    }).onDelete("cascade"),
    index("board_memberships_user_idx").on(t.workspaceId, t.userId),
  ],
).enableRLS();

/** Shared Markdown context for a board, read by AI chat and connected assistants. */
export const boardMemories = pgTable(
  "board_memories",
  {
    workspaceId: workspaceId(),
    boardId: uuid("board_id").notNull(),
    content: text("content").notNull().default(""),
    /** Incremented on every save so concurrent edits are detected instead of overwritten. */
    version: integer("version").notNull().default(1),
    updatedAt: updatedAt(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.boardId] }),
    foreignKey({
      name: "board_memories_board_fk",
      columns: [t.workspaceId, t.boardId],
      foreignColumns: [boards.workspaceId, boards.id],
    }).onDelete("cascade"),
    check("board_memories_content_length", sql`char_length(${t.content}) <= 10000`),
    check("board_memories_version_positive", sql`${t.version} >= 1`),
  ],
).enableRLS();

export const pageKind = pgEnum("page_kind", ["doc", "table"]);

/** The knowledgebase: lasting notes on a board, nested by parent. */
export const pages = pgTable(
  "pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    boardId: uuid("board_id").notNull(),
    parentId: uuid("parent_id"),
    kind: pageKind("kind").notNull().default("doc"),
    title: text("title").notNull(),
    /** Markdown. */
    body: text("body").notNull().default(""),
    /** Incremented whenever the title or body changes, so a stale edit is refused instead of overwriting. */
    version: integer("version").notNull().default(1),
    /** Among the pages with the same parent. Services take turns on the board, which keeps these distinct. */
    position: orderKey("position").notNull(),
    /** Guests see nothing else here. It covers this page only, not the ones under it. */
    sharedWithGuests: boolean("shared_with_guests").notNull().default(false),
    /** Pages archived together share the exact time, so they can be restored together. */
    archivedAt: at("archived_at"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    updatedBy: uuid("updated_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("pages_workspace_id_id_key").on(t.workspaceId, t.id),
    unique("pages_workspace_id_board_id_id_key").on(t.workspaceId, t.boardId, t.id),
    foreignKey({
      name: "pages_board_fk",
      columns: [t.workspaceId, t.boardId],
      foreignColumns: [boards.workspaceId, boards.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "pages_parent_fk",
      columns: [t.workspaceId, t.boardId, t.parentId],
      foreignColumns: [t.workspaceId, t.boardId, t.id],
    }).onDelete("cascade"),
    index("pages_parent_idx").on(t.workspaceId, t.boardId, t.parentId, t.position),
    check("pages_not_own_parent", sql`${t.parentId} <> ${t.id}`),
    check("pages_title_length", sql`char_length(${t.title}) between 1 and 200`),
    check("pages_body_length", sql`char_length(${t.body}) <= 100000`),
    check("pages_version_positive", sql`${t.version} >= 1`),
  ],
).enableRLS();

export const pageColumnType = pgEnum("page_column_type", COLUMN_TYPES);

/** The columns of a knowledgebase table. A column keeps its type for good, as its values would not fit another. */
export const pageColumns = pgTable(
  "page_columns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    pageId: uuid("page_id").notNull(),
    name: text("name").notNull(),
    type: pageColumnType("type").notNull(),
    /** The choices of a select column. */
    options: jsonb("options").$type<Option[]>().notNull().default([]),
    position: orderKey("position").notNull(),
  },
  (t) => [
    foreignKey({ name: "page_columns_page_fk", columns: [t.workspaceId, t.pageId], foreignColumns: [pages.workspaceId, pages.id] }).onDelete("cascade"),
    index("page_columns_page_idx").on(t.workspaceId, t.pageId, t.position),
    check("page_columns_name_length", sql`char_length(${t.name}) between 1 and 60`),
    check("page_columns_options_array", sql`jsonb_typeof(${t.options}) = 'array'`),
  ],
).enableRLS();

export const pageRows = pgTable(
  "page_rows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    pageId: uuid("page_id").notNull(),
    /** Values by column ID. Empty cells are left out. */
    cells: jsonb("cells").$type<Record<string, CellValue>>().notNull().default({}),
    position: orderKey("position").notNull(),
  },
  (t) => [
    foreignKey({ name: "page_rows_page_fk", columns: [t.workspaceId, t.pageId], foreignColumns: [pages.workspaceId, pages.id] }).onDelete("cascade"),
    index("page_rows_page_idx").on(t.workspaceId, t.pageId, t.position),
    check("page_rows_cells_object", sql`jsonb_typeof(${t.cells}) = 'object'`),
  ],
).enableRLS();

export const boardGuests = pgTable(
  "board_guests",
  {
    workspaceId: workspaceId(),
    boardId: uuid("board_id").notNull(),
    userId: uuid("user_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.boardId, t.userId] }),
    foreignKey({ columns: [t.workspaceId, t.boardId], foreignColumns: [boards.workspaceId, boards.id] }).onDelete(
      "cascade",
    ),
    foreignKey({
      columns: [t.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    index("board_guests_user_idx").on(t.workspaceId, t.userId),
  ],
).enableRLS();

// ---- Chats ----

/** A conversation with AI about a board. Only the person who had it can read it. */
export const chats = pgTable(
  "chats",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    boardId: uuid("board_id").notNull(),
    userId: uuid("user_id").notNull(),
    title: text("title").notNull(),
    /** The drafts on offer as they stand, and those that became tasks. */
    drafts: jsonb("drafts").$type<SavedDraft[]>().notNull().default([]),
    /** Suggestions for board memory. */
    memory: jsonb("memory").$type<SavedSuggestion[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("chats_workspace_id_id_key").on(t.workspaceId, t.id),
    foreignKey({
      name: "chats_board_fk",
      columns: [t.workspaceId, t.boardId],
      foreignColumns: [boards.workspaceId, boards.id],
    }).onDelete("cascade"),
    // Leaving the workspace deletes them. Guests, who have no membership, have no chats.
    foreignKey({
      name: "chats_member_fk",
      columns: [t.workspaceId, t.userId],
      foreignColumns: [memberships.workspaceId, memberships.userId],
    }).onDelete("cascade"),
    index("chats_mine_idx").on(t.workspaceId, t.userId, t.boardId, t.updatedAt),
    check("chats_title_length", sql`char_length(${t.title}) between 1 and 100`),
    check("chats_drafts_array", sql`jsonb_typeof(${t.drafts}) = 'array'`),
    check("chats_memory_array", sql`jsonb_typeof(${t.memory}) = 'array'`),
  ],
).enableRLS();

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    chatId: uuid("chat_id").notNull(),
    /** Odd for what the person wrote, and the even number after it for the answer. */
    seq: integer("seq").notNull(),
    text: text("text").notNull(),
    /** The tasks and pages that were read for an answer. */
    sources: jsonb("sources").$type<Source[]>().notNull().default([]),
    /** False for an answer that was stopped or failed part-way. */
    complete: boolean("complete").notNull().default(true),
    /** Whether the chat could read content then. If so, the answer may repeat some, which must not be sent once that is off. */
    fromContent: boolean("from_content").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "chat_messages_chat_fk",
      columns: [t.workspaceId, t.chatId],
      foreignColumns: [chats.workspaceId, chats.id],
    }).onDelete("cascade"),
    unique("chat_messages_seq_key").on(t.workspaceId, t.chatId, t.seq),
    check("chat_messages_seq_positive", sql`${t.seq} >= 1`),
    check("chat_messages_text_length", sql`char_length(${t.text}) <= 100000`),
    check("chat_messages_sources_array", sql`jsonb_typeof(${t.sources}) = 'array'`),
  ],
).enableRLS();

// Board access is inherited from the referenced task. A cleared row retains its revision.
export const taskPrompts = pgTable("task_agent_prompts", {
  workspaceId: workspaceId(),
  taskId: uuid("task_id").notNull(),
  content: text("content"),
  source: text("source", { enum: ["manual", "mcp", "plank_ai"] }),
  title: text("task_title"),
  descriptionVersion: integer("description_version"),
  version: integer("version").notNull().default(0),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  lease: uuid("lease"),
  leaseUntil: at("lease_until"),
}, (t) => [
  primaryKey({ columns: [t.workspaceId, t.taskId] }),
  foreignKey({ columns: [t.workspaceId, t.taskId], foreignColumns: [tasks.workspaceId, tasks.id] }).onDelete("cascade"),
  check("prompt_length", sql`char_length(${t.content}) between 1 and 16000`),
  check("prompt_source", sql`${t.source} in ('manual','mcp','plank_ai')`),
]).enableRLS();
