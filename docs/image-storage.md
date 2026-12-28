# 圖片儲存層設計（WP-A，2026-12-28）

伊森 2026-12-28 拍板：圖片層用 IndexedDB 存真圖，不用字串佔位 id。
本文件是 WP-B／C／D 原件換入時的共同基準：三包沿用此層，不另建儲存。

## 分工：紀錄與本體分開

- **紀錄（語意層）**：`Workspace.images: ShotImage[]`（`src/core/types.ts` 的 v0.4 `ShotImage`，
  本次補 `contentHash`／`geometryHash` 欄位）。紀錄跟著 Workspace 走 localStorage 持久化，
  進得了 recipeHash 與核准判定。
- **本體（blob 層）**：圖片 bytes 存 IndexedDB（`src/storage/imageStore.ts`），
  以 `ShotImage.blobKey` 對應。Workspace 不存 base64、不存 data URL。

## imageStore API

| 函式 | 說明 |
|---|---|
| `putImage(blob)` | 存入新 blob，回 `{ blobKey, contentHash }`（SHA-256；無 WebCrypto 時退回 cyrb53 並標前綴）。空 blob 直接拒存 |
| `getImage(blobKey)` | 取回 blob，不存在回 `undefined` |
| `deleteImage(blobKey)` | 刪 blob 並 revoke 其 object URL |
| `preloadImageUrl(blobKey)` | 非同步：把 blob 預載成 object URL 並快取；不存在回 `undefined`，不造假 URL |
| `resolveImageUrl(blobKey)` | **同步**簽名（圓圓整合提醒）：只查已預載快取，渲染前須先 preload |
| `revokeImageUrl(blobKey)` | 回收 object URL；換圖／刪圖路徑必須呼叫，避免外洩 |
| `ensureImage(blobKey, blob)` | 以指定 key 補寫（seed 資料落地用），已存在不覆寫 |

後端以 `BlobBackend` 介面抽象：正式環境 `IndexedDbBlobBackend`（db `oss-node-editor`、
store `images`）；測試注入 `MemoryBlobBackend`。
**IndexedDB 不可用時拋 `ImageStoreUnavailableError`**（開啟失敗、被封鎖、環境無 indexedDB），
不靜默假裝存好；UI 層接到錯誤要顯示給使用者。

## 狀態操作（src/state/ops.ts，純函式）

- `addImage(ws, { shotId, kind, blobKey, contentHash?, geometryHash?, sourceResultId?, now })`：
  建紀錄並把鏡的對應欄位指過去（storyboard／greymodel／tailframe）。
  同鏡同用途已有圖＝換圖：舊紀錄自集合移除並回傳 `replaced`（呼叫端負責刪其 blob＋revoke）、
  舊核准一律撤銷；greymodel 換圖後 `greymodelStatus` 為 `current`。
- `removeImage(ws, imageId)`：移除紀錄；鏡欄位若正指著它，一併清除並撤銷對應核准。
- Run 完成時尾幀也走 `addImage` 建真實紀錄（blobKey 來自 GenerationResult），不再寫佔位 id。

## 核准規則（src/core/imageApproval.ts，看板唯一寫入）

核准不再只驗 id 字串存在，必須在 `images` 集合查得到真實紀錄。原因碼比照 WP-C 原檔風格：

| 原因碼 | 條件 |
|---|---|
| `missingImageId` | 鏡上沒有圖片 id |
| `imageRecordNotFound` | images 集合查不到紀錄（佔位／假 id 在此擋下） |
| `imageShotMismatch` | 紀錄存在但屬於別支鏡 |
| `imageKindMismatch` | 紀錄用途不對 |
| `greymodelNotCurrent` | 灰模另需 `greymodelStatus === "current"` |

- 分鏡核准：`approveStoryboard`／`setStoryboardApproved`（ops）；看板 checkbox 啟用條件
  同步改為 `checkStoryboardApproval` 通過，未通過顯示原因。
- 灰模核准：`approveGreymodel`／`setGreymodelApproved`；灰模匯出（走位台）只建紀錄、
  一律未核准，核准只由看板寫入。
- 灰模 stale：語意變更經 `touchShot` 且 recipeHash 與舊版不同時，有灰模圖的鏡
  `greymodelStatus` 轉 `stale` 並撤銷灰模核准，須重新匯出才回到 `current`。

## seed／demo 資料

`seedDemo` 的兩張分鏡圖都建有真實 ShotImage 紀錄（blobKey `seed/storyboard-shot-1/2`），
blob 本體（1x1 透明 PNG，`tinyPngBlob()`）由 App 啟動時以 `ensureImage` 寫入 IndexedDB，
不留假 id。舊版 localStorage 工作區載入時以 `emptyWorkspace` 補齊 `images` 預設值。

## 換入注意事項（WP-B／C／D）

- 畫布（WP-B）連線永不寫核准旗標的規則不變；圖片顯示走 `resolveImageUrl`，
  渲染前先 `preloadImageUrl`。
- 執行層（WP-C）核准檢查請改呼叫 `checkStoryboardApproval`／`checkGreymodelApproval`
  或 ops 的 approve 路徑，不要再自寫 id 存在判斷；毛毛原檔的原因碼與此表一致。
- 走位台（WP-D）灰模匯出回傳 blob／dataUrl 後，由整合端 `putImage`＋`addImage`
  落地（App 已接好）；匯出端不寫 `greymodelApproved`，與定版一致。
- 刪除或換圖的 UI 路徑記得呼叫 `deleteImage` 回收 blob 與 object URL。

## 已知限制

- IndexedDB 後端在 node 測試環境無法真跑（無 indexedDB 全域）：儲存邏輯以
  `MemoryBlobBackend` mock 驗證，IndexedDB 後端只驗「不可用時明確報錯」；
  真實瀏覽器內的 IndexedDB 讀寫尚未實機驗證。
- Workspace 紀錄（localStorage）與 blob（IndexedDB）是兩邊儲存：清 localStorage 不清 blob，
  反之亦然；孤兒 blob 的定期清理未做。
