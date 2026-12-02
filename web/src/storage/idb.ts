import { parseProject, type ProjectState } from "../editor/types";

const DB_NAME = "memory-scape";
const DB_VERSION = 2;
const STORE_NAME = "projectRecords";
const LEGACY_STORE_NAME = "projects";

export interface ProjectStore {
  /** `key` is the M2 projectKey, or the M1 sceneId when no world layer is active. */
  load(key: string): Promise<ProjectState | null>;
  save(key: string, state: ProjectState): Promise<void>;
  remove(key: string): Promise<void>;
  close(): void;
}

interface StoredProject {
  storageKey: string;
  project: ProjectState;
  sceneId: string;
  updatedAt: string;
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
        database.createObjectStore(STORE_NAME, { keyPath: "storageKey" });
      }
      // M1 databases keyed projects by sceneId. Copy them into the M2
      // projectKey store once, preserving sceneId as the key.
      if (database.objectStoreNames.contains(LEGACY_STORE_NAME)) {
        const transaction = request.transaction;
        const legacy = transaction?.objectStore(LEGACY_STORE_NAME);
        const target = transaction?.objectStore(STORE_NAME);
        if (legacy && target) {
          const cursorRequest = legacy.openCursor();
          cursorRequest.onsuccess = () => {
            const cursor = cursorRequest.result;
            if (!cursor) return;
            try {
              const project = parseProject(cursor.value);
              target.put({
                storageKey: project.sceneId,
                project,
                sceneId: project.sceneId,
                updatedAt: project.updatedAt,
              } satisfies StoredProject);
            } catch {
              // Skip corrupt M1 rows instead of aborting the whole upgrade.
            }
            cursor.continue();
          };
        }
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
    async load(key: string): Promise<ProjectState | null> {
      const db = await database();
      const store = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME);
      const record = await requestToPromise<StoredProject | undefined>(store.get(key));
      if (record === undefined) return null;
      return parseProject(record.project);
    },

    async save(key: string, state: ProjectState): Promise<void> {
      const db = await database();
      const transaction = db.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put({
        storageKey: key,
        project: state,
        sceneId: state.sceneId,
        updatedAt: state.updatedAt,
      } satisfies StoredProject);
      await transactionDone(transaction);
    },

    async remove(key: string): Promise<void> {
      const db = await database();
      const transaction = db.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).delete(key);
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
    async load(key: string): Promise<ProjectState | null> {
      const raw = records.get(key);
      return raw === undefined ? null : parseProject(JSON.parse(raw) as unknown);
    },
    async save(key: string, state: ProjectState): Promise<void> {
      records.set(key, JSON.stringify(state));
    },
    async remove(key: string): Promise<void> {
      records.delete(key);
    },
    close(): void {
      records.clear();
    },
  };
}
