/**
 * React hooks for the offline sync layer.
 */

import { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  enqueue,
  getOfflineJobPackage,
  getQueueForSession,
  getQueueSummary,
  OFFLINE_QUEUE_CHANGE_EVENT,
  saveOfflineJobPackage,
  type OfflineQueueRecord,
  type QueueItem,
  type QueueSummary,
  type SyncStatus,
} from "./db";
import { getStoredUserId } from "../api/client";
import {
  addSyncListener,
  downloadJobPackage,
  isOnline,
  sendHeartbeat,
  syncSession,
} from "./syncEngine";
import type { CountWorkspace } from "../api/count";
import { mergeOfflineQueue } from "./workspace";

/** Returns live online/offline status with event-driven updates. */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(isOnline());

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  return online;
}

export interface SyncState {
  pending: number;
  syncing: boolean;
  lastSyncAt: string | null;
  failedCount: number;
  failedDetails: { idempotency_key: string; error: string | null }[];
  conflictCount: number;
  conflictDetails: { idempotency_key: string; error: string | null }[];
  errorMessage: string | null;
}

/**
 * Manages the offline sync lifecycle for a specific count session.
 * Automatically syncs when coming back online.
 */
export function useOfflineSync(
  assignmentId: string | null | undefined,
  sessionId: string | null | undefined,
) {
  const online = useOnlineStatus();
  const queryClient = useQueryClient();
  const [state, setState] = useState<SyncState>({
    pending: 0,
    syncing: false,
    lastSyncAt: null,
    failedCount: 0,
    failedDetails: [],
    conflictCount: 0,
    conflictDetails: [],
    errorMessage: null,
  });

  const aId = assignmentId ?? "";
  const sId = sessionId ?? "";
  const enabled = Boolean(aId && sId);

  // Refresh queue counts from IndexedDB
  const refreshCounts = useCallback(async () => {
    if (!enabled) return;
    const records = await getQueueForSession(aId, sId);
    setState((prev) => ({
      ...prev,
      pending: records.filter((r) => r.status === "queued").length,
      failedCount: records.filter((r) => r.status === "failed").length,
      failedDetails: records
        .filter((r) => r.status === "failed")
        .map((r) => ({ idempotency_key: r.idempotency_key, error: r.error ?? null })),
      conflictCount: records.filter((r) => r.status === "conflict").length,
      conflictDetails: records
        .filter((r) => r.status === "conflict")
        .map((r) => ({ idempotency_key: r.idempotency_key, error: r.error ?? null })),
    }));
  }, [aId, sId, enabled]);

  // Listen to sync events
  useEffect(() => {
    return addSyncListener((event) => {
      if (event.kind === "started" && event.assignmentId === aId && event.sessionId === sId) {
        setState((prev) => ({ ...prev, syncing: true }));
      }
      if (event.kind === "completed" && event.assignmentId === aId && event.sessionId === sId) {
        setState((prev) => ({
          ...prev,
          syncing: false,
          lastSyncAt: new Date().toISOString(),
          pending: 0,
          failedCount: event.failed,
          failedDetails: [],
          conflictCount: event.conflicts,
          errorMessage: event.failed === 0 ? null : prev.errorMessage,
        }));
        void queryClient.invalidateQueries({ queryKey: ["count", "workspace", aId] });
      }
      if (event.kind === "error" && event.assignmentId === aId && event.sessionId === sId) {
        setState((prev) => ({ ...prev, syncing: false, errorMessage: event.message }));
      }
    });
  }, [aId, queryClient, sId]);

  const runSync = useCallback(
    (force = false) => {
      if (!enabled || !isOnline()) return;
      void syncSession(aId, sId, force)
        .then(refreshCounts)
        .catch((error: unknown) => {
          setState((prev) => ({
            ...prev,
            syncing: false,
            errorMessage:
              error instanceof Error ? error.message : "Offline queue could not be read.",
          }));
        });
    },
    [aId, sId, enabled, refreshCounts],
  );

  // Auto-sync when coming online
  useEffect(() => {
    if (online && enabled) {
      runSync();
    }
  }, [online, aId, sId, enabled, runSync]);

  // Periodic sync while online (every 15s)
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => {
      runSync();
    }, 15_000);
    return () => clearInterval(id);
  }, [aId, sId, enabled, runSync]);

  // Heartbeat every 60s
  useEffect(() => {
    if (!enabled || !aId) return;
    const id = setInterval(() => {
      void sendHeartbeat(aId, true);
    }, 60_000);
    return () => clearInterval(id);
  }, [aId, enabled]);

  // Initial count refresh
  useEffect(() => {
    void refreshCounts().catch((error: unknown) => {
      setState((prev) => ({
        ...prev,
        errorMessage: error instanceof Error ? error.message : "Offline queue could not be read.",
      }));
    });
  }, [refreshCounts]);

  const addToQueue = useCallback(
    async (item: QueueItem): Promise<void> => {
      if (!enabled) return;
      const ownerUserId = getStoredUserId();
      if (!ownerUserId) throw new Error("Sign in again before saving offline count data.");
      await enqueue({
        idempotency_key: item.idempotency_key,
        assignment_id: aId,
        session_id: sId,
        owner_user_id: ownerUserId,
        item,
        status: "queued",
        queued_at: new Date().toISOString(),
        attempts: 0,
      });
      await refreshCounts();
      const workspaceKey = ["count", "workspace", aId] as const;
      const workspace = queryClient.getQueryData<CountWorkspace>(workspaceKey);
      if (workspace) {
        const records = await getQueueForSession(aId, sId, ownerUserId);
        queryClient.setQueryData(workspaceKey, mergeOfflineQueue(workspace, records));
      } else {
        await queryClient.invalidateQueries({ queryKey: workspaceKey });
      }
      // Try to sync immediately if online
      if (isOnline()) runSync();
    },
    [aId, sId, enabled, queryClient, refreshCounts, runSync],
  );

  const triggerSync = useCallback(() => {
    runSync(true);
  }, [runSync]);

  return { state, online, addToQueue, triggerSync, refreshCounts };
}

export interface ConnectionStatus {
  online: boolean;
  queued: number;
  failed: number;
  conflict: number;
  /** Everything not yet confirmed by the server. */
  pending: number;
}

/**
 * Global connectivity + unsynced-work status for the whole workspace.
 * Refreshes on queue changes, connectivity events and a slow poll so the
 * header indicator stays accurate on every page.
 */
export function useConnectionStatus(): ConnectionStatus {
  const online = useOnlineStatus();
  const [summary, setSummary] = useState<QueueSummary>({ queued: 0, failed: 0, conflict: 0 });

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void getQueueSummary()
        .then((next) => {
          if (active) setSummary(next);
        })
        .catch(() => undefined);
    };
    refresh();
    window.addEventListener(OFFLINE_QUEUE_CHANGE_EVENT, refresh);
    const interval = window.setInterval(refresh, 30_000);
    return () => {
      active = false;
      window.removeEventListener(OFFLINE_QUEUE_CHANGE_EVENT, refresh);
      window.clearInterval(interval);
    };
  }, []);

  return {
    online,
    ...summary,
    pending: summary.queued + summary.failed + summary.conflict,
  };
}

/** Returns the per-item sync status from the local queue. */
export function useQueueStatus(
  assignmentId: string | null | undefined,
  sessionId: string | null | undefined,
  idempotencyKey: string,
): SyncStatus | null {
  const [status, setStatus] = useState<SyncStatus | null>(null);

  useEffect(() => {
    if (!assignmentId || !sessionId) return;
    getQueueForSession(assignmentId, sessionId).then((records) => {
      const record = records.find((r) => r.idempotency_key === idempotencyKey) as
        OfflineQueueRecord | undefined;
      if (record) setStatus(record.status);
    });

    return addSyncListener((event) => {
      if (
        (event.kind === "item_synced" ||
          event.kind === "item_failed" ||
          event.kind === "item_conflict") &&
        event.idempotency_key === idempotencyKey
      ) {
        setStatus(
          event.kind === "item_synced"
            ? "synced"
            : event.kind === "item_conflict"
              ? "conflict"
              : "failed",
        );
      }
    });
  }, [assignmentId, sessionId, idempotencyKey]);

  return status;
}

/** Download and cache the job package for offline use. */
export function useJobPackageDownload(assignmentId: string | null | undefined) {
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ownerUserId = getStoredUserId();

  const download = useCallback(async () => {
    if (!assignmentId) return;
    if (!ownerUserId) {
      setError("Sign in again before downloading offline job data.");
      return;
    }
    setDownloading(true);
    setError(null);
    try {
      const pkg = await downloadJobPackage(assignmentId);
      await saveOfflineJobPackage(assignmentId, ownerUserId, pkg, pkg.expires_at);
      setDownloaded(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to download offline package.");
    } finally {
      setDownloading(false);
    }
  }, [assignmentId, ownerUserId]);

  // Check if already downloaded
  useEffect(() => {
    let active = true;
    setDownloaded(false);
    if (assignmentId && ownerUserId) {
      void getOfflineJobPackage(assignmentId, ownerUserId)
        .then((cached) => {
          if (active) setDownloaded(Boolean(cached));
        })
        .catch((err: unknown) => {
          if (active)
            setError(err instanceof Error ? err.message : "Unable to read offline package.");
        });
    }
    return () => {
      active = false;
    };
  }, [assignmentId, ownerUserId]);

  return { download, downloading, downloaded, error };
}
