/**
 * Offline queue backed by IndexedDB.
 * Each item in the queue is a count operation that hasn't been synced yet.
 * The idempotency_key guarantees server-side deduplication.
 */

import { getStoredUserId } from "../api/client";

export type QueueItemType = "entry" | "revision" | "exception" | "unknown_product";
export type SyncStatus = "queued" | "syncing" | "synced" | "failed" | "conflict";

export interface QueuedEntry {
  idempotency_key: string;
  type: "entry";
  variant_id: string;
  raw_quantity: number;
  raw_unit_id: string;
  observations?: string[];
  notes?: string | null;
  captured_at: string;
  device_session_id?: string | null;
}

export interface QueuedRevision extends Omit<QueuedEntry, "type" | "variant_id" | "captured_at"> {
  type: "revision";
  entry_id: string;
  reason: string;
}

export interface QueuedException {
  idempotency_key: string;
  type: "exception";
  exception_type: string;
  type_detail: string;
  description: string;
  barcode?: string | null;
  location?: string | null;
}

export interface QueuedUnknownProduct {
  idempotency_key: string;
  type: "unknown_product";
  description: string;
  barcode?: string | null;
  name_guess?: string | null;
  location?: string | null;
}

export type QueueItem = QueuedEntry | QueuedRevision | QueuedException | QueuedUnknownProduct;

export interface OfflineQueueRecord {
  id?: number;
  idempotency_key: string;
  assignment_id: string;
  session_id: string;
  owner_user_id: string;
  item: QueueItem;
  status: SyncStatus;
  server_id?: string | null; // set once synced
  error?: string | null;
  queued_at: string;
  synced_at?: string | null;
  next_attempt_at?: string | null;
  attempts: number;
}

const DB_NAME = "brathamatu-count-offline";
const DB_VERSION = 2;
const STORE = "sync_queue";
const PACKAGE_STORE = "job_packages";
const KEY_STORE = "encryption_keys";
const KEY_ID = "count-data-v1";
export const OFFLINE_QUEUE_CHANGE_EVENT = "brathamatu:offline-queue-changed";

let dbPromise: Promise<IDBDatabase> | null = null;
let encryptionKeyPromise: Promise<CryptoKey> | null = null;

interface StoredQueueRecord extends Omit<OfflineQueueRecord, "item" | "owner_user_id"> {
  owner_user_id?: string;
  item?: QueueItem;
  encrypted_item?: string;
}

interface StoredPackage {
  assignment_id: string;
  owner_user_id: string;
  encrypted_payload: string;
  downloaded_at: string;
  expires_at: string;
}

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
        store.createIndex("by_session", ["assignment_id", "session_id"], { unique: false });
        store.createIndex("by_key", "idempotency_key", { unique: true });
        store.createIndex("by_status", "status", { unique: false });
      }
      if (!db.objectStoreNames.contains(PACKAGE_STORE)) {
        db.createObjectStore(PACKAGE_STORE, { keyPath: "assignment_id" });
      }
      if (!db.objectStoreNames.contains(KEY_STORE)) {
        db.createObjectStore(KEY_STORE, { keyPath: "id" });
      }
    };

    req.onsuccess = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
        encryptionKeyPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });

  return dbPromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function notifyQueueChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(OFFLINE_QUEUE_CHANGE_EVENT));
  }
}

export async function hasUnsyncedOfflineWork(): Promise<boolean> {
  const db = await openDB();
  const records = (await requestResult(
    db.transaction(STORE, "readonly").objectStore(STORE).getAll(),
  )) as StoredQueueRecord[];
  return records.some((record) => record.status !== "synced");
}

export interface QueueSummary {
  queued: number;
  failed: number;
  conflict: number;
}

/** Counts unsynced queue records across every session for the signed-in user. */
export async function getQueueSummary(ownerUserId = getStoredUserId()): Promise<QueueSummary> {
  const summary: QueueSummary = { queued: 0, failed: 0, conflict: 0 };
  if (!ownerUserId) return summary;
  try {
    const db = await openDB();
    const records = (await requestResult(
      db.transaction(STORE, "readonly").objectStore(STORE).getAll(),
    )) as StoredQueueRecord[];
    for (const record of records) {
      if (record.owner_user_id !== ownerUserId) continue;
      if (record.status === "queued") summary.queued += 1;
      else if (record.status === "failed") summary.failed += 1;
      else if (record.status === "conflict") summary.conflict += 1;
    }
  } catch {
    // IndexedDB may be unavailable (private mode, quota) — report empty.
  }
  return summary;
}

async function getEncryptionKey(db: IDBDatabase): Promise<CryptoKey> {
  if (!globalThis.crypto?.subtle) {
    throw new Error(
      "Secure offline storage is unavailable in this browser. Use HTTPS and try again.",
    );
  }
  if (encryptionKeyPromise) return encryptionKeyPromise;

  encryptionKeyPromise = (async () => {
    const readStore = db.transaction(KEY_STORE, "readonly").objectStore(KEY_STORE);
    const existing = (await requestResult(readStore.get(KEY_ID))) as
      { id: string; key: CryptoKey } | undefined;
    if (existing?.key) return existing.key;

    const generated = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    const writeStore = db.transaction(KEY_STORE, "readwrite").objectStore(KEY_STORE);
    try {
      await requestResult(writeStore.add({ id: KEY_ID, key: generated }));
      return generated;
    } catch (error) {
      const winnerStore = db.transaction(KEY_STORE, "readonly").objectStore(KEY_STORE);
      const winner = (await requestResult(winnerStore.get(KEY_ID))) as
        { id: string; key: CryptoKey } | undefined;
      if (winner?.key) return winner.key;
      throw error;
    }
  })().catch((error: unknown) => {
    encryptionKeyPromise = null;
    throw error;
  });

  return encryptionKeyPromise;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

function base64ToArrayBuffer(value: string): ArrayBuffer {
  const bytes = base64ToBytes(value);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

async function encryptPayload(db: IDBDatabase, value: unknown): Promise<string> {
  const key = await getEncryptionKey(db);
  const ivBuffer = new ArrayBuffer(12);
  crypto.getRandomValues(new Uint8Array(ivBuffer));
  const iv = new Uint8Array(ivBuffer);
  const plaintext = new TextEncoder().encode(JSON.stringify(value));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  return `v1:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(ciphertext))}`;
}

async function decryptPayload<T>(db: IDBDatabase, payload: string): Promise<T> {
  const [version, ivValue, ciphertextValue] = payload.split(":");
  if (version !== "v1" || !ivValue || !ciphertextValue) {
    throw new Error("Offline data format is unknown. Keep this browser data and contact support.");
  }
  try {
    const key = await getEncryptionKey(db);
    const iv = new Uint8Array(new ArrayBuffer(12));
    iv.set(base64ToBytes(ivValue));
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      base64ToArrayBuffer(ciphertextValue),
    );
    return JSON.parse(new TextDecoder().decode(plaintext)) as T;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Offline data format is unknown"))
      throw error;
    throw new Error(
      "Offline data could not be decrypted. Keep this browser data and contact support.",
    );
  }
}

async function writeQueueRecord(db: IDBDatabase, record: OfflineQueueRecord): Promise<void> {
  const encrypted_item = await encryptPayload(db, record.item);
  const stored: StoredQueueRecord = { ...record, encrypted_item };
  delete stored.item;
  await requestResult(db.transaction(STORE, "readwrite").objectStore(STORE).put(stored));
}

async function decodeQueueRecord(
  db: IDBDatabase,
  stored: StoredQueueRecord,
): Promise<OfflineQueueRecord> {
  if (!stored.owner_user_id || !stored.encrypted_item) {
    throw new Error(
      "An older offline count needs online ownership verification before it can be used.",
    );
  }
  const item = await decryptPayload<QueueItem>(db, stored.encrypted_item);
  return { ...stored, owner_user_id: stored.owner_user_id, item };
}

export async function saveOfflineJobPackage<T>(
  assignmentId: string,
  ownerUserId: string,
  payload: T,
  expiresAt: string,
): Promise<void> {
  const db = await openDB();
  const encrypted_payload = await encryptPayload(db, payload);
  await requestResult(
    db
      .transaction(PACKAGE_STORE, "readwrite")
      .objectStore(PACKAGE_STORE)
      .put({
        assignment_id: assignmentId,
        owner_user_id: ownerUserId,
        encrypted_payload,
        downloaded_at: new Date().toISOString(),
        expires_at: expiresAt,
      } satisfies StoredPackage),
  );
}

export async function getOfflineJobPackage<T>(
  assignmentId: string,
  ownerUserId: string,
): Promise<{ payload: T; expiresAt: string } | null> {
  const db = await openDB();
  const stored = (await requestResult(
    db.transaction(PACKAGE_STORE, "readonly").objectStore(PACKAGE_STORE).get(assignmentId),
  )) as StoredPackage | undefined;
  if (!stored || stored.owner_user_id !== ownerUserId) return null;
  if (!Number.isFinite(Date.parse(stored.expires_at))) {
    throw new Error("Offline package expiry is invalid. Reconnect and download the package again.");
  }
  if (Date.parse(stored.expires_at) <= Date.now()) {
    await requestResult(
      db.transaction(PACKAGE_STORE, "readwrite").objectStore(PACKAGE_STORE).delete(assignmentId),
    );
    return null;
  }
  const payload = await decryptPayload<T>(db, stored.encrypted_payload);
  return { payload, expiresAt: stored.expires_at };
}

export async function enqueue(record: Omit<OfflineQueueRecord, "id">): Promise<void> {
  const db = await openDB();
  const encrypted_item = await encryptPayload(db, record.item);
  const stored: StoredQueueRecord = { ...record, encrypted_item };
  delete stored.item;

  await new Promise<void>((resolve, reject) => {
    const store = db.transaction(STORE, "readwrite").objectStore(STORE);
    const getReq = store.index("by_key").get(record.idempotency_key);
    getReq.onsuccess = () => {
      const existing = getReq.result as StoredQueueRecord | undefined;
      if (existing && existing.owner_user_id !== record.owner_user_id) {
        reject(new Error("This offline count belongs to a different signed-in user."));
        return;
      }
      if (existing && existing.status !== "queued" && existing.status !== "failed") {
        resolve();
        return;
      }
      const putReq = existing
        ? store.put({
            ...existing,
            ...stored,
            id: existing.id,
            status: "queued",
            error: null,
            attempts: 0,
            next_attempt_at: null,
          })
        : store.put(stored);
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => reject(putReq.error);
    };
    getReq.onerror = () => reject(getReq.error);
  });
  notifyQueueChanged();
}

export async function getQueueForSession(
  assignmentId: string,
  sessionId: string,
  ownerUserId = getStoredUserId(),
): Promise<OfflineQueueRecord[]> {
  if (!ownerUserId) return [];
  const db = await openDB();
  const stored = (await requestResult(
    db
      .transaction(STORE, "readonly")
      .objectStore(STORE)
      .index("by_session")
      .getAll([assignmentId, sessionId]),
  )) as StoredQueueRecord[];
  const owned = stored.filter((record) => record.owner_user_id === ownerUserId);
  return Promise.all(owned.map((record) => decodeQueueRecord(db, record)));
}

export async function getLegacyQueueForSession(
  assignmentId: string,
  sessionId: string,
): Promise<StoredQueueRecord[]> {
  const db = await openDB();
  const stored = (await requestResult(
    db
      .transaction(STORE, "readonly")
      .objectStore(STORE)
      .index("by_session")
      .getAll([assignmentId, sessionId]),
  )) as StoredQueueRecord[];
  return stored.filter((record) => !record.owner_user_id && record.item);
}

export async function claimLegacyQueueForSession(
  assignmentId: string,
  sessionId: string,
  ownerUserId: string,
): Promise<void> {
  const db = await openDB();
  const legacy = await getLegacyQueueForSession(assignmentId, sessionId);
  for (const record of legacy) {
    if (!record.item || record.id === undefined) continue;
    const updated: OfflineQueueRecord = {
      ...record,
      owner_user_id: ownerUserId,
      item: record.item,
    };
    await writeQueueRecord(db, updated);
  }
  notifyQueueChanged();
}

export async function getPendingItems(
  assignmentId: string,
  sessionId: string,
  force = false,
): Promise<OfflineQueueRecord[]> {
  const all = await getQueueForSession(assignmentId, sessionId);
  const now = Date.now();
  return all.filter((record) => {
    if (record.status === "queued") return true;
    if (record.status !== "failed") return false;
    if (force) return true;
    if (record.attempts >= 3) return false;
    return !record.next_attempt_at || Date.parse(record.next_attempt_at) <= now;
  });
}

async function updateStoredRecord(
  idempotencyKey: string,
  updates: Partial<StoredQueueRecord>,
): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const store = db.transaction(STORE, "readwrite").objectStore(STORE);
    const req = store.index("by_key").get(idempotencyKey);
    req.onsuccess = () => {
      const ownerUserId = getStoredUserId();
      if (!ownerUserId || req.result?.owner_user_id !== ownerUserId) {
        resolve();
        return;
      }
      const putReq = store.put({ ...req.result, ...updates });
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => reject(putReq.error);
    };
    req.onerror = () => reject(req.error);
  });
  notifyQueueChanged();
}

export async function markSynced(idempotencyKey: string, serverId: string): Promise<void> {
  await updateStoredRecord(idempotencyKey, {
    status: "synced",
    server_id: serverId,
    synced_at: new Date().toISOString(),
    next_attempt_at: null,
    error: null,
  });
}

export async function markFailed(idempotencyKey: string, error: string): Promise<void> {
  const records = await getQueueForSessionByKey(idempotencyKey);
  const existing = records[0];
  if (!existing) return;
  const attempts = existing.attempts + 1;
  const backoffMs = Math.min(60_000, 5_000 * 2 ** (attempts - 1));
  const jitterMs = Math.floor(Math.random() * Math.min(2_000, backoffMs * 0.2));
  await updateStoredRecord(idempotencyKey, {
    status: "failed",
    error,
    attempts,
    next_attempt_at: new Date(Date.now() + backoffMs + jitterMs).toISOString(),
  });
}

export async function markConflict(idempotencyKey: string, reason: string): Promise<void> {
  await updateStoredRecord(idempotencyKey, {
    status: "conflict",
    error: reason,
    next_attempt_at: null,
  });
}

async function getQueueForSessionByKey(idempotencyKey: string): Promise<OfflineQueueRecord[]> {
  const db = await openDB();
  const stored = (await requestResult(
    db.transaction(STORE, "readonly").objectStore(STORE).index("by_key").get(idempotencyKey),
  )) as StoredQueueRecord | undefined;
  const ownerUserId = getStoredUserId();
  if (!stored || !ownerUserId || stored.owner_user_id !== ownerUserId) return [];
  return [await decodeQueueRecord(db, stored)];
}

export async function clearSyncedForSession(
  assignmentId: string,
  sessionId: string,
): Promise<void> {
  const db = await openDB();
  const records = await getQueueForSession(assignmentId, sessionId);
  const synced = records.filter((record) => record.status === "synced");
  if (synced.length === 0) return;
  await new Promise<void>((resolve, reject) => {
    const store = db.transaction(STORE, "readwrite").objectStore(STORE);
    let remaining = synced.length;
    for (const record of synced) {
      if (record.id === undefined) continue;
      const req = store.delete(record.id);
      req.onsuccess = () => {
        remaining -= 1;
        if (remaining === 0) resolve();
      };
      req.onerror = () => reject(req.error);
    }
  });
  notifyQueueChanged();
}
