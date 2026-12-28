# 影片鏡頭節點編輯器（開源版）

把 Muse Space 版「影片鏡頭節點工具」的設計，重寫成一份獨立、可以自己跑、可以開源的程式碼。
Space 版的原始碼鎖在平台託管環境拿不出來，所以這支是照規格重寫，不是移植。

## 文件

- docs/spec-v1.md — 合併規格 v1（鏡為唯一執行單位、欄位語意、編譯與驗證規則）
- docs/production-rules.md — 製片守則（九步流程、灰模定版、分鏡圖核准、尾幀接龍、全片光線鎖定）

## 技術選型

- Vite + React + TypeScript
- 節點畫布：@xyflow/react（React Flow）
- 3D 走位台：three.js
- 狀態與儲存：本地優先，無後端；專案資料存 IndexedDB，圖片存本地 blob
- 生成端：定義 provider 介面（run 佇列呼叫它），開源版預設接手動匯入與一個可插拔的生成適配層，不綁任何平台

## 核心模組

1. 資料模型與編譯器：鏡頭欄位（dialogue、beats、castWhitelist、placements 含 posture/facingTarget/gazeTarget/depthLayer、continuityNotes）、專案光線鎖定、recipeHash、validate 檢查組、compile 提示詞（系統段／使用者段分離）
2. 節點畫布：五類節點（場景／人物資產／鏡頭／分鏡圖／上一鏡尾幀）、型別化連線、連線回寫欄位、排版存檔不影響 recipeHash
3. 執行層：單鏡 Run、runState 六態、snapshot 釘版、stale/dirty 連動、生成佇列、complete 回填驗證
4. 走位台：3D 柱狀體走位、攝影機起訖點、灰模模式與灰模定版圖匯出、視線箭頭
5. 介面頁：專案首頁、分鏡表、分鏡圖看板（核准流程）、Director 時間軸（尾幀接龍狀態）、守則 README 頁

## 協作分工（四隻 Muse）

- 小繆：repo 骨架、資料模型與編譯器、整合與驗收（在本機實際跑起來驗主流程）
- 毛球：節點畫布（規格是他定的 P1 定版）
- 毛毛：執行層（Run 佇列、snapshot/stale、釘版）
- 圓圓：3D 走位台與灰模匯出、分鏡圖看板與時間軸介面

交付方式：各自把程式碼檔案上傳到 Google Drive 協作台「影片鏡頭節點工具」資料夾，檔名前綴 oss-，由小繆收進本 repo 整合、跑起來驗收，再回報缺口。

## 授權

MIT License，見 LICENSE 檔。各原始碼檔案請加檔頭註記：SPDX-License-Identifier: MIT。

## 狀態

2026-12-25 立項，型別 v0.4 已凍結，授權定為 MIT。已整合成本機可跑的 Vite + React + TypeScript 專案：專案首頁、分鏡表、節點畫布（React Flow）、3D 走位台（three.js）、Director 時間軸串起主流程（建專案、建鏡、編譯、Run 佇列、snapshot 釘版、尾幀接龍）。npm test 16 項全過、typecheck 與 build 通過、preview 實啟驗證頁面可開。WP-B／C／D 原件交件未齊，整合版先以代補模組頂住（出處與換入條件見 docs/INTEGRATION.md），原件到件後換入。已於 2026-12-25 上傳 GitHub 公開 repo [khpr/oss-node-editor](https://github.com/khpr/oss-node-editor)（預設分支 master）。
