import {
  AgentImportsResponse,
  AgentQueueResponse,
  MultipartPart,
  MultipartStart,
  AgentRemovalsResponse,
  DatabasePage,
  DatabaseSchema,
  BackupCandidatesResponse,
  BackupReportResponse,
  type BackupCandidate,
  type BackupReport,
  type AgentRunReport,
  type ArchivedRequest,
  type QueuedImport,
  type QueuedPhoto,
} from "@memoria/shared";
import type { DatabaseApi } from "./database.ts";
import type { ImportApi } from "./imports.ts";
import type { RestoreApi } from "./restore.ts";

/** What the sync loop needs from the server. A fake implements it in tests. */
export interface AgentApi {
  queue(): Promise<QueuedPhoto[]>;
  download(id: string): Promise<ReadableStream<Uint8Array>>;
  markArchived(id: string, body: ArchivedRequest): Promise<void>;
  reportRun(report: AgentRunReport): Promise<void>;
  /** Originals of photos removed for good, to move aside. */
  removals(): Promise<{ photoId: string; drivePath: string }[]>;
  confirmRemovals(photoIds: string[]): Promise<void>;
}

/** What backups need from the server. A fake implements it in tests. */
export interface BackupApi {
  backupCandidates(): Promise<BackupCandidate[]>;
  backupSample(n: number): Promise<BackupCandidate[]>;
  reportBackup(report: BackupReport): Promise<BackupReportResponse>;
}

export class HttpAgentApi
  implements AgentApi, BackupApi, RestoreApi, ImportApi, DatabaseApi
{
  readonly #baseUrl: string;
  readonly #token: string;

  constructor(baseUrl: string, token: string) {
    this.#baseUrl = baseUrl.replace(/\/$/, "");
    this.#token = token;
  }

  async #fetch(
    path: string,
    init: RequestInit = {},
    timeoutMs = 10 * 60 * 1000,
  ): Promise<Response> {
    const response = await fetch(`${this.#baseUrl}${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${this.#token}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      let detail = response.statusText;
      try {
        detail =
          ((await response.json()) as { error?: string }).error ?? detail;
      } catch {
        // keep statusText
      }
      throw new Error(
        `${init.method ?? "GET"} ${path}: ${response.status} ${detail}`,
      );
    }
    return response;
  }

  async queue(): Promise<QueuedPhoto[]> {
    const response = await this.#fetch("/api/agent/queue");
    return AgentQueueResponse.parse(await response.json()).photos;
  }

  async imports(): Promise<QueuedImport[]> {
    const response = await this.#fetch("/api/agent/imports");
    return AgentImportsResponse.parse(await response.json()).photos;
  }

  async download(id: string): Promise<ReadableStream<Uint8Array>> {
    // Videos can be gigabytes: allow a slow connection plenty of time.
    const response = await this.#fetch(
      `/api/agent/photos/${id}/original`,
      {},
      3 * 60 * 60 * 1000,
    );
    if (!response.body) throw new Error(`Empty download for ${id}`);
    return response.body;
  }

  async markArchived(id: string, body: ArchivedRequest): Promise<void> {
    await this.#fetch(`/api/agent/photos/${id}/archived`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  async reportRun(report: AgentRunReport): Promise<void> {
    await this.#fetch("/api/agent/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(report),
    });
  }

  async removals(): Promise<{ photoId: string; drivePath: string }[]> {
    const response = await this.#fetch("/api/agent/removals");
    return AgentRemovalsResponse.parse(await response.json()).removals;
  }

  async confirmRemovals(photoIds: string[]): Promise<void> {
    await this.#fetch("/api/agent/removals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ photoIds }),
    });
  }

  async databaseSchema(): Promise<DatabaseSchema> {
    const response = await this.#fetch("/api/agent/database");
    return DatabaseSchema.parse(await response.json());
  }

  async databasePage(table: string, after: number): Promise<DatabasePage> {
    const query = new URLSearchParams({ table, after: String(after) });
    const response = await this.#fetch(`/api/agent/database?${query}`);
    return DatabasePage.parse(await response.json());
  }

  /** wss://.../api/agent/live, for the live connection. */
  liveUrl(): string {
    return `${this.#baseUrl.replace(/^http/, "ws")}/api/agent/live`;
  }

  get authorization(): string {
    return `Bearer ${this.#token}`;
  }

  async putOriginal(id: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    await this.#fetch(
      `/api/agent/photos/${id}/original`,
      { method: "PUT", body: bytes },
      30 * 60 * 1000,
    );
  }

  async startOriginalParts(id: string): Promise<{ partCount: number } | null> {
    const response = await this.#fetch(
      `/api/agent/photos/${id}/original/parts`,
      { method: "POST" },
    );
    const body = (await response.json()) as { done?: boolean };
    return body.done ? null : MultipartStart.parse(body);
  }

  async putOriginalPart(
    id: string,
    n: number,
    bytes: Uint8Array<ArrayBuffer>,
  ): Promise<string> {
    const response = await this.#fetch(
      `/api/agent/photos/${id}/original/parts/${n}`,
      { method: "PUT", body: bytes },
      30 * 60 * 1000,
    );
    const body = (await response.json()) as { done?: boolean };
    // Already complete (a repeat request): the final step will say ok.
    return body.done ? "done" : MultipartPart.parse(body).etag;
  }

  async completeOriginalParts(
    id: string,
    parts: { partNumber: number; etag: string }[],
  ): Promise<void> {
    await this.#fetch(`/api/agent/photos/${id}/original/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ parts }),
    });
  }

  async backupCandidates(): Promise<BackupCandidate[]> {
    const response = await this.#fetch("/api/agent/backup-candidates");
    return BackupCandidatesResponse.parse(await response.json()).photos;
  }

  async backupSample(n: number): Promise<BackupCandidate[]> {
    const response = await this.#fetch(
      `/api/agent/backup-candidates?sample=${n}`,
    );
    return BackupCandidatesResponse.parse(await response.json()).photos;
  }

  async reportBackup(report: BackupReport): Promise<BackupReportResponse> {
    const response = await this.#fetch("/api/agent/backups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(report),
    });
    return BackupReportResponse.parse(await response.json());
  }
}
