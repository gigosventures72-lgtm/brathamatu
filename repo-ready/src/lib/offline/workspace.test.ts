import { describe, expect, it } from "vitest";
import type { CountEntry, CountSession, CountWorkspace } from "../api/count";
import type { OfflineQueueRecord, QueueItem } from "./db";
import { mergeOfflineQueue, workspaceFromOfflinePackage } from "./workspace";

const existingEntry: CountEntry = {
  id: "entry-1",
  variant_id: "variant-1",
  product_id: "product-1",
  raw_quantity: "4",
  raw_unit_id: "unit-1",
  normalized_quantity: "4",
  observations: [],
  notes: null,
  status: "draft",
  revision_count: 0,
  captured_at: null,
  idempotency_key: "entry-key-1",
  revisions: [],
};

const session: CountSession = {
  id: "session-1",
  mode: "blind",
  status: "active",
  started_at: null,
  submitted_at: null,
  scope: [],
  locked: false,
  locked_at: null,
  entries: [existingEntry],
  exceptions: [],
  unknown_products: [],
};

const workspace: CountWorkspace = {
  job: { id: "job-1", reference: "JOB-1", title: "Count", status: "active", scope_label: null },
  readiness: { can_start_count: true },
  mode: "blind",
  count_profile: null,
  scope: [],
  session,
};

function record(
  item: QueueItem,
  status: OfflineQueueRecord["status"] = "queued",
): OfflineQueueRecord {
  return {
    idempotency_key: item.idempotency_key,
    assignment_id: "assignment-1",
    session_id: session.id,
    owner_user_id: "user-1",
    item,
    status,
    queued_at: "2026-01-01T00:00:00.000Z",
    attempts: 0,
  };
}

describe("offline count workspace", () => {
  it("restores queued entries, revisions, exceptions and unknown products", () => {
    const restored = mergeOfflineQueue(workspace, [
      record({
        idempotency_key: "entry-key-2",
        type: "entry",
        variant_id: "variant-2",
        raw_quantity: 9,
        raw_unit_id: "unit-1",
        captured_at: "2026-01-01T00:00:00.000Z",
      }),
      record({
        idempotency_key: "revision-key",
        type: "revision",
        entry_id: "entry-1",
        raw_quantity: 8,
        raw_unit_id: "unit-1",
        reason: "Recounted.",
      }),
      record({
        idempotency_key: "exception-key",
        type: "exception",
        exception_type: "wrong_label",
        type_detail: "wrong_label",
        description: "Label mismatch.",
      }),
      record({
        idempotency_key: "unknown-key",
        type: "unknown_product",
        description: "Unlisted item.",
        name_guess: "New product",
      }),
    ]);

    expect(restored.session?.entries).toHaveLength(2);
    expect(restored.session?.entries[0].raw_quantity).toBe("8");
    expect(restored.session?.entries[0].revision_count).toBe(1);
    expect(restored.session?.exceptions[0].description).toBe("Label mismatch.");
    expect(restored.session?.unknown_products[0].name_guess).toBe("New product");
  });

  it("does not overlay conflicting local values on the server snapshot", () => {
    const restored = mergeOfflineQueue(workspace, [
      record(
        {
          idempotency_key: "entry-key-1",
          type: "entry",
          variant_id: "variant-1",
          raw_quantity: 99,
          raw_unit_id: "unit-1",
          captured_at: "2026-01-01T00:00:00.000Z",
        },
        "conflict",
      ),
    ]);

    expect(restored.session?.entries[0].raw_quantity).toBe("4");
  });

  it("refuses incomplete or inactive cached sessions", () => {
    expect(() =>
      workspaceFromOfflinePackage(
        {
          job: workspace.job,
          assignment: { id: "assignment-1", role: "counter", status: "accepted" },
          mode: "blind",
          scope: [],
          session_id: null,
          session: null,
          expires_at: "2026-01-02T00:00:00.000Z",
          downloaded_at: "2026-01-01T00:00:00.000Z",
          offline_note: "",
        },
        [],
      ),
    ).toThrow(/starting a count session/);
  });
});
