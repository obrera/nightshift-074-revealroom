import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";

import {
  BUILD_NUMBER,
  type AuditEventRecord,
  type BootstrapResponse,
  type CreateDropRequest,
  type CreateWaveRequest,
  type DropSummary,
  type DryRunBatchRequest,
  type DryRunBatchResponse,
  type GalleryAsset,
  type OperatorOverview,
  type ParticipantGalleryResponse,
  type RevealBatchRecord,
  type RevealBatchView,
  type ScheduleBatchRequest,
  type SolanaAuthNonceRequest,
  type SolanaAuthNonceResponse,
  type SolanaAuthVerifyRequest,
  type UserRecord,
  type UserSummary
} from "../shared/contracts.js";
import {
  appendAuditEvent,
  appendBatchRecord,
  appendRevealRecords,
  FileDatabase,
  upsertParticipantEnrollment,
  upsertUserRecord
} from "./db.js";
import { fetchWalletAssets, verifyWalletSignature } from "./solana.js";

const app = new Hono();
const rootDir = process.cwd();
const publicDir = path.resolve(rootDir, "dist", "public");
const dataPath =
  process.env.REVEALROOM_DATA_PATH ?? path.resolve(rootDir, "data", "revealroom-db.json");
const cookieName = "revealroom_session";
const port = Number(process.env.PORT ?? "3001");
const statement = "Sign in to RevealRoom with your Solana wallet.";
const challengeMaxAgeMs = 1000 * 60 * 15;
const sessionMaxAgeMs = 1000 * 60 * 60 * 24 * 14;
const rpcUrl = process.env.REVEALROOM_RPC_URL ?? "https://api.devnet.solana.com";
const publicBaseUrl = process.env.REVEALROOM_PUBLIC_BASE_URL ?? `http://localhost:${port}`;
const operatorWallets = new Set(
  (process.env.REVEALROOM_OPERATOR_WALLETS ?? "")
    .split(",")
    .map((entry) => normalizeWalletAddress(entry))
    .filter(Boolean)
);
const demoOperatorMode = operatorWallets.size === 0;
const db = new FileDatabase(dataPath);

function nowUtc() {
  return new Date().toISOString();
}

function createId(prefix: string) {
  return `${prefix}_${randomUUID()}`;
}

function createNonce() {
  return randomBytes(12).toString("hex");
}

function normalizeWalletAddress(value: string) {
  return value.trim();
}

function jsonError(message: string, status = 400) {
  return new Response(JSON.stringify({ error: message }), {
    headers: { "content-type": "application/json" },
    status
  });
}

function parseCookies(cookieHeader: string | null) {
  const entries = (cookieHeader ?? "").split(";").map((part) => part.trim());
  const output: Record<string, string> = {};
  for (const entry of entries) {
    const separator = entry.indexOf("=");
    if (separator === -1) {
      continue;
    }
    output[entry.slice(0, separator)] = decodeURIComponent(entry.slice(separator + 1));
  }
  return output;
}

function createSessionCookie(value: string) {
  return `${cookieName}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(
    sessionMaxAgeMs / 1000
  )}`;
}

function clearSessionCookie() {
  return `${cookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function createAuditEvent(input: Omit<AuditEventRecord, "id" | "createdAt">): AuditEventRecord {
  return {
    id: createId("audit"),
    createdAt: nowUtc(),
    ...input
  };
}

function getSessionUser(cookieHeader: string | null) {
  const state = db.getState();
  const sessionId = parseCookies(cookieHeader)[cookieName];
  if (!sessionId) {
    return null;
  }
  const session = state.sessions.find(
    (entry) => entry.id === sessionId && new Date(entry.expiresAt).getTime() > Date.now()
  );
  if (!session) {
    return null;
  }
  return state.users.find((entry) => entry.id === session.userId) ?? null;
}

function toUserSummary(user: UserRecord): UserSummary {
  return {
    id: user.id,
    walletAddress: user.walletAddress,
    displayName: user.displayName,
    role: user.role
  };
}

function userIsOperator(user: UserRecord | null) {
  if (!user) {
    return false;
  }
  if (demoOperatorMode) {
    return true;
  }
  return operatorWallets.has(normalizeWalletAddress(user.walletAddress));
}

function buildDropSummary(state: ReturnType<typeof db.getState>, dropId: string): DropSummary {
  const drop = state.drops.find((entry) => entry.id === dropId)!;
  const enrollments = state.participantEnrollments.filter((entry) => entry.dropId === dropId);
  const revealedAssetAddresses = new Set(
    state.revealRecords.filter((entry) => entry.dropId === dropId).map((entry) => entry.assetAddress)
  );
  const unrevealedAssets = enrollments.flatMap((entry) =>
    entry.assetSnapshots.filter((asset) => !revealedAssetAddresses.has(asset.assetAddress))
  );
  const upcomingWave = state.waves
    .filter((entry) => entry.dropId === dropId)
    .sort((left, right) => left.startsAt.localeCompare(right.startsAt))
    .find((entry) => new Date(entry.startsAt).getTime() >= Date.now());

  return {
    ...drop,
    participantCount: enrollments.length,
    revealedCount: revealedAssetAddresses.size,
    unrevealedCount: unrevealedAssets.length,
    upcomingWave
  };
}

function buildBatchView(
  state: ReturnType<typeof db.getState>,
  batch: RevealBatchRecord
): RevealBatchView {
  const drop = state.drops.find((entry) => entry.id === batch.dropId);
  const wave = state.waves.find((entry) => entry.id === batch.waveId);
  return {
    ...batch,
    countdownSeconds:
      batch.status === "scheduled"
        ? Math.max(0, Math.ceil((new Date(batch.scheduledFor).getTime() - Date.now()) / 1000))
        : 0,
    dropName: drop?.name ?? "Unknown drop",
    waveName: wave?.name ?? "Unknown wave"
  };
}

function buildOperatorOverview(state: ReturnType<typeof db.getState>): OperatorOverview {
  return {
    demoOperatorMode,
    drops: state.drops.map((drop) => buildDropSummary(state, drop.id)),
    waves: [...state.waves].sort((left, right) => left.startsAt.localeCompare(right.startsAt)),
    recentBatches: state.batches.slice(0, 8).map((batch) => buildBatchView(state, batch)),
    auditEvents: state.auditEvents.slice(0, 12)
  };
}

async function syncParticipantGallery(dropId: string, walletAddress: string) {
  const state = db.getState();
  const drop = state.drops.find((entry) => entry.id === dropId);
  if (!drop) {
    throw new Error("Drop not found.");
  }

  const assets = await fetchWalletAssets({
    collectionAddress: drop.collectionAddress,
    rpcUrl,
    walletAddress
  });

  const updatedState = await db.update((draft) => {
    const enrollment = upsertParticipantEnrollment(draft.participantEnrollments, {
      id: createId("enrollment"),
      dropId,
      walletAddress,
      assetSnapshots: assets,
      lastSyncedAt: nowUtc()
    });
    appendAuditEvent(
      draft.auditEvents,
      createAuditEvent({
        kind: "participant_sync",
        actorWalletAddress: walletAddress,
        dropId,
        headline: `Synced ${assets.length} assets for ${drop.name}`,
        detail: `Participant gallery refresh stored ${assets.length} snapshots.`
      })
    );
    enrollment.lastSyncedAt = nowUtc();
  });

  return createParticipantGalleryResponse(updatedState, dropId, walletAddress);
}

function createParticipantGalleryResponse(
  state: ReturnType<typeof db.getState>,
  dropId: string,
  walletAddress: string
): ParticipantGalleryResponse {
  const drop = state.drops.find((entry) => entry.id === dropId)!;
  const enrollment = state.participantEnrollments.find(
    (entry) => entry.dropId === dropId && entry.walletAddress === walletAddress
  );
  const revealedSet = new Set(
    state.revealRecords.filter((entry) => entry.dropId === dropId).map((entry) => entry.assetAddress)
  );
  const snapshots = enrollment?.assetSnapshots ?? [];

  return {
    drop,
    lastSyncedAt: enrollment?.lastSyncedAt,
    participantCount: state.participantEnrollments.filter((entry) => entry.dropId === dropId).length,
    revealed: snapshots.filter((asset) => revealedSet.has(asset.assetAddress)),
    unrevealed: snapshots.filter((asset) => !revealedSet.has(asset.assetAddress))
  };
}

function buildChallenge(walletAddress: string): SolanaAuthNonceResponse {
  const issuedAt = nowUtc();
  const expirationTime = new Date(Date.now() + challengeMaxAgeMs).toISOString();
  const url = new URL(publicBaseUrl);
  return {
    walletAddress,
    domain: url.host,
    uri: publicBaseUrl,
    version: "1",
    chainId: "solana:devnet",
    nonce: createNonce(),
    issuedAt,
    expirationTime,
    statement
  };
}

function messageLooksLikeChallenge(message: string, challenge: SolanaAuthNonceResponse) {
  return (
    message.includes(challenge.walletAddress) &&
    message.includes(challenge.nonce) &&
    message.includes(challenge.domain) &&
    message.includes(challenge.uri)
  );
}

function buildDryRun(state: ReturnType<typeof db.getState>, input: DryRunBatchRequest): DryRunBatchResponse {
  const wave = state.waves.find((entry) => entry.id === input.waveId && entry.dropId === input.dropId);
  if (!wave) {
    throw new Error("Reveal wave not found for drop.");
  }
  const enrollments = state.participantEnrollments.filter((entry) => entry.dropId === input.dropId);
  const revealedSet = new Set(
    state.revealRecords.filter((entry) => entry.dropId === input.dropId).map((entry) => entry.assetAddress)
  );
  const unrevealedAssets = enrollments.flatMap((entry) =>
    entry.assetSnapshots.filter((asset) => !revealedSet.has(asset.assetAddress))
  );

  return {
    dropId: input.dropId,
    waveId: input.waveId,
    participantCount: enrollments.length,
    unrevealedAssets: unrevealedAssets.length,
    scheduledFor: wave.startsAt
  };
}

async function executeBatch(batchId: string) {
  const startingState = db.getState();
  const batch = startingState.batches.find((entry) => entry.id === batchId);
  if (!batch || batch.status !== "scheduled") {
    return;
  }

  await db.update((draft) => {
    const target = draft.batches.find((entry) => entry.id === batchId);
    if (!target) {
      return;
    }
    target.status = "running";
    target.startedAt = nowUtc();
    appendAuditEvent(
      draft.auditEvents,
      createAuditEvent({
        kind: "batch_started",
        batchId,
        dropId: target.dropId,
        waveId: target.waveId,
        headline: `Reveal sweep started for ${target.dropId}`,
        detail: `Batch ${batchId} is now running.`
      })
    );
  });

  try {
    const state = db.getState();
    const targetBatch = state.batches.find((entry) => entry.id === batchId);
    if (!targetBatch) {
      return;
    }
    const enrollments = state.participantEnrollments.filter((entry) => entry.dropId === targetBatch.dropId);
    const revealedSet = new Set(
      state.revealRecords.filter((entry) => entry.dropId === targetBatch.dropId).map((entry) => entry.assetAddress)
    );
    const toReveal = enrollments.flatMap((entry) =>
      entry.assetSnapshots
        .filter((asset) => !revealedSet.has(asset.assetAddress))
        .map((asset) => ({ asset, walletAddress: entry.walletAddress }))
    );

    if (toReveal.length === 0) {
      await db.update((draft) => {
        const target = draft.batches.find((entry) => entry.id === batchId);
        if (!target) {
          return;
        }
        target.status = "completed";
        target.completedAt = nowUtc();
        target.processedAssets = 0;
        target.failedAssets = 0;
        target.notes = `${target.notes}\nNo unrevealed assets remained at execution time.`.trim();
        appendAuditEvent(
          draft.auditEvents,
          createAuditEvent({
            kind: "batch_completed",
            batchId,
            dropId: target.dropId,
            waveId: target.waveId,
            headline: `Reveal sweep completed with no-op` ,
            detail: `All synced assets were already revealed before batch ${batchId} ran.`
          })
        );
      });
      return;
    }

    await db.update((draft) => {
      const target = draft.batches.find((entry) => entry.id === batchId);
      if (!target) {
        return;
      }
      appendRevealRecords(
        draft.revealRecords,
        toReveal.map(({ asset, walletAddress }) => ({
          id: createId("reveal"),
          batchId,
          dropId: target.dropId,
          waveId: target.waveId,
          walletAddress,
          assetAddress: asset.assetAddress,
          revealedAt: nowUtc()
        }))
      );
      target.status = "completed";
      target.completedAt = nowUtc();
      target.processedAssets = toReveal.length;
      target.failedAssets = 0;
      appendAuditEvent(
        draft.auditEvents,
        createAuditEvent({
          kind: "batch_completed",
          batchId,
          dropId: target.dropId,
          waveId: target.waveId,
          headline: `Reveal sweep completed for ${toReveal.length} assets`,
          detail: `Batch ${batchId} marked ${toReveal.length} participant assets as revealed.`
        })
      );
    });
  } catch (error) {
    await db.update((draft) => {
      const target = draft.batches.find((entry) => entry.id === batchId);
      if (!target) {
        return;
      }
      target.status = "failed";
      target.completedAt = nowUtc();
      target.failedAssets = target.dryRunAssets;
      target.notes = `${target.notes}\n${error instanceof Error ? error.message : "Unknown batch error."}`.trim();
      appendAuditEvent(
        draft.auditEvents,
        createAuditEvent({
          kind: "batch_failed",
          batchId,
          dropId: target.dropId,
          waveId: target.waveId,
          headline: `Reveal sweep failed`,
          detail: error instanceof Error ? error.message : "Unknown batch error."
        })
      );
    });
  }
}

async function runDueBatches() {
  const state = db.getState();
  const dueBatches = state.batches.filter(
    (entry) => entry.status === "scheduled" && new Date(entry.scheduledFor).getTime() <= Date.now()
  );
  for (const batch of dueBatches) {
    await executeBatch(batch.id);
  }
}

app.get("/api/bootstrap", async (c) => {
  const user = getSessionUser(c.req.header("cookie") ?? null);
  const state = db.getState();
  const response: BootstrapResponse = {
    buildNumber: BUILD_NUMBER,
    session: { user: user ? toUserSummary(user) : null },
    operatorOverview: user && userIsOperator(user) ? buildOperatorOverview(state) : null,
    drops: state.drops.map((drop) => buildDropSummary(state, drop.id))
  };
  return c.json(response);
});

app.post("/api/auth/nonce", async (c) => {
  const body = (await c.req.json()) as SolanaAuthNonceRequest;
  const walletAddress = normalizeWalletAddress(body.walletAddress);
  if (!walletAddress) {
    return jsonError("Wallet address is required.");
  }
  const challenge = buildChallenge(walletAddress);
  await db.update((draft) => {
    draft.authChallenges = draft.authChallenges.filter(
      (entry) => entry.walletAddress !== walletAddress || new Date(entry.expiresAt).getTime() > Date.now()
    );
    draft.authChallenges.push({
      id: createId("challenge"),
      walletAddress,
      nonce: challenge.nonce,
      domain: challenge.domain,
      uri: challenge.uri,
      chainId: challenge.chainId,
      issuedAt: challenge.issuedAt,
      expirationTime: challenge.expirationTime,
      createdAt: nowUtc(),
      expiresAt: challenge.expirationTime
    });
  });
  return c.json(challenge);
});

app.post("/api/auth/verify", async (c) => {
  const body = (await c.req.json()) as SolanaAuthVerifyRequest;
  const walletAddress = normalizeWalletAddress(body.walletAddress);
  const state = db.getState();
  const challengeRecord = state.authChallenges.find(
    (entry) => entry.walletAddress === walletAddress && new Date(entry.expiresAt).getTime() > Date.now()
  );
  if (!challengeRecord) {
    return jsonError("Auth challenge not found or expired.", 401);
  }
  const challenge: SolanaAuthNonceResponse = {
    walletAddress,
    domain: challengeRecord.domain,
    uri: challengeRecord.uri,
    version: "1",
    chainId: challengeRecord.chainId,
    nonce: challengeRecord.nonce,
    issuedAt: challengeRecord.issuedAt,
    expirationTime: challengeRecord.expirationTime,
    statement
  };

  const messageBytes = Buffer.from(body.signedMessageBase64, "base64");
  const signatureValue = Buffer.from(body.signatureBase64, "base64");
  const messageText = messageBytes.toString("utf8");
  if (!messageLooksLikeChallenge(messageText, challenge)) {
    return jsonError("Signed message does not match the issued challenge.", 401);
  }
  const valid = await verifyWalletSignature({
    walletAddress,
    messageBytes,
    signatureValue
  });
  if (!valid) {
    return jsonError("Wallet signature verification failed.", 401);
  }

  let signedInUser: UserRecord | null = null;
  let sessionId = "";
  await db.update((draft) => {
    const currentTime = nowUtc();
    const role = demoOperatorMode || operatorWallets.has(walletAddress) ? "operator" : "participant";
    const nextUser = upsertUserRecord(draft.users, {
      id: createId("user"),
      walletAddress,
      displayName: `${walletAddress.slice(0, 4)}...${walletAddress.slice(-4)}`,
      role,
      createdAt: currentTime,
      lastAuthenticatedAt: currentTime
    });
    draft.authChallenges = draft.authChallenges.filter((entry) => entry.id !== challengeRecord.id);
    draft.sessions = draft.sessions.filter((entry) => entry.userId !== nextUser.id);
    sessionId = createId("session");
    draft.sessions.push({
      id: sessionId,
      userId: nextUser.id,
      createdAt: currentTime,
      expiresAt: new Date(Date.now() + sessionMaxAgeMs).toISOString()
    });
    signedInUser = nextUser;
    appendAuditEvent(
      draft.auditEvents,
      createAuditEvent({
        kind: "auth",
        actorWalletAddress: walletAddress,
        headline: `Wallet authenticated for RevealRoom`,
        detail: `Session issued for ${walletAddress}.`
      })
    );
  });

  c.header("set-cookie", createSessionCookie(sessionId));
  return c.json({ user: toUserSummary(signedInUser!) });
});

app.post("/api/auth/logout", async (c) => {
  const cookies = parseCookies(c.req.header("cookie") ?? null);
  const sessionId = cookies[cookieName];
  if (sessionId) {
    await db.update((draft) => {
      draft.sessions = draft.sessions.filter((entry) => entry.id !== sessionId);
    });
  }
  c.header("set-cookie", clearSessionCookie());
  return c.json({ ok: true });
});

app.get("/api/drops/:dropId/gallery", async (c) => {
  const user = getSessionUser(c.req.header("cookie") ?? null);
  if (!user) {
    return jsonError("Sign in required.", 401);
  }
  try {
    const gallery = await syncParticipantGallery(c.req.param("dropId"), user.walletAddress);
    return c.json(gallery);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Failed to load gallery.", 500);
  }
});

app.post("/api/operator/drops", async (c) => {
  const user = getSessionUser(c.req.header("cookie") ?? null);
  if (!userIsOperator(user)) {
    return jsonError("Operator access required.", 403);
  }
  const body = (await c.req.json()) as CreateDropRequest;
  if (!body.name || !body.summary) {
    return jsonError("Drop name and summary are required.");
  }
  const dropId = createId("drop");
  await db.update((draft) => {
    draft.drops.unshift({
      id: dropId,
      slug: body.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      name: body.name,
      summary: body.summary,
      accent: body.accent || "#f97316",
      collectionAddress: body.collectionAddress || undefined,
      revealCadenceMinutes: Math.max(5, Number(body.revealCadenceMinutes) || 30),
      createdAt: nowUtc(),
      updatedAt: nowUtc()
    });
    appendAuditEvent(
      draft.auditEvents,
      createAuditEvent({
        kind: "drop_created",
        actorWalletAddress: user!.walletAddress,
        dropId,
        headline: `Created drop ${body.name}`,
        detail: body.summary
      })
    );
  });
  return c.json({ ok: true });
});

app.post("/api/operator/waves", async (c) => {
  const user = getSessionUser(c.req.header("cookie") ?? null);
  if (!userIsOperator(user)) {
    return jsonError("Operator access required.", 403);
  }
  const body = (await c.req.json()) as CreateWaveRequest;
  if (!body.dropId || !body.name || !body.startsAt) {
    return jsonError("Drop, wave name, and start time are required.");
  }
  await db.update((draft) => {
    draft.waves.unshift({
      id: createId("wave"),
      dropId: body.dropId,
      name: body.name,
      description: body.description,
      startsAt: body.startsAt,
      createdAt: nowUtc()
    });
    appendAuditEvent(
      draft.auditEvents,
      createAuditEvent({
        kind: "wave_created",
        actorWalletAddress: user!.walletAddress,
        dropId: body.dropId,
        headline: `Created reveal wave ${body.name}`,
        detail: `${body.description} Starts at ${body.startsAt}.`
      })
    );
  });
  return c.json({ ok: true });
});

app.post("/api/operator/batches/dry-run", async (c) => {
  const user = getSessionUser(c.req.header("cookie") ?? null);
  if (!userIsOperator(user)) {
    return jsonError("Operator access required.", 403);
  }
  const body = (await c.req.json()) as DryRunBatchRequest;
  try {
    const preview = buildDryRun(db.getState(), body);
    await db.update((draft) => {
      appendAuditEvent(
        draft.auditEvents,
        createAuditEvent({
          kind: "batch_dry_run",
          actorWalletAddress: user!.walletAddress,
          dropId: body.dropId,
          waveId: body.waveId,
          headline: `Dry run previewed ${preview.unrevealedAssets} assets`,
          detail: `${preview.participantCount} participants would be affected.`
        })
      );
    });
    return c.json(preview);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Dry run failed.", 400);
  }
});

app.post("/api/operator/batches", async (c) => {
  const user = getSessionUser(c.req.header("cookie") ?? null);
  if (!userIsOperator(user)) {
    return jsonError("Operator access required.", 403);
  }
  const body = (await c.req.json()) as ScheduleBatchRequest;
  try {
    const preview = buildDryRun(db.getState(), body);
    const batchId = createId("batch");
    await db.update((draft) => {
      appendBatchRecord(draft.batches, {
        id: batchId,
        dropId: body.dropId,
        waveId: body.waveId,
        status: "scheduled",
        scheduledFor: preview.scheduledFor,
        attemptCount: 1,
        dryRunParticipants: preview.participantCount,
        dryRunAssets: preview.unrevealedAssets,
        processedAssets: 0,
        failedAssets: 0,
        notes: body.notes,
        createdAt: nowUtc()
      });
      appendAuditEvent(
        draft.auditEvents,
        createAuditEvent({
          kind: "batch_scheduled",
          actorWalletAddress: user!.walletAddress,
          dropId: body.dropId,
          waveId: body.waveId,
          batchId,
          headline: `Scheduled reveal sweep for ${preview.unrevealedAssets} assets`,
          detail: `${preview.participantCount} participants, starts ${preview.scheduledFor}.`
        })
      );
    });
    return c.json({ ok: true, batchId, preview });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Failed to schedule batch.", 400);
  }
});

app.post("/api/operator/batches/:batchId/retry", async (c) => {
  const user = getSessionUser(c.req.header("cookie") ?? null);
  if (!userIsOperator(user)) {
    return jsonError("Operator access required.", 403);
  }
  const batchId = c.req.param("batchId");
  const state = db.getState();
  const existing = state.batches.find((entry) => entry.id === batchId);
  if (!existing) {
    return jsonError("Batch not found.", 404);
  }
  const retryId = createId("batch");
  await db.update((draft) => {
    appendBatchRecord(draft.batches, {
      ...existing,
      id: retryId,
      status: "scheduled",
      scheduledFor: nowUtc(),
      startedAt: undefined,
      completedAt: undefined,
      processedAssets: 0,
      failedAssets: 0,
      attemptCount: existing.attemptCount + 1,
      createdAt: nowUtc(),
      notes: `${existing.notes}\nRetry requested by operator.`.trim()
    });
    appendAuditEvent(
      draft.auditEvents,
      createAuditEvent({
        kind: "batch_retried",
        actorWalletAddress: user!.walletAddress,
        batchId: retryId,
        dropId: existing.dropId,
        waveId: existing.waveId,
        headline: `Retry scheduled for batch ${batchId}`,
        detail: `New retry batch ${retryId} is queued immediately.`
      })
    );
  });
  return c.json({ ok: true, retryId });
});

app.use("/assets/*", serveStatic({ root: "./dist/public" }));
app.use("/favicon.ico", serveStatic({ path: "./public/favicon.ico" }));
app.get("*", async (c) => {
  const indexPath = path.join(publicDir, "index.html");
  if (!existsSync(indexPath)) {
    return c.text("RevealRoom client build not found. Run npm run build.", 503);
  }
  return c.html(await readFile(indexPath, "utf8"));
});

await db.init();
setInterval(() => {
  void runDueBatches();
}, 10_000).unref();

serve({
  fetch: app.fetch,
  port
});

console.log(`RevealRoom server listening on ${port}`);
