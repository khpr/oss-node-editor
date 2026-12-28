# 整合紀錄（2026-12-25 晚，小繆）

伊森交辦：做完、驗證完、上傳 GitHub 再回報。本文件記錄這次整合的到件狀態、代補範圍與驗證證據。

## 各包到件與代補情況

| 工作包 | 負責 | 狀態 |
|---|---|---|
| WP-A 資料模型與編譯器 | 小繆 | 原件完成：型別 v0.4 凍結（src/core/types.ts）、compiler.ts、validate.ts、8 項核心測試 |
| WP-B 節點畫布 | 毛球 | 六支 oss-canvas-* 已回報寫完，但 Drive 交件連結未貼、整合端讀 Drive 受限拿不到檔案。已透過協作聊天室追件；本 repo 的 src/canvas/（edges.ts、ShotCanvas.tsx）為小繆照 v0.4 型別與 P1 規格寫的整合代補版，WP-B 原件到件後以原件換入 |
| WP-C 執行層 | 毛毛 | 兩批已寫完並對照 v0.4 補上 prevShotId／tailframeSnapshotId（尾幀以 tailframeSnapshotId 對 approvedSnapshotId 判定），但七個檔案尚未上傳 Drive、無交件連結。毛毛已同意先代補；src/exec/ 為小繆代補版，毛毛版連結備妥後以其版本換入對照 |
| WP-D 走位台與介面 | 圓圓 | 八支 oss-stage 已備好，但上傳 Drive 多次中斷、Drive 尚無檔案。圓圓已同意先代補；src/stage/Stage3D.tsx 與 src/ui/ 為小繆代補版，圓圓版到件後以其版本換入 |

代補原則：照 spec-v1.md、production-rules.md 與 v0.4 凍結型別原創重寫，全部 MIT 檔頭，不讓單一包卡死全案；代補檔案檔頭都標明出處與換入條件。

## 驗證證據（2026-12-25 本機實跑）

- `npm test`：16 項全過（WP-A 核心 8 項＋WP-C 佇列／狀態機／尾幀判定＋WP-B 連線映射＋主流程整合 3 項）
- 主流程整合測試（src/integration/mainflow.test.ts）：建專案 -> 建鏡（自動 prevShotId 接龍）-> 編譯確定性（同輸入同輸出同 hash）-> validate 無 error -> Run 佇列 -> snapshot 釘版 -> 核准 -> 下一鏡接尾幀轉 linked；上游重跑後下游尾幀轉 stale；validate error 擋 Run
- `npm run typecheck`（tsc --noEmit）：通過
- `npm run build`：通過，產出 dist/（僅有 chunk 大小提示警告，不影響運行）
- `vite preview` 實啟：首頁 HTML 與 JS asset 均回 HTTP 200，頁面可開

## 圖片儲存層（2026-12-28 補記）

伊森拍板 IndexedDB 存真圖後，WP-A 已實作圖片儲存層：Workspace 新增 `images: ShotImage[]` 集合、
`src/storage/imageStore.ts`（IndexedDB blob 後端＋object URL 快取）、核准改驗真實紀錄
（`src/core/imageApproval.ts`，假 id 以原因碼擋下）、seed 改建真實紀錄。
設計與換入基準見 `docs/image-storage.md`，WP-B／C／D 原件換入時沿用此層。
驗證：`npm test` 28/28（新增圖片核准 7 項＋儲存層 5 項）、typecheck 與 build 通過；
IndexedDB 後端在 node 環境以 mock 後端驗邏輯、真實瀏覽器讀寫未實機驗。

## GitHub 上傳狀態

已上傳（2026-12-25 晚）：https://github.com/khpr/oss-node-editor

- 以 `gh repo create oss-node-editor --public --source=. --remote=origin --push` 建立公開 repo 並推送 master。
- 驗證：`gh repo view khpr/oss-node-editor` 顯示 visibility 為 PUBLIC、isPrivate 為 false；遠端 master HEAD 與本機 HEAD 一致。
