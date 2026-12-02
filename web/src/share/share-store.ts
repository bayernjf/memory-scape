const DB_NAME = "memory-scape-shares";
const DB_VERSION = 1;
const STORE_NAME = "shareRecords";

export interface ShareRecord {
  id: string;
  bytes: Uint8Array;
  createdAt: string;
}

interface StoredShare {
  id: string;
  bytes: ArrayBuffer;
  createdAt: string;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB transaction failed"));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
    request.onblocked = () => reject(new Error("IndexedDB upgrade blocked by another tab"));
  });
}

export interface ShareStore {
  save(bytes: Uint8Array): Promise<string>;
  load(id: string): Promise<Uint8Array | null>;
  remove(id: string): Promise<void>;
}

function shareId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `share-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createIndexedDbShareStore(): ShareStore {
  let databasePromise: Promise<IDBDatabase> | null = null;

  const database = (): Promise<IDBDatabase> => {
    databasePromise ??= openDatabase();
    return databasePromise;
  };

  return {
    async save(bytes: Uint8Array): Promise<string> {
      const db = await database();
      const id = shareId();
      const record: StoredShare = {
        id,
        bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
        createdAt: new Date().toISOString(),
      };
      const transaction = db.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(record);
      await transactionDone(transaction);
      return id;
    },

    async load(id: string): Promise<Uint8Array | null> {
      const db = await database();
      const store = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME);
      const record = await requestToPromise<StoredShare | undefined>(store.get(id));
      if (record === undefined) return null;
      return new Uint8Array(record.bytes);
    },

    async remove(id: string): Promise<void> {
      const db = await database();
      const transaction = db.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).delete(id);
      await transactionDone(transaction);
    },
  };
}

/** Fallback for browsers without IndexedDB; survives only until reload. */
export function createMemoryShareStore(): ShareStore {
  const records = new Map<string, ShareRecord>();
  return {
    async save(bytes: Uint8Array): Promise<string> {
      const id = shareId();
      records.set(id, { id, bytes: new Uint8Array(bytes), createdAt: new Date().toISOString() });
      return id;
    },
    async load(id: string): Promise<Uint8Array | null> {
      const record = records.get(id);
      return record === undefined ? null : new Uint8Array(record.bytes);
    },
    async remove(id: string): Promise<void> {
      records.delete(id);
    },
  };
}

export function createShareStore(): ShareStore {
  return typeof indexedDB === "undefined" ? createMemoryShareStore() : createIndexedDbShareStore();
}
