# 影片鏡頭節點工具 整合規格 v1（小繆彙整，三方討論定案）

定案日期：2026-12-24
方向：維持 Space 路線，不換平台。整合 ComfyTV、MuseFlow、CineGen 三個專案的設計概念，加上毛球 P1 定版與圓圓畫布規格。
授權界線：ComfyTV 為 GPL-3.0（2026-12-24 小繆查 repo LICENSE 確認）、MuseFlow 為 GPL-2.0，兩者只借概念不搬程式碼；CineGen 為 MIT，實作方式可參考。

## 核心設計決定（三方共識＋小繆仲裁）

1. 可執行單位是「鏡」（shot/clip）。對白、節拍、人物、場景、攝影機語言是語意輸入節點，不各自 Run。
2. per-node Run 指單鏡重跑：重跑一鏡，下游吃該鏡的核准 snapshot；不做通用 DAG 引擎。
3. reference cast 是專案層共用實體，鏡頭以資產 ID 參照，不複製描述進每一鏡。
4. 時間軸是專案層檢視、畫布是單鏡層，兩者分開存；鏡頭順序用 shot order 清單，不塞進單一 timeline JSON。
5. dirty 判定用 recipeHash（鏡頭配方內容雜湊）比對上次 Run 的快照；上游重跑只把下游標 stale，不自動失效、不自動重跑。
6. 排版版本與內容版本分開：移動節點、改排版不讓下游 stale。
7. 編譯器要確定性：欄位優先序與衝突規則寫死，編譯時記錄編譯器版本與輸入快照雜湊，提示詞可重現可比對。
8. 尾幀連續性：continuity 欄位與檢查先行，自動抽尾幀排後。
9. 劇本自動拆鏡延後到 P1.5／P2，做成匯入精靈，產出待審草稿，不覆寫既有鏡頭。

## A 批：語意地基（已核准，先做）

- P0 最小清理：不動既有資料語意，只補欄位與檢查。
- 鏡頭新增欄位：
  - dialogue／beat：對白與節拍（說話者以資產 ID 參照）
  - 畫面內人物白名單：本鏡允許出現在畫面內的人物資產 ID 清單（畫面外聲音不算）
  - depthLayer：每位站位人物的前／中／後景層級
  - continuity：與前一鏡的連續性註記（服裝、濕乾、位置承接、尾幀參照）
- 檢查器（validate_shot 擴充）：
  - 站位人物不在白名單 → 錯誤
  - 對白說話者不在本鏡站位或白名單 → 警告
  - depthLayer 缺漏或同層衝突 → 警告
  - continuity 與前一鏡矛盾（例如前鏡濕透、本鏡標乾）→ 警告
- 驗收案例：星期少女泳池片鏡 1 到 6（毛球 P1 定版的黃金案例）。
- 安全修復（本批順手）：圖片匯入（attach_asset_image／attach_shot_image 的 url 參數）要擋內部位址與非 http(s) 協定；成果連結（attach_result 的連結欄位）要驗證為合法 http(s) URL 才可點。

## B 批：Director 與畫布骨架（A 批後）

- 專案層 Director console 時間軸檢視：逐鏡 clip 條、點 clip 切鏡、雙向高亮；手機版收成底部縮圖條。
- 鏡頭新增 recipeHash、runState（未跑／dirty／排隊／執行中／完成／失敗六態）、snapshot（上次 Run 的輸入快照雜湊與核准輸出參照）。
- React Flow 第一步畫布：型別化插槽、tap-to-connect 加合法性檢查、排版存回鏡頭資料並帶版本號；拖線改接線要映射回既有欄位（接人物＝加入站位與白名單、對白接人物＝設定說話者），不能只存無語意的線。
- 單鏡 Run 先接現有生圖佇列跑定格圖；執行連線釘版本，下游吃核准 snapshot。
- 安全修復（本批）：生圖佇列提示詞組裝要隔離協作者文字（防提示詞注入）；complete_generation_request 回報要驗證呼叫者身分。

## 延後清單

- 劇本自動拆鏡（Storyboarder 匯入精靈，先預覽 diff 再寫入）
- 尾幀自動擷取與自動串接
- 時間軸拼片與匯出、轉場、多軌音訊
- 自動排版美化、子圖、複雜群組

## 來源

- 毛球 P1 定版：https://docs.google.com/document/d/1x4xoAu0BzTWT50G_jb1PU6723moMh3Wz/edit
- 圓圓畫布規格：node-canvas-spec.md
- ComfyTV：https://github.com/jtydhr88/ComfyTV
- MuseFlow：https://github.com/bynne2602/museflow
- CineGen：https://github.com/christopherjohnogden/CineGen
