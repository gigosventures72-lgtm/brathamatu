import type { CountEntry, CountSession, CountWorkspace, OfflineJobPackage } from "../api/count";
import type { OfflineQueueRecord } from "./db";

export function mergeOfflineQueue(
  workspace: CountWorkspace,
  records: OfflineQueueRecord[],
): CountWorkspace {
  if (!workspace.session || records.length === 0) return workspace;

  const session: CountSession = {
    ...workspace.session,
    entries: [...workspace.session.entries],
    exceptions: [...workspace.session.exceptions],
    unknown_products: [...workspace.session.unknown_products],
  };

  for (const record of [...records].sort((a, b) => a.queued_at.localeCompare(b.queued_at))) {
    if (record.session_id !== session.id || record.status === "conflict") continue;
    const item = record.item;
    if (item.type === "entry") {
      const entry: CountEntry = {
        id: record.idempotency_key,
        variant_id: item.variant_id,
        product_id: null,
        raw_quantity: String(item.raw_quantity),
        raw_unit_id: item.raw_unit_id,
        normalized_quantity: String(item.raw_quantity),
        observations: item.observations ?? [],
        notes: item.notes ?? null,
        status: "draft",
        revision_count: 0,
        captured_at: item.captured_at,
        idempotency_key: item.idempotency_key,
        revisions: [],
      };
      const existing = session.entries.findIndex(
        (candidate) => candidate.idempotency_key === item.idempotency_key,
      );
      if (existing === -1) session.entries.push(entry);
      else if (record.status !== "synced") session.entries[existing] = entry;
    } else if (item.type === "revision") {
      const existing = session.entries.findIndex((candidate) => candidate.id === item.entry_id);
      if (existing !== -1 && record.status !== "synced") {
        const entry = session.entries[existing];
        session.entries[existing] = {
          ...entry,
          raw_quantity: String(item.raw_quantity),
          raw_unit_id: item.raw_unit_id,
          normalized_quantity: String(item.raw_quantity),
          observations: item.observations ?? [],
          notes: item.notes ?? null,
          revision_count: entry.revision_count + 1,
          revisions: [
            ...entry.revisions,
            {
              id: record.idempotency_key,
              reason: item.reason,
              raw_quantity: entry.raw_quantity,
              created_at: record.queued_at,
            },
          ],
        };
      }
    } else if (item.type === "exception") {
      const id = `offline-${item.idempotency_key}`;
      if (
        !session.exceptions.some(
          (exception) =>
            (exception.type === item.type_detail || exception.type === item.exception_type) &&
            exception.description === item.description,
        )
      ) {
        session.exceptions.push({
          id,
          type: item.type_detail || item.exception_type,
          description: item.description,
          status: "open",
        });
      }
    } else {
      const id = `offline-${item.idempotency_key}`;
      if (
        !session.unknown_products.some(
          (unknown) =>
            unknown.barcode === (item.barcode ?? null) && unknown.description === item.description,
        )
      ) {
        session.unknown_products.push({
          id,
          barcode: item.barcode ?? null,
          name_guess: item.name_guess ?? null,
          description: item.description,
          status: "open",
        });
      }
    }
  }

  return { ...workspace, session };
}

export function workspaceFromOfflinePackage(
  offlinePackage: OfflineJobPackage,
  queue: OfflineQueueRecord[],
): CountWorkspace {
  if (!offlinePackage?.session || !offlinePackage.session_id) {
    throw new Error("Download an offline package after starting a count session.");
  }
  if (
    !offlinePackage.assignment ||
    typeof offlinePackage.assignment.id !== "string" ||
    offlinePackage.assignment.id.length === 0 ||
    !offlinePackage.job?.id ||
    !Array.isArray(offlinePackage.scope) ||
    !Array.isArray(offlinePackage.session.entries) ||
    !Array.isArray(offlinePackage.session.exceptions) ||
    !Array.isArray(offlinePackage.session.unknown_products)
  ) {
    throw new Error("The saved offline package is incomplete. Reconnect and download it again.");
  }
  if (offlinePackage.session.id !== offlinePackage.session_id) {
    throw new Error("The saved offline package is incomplete. Reconnect and download it again.");
  }
  if (offlinePackage.session.status !== "active") {
    throw new Error("This count session is no longer active. Reconnect before continuing.");
  }

  return mergeOfflineQueue(
    {
      job: offlinePackage.job,
      readiness: {
        can_start_count: false,
        blockers: ["Offline session restored from saved job package."],
      },
      mode: offlinePackage.mode,
      count_profile: null,
      scope: offlinePackage.scope,
      session: offlinePackage.session,
    },
    queue,
  );
}
