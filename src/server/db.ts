import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type {
  AppState,
  AuditEventRecord,
  DropRecord,
  ParticipantEnrollmentRecord,
  RevealBatchRecord,
  RevealRecord,
  RevealWaveRecord,
  SessionRecord,
  UserRecord
} from "../shared/contracts.js";

const INITIAL_DROPS: DropRecord[] = [
  {
    id: "drop-nebula",
    slug: "nebula-curtain",
    name: "Nebula Curtain",
    summary:
      "A slow-burn reveal campaign with staggered access, collector sync, and operator retries.",
    accent: "#8b5cf6",
    revealCadenceMinutes: 45,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  },
  {
    id: "drop-mirage",
    slug: "mirage-signal",
    name: "Mirage Signal",
    summary:
      "A brighter studio lane for live reveals, audit history, and collection monitoring.",
    accent: "#14b8a6",
    revealCadenceMinutes: 30,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }
];

const INITIAL_WAVES: RevealWaveRecord[] = [
  {
    id: "wave-nebula-1",
    dropId: "drop-nebula",
    name: "Night Crew",
    description: "First reveal pass for early synced collectors.",
    startsAt: new Date(Date.now() + 1000 * 60 * 20).toISOString(),
    createdAt: new Date().toISOString()
  },
  {
    id: "wave-mirage-1",
    dropId: "drop-mirage",
    name: "Signal Sweep",
    description: "Operator-controlled batch for the live reveal board.",
    startsAt: new Date(Date.now() + 1000 * 60 * 40).toISOString(),
    createdAt: new Date().toISOString()
  }
];

function createInitialState(): AppState {
  return {
    version: 74,
    users: [],
    sessions: [],
    authChallenges: [],
    drops: INITIAL_DROPS,
    waves: INITIAL_WAVES,
    participantEnrollments: [],
    revealRecords: [],
    batches: [],
    auditEvents: []
  };
}

export class FileDatabase {
  private state: AppState;

  constructor(private readonly filePath: string) {
    this.state = createInitialState();
  }

  async init() {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    if (!existsSync(this.filePath)) {
      await this.save();
      return;
    }
    const raw = await readFile(this.filePath, "utf8");
    this.state = JSON.parse(raw) as AppState;
  }

  getState(): AppState {
    return structuredClone(this.state);
  }

  async update(mutator: (draft: AppState) => void): Promise<AppState> {
    const draft = structuredClone(this.state);
    mutator(draft);
    this.state = draft;
    await this.save();
    return this.getState();
  }

  async save() {
    await writeFile(this.filePath, JSON.stringify(this.state, null, 2));
  }
}

export function upsertUserRecord(users: UserRecord[], next: UserRecord): UserRecord {
  const existing = users.find((entry) => entry.walletAddress === next.walletAddress);
  if (existing) {
    existing.displayName = next.displayName;
    existing.lastAuthenticatedAt = next.lastAuthenticatedAt;
    existing.role = next.role;
    return existing;
  }
  users.push(next);
  return next;
}

export function upsertSessionRecord(sessions: SessionRecord[], next: SessionRecord) {
  const index = sessions.findIndex((entry) => entry.id === next.id);
  if (index === -1) {
    sessions.push(next);
    return;
  }
  sessions[index] = next;
}

export function upsertParticipantEnrollment(
  enrollments: ParticipantEnrollmentRecord[],
  next: ParticipantEnrollmentRecord
): ParticipantEnrollmentRecord {
  const existing = enrollments.find(
    (entry) => entry.dropId === next.dropId && entry.walletAddress === next.walletAddress
  );
  if (existing) {
    existing.assetSnapshots = next.assetSnapshots;
    existing.lastSyncedAt = next.lastSyncedAt;
    return existing;
  }
  enrollments.push(next);
  return next;
}

export function appendAuditEvent(auditEvents: AuditEventRecord[], event: AuditEventRecord) {
  auditEvents.unshift(event);
  auditEvents.splice(50);
}

export function appendBatchRecord(batches: RevealBatchRecord[], batch: RevealBatchRecord) {
  batches.unshift(batch);
}

export function appendRevealRecords(revealRecords: RevealRecord[], next: RevealRecord[]) {
  revealRecords.unshift(...next);
}
