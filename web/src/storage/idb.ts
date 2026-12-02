import { parseProject, type ProjectState } from "../editor/types";

const DB_NAME = "memory-scape";
const DB_VERSION = 1;
const STORE_NAME = "projects";

export interface ProjectStore {
  load(sceneId: string): Promise<ProjectState | null>;
  save(state: ProjectState): Promise<void>;
  remove(sceneId: string): Promise<void>;
  close(): void;
}

export function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}

function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "sceneId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
    request.onblocked = () => reject(new Error("IndexedDB upgrade blocked by another tab"));
  });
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
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction failed"));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
  });
}

/** One project per scene in M0.3; the sceneId is the primary key. */
export function createIndexedDbProjectStore(databaseName = DB_NAME): ProjectStore {
  let databasePromise: Promise<IDBDatabase> | null = null;

  const database = (): Promise<IDBDatabase> => {
    databasePromise ??= openDatabase(databaseName);
    return databasePromise;
  };

  return {
    async load(sceneId: string): Promise<ProjectState | null> {
      const db = await database();
      const store = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME);
      const record = await requestToPromise<unknown>(store.get(sceneId));
      if (record === undefined) return null;
      return parseProject(record);
    },

    async save(state: ProjectState): Promise<void> {
      const db = await database();
      const transaction = db.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(state);
      await transactionDone(transaction);
    },

    async remove(sceneId: string): Promise<void> {
      const db = await database();
      const transaction = db.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).delete(sceneId);
      await transactionDone(transaction);
    },

    close(): void {
      if (databasePromise === null) return;
      void databasePromise.then((db) => db.close()).catch(() => undefined);
      databasePromise = null;
    },
  };
}

/** Non-persistent fallback used when IndexedDB is unavailable (private windows, file://). */
export function createMemoryProjectStore(): ProjectStore {
  const records = new Map<string, string>();
  return {
    async load(sceneId: string): Promise<ProjectState | null> {
      const raw = records.get(sceneId);
      return raw === undefined ? null : parseProject(JSON.parse(raw) as unknown);
    },
    async save(state: ProjectState): Promise<void> {
      records.set(state.sceneId, JSON.stringify(state));
    },
    async remove(sceneId: string): Promise<void> {
      records.delete(sceneId);
    },
    close(): void {
      records.clear();
    },
  };
}
