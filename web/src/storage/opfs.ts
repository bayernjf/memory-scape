export interface MediaAsset {
  sha256: string;
  mime: string;
  bytes: number;
  name: string;
}

export interface MediaStore {
  put(data: Uint8Array, mime: string, name?: string): Promise<MediaAsset>;
  get(sha256: string): Promise<Blob | null>;
  metadata(sha256: string): Promise<MediaAsset | null>;
  list(): Promise<string[]>;
  remove(sha256: string): Promise<void>;
}

interface WritableLike {
  write(data: BufferSource | Blob | string): Promise<void>;
  close(): Promise<void>;
}

interface FileHandleLike {
  getFile(): Promise<File>;
  createWritable(): Promise<WritableLike>;
}

interface DirectoryHandleLike {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  keys(): AsyncIterableIterator<string>;
}

export function isOpfsAvailable(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.storage?.getDirectory === "function"
  );
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const bytes = new Uint8Array(data);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function isNotFound(error: unknown): boolean {
  return error instanceof DOMException && error.name === "NotFoundError";
}

/**
 * Content-addressed media store on OPFS: files are keyed by sha256 so re-uploading
 * the same photo or recording does not duplicate bytes.
 */
export async function createOpfsMediaStore(
  rootName = "memory-scape",
  directoryName = "media",
): Promise<MediaStore> {
  const root = await navigator.storage.getDirectory();
  const directory = (await (
    await (root as unknown as DirectoryHandleLike).getDirectoryHandle(rootName, { create: true })
  ).getDirectoryHandle(directoryName, { create: true })) as DirectoryHandleLike;

  async function readMetadata(sha256: string): Promise<MediaAsset | null> {
    try {
      const handle = await directory.getFileHandle(`${sha256}.json`);
      const file = await handle.getFile();
      const parsed = JSON.parse(await file.text()) as unknown;
      if (typeof parsed !== "object" || parsed === null) return null;
      const record = parsed as Record<string, unknown>;
      const mime = typeof record.mime === "string" ? record.mime : "application/octet-stream";
      const name = typeof record.name === "string" ? record.name : sha256;
      const bytes = typeof record.bytes === "number" ? record.bytes : 0;
      return { sha256, mime, name, bytes };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  return {
    async put(data: Uint8Array, mime: string, name?: string): Promise<MediaAsset> {
      const sha256 = await sha256Hex(data);
      const file = await directory.getFileHandle(sha256, { create: true });
      const writable = await file.createWritable();
      await writable.write(new Uint8Array(data));
      await writable.close();

      const metadata = { mime, name: name ?? sha256, bytes: data.byteLength };
      const metaFile = await directory.getFileHandle(`${sha256}.json`, { create: true });
      const metaWritable = await metaFile.createWritable();
      await metaWritable.write(JSON.stringify(metadata));
      await metaWritable.close();

      return { sha256, mime, bytes: data.byteLength, name: metadata.name };
    },

    async get(sha256: string): Promise<Blob | null> {
      try {
        const handle = await directory.getFileHandle(sha256);
        const file = await handle.getFile();
        const metadata = await readMetadata(sha256);
        return new Blob([await file.arrayBuffer()], {
          type: metadata?.mime ?? "application/octet-stream",
        });
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },

    async metadata(sha256: string): Promise<MediaAsset | null> {
      const metadata = await readMetadata(sha256);
      if (metadata === null) return null;
      try {
        const handle = await directory.getFileHandle(sha256);
        const file = await handle.getFile();
        return { ...metadata, bytes: file.size };
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },

    async list(): Promise<string[]> {
      const keys: string[] = [];
      for await (const key of directory.keys()) {
        if (!key.endsWith(".json")) keys.push(key);
      }
      return keys.sort();
    },

    async remove(sha256: string): Promise<void> {
      for (const name of [sha256, `${sha256}.json`]) {
        try {
          await directory.removeEntry(name);
        } catch (error) {
          if (!isNotFound(error)) throw error;
        }
      }
    },
  };
}
