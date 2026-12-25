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

## GitHub 上傳狀態

本機 `gh auth status`：尚未登入任何 GitHub 主機，repo 也沒有 remote，所以還沒推送。
repo 已準備到可一鍵推送的狀態。伊森完成 GitHub 授權後，任選一種：

1. 在終端機跑 `gh auth login` 完成登入，再跑：
   `gh repo create oss-node-editor --public --source=. --remote=origin --push`
2. 或在 GitHub 網站先建一個公開空 repo，再跑：
   `git remote add origin <repo-url> && git push -u origin master`
