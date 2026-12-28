// SPDX-License-Identifier: MIT
// WP-A 圖片儲存層（IndexedDB 存真圖，伊森 2026-12-28 拍板）
// 設計：blob 本體存 IndexedDB；Workspace 只存 ShotImage 紀錄（blobKey／contentHash）。
// resolveImageUrl 是同步函式：blob 需先以 preloadImageUrl 預載成 object URL 快取；
// 換圖／刪圖時 revokeImageUrl／deleteImage 會回收舊 object URL，避免外洩。
// IndexedDB 不可用（非瀏覽器環境、隱私模式封鎖等）時明確拋 ImageStoreUnavailableError，
// 不靜默假裝存好。WP-B／C／D 原件換入時沿用此層，不另建儲存。

import { hashString } from "../core/compiler.ts";

export class ImageStoreUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageStoreUnavailableError";
  }
}

// blob 後端介面：正式環境用 IndexedDbBlobBackend；測試以 MemoryBlobBackend 注入。
export interface BlobBackend {
  put(key: string, blob: Blob): Promise<void>;
  get(key: string): Promise<Blob | undefined>;
  delete(key: string): Promise<void>;
}

const DB_NAME = "oss-node-editor";
const DB_VERSION = 1;
const STORE_NAME = "images";

export class IndexedDbBlobBackend implements BlobBackend {
  private dbPromise?: Promise<IDBDatabase>;

  private open(): Promise<IDBDatabase> {
    if (typeof indexedDB === "undefined") {
      return Promise.reject(
        new ImageStoreUnavailableError("IndexedDB 不可用：目前環境沒有 indexedDB，圖片無法存入本地儲存"),
      );
    }
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(STORE_NAME)) {
            req.result.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () =>
          reject(new ImageStoreUnavailableError(`IndexedDB 開啟失敗：${req.error?.message ?? "未知錯誤"}`));
        req.onblocked = () =>
          reject(new ImageStoreUnavailableError("IndexedDB 被其他分頁封鎖，無法開啟圖片儲存"));
      });
    }
    return this.dbPromise;
  }

  private async run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const req = fn(tx.objectStore(STORE_NAME));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () =>
        reject(new ImageStoreUnavailableError(`IndexedDB 讀寫失敗：${req.error?.message ?? "未知錯誤"}`));
    });
  }

  async put(key: string, blob: Blob): Promise<void> {
    await this.run("readwrite", (store) => store.put(blob, key));
  }

  async get(key: string): Promise<Blob | undefined> {
    const result = await this.run<Blob | undefined>("readonly", (store) => store.get(key) as IDBRequest<Blob | undefined>);
    return result;
  }

  async delete(key: string): Promise<void> {
    await this.run("readwrite", (store) => store.delete(key));
  }
}

// 記憶體後端：node 測試與無 IndexedDB 環境的邏輯驗證用，不冒充正式儲存。
export class MemoryBlobBackend implements BlobBackend {
  private map = new Map<string, Blob>();
  async put(key: string, blob: Blob): Promise<void> {
    this.map.set(key, blob);
  }
  async get(key: string): Promise<Blob | undefined> {
    return this.map.get(key);
  }
  async delete(key: string): Promise<void> {
    this.map.delete(key);
  }
  has(key: string): boolean {
    return this.map.has(key);
  }
}

export interface PutImageResult {
  blobKey: string;
  contentHash: string;
}

async function computeContentHash(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const digest = await subtle.digest("SHA-256", buf);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  // 無 WebCrypto 的環境退回文字雜湊（仍可判定內容異同，但不冒充 SHA-256）
  const bytes = new Uint8Array(buf);
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return `cyrb53:${hashString(text)}`;
}

let keySeq = 0;

export class ImageStore {
  private urlCache = new Map<string, string>();
  private backend: BlobBackend;

  constructor(backend: BlobBackend) {
    this.backend = backend;
  }

  async putImage(blob: Blob): Promise<PutImageResult> {
    if (!(blob instanceof Blob) || blob.size === 0) {
      throw new ImageStoreUnavailableError("putImage 收到空 blob，拒絕存入（不建立假紀錄）");
    }
    const contentHash = await computeContentHash(blob);
    keySeq += 1;
    const blobKey = `blob-${contentHash.slice(0, 16)}-${Date.now().toString(36)}-${keySeq}`;
    await this.backend.put(blobKey, blob);
    return { blobKey, contentHash };
  }

  async getImage(blobKey: string): Promise<Blob | undefined> {
    return this.backend.get(blobKey);
  }

  // 以指定 key 寫入 blob（seed 資料落地用）：已存在就不覆寫。
  async ensureImage(blobKey: string, blob: Blob): Promise<void> {
    const existing = await this.backend.get(blobKey);
    if (!existing) await this.backend.put(blobKey, blob);
  }

  async deleteImage(blobKey: string): Promise<void> {
    this.revokeImageUrl(blobKey);
    await this.backend.delete(blobKey);
  }

  // 同步簽名：只查已預載的 object URL 快取，未預載回 undefined（由呼叫端先 preload）。
  resolveImageUrl(blobKey: string): string | undefined {
    return this.urlCache.get(blobKey);
  }

  // 把 blob 預載成 object URL 並快取；blob 不存在回 undefined，不造假 URL。
  async preloadImageUrl(blobKey: string): Promise<string | undefined> {
    const cached = this.urlCache.get(blobKey);
    if (cached) return cached;
    const blob = await this.backend.get(blobKey);
    if (!blob) return undefined;
    const url = URL.createObjectURL(blob);
    this.urlCache.set(blobKey, url);
    return url;
  }

  revokeImageUrl(blobKey: string): void {
    const url = this.urlCache.get(blobKey);
    if (url) {
      URL.revokeObjectURL(url);
      this.urlCache.delete(blobKey);
    }
  }
}

let defaultStore: ImageStore | undefined;

// 正式環境單例：IndexedDB 後端。IndexedDB 不可用時，實際 put/get 會拋 ImageStoreUnavailableError。
export function getDefaultImageStore(): ImageStore {
  if (!defaultStore) defaultStore = new ImageStore(new IndexedDbBlobBackend());
  return defaultStore;
}

// 最小真 blob（1x1 透明 PNG）：seed／demo 資料建立真實 ShotImage 紀錄時用，
// 讓 demo 的 blobKey 在 IndexedDB 裡查得到本體，不留假 id。
export function tinyPngBlob(): Blob {
  const base64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: "image/png" });
}
