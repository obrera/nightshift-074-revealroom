import {
  WalletUiIcon,
  type UiWallet,
  useWalletUi,
  useWalletUiAuth,
  useWalletUiWallet
} from "@wallet-ui/react";
import { useEffect, useMemo, useState } from "react";

import type {
  BootstrapResponse,
  CreateDropRequest,
  CreateWaveRequest,
  DropSummary,
  DryRunBatchResponse,
  ParticipantGalleryResponse,
  ScheduleBatchRequest,
  SolanaAuthNonceResponse
} from "../shared/contracts";

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: "include",
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {})
    },
    ...init
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error ?? "Request failed.");
  }
  return data;
}

function bytesToBase64(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes));
}

function toSignInInput(challenge: SolanaAuthNonceResponse) {
  return {
    address: challenge.walletAddress,
    chainId: challenge.chainId,
    domain: challenge.domain,
    expirationTime: challenge.expirationTime,
    issuedAt: challenge.issuedAt,
    nonce: challenge.nonce,
    statement: challenge.statement,
    uri: challenge.uri,
    version: challenge.version
  };
}

function formatDateTime(value?: string) {
  if (!value) {
    return "—";
  }
  return new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

function shortAddress(value?: string) {
  if (!value) {
    return "—";
  }
  return value.length <= 12 ? value : `${value.slice(0, 4)}...${value.slice(-4)}`;
}

export function App() {
  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [selectedDropId, setSelectedDropId] = useState<string | null>(null);
  const [gallery, setGallery] = useState<ParticipantGalleryResponse | null>(null);
  const [preview, setPreview] = useState<DryRunBatchResponse | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dropForm, setDropForm] = useState<CreateDropRequest>({
    accent: "#f97316",
    collectionAddress: "",
    name: "",
    revealCadenceMinutes: 30,
    summary: ""
  });
  const [waveForm, setWaveForm] = useState<CreateWaveRequest>({
    description: "",
    dropId: "",
    name: "",
    startsAt: new Date(Date.now() + 1000 * 60 * 30).toISOString().slice(0, 16)
  });
  const [batchForm, setBatchForm] = useState<ScheduleBatchRequest>({
    dropId: "",
    notes: "Operator-triggered reveal sweep.",
    waveId: ""
  });

  const { account, connected, disconnect, wallet, wallets } = useWalletUi();
  const auth = useWalletUiAuth({ wallet: wallet! });
  const drops = bootstrap?.drops ?? [];
  const operatorOverview = bootstrap?.operatorOverview ?? null;
  const selectedDrop = useMemo(
    () => drops.find((entry) => entry.id === selectedDropId) ?? drops[0] ?? null,
    [drops, selectedDropId]
  );

  async function refresh() {
    const data = await api<BootstrapResponse>("/api/bootstrap");
    setBootstrap(data);
    setSelectedDropId((current) => current ?? data.drops[0]?.id ?? null);
    setWaveForm((current) => ({ ...current, dropId: current.dropId || data.drops[0]?.id || "" }));
    setBatchForm((current) => ({ ...current, dropId: current.dropId || data.drops[0]?.id || "" }));
  }

  async function refreshGallery(dropId: string) {
    const data = await api<ParticipantGalleryResponse>(`/api/drops/${dropId}/gallery`);
    setGallery(data);
  }

  useEffect(() => {
    void refresh().catch((caught: unknown) => {
      setError(caught instanceof Error ? caught.message : "Failed to load RevealRoom.");
    });
  }, []);

  useEffect(() => {
    if (!selectedDropId || !bootstrap?.session.user) {
      setGallery(null);
      return;
    }
    void refreshGallery(selectedDropId).catch((caught: unknown) => {
      setError(caught instanceof Error ? caught.message : "Failed to load participant gallery.");
    });
  }, [bootstrap?.session.user, selectedDropId]);

  useEffect(() => {
    if (!selectedDropId) {
      return;
    }
    setWaveForm((current) => ({ ...current, dropId: selectedDropId }));
    setBatchForm((current) => ({ ...current, dropId: selectedDropId }));
  }, [selectedDropId]);

  const user = bootstrap?.session.user ?? null;
  const wavesForSelectedDrop = operatorOverview?.waves.filter((entry) => entry.dropId === selectedDropId) ?? [];

  return (
    <main className="app-shell">
      <section className="hero-panel panel">
        <div>
          <div className="eyebrow">build 074 · reveal studio</div>
          <h1>RevealRoom</h1>
          <p className="hero-copy">
            Wallet-first reveal operations for Solana drops. Track unrevealed inventory, stage reveal waves,
            and run async sweeps with audit trails instead of guesswork.
          </p>
        </div>
        <div className="hero-meta">
          <StatusChip label={connected ? "wallet connected" : "wallet disconnected"} tone={connected ? "good" : "neutral"} />
          <StatusChip label={user ? `session ${user.role}` : "signed out"} tone={user ? "accent" : "neutral"} />
        </div>
      </section>

      <section className="grid two-up">
        <div className="panel stack gap-lg">
          <div className="row between wrap gap-md">
            <div>
              <div className="section-label">wallet access</div>
              <h2>Connect and authenticate</h2>
            </div>
            {account ? (
              <button
                className="ghost-button"
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  setBusy("disconnect");
                  void Promise.resolve(disconnect())
                    .then(() => api<{ ok: true }>("/api/auth/logout", { method: "POST" }))
                    .then(() => refresh())
                    .then(() => setNotice("Disconnected wallet session."))
                    .finally(() => setBusy(null));
                }}
                type="button"
              >
                {busy === "disconnect" ? "Disconnecting…" : `Disconnect ${shortAddress(account.address)}`}
              </button>
            ) : null}
          </div>

          <div className="wallet-grid">
            {wallets.map((candidate) => (
              <WalletConnectCard key={candidate.name} busy={busy === "signin"} wallet={candidate} />
            ))}
          </div>

          {wallet && account ? (
            <div className="stack gap-md">
              <div className="card subtle">
                <div className="row between wrap gap-sm">
                  <div>
                    <strong>{wallet.name}</strong>
                    <div className="muted">Connected wallet {shortAddress(account.address)}</div>
                  </div>
                  <div className="row gap-sm wrap">
                    <StatusChip label={auth.nativeSignInAvailable ? "native sign-in" : "native sign-in unavailable"} tone={auth.nativeSignInAvailable ? "good" : "warn"} />
                    <StatusChip label={auth.messageSigningAvailable ? "signMessage fallback" : "message signing unavailable"} tone={auth.messageSigningAvailable ? "good" : "warn"} />
                  </div>
                </div>
              </div>
              <button
                className="primary-button"
                disabled={!auth.canSignIn || busy === "signin"}
                onClick={() => {
                  setBusy("signin");
                  setError(null);
                  setNotice(null);
                  void api<SolanaAuthNonceResponse>("/api/auth/nonce", {
                    body: JSON.stringify({ walletAddress: account.address }),
                    method: "POST"
                  })
                    .then((challenge) => auth.signIn({ input: toSignInInput(challenge) }))
                    .then((result) =>
                      api<{ user: { walletAddress: string } }>("/api/auth/verify", {
                        body: JSON.stringify({
                          signatureBase64: bytesToBase64(result.signature),
                          signedMessageBase64: bytesToBase64(result.signedMessage),
                          walletAddress: result.account.address
                        }),
                        method: "POST"
                      })
                    )
                    .then(() => refresh())
                    .then(() => setNotice("Wallet authenticated. RevealRoom session is live."))
                    .catch((caught: unknown) => {
                      setError(caught instanceof Error ? caught.message : "Wallet sign-in failed.");
                    })
                    .finally(() => setBusy(null));
                }}
                type="button"
              >
                {busy === "signin" ? "Authenticating…" : "Authenticate with SIWS"}
              </button>
              {auth.reason ? <div className="muted">Auth unavailable reason: {auth.reason}</div> : null}
            </div>
          ) : (
            <div className="muted">Connect a wallet to unlock the participant gallery and operator studio.</div>
          )}
        </div>

        <div className="panel stack gap-lg">
          <div>
            <div className="section-label">drop radar</div>
            <h2>Reveal queues by drop</h2>
          </div>
          <div className="drop-list">
            {drops.map((drop) => (
              <button
                key={drop.id}
                className={`drop-card ${selectedDropId === drop.id ? "active" : ""}`}
                onClick={() => setSelectedDropId(drop.id)}
                type="button"
              >
                <div className="row between gap-sm wrap">
                  <strong>{drop.name}</strong>
                  <span className="badge">{drop.participantCount} participants</span>
                </div>
                <div className="muted">{drop.summary}</div>
                <div className="row gap-sm wrap stats-row">
                  <span>Revealed {drop.revealedCount}</span>
                  <span>Unrevealed {drop.unrevealedCount}</span>
                  <span>Next {drop.upcomingWave ? formatDateTime(drop.upcomingWave.startsAt) : "No wave"}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="grid two-up">
        <div className="panel stack gap-lg">
          <div className="row between wrap gap-md">
            <div>
              <div className="section-label">participant view</div>
              <h2>{selectedDrop?.name ?? "Select a drop"}</h2>
              <div className="muted">{selectedDrop?.summary}</div>
            </div>
            {selectedDropId && user ? (
              <button
                className="ghost-button"
                onClick={() => {
                  setBusy("refresh-gallery");
                  setError(null);
                  void refreshGallery(selectedDropId)
                    .then(() => setNotice("Gallery synced from wallet holdings."))
                    .finally(() => setBusy(null));
                }}
                type="button"
              >
                {busy === "refresh-gallery" ? "Syncing…" : "Sync gallery"}
              </button>
            ) : null}
          </div>

          {user && gallery ? (
            <>
              <div className="row gap-sm wrap">
                <StatusChip label={`${gallery.participantCount} synced participants`} tone="accent" />
                <StatusChip label={`${gallery.unrevealed.length} unrevealed`} tone="warn" />
                <StatusChip label={`${gallery.revealed.length} revealed`} tone="good" />
                <StatusChip label={`last sync ${formatDateTime(gallery.lastSyncedAt)}`} tone="neutral" />
              </div>
              <div className="grid gallery-grid">
                <AssetColumn assets={gallery.unrevealed} emptyLabel="No unrevealed assets are waiting right now." title="Still hidden" tone="warn" />
                <AssetColumn assets={gallery.revealed} emptyLabel="Nothing has been revealed for this wallet yet." title="Already revealed" tone="good" />
              </div>
            </>
          ) : (
            <div className="empty-state">
              Sign in with a connected wallet to sync your assets and view revealed versus unrevealed inventory.
            </div>
          )}
        </div>

        <div className="panel stack gap-lg">
          <div>
            <div className="section-label">operator control room</div>
            <h2>Waves, dry runs, and async sweeps</h2>
          </div>
          {operatorOverview ? (
            <>
              {operatorOverview.demoOperatorMode ? (
                <div className="card subtle accent-border">
                  Demo operator mode is active because <code>REVEALROOM_OPERATOR_WALLETS</code> is not configured.
                </div>
              ) : null}

              <div className="grid form-grid">
                <form
                  className="card stack gap-md"
                  onSubmit={(event) => {
                    event.preventDefault();
                    setBusy("create-drop");
                    setError(null);
                    void api<{ ok: true }>("/api/operator/drops", {
                      body: JSON.stringify(dropForm),
                      method: "POST"
                    })
                      .then(() => refresh())
                      .then(() => setNotice(`Created drop ${dropForm.name}.`))
                      .finally(() => setBusy(null));
                  }}
                >
                  <strong>Create drop</strong>
                  <input placeholder="Drop name" value={dropForm.name} onChange={(event) => setDropForm((current) => ({ ...current, name: event.target.value }))} />
                  <textarea placeholder="Drop summary" value={dropForm.summary} onChange={(event) => setDropForm((current) => ({ ...current, summary: event.target.value }))} />
                  <input placeholder="Accent color" value={dropForm.accent} onChange={(event) => setDropForm((current) => ({ ...current, accent: event.target.value }))} />
                  <input placeholder="Collection address (optional)" value={dropForm.collectionAddress} onChange={(event) => setDropForm((current) => ({ ...current, collectionAddress: event.target.value }))} />
                  <input min={5} type="number" value={dropForm.revealCadenceMinutes} onChange={(event) => setDropForm((current) => ({ ...current, revealCadenceMinutes: Number(event.target.value) }))} />
                  <button className="primary-button" disabled={busy === "create-drop"} type="submit">{busy === "create-drop" ? "Creating…" : "Create drop"}</button>
                </form>

                <form
                  className="card stack gap-md"
                  onSubmit={(event) => {
                    event.preventDefault();
                    setBusy("create-wave");
                    setError(null);
                    void api<{ ok: true }>("/api/operator/waves", {
                      body: JSON.stringify({
                        ...waveForm,
                        startsAt: new Date(waveForm.startsAt).toISOString()
                      }),
                      method: "POST"
                    })
                      .then(() => refresh())
                      .then(() => setNotice(`Created wave ${waveForm.name}.`))
                      .finally(() => setBusy(null));
                  }}
                >
                  <strong>Create reveal wave</strong>
                  <select value={waveForm.dropId} onChange={(event) => setWaveForm((current) => ({ ...current, dropId: event.target.value }))}>
                    {drops.map((drop) => (
                      <option key={drop.id} value={drop.id}>{drop.name}</option>
                    ))}
                  </select>
                  <input placeholder="Wave name" value={waveForm.name} onChange={(event) => setWaveForm((current) => ({ ...current, name: event.target.value }))} />
                  <textarea placeholder="Wave description" value={waveForm.description} onChange={(event) => setWaveForm((current) => ({ ...current, description: event.target.value }))} />
                  <input type="datetime-local" value={waveForm.startsAt} onChange={(event) => setWaveForm((current) => ({ ...current, startsAt: event.target.value }))} />
                  <button className="primary-button" disabled={busy === "create-wave"} type="submit">{busy === "create-wave" ? "Creating…" : "Create wave"}</button>
                </form>
              </div>

              <div className="card stack gap-md">
                <strong>Dry run and schedule</strong>
                <div className="grid control-grid">
                  <select value={batchForm.dropId} onChange={(event) => setBatchForm((current) => ({ ...current, dropId: event.target.value, waveId: "" }))}>
                    {drops.map((drop) => (
                      <option key={drop.id} value={drop.id}>{drop.name}</option>
                    ))}
                  </select>
                  <select value={batchForm.waveId} onChange={(event) => setBatchForm((current) => ({ ...current, waveId: event.target.value }))}>
                    <option value="">Select wave</option>
                    {wavesForSelectedDrop.map((wave) => (
                      <option key={wave.id} value={wave.id}>{wave.name}</option>
                    ))}
                  </select>
                </div>
                <textarea value={batchForm.notes} onChange={(event) => setBatchForm((current) => ({ ...current, notes: event.target.value }))} />
                <div className="row gap-sm wrap">
                  <button
                    className="ghost-button"
                    disabled={!batchForm.dropId || !batchForm.waveId || busy === "dry-run"}
                    onClick={() => {
                      setBusy("dry-run");
                      setError(null);
                      void api<DryRunBatchResponse>("/api/operator/batches/dry-run", {
                        body: JSON.stringify(batchForm),
                        method: "POST"
                      })
                        .then((result) => {
                          setPreview(result);
                          setNotice("Dry run completed.");
                        })
                        .finally(() => setBusy(null));
                    }}
                    type="button"
                  >
                    {busy === "dry-run" ? "Previewing…" : "Dry run impact"}
                  </button>
                  <button
                    className="primary-button"
                    disabled={!batchForm.dropId || !batchForm.waveId || busy === "schedule"}
                    onClick={() => {
                      setBusy("schedule");
                      setError(null);
                      void api<{ ok: true; batchId: string }>("/api/operator/batches", {
                        body: JSON.stringify(batchForm),
                        method: "POST"
                      })
                        .then(() => refresh())
                        .then(() => setNotice("Reveal sweep scheduled."))
                        .finally(() => setBusy(null));
                    }}
                    type="button"
                  >
                    {busy === "schedule" ? "Scheduling…" : "Schedule reveal sweep"}
                  </button>
                </div>
                {preview ? (
                  <div className="preview-box">
                    <div>Participants touched: {preview.participantCount}</div>
                    <div>Unrevealed assets ready: {preview.unrevealedAssets}</div>
                    <div>Wave starts: {formatDateTime(preview.scheduledFor)}</div>
                  </div>
                ) : null}
              </div>

              <div className="card stack gap-md">
                <strong>Async batch board</strong>
                <div className="stack gap-sm">
                  {operatorOverview.recentBatches.length > 0 ? operatorOverview.recentBatches.map((batch) => (
                    <div className="batch-row" key={batch.id}>
                      <div>
                        <div className="row gap-sm wrap">
                          <strong>{batch.dropName}</strong>
                          <StatusChip label={batch.status} tone={batch.status === "completed" ? "good" : batch.status === "failed" ? "warn" : "accent"} />
                          <span className="muted">{batch.waveName}</span>
                        </div>
                        <div className="muted small">Scheduled {formatDateTime(batch.scheduledFor)} · processed {batch.processedAssets} / {batch.dryRunAssets}</div>
                      </div>
                      <div className="row gap-sm wrap">
                        {batch.status === "scheduled" ? <span className="badge">Countdown {batch.countdownSeconds}s</span> : null}
                        {batch.status === "failed" ? (
                          <button
                            className="ghost-button"
                            onClick={() => {
                              setBusy(batch.id);
                              void api<{ ok: true }>(`/api/operator/batches/${batch.id}/retry`, {
                                method: "POST"
                              })
                                .then(() => refresh())
                                .then(() => setNotice(`Retry queued for ${batch.id}.`))
                                .finally(() => setBusy(null));
                            }}
                            type="button"
                          >
                            {busy === batch.id ? "Retrying…" : "Retry"}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  )) : <div className="empty-state">No reveal batches scheduled yet.</div>}
                </div>
              </div>

              <div className="card stack gap-md">
                <strong>Audit history</strong>
                <div className="stack gap-sm">
                  {operatorOverview.auditEvents.map((event) => (
                    <div className="audit-row" key={event.id}>
                      <div className="row between wrap gap-sm">
                        <strong>{event.headline}</strong>
                        <span className="muted small">{formatDateTime(event.createdAt)}</span>
                      </div>
                      <div className="muted small">{event.detail}</div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="empty-state">
              Operator controls unlock after a wallet-authenticated session. In demo mode, any authenticated wallet can inspect the control room.
            </div>
          )}
        </div>
      </section>

      {notice ? <div className="toast success">{notice}</div> : null}
      {error ? <div className="toast error">{error}</div> : null}
    </main>
  );
}

function WalletConnectCard({ busy, wallet }: { busy: boolean; wallet: UiWallet }) {
  const { connect, isConnecting } = useWalletUiWallet({ wallet });
  return (
    <button className="wallet-card" disabled={busy || isConnecting} onClick={() => void connect()} type="button">
      <WalletUiIcon className="wallet-icon" wallet={wallet} />
      <div>
        <strong>{wallet.name}</strong>
        <div className="muted">{isConnecting ? "Connecting…" : "Wallet Standard connection"}</div>
      </div>
    </button>
  );
}

function StatusChip({ label, tone }: { label: string; tone: "accent" | "good" | "neutral" | "warn" }) {
  return <span className={`status-chip ${tone}`}>{label}</span>;
}

function AssetColumn({
  assets,
  emptyLabel,
  title,
  tone
}: {
  assets: ParticipantGalleryResponse["revealed"];
  emptyLabel: string;
  title: string;
  tone: "good" | "warn";
}) {
  return (
    <div className="card stack gap-md">
      <div className="row between gap-sm wrap">
        <strong>{title}</strong>
        <StatusChip label={`${assets.length} assets`} tone={tone} />
      </div>
      {assets.length > 0 ? (
        <div className="stack gap-sm">
          {assets.map((asset) => (
            <div className="asset-row" key={asset.assetAddress}>
              <div className="asset-thumb" style={asset.imageUrl ? { backgroundImage: `url(${asset.imageUrl})` } : undefined} />
              <div>
                <strong>{asset.name}</strong>
                <div className="muted small">{shortAddress(asset.assetAddress)}</div>
                <div className="muted small">Plugins: {asset.pluginSummary.length > 0 ? asset.pluginSummary.join(", ") : "None detected"}</div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty-state">{emptyLabel}</div>
      )}
    </div>
  );
}
