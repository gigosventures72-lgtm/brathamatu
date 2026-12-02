import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  PageLoader,
  Select,
} from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import { useCurrentUser } from "../../lib/auth/hooks";
import {
  useCreateDesktopRelease,
  useDesktopReleaseAction,
  useDesktopReleases,
  useRegisterDesktopArtifact,
  useReviewDesktopArtifactSignature,
  type DesktopArtifactInput,
  type DesktopRelease,
  type DesktopReleaseAction,
} from "../../lib/releases/hooks";

function errorText(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "The release request could not be completed.";
}

type DesktopReleaseChannel = "stable" | "beta" | "internal";

const initialRelease: {
  version: string;
  channel: DesktopReleaseChannel;
  release_notes: string;
  minimum_supported_version: string;
  mandatory: boolean;
  rollout_percent: number;
} = {
  version: "",
  channel: "stable" as const,
  release_notes: "",
  minimum_supported_version: "",
  mandatory: false,
  rollout_percent: 100,
};

const initialArtifact: DesktopArtifactInput = {
  platform: "windows",
  architecture: "x64",
  format: "exe",
  download_url: "",
  file_size_bytes: 0,
  sha256: "",
  signer: "",
  signature_fingerprint: "",
  signature_method: "authenticode",
  reason: "",
};

export function DesktopReleaseManagerPage() {
  const [releaseForm, setReleaseForm] = useState(initialRelease);
  const [artifactForm, setArtifactForm] = useState(initialArtifact);
  const [selectedReleaseId, setSelectedReleaseId] = useState("");
  const [reason, setReason] = useState("");
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const user = useCurrentUser();
  const releases = useDesktopReleases();
  const createRelease = useCreateDesktopRelease();
  const registerArtifact = useRegisterDesktopArtifact(selectedReleaseId);
  const reviewSignature = useReviewDesktopArtifactSignature();
  const releaseAction = useDesktopReleaseAction();
  const canManage = user.data?.permissions.includes("releases.manage") ?? false;
  const drafts = useMemo(
    () => releases.data?.releases.filter((release) => release.status === "draft") ?? [],
    [releases.data?.releases],
  );

  useEffect(() => {
    if (!selectedReleaseId && drafts.length > 0) setSelectedReleaseId(drafts[0].id);
  }, [drafts, selectedReleaseId]);

  if (user.isLoading || releases.isLoading) return <PageLoader label="Loading desktop releases…" />;

  function submitRelease(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    createRelease.mutate(
      {
        ...releaseForm,
        minimum_supported_version: releaseForm.minimum_supported_version || undefined,
        reason,
      },
      {
        onSuccess: ({ release }) => {
          setReleaseForm(initialRelease);
          setReason("");
          setSelectedReleaseId(release.id);
          setNotice(`Draft release ${release.version} created.`);
        },
        onError: (caught) => setError(errorText(caught)),
      },
    );
  }

  function submitArtifact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedReleaseId) {
      setError("Select a draft release before registering an artifact.");
      return;
    }
    setError("");
    setNotice("");
    registerArtifact.mutate(
      { ...artifactForm, reason },
      {
        onSuccess: ({ artifact }) => {
          setArtifactForm(initialArtifact);
          setReason("");
          setNotice(
            `${artifact.platform} ${artifact.architecture} artifact registered. Review its signature before publishing.`,
          );
        },
        onError: (caught) => setError(errorText(caught)),
      },
    );
  }

  function runReleaseAction(release: DesktopRelease, action: DesktopReleaseAction) {
    if (!reason.trim()) {
      setError("Enter an audit reason before changing a release state.");
      return;
    }
    setError("");
    setNotice("");
    releaseAction.mutate(
      { releaseId: release.id, action, reason },
      {
        onSuccess: () => {
          setReason("");
          const actionLabel = {
            publish: "published",
            pause: "paused",
            resume: "resumed",
            withdraw: "withdrawn",
          }[action];
          setNotice(`Release ${release.version} ${actionLabel}.`);
        },
        onError: (caught) => setError(errorText(caught)),
      },
    );
  }

  function submitSignatureReview(release: DesktopRelease, artifactId: string) {
    const verification_notes = reviewNotes[artifactId]?.trim() ?? "";
    if (verification_notes.length < 10 || !reason.trim()) {
      setError(
        "Provide signature review evidence and an audit reason before confirming the review.",
      );
      return;
    }
    setError("");
    setNotice("");
    reviewSignature.mutate(
      { releaseId: release.id, artifactId, verification_notes, reason },
      {
        onSuccess: () => {
          setReviewNotes((current) => ({ ...current, [artifactId]: "" }));
          setReason("");
          setNotice(
            "Signature review recorded. This is an auditable human attestation, not automatic certificate verification.",
          );
        },
        onError: (caught) => setError(errorText(caught)),
      },
    );
  }

  const collection = releases.data;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        eyebrow="Platform control plane"
        title="Desktop releases"
        description="Register release metadata, review signed artifacts, and control publication. Drafts remain private; only reviewed stable releases appear in the public download centre."
      />

      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}
      {releases.isError && <Alert kind="error">Desktop release records could not be loaded.</Alert>}
      {!canManage && (
        <Alert kind="info">You can review release records but cannot create or change them.</Alert>
      )}
      {!collection?.artifact_storage_configured && (
        <Alert kind="info">
          Artifact hosting is not configured. Set <code>BRATHAMATU_RELEASE_ALLOWED_HOSTS</code> on
          the server to an approved HTTPS download host before registering artifacts or publishing
          releases.
        </Alert>
      )}
      {collection?.artifact_storage_configured && (
        <Alert kind="info">
          Approved artifact hosts: {collection.allowed_hosts.join(", ")}. Verify each platform
          signature using its official tool before recording a signature review.
        </Alert>
      )}

      {canManage && (
        <Card
          title="Create a draft release"
          description="Use semantic versions such as 1.4.0 or 1.4.0-beta.1."
        >
          <form onSubmit={submitRelease} className="grid gap-4 md:grid-cols-2">
            <Field
              label="Version"
              name="release-version"
              value={releaseForm.version}
              onChange={(event) =>
                setReleaseForm((current) => ({ ...current, version: event.target.value }))
              }
              required
              placeholder="1.4.0"
            />
            <Select
              label="Channel"
              name="release-channel"
              value={releaseForm.channel}
              onChange={(event) =>
                setReleaseForm((current) => ({
                  ...current,
                  channel: event.target.value as DesktopReleaseChannel,
                }))
              }
            >
              <option value="stable">Stable</option>
              <option value="beta">Beta</option>
              <option value="internal">Internal</option>
            </Select>
            <Field
              label="Minimum supported version"
              name="minimum-supported-version"
              value={releaseForm.minimum_supported_version}
              onChange={(event) =>
                setReleaseForm((current) => ({
                  ...current,
                  minimum_supported_version: event.target.value,
                }))
              }
              placeholder="Optional"
            />
            <Field
              label="Rollout percentage"
              name="rollout-percent"
              type="number"
              min={1}
              max={100}
              value={releaseForm.rollout_percent}
              onChange={(event) =>
                setReleaseForm((current) => ({
                  ...current,
                  rollout_percent: Number(event.target.value),
                }))
              }
              required
            />
            <label className="flex items-center gap-2 text-sm text-ws-muted md:col-span-2">
              <input
                type="checkbox"
                checked={releaseForm.mandatory}
                onChange={(event) =>
                  setReleaseForm((current) => ({ ...current, mandatory: event.target.checked }))
                }
              />
              Mark as mandatory (requires 100% rollout)
            </label>
            <label className="space-y-1.5 text-[13px] font-medium text-ws-muted md:col-span-2">
              Release notes
              <textarea
                className="block min-h-28 w-full rounded-xl border border-ws-line-strong bg-ws-sunken px-3.5 py-2.5 text-sm text-ws-text"
                value={releaseForm.release_notes}
                onChange={(event) =>
                  setReleaseForm((current) => ({ ...current, release_notes: event.target.value }))
                }
                required
                maxLength={20000}
              />
            </label>
            <Field
              label="Audit reason"
              name="release-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              required
              minLength={3}
              maxLength={500}
            />
            <div className="flex items-end">
              <Button type="submit" loading={createRelease.isPending} disabled={!reason.trim()}>
                Create draft
              </Button>
            </div>
          </form>
        </Card>
      )}

      {canManage && collection?.artifact_storage_configured && drafts.length > 0 && (
        <Card
          title="Register a signed artifact"
          description="Copy the installer to the configured download host first, then register its stable HTTPS URL, size and SHA-256 checksum."
        >
          <form onSubmit={submitArtifact} className="grid gap-4 md:grid-cols-3">
            <Select
              label="Draft release"
              name="artifact-release"
              value={selectedReleaseId}
              onChange={(event) => setSelectedReleaseId(event.target.value)}
            >
              {drafts.map((release) => (
                <option key={release.id} value={release.id}>
                  {release.version} · {release.channel}
                </option>
              ))}
            </Select>
            <Select
              label="Platform"
              name="artifact-platform"
              value={artifactForm.platform}
              onChange={(event) =>
                setArtifactForm((current) => ({
                  ...current,
                  platform: event.target.value as DesktopArtifactInput["platform"],
                  format:
                    event.target.value === "windows"
                      ? "exe"
                      : event.target.value === "macos"
                        ? "dmg"
                        : "appimage",
                  signature_method:
                    event.target.value === "windows"
                      ? "authenticode"
                      : event.target.value === "macos"
                        ? "codesign"
                        : "gpg",
                }))
              }
            >
              <option value="windows">Windows</option>
              <option value="macos">macOS</option>
              <option value="linux">Linux</option>
            </Select>
            <Select
              label="Architecture"
              name="artifact-architecture"
              value={artifactForm.architecture}
              onChange={(event) =>
                setArtifactForm((current) => ({
                  ...current,
                  architecture: event.target.value as DesktopArtifactInput["architecture"],
                }))
              }
            >
              <option value="x64">x64</option>
              <option value="arm64">ARM64</option>
              <option value="universal">Universal</option>
            </Select>
            <Select
              label="Installer format"
              name="artifact-format"
              value={artifactForm.format}
              onChange={(event) =>
                setArtifactForm((current) => ({ ...current, format: event.target.value }))
              }
            >
              {artifactForm.platform === "windows" && (
                <>
                  <option value="exe">EXE</option>
                  <option value="msi">MSI</option>
                </>
              )}
              {artifactForm.platform === "macos" && (
                <>
                  <option value="dmg">DMG</option>
                  <option value="pkg">PKG</option>
                  <option value="zip">ZIP</option>
                </>
              )}
              {artifactForm.platform === "linux" && (
                <>
                  <option value="appimage">AppImage</option>
                  <option value="deb">DEB</option>
                  <option value="rpm">RPM</option>
                </>
              )}
            </Select>
            <Field
              label="Download URL"
              name="artifact-url"
              type="url"
              value={artifactForm.download_url}
              onChange={(event) =>
                setArtifactForm((current) => ({ ...current, download_url: event.target.value }))
              }
              required
            />
            <Field
              label="File size (bytes)"
              name="artifact-size"
              type="number"
              min={1}
              value={artifactForm.file_size_bytes || ""}
              onChange={(event) =>
                setArtifactForm((current) => ({
                  ...current,
                  file_size_bytes: Number(event.target.value),
                }))
              }
              required
            />
            <Field
              label="SHA-256 checksum"
              name="artifact-sha256"
              value={artifactForm.sha256}
              onChange={(event) =>
                setArtifactForm((current) => ({ ...current, sha256: event.target.value }))
              }
              required
              minLength={64}
              maxLength={64}
            />
            <Field
              label="Signing identity"
              name="artifact-signer"
              value={artifactForm.signer}
              onChange={(event) =>
                setArtifactForm((current) => ({ ...current, signer: event.target.value }))
              }
              required
            />
            <Field
              label="Certificate fingerprint"
              name="artifact-fingerprint"
              value={artifactForm.signature_fingerprint}
              onChange={(event) =>
                setArtifactForm((current) => ({
                  ...current,
                  signature_fingerprint: event.target.value,
                }))
              }
            />
            <Select
              label="Signature format"
              name="signature-method"
              value={artifactForm.signature_method}
              onChange={(event) =>
                setArtifactForm((current) => ({
                  ...current,
                  signature_method: event.target.value as DesktopArtifactInput["signature_method"],
                }))
              }
            >
              <option value="authenticode">Authenticode</option>
              <option value="codesign">Apple code signature</option>
              <option value="gpg">GPG</option>
              <option value="manual">Manual review</option>
            </Select>
            <Field
              label="Audit reason"
              name="artifact-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              required
              minLength={3}
              maxLength={500}
            />
            <div className="flex items-end">
              <Button
                type="submit"
                loading={registerArtifact.isPending}
                disabled={!selectedReleaseId || !reason.trim()}
              >
                Register artifact
              </Button>
            </div>
          </form>
        </Card>
      )}

      {canManage && drafts.length === 0 && collection?.artifact_storage_configured && (
        <Alert kind="info">Create a draft release before adding its platform artifacts.</Alert>
      )}

      <section className="space-y-4" aria-label="Release records">
        <h2 className="text-lg font-semibold text-ws-text">Release history</h2>
        {collection?.releases.length === 0 && (
          <EmptyState
            title="No desktop releases registered"
            description="Create a draft release to begin the review workflow."
          />
        )}
        {collection?.releases.map((release) => (
          <ReleaseCard
            key={release.id}
            release={release}
            canManage={canManage}
            reason={reason}
            onReasonChange={setReason}
            reviewNotes={reviewNotes}
            onReviewNotesChange={(artifactId, value) =>
              setReviewNotes((current) => ({ ...current, [artifactId]: value }))
            }
            onAction={(action) => runReleaseAction(release, action)}
            onReview={(artifactId) => submitSignatureReview(release, artifactId)}
            busy={releaseAction.isPending || reviewSignature.isPending}
          />
        ))}
      </section>
    </div>
  );
}

function ReleaseCard({
  release,
  canManage,
  reason,
  onReasonChange,
  reviewNotes,
  onReviewNotesChange,
  onAction,
  onReview,
  busy,
}: {
  release: DesktopRelease;
  canManage: boolean;
  reason: string;
  onReasonChange: (value: string) => void;
  reviewNotes: Record<string, string>;
  onReviewNotesChange: (artifactId: string, value: string) => void;
  onAction: (action: DesktopReleaseAction) => void;
  onReview: (artifactId: string) => void;
  busy: boolean;
}) {
  const tone =
    release.status === "published"
      ? "green"
      : release.status === "withdrawn"
        ? "red"
        : release.status === "paused"
          ? "amber"
          : "gray";
  const canPublish =
    release.status === "draft" &&
    release.artifacts.length > 0 &&
    release.artifacts.every((artifact) => artifact.signature_reviewed_at !== null);

  return (
    <Card
      title={`Version ${release.version}`}
      description={`${release.channel} · ${release.rollout_percent}% rollout${release.mandatory ? " · mandatory" : ""}`}
      actions={<Badge tone={tone}>{release.status}</Badge>}
    >
      <div className="space-y-4">
        {release.release_notes && (
          <p className="whitespace-pre-wrap text-sm text-ws-muted">{release.release_notes}</p>
        )}
        <p className="text-xs text-ws-faint">
          Minimum supported version: {release.minimum_supported_version ?? "Not set"}
          {release.released_at
            ? ` · Released ${new Date(release.released_at).toLocaleString()}`
            : ""}
        </p>
        {release.artifacts.length === 0 ? (
          <EmptyState title="No artifacts registered" />
        ) : (
          <div className="space-y-3">
            {release.artifacts.map((artifact) => (
              <div
                key={artifact.id}
                className="rounded-xl border border-ws-line bg-ws-sunken/50 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium text-ws-text">
                    {artifact.platform} · {artifact.architecture} · {artifact.format}
                  </p>
                  <Badge tone={artifact.signature_reviewed_at ? "green" : "amber"}>
                    {artifact.signature_reviewed_at
                      ? "Signature review recorded"
                      : "Signature review required"}
                  </Badge>
                </div>
                <p className="mt-2 break-all text-xs text-ws-muted">{artifact.download_url}</p>
                <p className="mt-1 break-all font-mono text-xs text-ws-faint">
                  SHA-256: {artifact.sha256}
                </p>
                <p className="mt-1 text-xs text-ws-faint">
                  Signed by {artifact.signer} · {artifact.signature_method}
                  {artifact.signature_fingerprint ? ` · ${artifact.signature_fingerprint}` : ""}
                </p>
                {canManage && release.status === "draft" && !artifact.signature_reviewed_at && (
                  <div className="mt-3 flex flex-wrap items-end gap-3">
                    <Field
                      label="Signature review evidence"
                      id={`signature-review-${artifact.id}`}
                      value={reviewNotes[artifact.id] ?? ""}
                      onChange={(event) => onReviewNotesChange(artifact.id, event.target.value)}
                      minLength={10}
                      maxLength={2000}
                      placeholder="Record how the signature was checked"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={
                        busy ||
                        (reviewNotes[artifact.id] ?? "").trim().length < 10 ||
                        !reason.trim()
                      }
                      onClick={() => onReview(artifact.id)}
                    >
                      Record review
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {canManage && release.status !== "withdrawn" && (
          <div className="flex flex-wrap items-end gap-3 border-t border-ws-line pt-4">
            <Field
              label="Audit reason"
              name={`release-action-reason-${release.id}`}
              value={reason}
              onChange={(event) => onReasonChange(event.target.value)}
              minLength={3}
              maxLength={500}
              placeholder="Required for state changes"
            />
            {release.status === "draft" && (
              <Button
                type="button"
                disabled={busy || !canPublish || !reason.trim()}
                onClick={() => onAction("publish")}
              >
                Publish release
              </Button>
            )}
            {release.status === "published" && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy || !reason.trim()}
                  onClick={() => onAction("pause")}
                >
                  Pause rollout
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  disabled={busy || !reason.trim()}
                  onClick={() => onAction("withdraw")}
                >
                  Withdraw
                </Button>
              </>
            )}
            {release.status === "paused" && (
              <>
                <Button
                  type="button"
                  disabled={busy || !reason.trim()}
                  onClick={() => onAction("resume")}
                >
                  Resume rollout
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  disabled={busy || !reason.trim()}
                  onClick={() => onAction("withdraw")}
                >
                  Withdraw
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
