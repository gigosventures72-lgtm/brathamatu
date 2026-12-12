import type { SyncState } from "../lib/offline/hooks";

interface Props {
  online: boolean;
  syncState: SyncState;
  onSync: () => void;
}

export function OfflineBanner({ online, syncState, onSync }: Props) {
  if (
    online &&
    syncState.pending === 0 &&
    syncState.failedCount === 0 &&
    syncState.conflictCount === 0 &&
    !syncState.errorMessage
  ) {
    return null;
  }

  if (!online) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
      >
        <div className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
          <strong>You are offline.</strong> Entries are saved locally and will sync automatically
          when your connection returns.
          {syncState.pending > 0 && (
            <span className="ml-2 rounded-full bg-amber-200 px-2 py-0.5 text-xs font-semibold">
              {syncState.pending} pending
            </span>
          )}
          {syncState.failedCount > 0 && (
            <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">
              {syncState.failedCount} failed
            </span>
          )}
          {syncState.conflictCount > 0 && (
            <span className="ml-2 rounded-full bg-amber-200 px-2 py-0.5 text-xs font-semibold">
              {syncState.conflictCount} conflicts
            </span>
          )}
        </div>
        {syncState.errorMessage && <p className="mt-2 text-red-700">{syncState.errorMessage}</p>}
        {syncState.failedDetails.length > 0 && (
          <ul className="mt-2 space-y-1 text-xs text-red-700">
            {syncState.failedDetails.map((failure) => (
              <li key={failure.idempotency_key}>
                {failure.error ?? "This item could not be synchronized."}
              </li>
            ))}
          </ul>
        )}
        {syncState.conflictDetails.length > 0 && (
          <ul className="mt-2 space-y-1 text-xs text-amber-800">
            {syncState.conflictDetails.map((conflict) => (
              <li key={conflict.idempotency_key}>
                {conflict.error ?? "Conflicting local update was not applied."}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  // Online but items pending or failed
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {syncState.syncing && (
            <span className="text-blue-700">
              Syncing {syncState.pending} item{syncState.pending !== 1 ? "s" : ""}…
            </span>
          )}
          {syncState.pending > 0 && !syncState.syncing && (
            <span>
              {syncState.pending} item{syncState.pending !== 1 ? "s" : ""} waiting to sync.
            </span>
          )}
          {syncState.failedCount > 0 && (
            <span className="text-red-700">
              {syncState.failedCount} item{syncState.failedCount !== 1 ? "s" : ""} failed to sync.
            </span>
          )}
          {syncState.conflictCount > 0 && (
            <span className="text-amber-700">
              {syncState.conflictCount} conflict{syncState.conflictCount !== 1 ? "s" : ""} — server
              value preserved.
            </span>
          )}
        </div>
        {!syncState.syncing && (syncState.pending > 0 || syncState.failedCount > 0) && (
          <button
            onClick={onSync}
            className="rounded-md bg-blue-100 px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-200 focus:outline-none focus:ring-2 focus:ring-blue-400"
          >
            {syncState.failedCount > 0 ? "Retry sync" : "Sync now"}
          </button>
        )}
        {syncState.errorMessage && (
          <p className="mt-2 text-red-700" role="alert">
            {syncState.errorMessage}
          </p>
        )}
        {syncState.failedDetails.length > 0 && (
          <ul className="mt-2 space-y-1 text-xs text-red-700">
            {syncState.failedDetails.map((failure) => (
              <li key={failure.idempotency_key}>
                {failure.error ?? "This item could not be synchronized."}
              </li>
            ))}
          </ul>
        )}
        {syncState.conflictDetails.length > 0 && (
          <ul className="mt-2 space-y-1 text-xs text-amber-800">
            {syncState.conflictDetails.map((conflict) => (
              <li key={conflict.idempotency_key}>
                {conflict.error ?? "Conflicting local update was not applied."}
              </li>
            ))}
          </ul>
        )}
        {syncState.lastSyncAt && syncState.pending === 0 && syncState.failedCount === 0 && (
          <span className="text-xs text-blue-600">
            Last synced {new Date(syncState.lastSyncAt).toLocaleTimeString()}
          </span>
        )}
      </div>
    </div>
  );
}
