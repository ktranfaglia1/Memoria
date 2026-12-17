// Drizzle view of the tables created by migrations/. Migrations are written
// by hand (see CLAUDE.md); keep this file in step with them.
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

const ms = (name: string) => integer(name, { mode: "timestamp_ms" });

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" })
    .notNull()
    .default(false),
  image: text("image"),
  createdAt: ms("created_at").notNull(),
  updatedAt: ms("updated_at").notNull(),
  /** A demo visitor (Better Auth's anonymous plugin, demo deployment only). */
  isAnonymous: integer("is_anonymous", { mode: "boolean" })
    .notNull()
    .default(false),
  /** Light or dark, from the account menu; null follows the device. */
  theme: text("theme", { enum: ["light", "dark"] }),
  /** When they last marked all comments as read (see new-comments.ts). */
  commentsSeenAt: integer("comments_seen_at"),
});

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: ms("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: ms("created_at").notNull(),
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

export const accounts = sqliteTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ms("access_token_expires_at"),
    refreshTokenExpiresAt: ms("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: ms("created_at").notNull(),
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [index("accounts_user_id_idx").on(t.userId)],
);

export const verifications = sqliteTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: ms("expires_at").notNull(),
    createdAt: ms("created_at").notNull(),
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);

export const allowedEmails = sqliteTable("allowed_emails", {
  email: text("email").primaryKey(),
  role: text("role", { enum: ["admin", "member"] }).notNull(),
  createdAt: integer("created_at").notNull(),
});

export const photos = sqliteTable(
  "photos",
  {
    id: text("id").primaryKey(),
    sha256: text("sha256").notNull().unique(),
    size: integer("size").notNull(),
    contentType: text("content_type").notNull(),
    originalName: text("original_name").notNull(),
    uploadedBy: text("uploaded_by")
      .notNull()
      .references(() => users.id),
    status: text("status", {
      enum: ["pending", "in_cloud", "on_drive", "importing"],
    }).notNull(),
    originalInCloud: integer("original_in_cloud", { mode: "boolean" })
      .notNull()
      .default(false),
    drivePath: text("drive_path"),
    takenAt: integer("taken_at"),
    createdAt: integer("created_at").notNull(),
    uploadedAt: integer("uploaded_at"),
    archivedAt: integer("archived_at"),
    hasThumb: integer("has_thumb", { mode: "boolean" })
      .notNull()
      .default(false),
    hasPreview: integer("has_preview", { mode: "boolean" })
      .notNull()
      .default(false),
    width: integer("width"),
    height: integer("height"),
    backedUpAt: integer("backed_up_at"),
    /** In Recently deleted since then; removed for good 30 days later. */
    deletedAt: integer("deleted_at"),
    deletedBy: text("deleted_by"),
    /** Videos: length in milliseconds, measured in the browser. */
    durationMs: integer("duration_ms"),
    /** Large videos: the R2 multipart upload while it is in progress. */
    multipartId: text("multipart_id"),
    /** Original brought back from the home PC; removed from R2 a day later. */
    restoredAt: integer("restored_at"),
    /** Imports: where the original is, inside the agent's importDir. */
    importPath: text("import_path"),
    /** Turned clockwise in Memoria: 0, 90, 180 or 270 (thumbnail and preview stored turned). */
    rotation: integer("rotation").notNull().default(0),
    /** taken_at was corrected in Memoria; file_taken_at is what the file said. */
    dateFixed: integer("date_fixed", { mode: "boolean" })
      .notNull()
      .default(false),
    fileTakenAt: integer("file_taken_at"),
  },
  (t) => [
    index("photos_status_idx").on(t.status, t.uploadedAt),
    // Gallery order (see sortDate in gallery.ts), for the photos people browse.
    index("photos_sort_idx").on(
      t.deletedAt,
      sql`coalesce(${t.takenAt}, ${t.uploadedAt}, ${t.createdAt})`,
      t.id,
    ),
    index("photos_taken_idx").on(t.takenAt),
    index("photos_uploaded_by_idx").on(t.uploadedBy),
    // Upload's "Recently added" (see recentlyAdded in gallery.ts).
    index("photos_added_idx").on(
      t.deletedAt,
      sql`coalesce(${t.uploadedAt}, ${t.createdAt})`,
      t.id,
    ),
    index("photos_in_cloud_idx").on(t.originalInCloud),
  ],
);

export const agentTokens = sqliteTable("agent_tokens", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: integer("created_at").notNull(),
  lastSeenAt: integer("last_seen_at"),
  revokedAt: integer("revoked_at"),
});

export const clientEvents = sqliteTable(
  "client_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    photoId: text("photo_id"),
    message: text("message").notNull(),
    detail: text("detail").notNull().default("{}"),
    userAgent: text("user_agent"),
    occurredAt: integer("occurred_at").notNull(),
    receivedAt: integer("received_at").notNull(),
  },
  (t) => [index("client_events_received_at").on(t.receivedAt)],
);

export const agentRuns = sqliteTable(
  "agent_runs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tokenId: text("token_id")
      .notNull()
      .references(() => agentTokens.id, { onDelete: "cascade" }),
    startedAt: integer("started_at").notNull(),
    finishedAt: integer("finished_at").notNull(),
    saved: integer("saved").notNull(),
    failed: integer("failed").notNull(),
    error: text("error"),
    failures: text("failures").notNull().default("[]"),
    receivedAt: integer("received_at").notNull(),
  },
  (t) => [index("agent_runs_received_at").on(t.receivedAt)],
);

export const albums = sqliteTable("albums", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  coverPhotoId: text("cover_photo_id").references(() => photos.id, {
    onDelete: "set null",
  }),
  createdBy: text("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const albumPhotos = sqliteTable(
  "album_photos",
  {
    albumId: text("album_id")
      .notNull()
      .references(() => albums.id, { onDelete: "cascade" }),
    photoId: text("photo_id")
      .notNull()
      .references(() => photos.id, { onDelete: "cascade" }),
    addedBy: text("added_by")
      .notNull()
      .references(() => users.id),
    addedAt: integer("added_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.albumId, t.photoId] }),
    index("album_photos_photo_idx").on(t.photoId),
  ],
);

export const backups = sqliteTable(
  "backups",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tokenId: text("token_id")
      .notNull()
      .references(() => agentTokens.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["backup", "verify"] }).notNull(),
    snapshotId: text("snapshot_id"),
    startedAt: integer("started_at").notNull(),
    finishedAt: integer("finished_at").notNull(),
    photoCount: integer("photo_count").notNull().default(0),
    error: text("error"),
    receivedAt: integer("received_at").notNull(),
  },
  (t) => [index("backups_finished_at").on(t.finishedAt)],
);

export const appMeta = sqliteTable("app_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

// Shared by the family: any row makes the photo a favorite for everybody, and
// un-hearting deletes them all (see heartsFor in gallery.ts). user_id says who.
export const favorites = sqliteTable(
  "favorites",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    photoId: text("photo_id")
      .notNull()
      .references(() => photos.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.photoId] }),
    index("favorites_photo_idx").on(t.photoId),
  ],
);

export const comments = sqliteTable(
  "comments",
  {
    id: text("id").primaryKey(),
    photoId: text("photo_id")
      .notNull()
      .references(() => photos.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("comments_photo_idx").on(t.photoId, t.createdAt),
    index("comments_created_idx").on(t.createdAt),
  ],
);

/** When someone last opened a photo's comments (see new-comments.ts). */
export const commentReads = sqliteTable(
  "comment_reads",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    photoId: text("photo_id")
      .notNull()
      .references(() => photos.id, { onDelete: "cascade" }),
    readAt: integer("read_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.photoId] }),
    index("comment_reads_photo_idx").on(t.photoId),
  ],
);

/**
 * What a demo guest did to a sample photo, for that guest alone (see demo.ts):
 * deleted it, or took the sample family's heart off. Empty on the family site.
 */
export const guestMarks = sqliteTable(
  "guest_marks",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    photoId: text("photo_id")
      .notNull()
      .references(() => photos.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["deleted", "unhearted"] }).notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.photoId, t.kind] }),
    index("guest_marks_photo_idx").on(t.photoId),
  ],
);

/** Home-drive originals of photos removed for good, for the agent to move aside. */
export const removals = sqliteTable("removals", {
  photoId: text("photo_id").primaryKey(),
  drivePath: text("drive_path").notNull(),
  removedAt: integer("removed_at").notNull(),
});
