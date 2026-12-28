// SPDX-License-Identifier: MIT
// WP-A 資料模型 v0.3（小繆）— 四包共用的型別契約
// v0.2：RunState 對齊 WP-C 定版六態（含 dirty、不含 stale）；stale 只用於尾幀連結狀態。
// v0.3：採納 WP-C 審查建議——Snapshot 補核准與 pin 資訊、Shot 補 approvedSnapshotId／
// greymodelApproved／tailframeStatus、Request 與 Result 補 provider 追蹤欄位、Asset 補 contentHash。
// v0.4：採納 WP-B 審查建議——Shot 補 prevShotId／tailframeSnapshotId、DialogueLine 補
// id／language／subtitle／起訖秒／onScreen／needsReview／offscreenRefIds。
// 規則：語意資料與排版資料分開存；排版（layout）永遠不進 recipeHash。

export type ID = string;

export interface LightingLock {
  timeOfDay: string;        // 例：黃昏金色時刻
  colorTemperature: string; // 例：暖金色調
  keyLightDirection: string; // 例：左後方低角度
  palette: string;          // 例：金黃＋深藍
}

export interface Project {
  id: ID;
  name: string;
  customPrompt: string;          // 專案層鎖定文字（造型、地理、風格）
  lightingLock?: LightingLock;   // 全片光線鎖定，compile 帶入每一鏡
  createdAt: string;
  updatedAt: string;
}

export type AssetKind = "character" | "scene" | "prop" | "style";

export interface Asset {
  id: ID;
  projectId: ID;
  kind: AssetKind;
  name: string;
  description: string;
  heightCm?: number;        // character 用，最小 50
  coverImageId?: ID;        // 定版圖（資產封面）
  contentHash?: string;     // 資產內容雜湊，cast 變更要能被 recipeHash 測出
}

export type DepthLayer = "fore" | "mid" | "back";
export type Posture = "standing" | "sitting" | "lying" | "crouching" | "walking" | "jumping";

export interface Placement {
  refId: string;            // 資產 id，或場內 prop 的本地 id（如 "car"）
  x: number;
  z: number;
  rotationY: number;        // 度
  posture: Posture;
  facingTarget?: string;    // refId 或 "camera"
  gazeTarget?: string;      // refId 或 "camera"
  depthLayer: DepthLayer;
}

export interface PropInstance {
  localId: string;          // 場內 id，供 facing/gaze 參照
  label: string;
  type: "table" | "sofa" | "chair" | "box" | "wall" | "other";
  x: number;
  z: number;
  rotationY: number;
  scale: number;
}

export interface DialogueLine {
  id: ID;
  speakerRefId: string;
  text: string;
  delivery?: string;        // 例：氣音、OS 內心獨白
  language?: string;        // 例：zh-TW
  subtitle?: string;        // 字幕文字，未填則同 text
  startSec?: number;        // 鏡內起訖秒
  endSec?: number;
  onScreen: boolean;        // 說話者是否在畫面內
  needsReview?: boolean;    // 對白與站位對不上等情況，標記待人工確認
  offscreenRefIds?: string[]; // 畫外音指向的對象
}

export type ContinuityNoteType = "wardrobe" | "wet-dry" | "position" | "endframe" | "other";

export interface ContinuityNote {
  type: ContinuityNoteType;
  text: string;
}

export interface CameraSpec {
  shotSize: string;         // 例：全景、中景、近景、特寫
  focalLengthMm: number;
  moveType: "fixed" | "push" | "pull" | "truck" | "follow" | "ots" | "orbit" | "crane" | "pan";
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
  lookAt: { x: number; y: number; z: number };
}

export type RunState = "idle" | "dirty" | "queued" | "running" | "done" | "failed";

export interface Shot {
  id: ID;
  projectId: ID;
  order: number;
  prevShotId?: ID;          // 上一鏡，畫布接龍邊的明確連結（與 order 並存）
  title: string;
  durationSec: number;
  camera: CameraSpec;
  sceneAssetId?: ID;
  styleAssetId?: ID;
  castWhitelist: string[];  // 空陣列 = 以 placements 自動帶入
  placements: Placement[];
  props: PropInstance[];
  dialogue: DialogueLine[];
  beats: string[];
  continuityNotes: ContinuityNote[];
  lighting?: string;        // 單鏡補充，不得牴觸專案 lightingLock
  customPrompt: string;
  // 執行狀態（WP-C 管轄）
  runState: RunState;
  recipeHash?: string;
  snapshotId?: ID;          // 最新完成版 snapshot
  approvedSnapshotId?: ID;  // 已核准版 snapshot，與最新完成版分開
  // 圖片參照（WP-D 管轄顯示）
  storyboardImageId?: ID;
  storyboardApproved: boolean;
  greymodelImageId?: ID;
  greymodelGeometryHash?: string;
  greymodelStatus?: GreymodelStatus; // 灰模圖是否仍對應目前幾何；核准前必須為 current
  greymodelApproved: boolean;
  tailframeImageId?: ID;    // 本鏡產出的尾幀，供下一鏡銜接
  tailframeSnapshotId?: ID; // 這張尾幀出自哪個 snapshot
  tailframeStatus: TailframeLinkStatus; // 本鏡與上一鏡尾幀的接龍狀態
}

export type ShotImageKind = "still" | "storyboard" | "greymodel" | "tailframe" | "result";

// 灰模圖與目前走位幾何的對應狀態：匯出當下為 current；語意變更（recipeHash 變動）後轉 stale
export type GreymodelStatus = "current" | "stale";

export interface ShotImage {
  id: ID;
  shotId: ID;
  kind: ShotImageKind;
  blobKey: string;          // 本地 blob 儲存鍵（IndexedDB imageStore）
  contentHash?: string;     // blob 內容雜湊，核准與換圖判定用
  geometryHash?: string;    // greymodel 專用：匯出當下的走位幾何雜湊
  sourceResultId?: ID;      // tailframe 的來源 result
  createdAt: string;
}

export interface Snapshot {
  id: ID;
  shotId: ID;
  recipeHash: string;
  outputImageId?: ID;
  outputHash?: string;
  inputPins: string[];      // 上游 snapshot id 與資產 contentHash 清單
  completedAt: string;
  approvedAt?: string;      // 核准與完成分開記錄，取消核准清此欄
}

export type TailframeLinkStatus = "linked" | "missing" | "stale";

export interface GenerationRequest {
  id: ID;
  shotId: ID;
  purpose: "video" | "storyboard" | "still";
  systemPrompt: string;     // 系統段（鎖定、銜接、守則）
  userPrompt: string;       // 使用者段（本鏡內容）
  recipeHash: string;
  state: "pending" | "running" | "completed" | "failed" | "cancelled";
  createdBy: string;
  createdAt: string;
  idempotencyKey?: string;  // 防重複送出
  providerId?: string;      // 指定的生成端 provider
  referenceImageIds: ID[];  // 本次生成帶的參考圖（分鏡圖、尾幀等）
  params?: Record<string, string | number | boolean>;
}

export interface GenerationResult {
  id: ID;
  shotId: ID;
  requestId?: ID;
  mediaKind: "image" | "video";
  blobKey?: string;
  note: string;
  score: number;            // 0-5
  createdAt: string;
  assetHash?: string;
  seed?: number;
  providerJobId?: string;
}

// 排版資料：與語意分開存，變更不影響 recipeHash
export interface CanvasLayout {
  projectId: ID;
  nodePositions: Record<string, { x: number; y: number }>;
}
