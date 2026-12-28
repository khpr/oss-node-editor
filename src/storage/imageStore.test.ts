// SPDX-License-Identifier: MIT
// WP-A 圖片儲存層測試：IndexedDB 在 node 環境跑不了，邏輯以 MemoryBlobBackend 注入驗證；
// IndexedDB 後端只驗「不可用時明確報錯」這一條（node 無 indexedDB 全域，正好命中）。
import assert from "node:assert/strict";
import test from "node:test";
import {
  ImageStore,
  ImageStoreUnavailableError,
  IndexedDbBlobBackend,
  MemoryBlobBackend,
  tinyPngBlob,
} from "./imageStore.ts";

test("put/get 來回：blob 內容一致、contentHash 穩定", async () => {
  const store = new ImageStore(new MemoryBlobBackend());
  const blob = tinyPngBlob();
  const put = await store.putImage(blob);
  assert.ok(put.blobKey.startsWith("blob-"));
  assert.ok(put.contentHash.length >= 32);
  const back = await store.getImage(put.blobKey);
  assert.ok(back);
  assert.equal(back!.size, blob.size);
  assert.equal(back!.type, "image/png");
  const put2 = await store.putImage(tinyPngBlob());
  assert.equal(put2.contentHash, put.contentHash);
});

test("空 blob 拒存：不建立假紀錄", async () => {
  const store = new ImageStore(new MemoryBlobBackend());
  await assert.rejects(() => store.putImage(new Blob([])), ImageStoreUnavailableError);
});

test("resolveImageUrl 同步簽名：預載後查得到、刪圖後 revoke", async () => {
  const store = new ImageStore(new MemoryBlobBackend());
  const put = await store.putImage(tinyPngBlob());
  assert.equal(store.resolveImageUrl(put.blobKey), undefined); // 未預載
  const url = await store.preloadImageUrl(put.blobKey);
  assert.ok(url && url.startsWith("blob:"));
  assert.equal(store.resolveImageUrl(put.blobKey), url);
  await store.deleteImage(put.blobKey);
  assert.equal(store.resolveImageUrl(put.blobKey), undefined); // 已 revoke
  assert.equal(await store.getImage(put.blobKey), undefined);
});

test("預載不存在的 key：回 undefined，不造假 URL", async () => {
  const store = new ImageStore(new MemoryBlobBackend());
  assert.equal(await store.preloadImageUrl("blob-nope"), undefined);
  assert.equal(store.resolveImageUrl("blob-nope"), undefined);
});

test("IndexedDB 不可用時明確報錯（node 環境無 indexedDB）", async () => {
  const backend = new IndexedDbBlobBackend();
  await assert.rejects(() => backend.put("k", tinyPngBlob()), ImageStoreUnavailableError);
  await assert.rejects(() => backend.get("k"), ImageStoreUnavailableError);
});
