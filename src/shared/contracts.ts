export const BUILD_NUMBER = 74;

export type UserRole = "operator" | "participant";
export type RevealBatchStatus =
  | "scheduled"
  | "running"
  | "completed"
  | "completed_with_errors"
  | "failed";

export interface UserRecord {
  id: string;
  walletAddress: string;
  displayName: string;
  role: UserRole;
  createdAt: string;
  lastAuthenticatedAt: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

export interface AuthChallengeRecord {
  id: string;
  walletAddress: string;
  nonce: string;
  domain: string;
  uri: string;
  chainId: string;
  issuedAt: string;
  expirationTime: string;
  createdAt: string;
  expiresAt: string;
}

export interface DropRecord {
  id: string;
  slug: string;
  name: string;
  summary: string;
  accent: string;
  collectionAddress?: string;
  revealCadenceMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export interface RevealWaveRecord {
  id: string;
  dropId: string;
  name: string;
  description: string;
  startsAt: string;
  createdAt: string;
}

export interface ParticipantEnrollmentRecord {
  id: string;
  dropId: string;
  walletAddress: string;
  lastSyncedAt: string;
  assetSnapshots: GalleryAsset[];
}

export interface RevealRecord {
  id: string;
  batchId: string;
  dropId: string;
  waveId: string;
  walletAddress: string;
  assetAddress: string;
  revealedAt: string;
}

export interface RevealBatchRecord {
  id: string;
  dropId: string;
  waveId: string;
  status: RevealBatchStatus;
  scheduledFor: string;
  startedAt?: string;
  completedAt?: string;
  attemptCount: number;
  dryRunParticipants: number;
  dryRunAssets: number;
  processedAssets: number;
  failedAssets: number;
  notes: string;
  createdAt: string;
}

export interface AuditEventRecord {
  id: string;
  kind:
    | "auth"
    | "drop_created"
    | "wave_created"
    | "participant_sync"
    | "batch_dry_run"
    | "batch_scheduled"
    | "batch_started"
    | "batch_completed"
    | "batch_failed"
    | "batch_retried";
  actorWalletAddress?: string;
  dropId?: string;
  waveId?: string;
  batchId?: string;
  headline: string;
  detail: string;
  createdAt: string;
}

export interface AppState {
  version: 74;
  users: UserRecord[];
  sessions: SessionRecord[];
  authChallenges: AuthChallengeRecord[];
  drops: DropRecord[];
  waves: RevealWaveRecord[];
  participantEnrollments: ParticipantEnrollmentRecord[];
  revealRecords: RevealRecord[];
  batches: RevealBatchRecord[];
  auditEvents: AuditEventRecord[];
}

export interface UserSummary {
  id: string;
  walletAddress: string;
  displayName: string;
  role: UserRole;
}

export interface GalleryAsset {
  assetAddress: string;
  collectionAddress?: string;
  imageUrl?: string;
  name: string;
  owner: string;
  pluginSummary: string[];
}

export interface ParticipantGalleryResponse {
  drop: DropRecord;
  lastSyncedAt?: string;
  participantCount: number;
  revealed: GalleryAsset[];
  unrevealed: GalleryAsset[];
}

export interface DropSummary extends DropRecord {
  participantCount: number;
  revealedCount: number;
  unrevealedCount: number;
  upcomingWave?: RevealWaveRecord;
}

export interface RevealBatchView extends RevealBatchRecord {
  countdownSeconds: number;
  dropName: string;
  waveName: string;
}

export interface OperatorOverview {
  demoOperatorMode: boolean;
  drops: DropSummary[];
  waves: RevealWaveRecord[];
  recentBatches: RevealBatchView[];
  auditEvents: AuditEventRecord[];
}

export interface BootstrapResponse {
  buildNumber: 74;
  session: {
    user: UserSummary | null;
  };
  operatorOverview: OperatorOverview | null;
  drops: DropSummary[];
}

export interface SolanaAuthNonceRequest {
  walletAddress: string;
}

export interface SolanaAuthNonceResponse {
  walletAddress: string;
  domain: string;
  uri: string;
  version: "1";
  chainId: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
  statement: string;
}

export interface SolanaAuthVerifyRequest {
  walletAddress: string;
  signedMessageBase64: string;
  signatureBase64: string;
}

export interface CreateDropRequest {
  name: string;
  summary: string;
  accent: string;
  collectionAddress?: string;
  revealCadenceMinutes: number;
}

export interface CreateWaveRequest {
  dropId: string;
  name: string;
  description: string;
  startsAt: string;
}

export interface DryRunBatchRequest {
  dropId: string;
  waveId: string;
  notes: string;
}

export interface DryRunBatchResponse {
  dropId: string;
  waveId: string;
  participantCount: number;
  unrevealedAssets: number;
  scheduledFor: string;
}

export interface ScheduleBatchRequest extends DryRunBatchRequest {}
