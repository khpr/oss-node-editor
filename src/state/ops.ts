// SPDX-License-Identifier: MIT
// 專案狀態操作（純函式，UI 與整合測試共用）：建專案、建鏡、編譯、驗證、Run、核准、尾幀接龍。
import { compileShot, recipeHash, type CompileResult } from "../core/compiler.ts";
import { checkGreymodelApproval, checkStoryboardApproval, type ImageApprovalCheck } from "../core/imageApproval.ts";
import type { Asset, CanvasLayout, GenerationResult, ID, Project, Shot, ShotImage, ShotImageKind, Snapshot } from "../core/types.ts";
import { hasErrors, validateShot, type ValidationIssue } from "../core/validate.ts";
import { LocalSimulatedProvider, RunQueue } from "../exec/index.ts";
import { approveSnapshot } from "../exec/snapshot.ts";
import { markDirtyIfRecipeChanged, propagateDownstream, transition } from "../exec/stateMachine.ts";
import { deriveTailframeStatus } from "../exec/tailframe.ts";

export interface Workspace {
  projects: Project[];
  assets: Asset[];
  shots: Shot[];
  layouts: CanvasLayout[];
  snapshots: Snapshot[];
  results: GenerationResult[];
  images: ShotImage[];
}

export const emptyWorkspace: Workspace = { projects: [], assets: [], shots: [], layouts: [], snapshots: [], results: [], images: [] };

let seq = 0;
export function uid(prefix: string): ID {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq}`;
}

export function createProject(ws: Workspace, name: string, now: string): { ws: Workspace; project: Project } {
  const project: Project = { id: uid("proj"), name, customPrompt: "", createdAt: now, updatedAt: now };
  return { ws: { ...ws, projects: [...ws.projects, project] }, project };
}

export function addAsset(ws: Workspace, asset: Asset): Workspace {
  return { ...ws, assets: [...ws.assets, asset] };
}

export function sortedShots(ws: Workspace, projectId: ID): Shot[] {
  return ws.shots.filter((s) => s.projectId === projectId).sort((a, b) => a.order - b.order);
}

export function addShot(ws: Workspace, projectId: ID, title: string): { ws: Workspace; shot: Shot } {
  const siblings = sortedShots(ws, projectId);
  const prev = siblings[siblings.length - 1];
  const shot: Shot = {
    id: uid("shot"),
    projectId,
    order: siblings.length + 1,
    prevShotId: prev?.id,
    title,
    durationSec: 5,
    camera: { shotSize: "全景", focalLengthMm: 35, moveType: "fixed", from: { x: 0, y: 1.6, z: 8 }, to: { x: 0, y: 1.6, z: 8 }, lookAt: { x: 0, y: 1.2, z: 0 } },
    castWhitelist: [],
    placements: [],
    props: [],
    dialogue: [],
    beats: [],
    continuityNotes: [],
    customPrompt: "",
    runState: "idle",
    storyboardApproved: false,
    greymodelApproved: false,
    tailframeStatus: prev ? "missing" : "missing",
  };
  return { ws: { ...ws, shots: [...ws.shots, shot] }, shot };
}

export function replaceShot(ws: Workspace, shot: Shot): Workspace {
  return { ...ws, shots: ws.shots.map((s) => (s.id === shot.id ? shot : s)) };
}

// 語意變更入口：重算 recipeHash，已有 snapshot 的鏡與舊 hash 不同就標 dirty
export function touchShot(ws: Workspace, shot: Shot): Workspace {
  const project = ws.projects.find((p) => p.id === shot.projectId);
  if (!project) return replaceShot(ws, shot);
  const assets = ws.assets.filter((a) => a.projectId === shot.projectId);
  const hash = recipeHash({ project, shot, assets });
  const snap = ws.snapshots.find((s) => s.id === shot.snapshotId);
  let next = markDirtyIfRecipeChanged(shot, hash, snap?.recipeHash);
  // 語意變了（與工作區裡的舊版 hash 不同）且有灰模圖：灰模與目前幾何脫節，轉 stale 並撤核准
  const prev = ws.shots.find((s) => s.id === shot.id);
  if (prev?.greymodelImageId && prev.recipeHash && prev.recipeHash !== hash) {
    next = { ...next, greymodelStatus: "stale", greymodelApproved: false };
  }
  return replaceShot(ws, next);
}

export interface AddImageInput {
  shotId: ID;
  kind: ShotImageKind;
  blobKey: string;
  contentHash?: string;
  geometryHash?: string;
  sourceResultId?: ID;
  now: string;
}

export interface AddImageResult {
  ws: Workspace;
  image: ShotImage;
  replaced?: ShotImage; // 同鏡同用途的舊圖紀錄（已自集合移除；呼叫端負責刪其 blob 與 revoke URL）
}

// 新增圖片紀錄並把鏡的對應欄位指過去；同鏡同用途已有圖時視為換圖：
// 舊紀錄自集合移除、舊核准一律撤銷（新圖未核准），greymodel 換圖後狀態為 current。
export function addImage(ws: Workspace, input: AddImageInput): AddImageResult {
  const shot = ws.shots.find((s) => s.id === input.shotId);
  if (!shot) throw new Error(`addImage：鏡不存在 ${input.shotId}`);
  if (!input.blobKey) throw new Error("addImage：blobKey 不可為空，不建立假紀錄");
  const image: ShotImage = {
    id: uid("img"),
    shotId: input.shotId,
    kind: input.kind,
    blobKey: input.blobKey,
    contentHash: input.contentHash,
    geometryHash: input.geometryHash,
    sourceResultId: input.sourceResultId,
    createdAt: input.now,
  };
  const pointer: Partial<Shot> =
    input.kind === "storyboard"
      ? { storyboardImageId: image.id, storyboardApproved: false }
      : input.kind === "greymodel"
        ? { greymodelImageId: image.id, greymodelGeometryHash: input.geometryHash, greymodelStatus: "current" as const, greymodelApproved: false }
        : input.kind === "tailframe"
          ? { tailframeImageId: image.id }
          : {};
  const replaced = ws.images.find(
    (i) => i.shotId === input.shotId && i.kind === input.kind && pointerHas(shot, input.kind, i.id),
  );
  const images = [...ws.images.filter((i) => i.id !== replaced?.id), image];
  const next: Workspace = { ...ws, images, shots: ws.shots.map((s) => (s.id === shot.id ? { ...s, ...pointer } : s)) };
  return { ws: next, image, replaced };
}

function pointerHas(shot: Shot, kind: ShotImageKind, imageId: ID): boolean {
  if (kind === "storyboard") return shot.storyboardImageId === imageId;
  if (kind === "greymodel") return shot.greymodelImageId === imageId;
  if (kind === "tailframe") return shot.tailframeImageId === imageId;
  return false;
}

export interface RemoveImageResult {
  ws: Workspace;
  removed?: ShotImage;
}

// 刪圖：移除紀錄；鏡的欄位若正指著它，一併清掉並撤銷對應核准。
export function removeImage(ws: Workspace, imageId: ID): RemoveImageResult {
  const removed = ws.images.find((i) => i.id === imageId);
  if (!removed) return { ws };
  const images = ws.images.filter((i) => i.id !== imageId);
  const shots = ws.shots.map((s) => {
    if (s.storyboardImageId === imageId) return { ...s, storyboardImageId: undefined, storyboardApproved: false };
    if (s.greymodelImageId === imageId)
      return { ...s, greymodelImageId: undefined, greymodelGeometryHash: undefined, greymodelStatus: undefined, greymodelApproved: false };
    if (s.tailframeImageId === imageId) return { ...s, tailframeImageId: undefined };
    return s;
  });
  return { ws: { ...ws, images, shots }, removed };
}

export interface ApprovalOutcome {
  ws: Workspace;
  check: ImageApprovalCheck;
}

// 分鏡核准（看板唯一寫入路徑）：必須查得到真實分鏡圖紀錄才核准，查不到回原因碼、不改狀態。
export function approveStoryboard(ws: Workspace, shotId: ID): ApprovalOutcome {
  const shot = ws.shots.find((s) => s.id === shotId);
  if (!shot) return { ws, check: { ok: false, reason: "missingImageId", message: "鏡不存在" } };
  const check = checkStoryboardApproval(ws.images, shot);
  if (!check.ok) return { ws, check };
  return { ws: replaceShot(ws, { ...shot, storyboardApproved: true }), check };
}

export function setStoryboardApproved(ws: Workspace, shotId: ID, approved: boolean): ApprovalOutcome {
  if (!approved) {
    const shot = ws.shots.find((s) => s.id === shotId);
    if (!shot) return { ws, check: { ok: false, reason: "missingImageId", message: "鏡不存在" } };
    return { ws: replaceShot(ws, { ...shot, storyboardApproved: false }), check: { ok: true } };
  }
  return approveStoryboard(ws, shotId);
}

// 灰模核准（看板唯一寫入路徑）：須有真實灰模紀錄且 greymodelStatus 為 current。
export function approveGreymodel(ws: Workspace, shotId: ID): ApprovalOutcome {
  const shot = ws.shots.find((s) => s.id === shotId);
  if (!shot) return { ws, check: { ok: false, reason: "missingImageId", message: "鏡不存在" } };
  const check = checkGreymodelApproval(ws.images, shot);
  if (!check.ok) return { ws, check };
  return { ws: replaceShot(ws, { ...shot, greymodelApproved: true }), check };
}

export function setGreymodelApproved(ws: Workspace, shotId: ID, approved: boolean): ApprovalOutcome {
  if (!approved) {
    const shot = ws.shots.find((s) => s.id === shotId);
    if (!shot) return { ws, check: { ok: false, reason: "missingImageId", message: "鏡不存在" } };
    return { ws: replaceShot(ws, { ...shot, greymodelApproved: false }), check: { ok: true } };
  }
  return approveGreymodel(ws, shotId);
}

export function compileFor(ws: Workspace, shot: Shot): CompileResult {
  const project = ws.projects.find((p) => p.id === shot.projectId)!;
  const assets = ws.assets.filter((a) => a.projectId === shot.projectId);
  const prev = shot.prevShotId ? ws.shots.find((s) => s.id === shot.prevShotId) : undefined;
  return compileShot({ project, shot, assets, prevShot: prev });
}

export function validateFor(ws: Workspace, shot: Shot): ValidationIssue[] {
  const project = ws.projects.find((p) => p.id === shot.projectId)!;
  const assets = ws.assets.filter((a) => a.projectId === shot.projectId);
  const prev = shot.prevShotId ? ws.shots.find((s) => s.id === shot.prevShotId) : undefined;
  return validateShot({ project, shot, assets, prevShot: prev });
}

export interface RunResult {
  ws: Workspace;
  outcome: "done" | "validation-error" | "stale-discarded" | "failed";
  issues?: ValidationIssue[];
  snapshot?: Snapshot;
  error?: string;
}

// 主流程 Run：validate 有 error 就擋；入列 -> 執行 -> snapshot 釘版 -> 下游尾幀 stale 傳播
export async function runShot(ws: Workspace, shotId: ID, now: string): Promise<RunResult> {
  let shot = ws.shots.find((s) => s.id === shotId);
  if (!shot) return { ws, outcome: "failed", error: "鏡不存在" };
  const issues = validateFor(ws, shot);
  if (hasErrors(issues)) return { ws, outcome: "validation-error", issues };
  const compiled = compileFor(ws, shot);
  shot = transition({ ...shot, recipeHash: compiled.recipeHash }, "queued");
  let next = replaceShot(ws, shot);
  const queue = new RunQueue();
  const request = queue.enqueue({ shot, compiled, createdBy: "local-user", now });
  shot = transition(shot, "running");
  next = replaceShot(next, shot);
  const outcome = await queue.processNext({
    provider: new LocalSimulatedProvider(),
    currentShot: next.shots.find((s) => s.id === shotId)!,
    assets: next.assets.filter((a) => a.projectId === shot!.projectId),
    allShots: next.shots,
    now,
  });
  if (!outcome) return { ws: next, outcome: "failed", error: "佇列為空" };
  void request;
  if (outcome.staleDiscarded) {
    const cur = next.shots.find((s) => s.id === shotId)!;
    next = replaceShot(next, { ...cur, runState: "dirty" });
    return { ws: next, outcome: "stale-discarded" };
  }
  if (outcome.error || !outcome.snapshot || !outcome.result) {
    const cur = next.shots.find((s) => s.id === shotId)!;
    next = replaceShot(next, transition(cur, "failed"));
    return { ws: next, outcome: "failed", error: outcome.error };
  }
  const doneShot: Shot = {
    ...next.shots.find((s) => s.id === shotId)!,
    runState: "done",
    snapshotId: outcome.snapshot.id,
    tailframeSnapshotId: outcome.snapshot.id,
  };
  next = replaceShot(next, doneShot);
  next = { ...next, snapshots: [...next.snapshots, outcome.snapshot], results: [...next.results, outcome.result] };
  // 尾幀圖建立真實 ShotImage 紀錄（blobKey 來自 result），不再用字串佔位 id
  const tail = addImage(next, {
    shotId,
    kind: "tailframe",
    blobKey: outcome.result.blobKey ?? `result://${outcome.result.id}`,
    contentHash: outcome.result.assetHash,
    sourceResultId: outcome.result.id,
    now,
  });
  next = tail.ws;
  // 下游傳播：下一鏡尾幀狀態照 tailframeSnapshotId 對核准版重算，未核准前先標 stale 提醒
  next = { ...next, shots: propagateDownstream(next.shots, shotId) };
  return { ws: next, outcome: "done", snapshot: outcome.snapshot };
}

export function approveShotSnapshot(ws: Workspace, shotId: ID, now: string): Workspace {
  const shot = ws.shots.find((s) => s.id === shotId);
  const snap = ws.snapshots.find((s) => s.id === shot?.snapshotId);
  if (!shot || !snap) return ws;
  const { shot: approvedShot, snapshot: approvedSnap } = approveSnapshot(shot, snap, now);
  let next = replaceShot(ws, approvedShot);
  next = { ...next, snapshots: next.snapshots.map((s) => (s.id === approvedSnap.id ? approvedSnap : s)) };
  // 核准後，下一鏡若已釘住這版尾幀就轉 linked
  next = {
    ...next,
    shots: next.shots.map((s) => {
      if (s.prevShotId !== shotId) return s;
      return { ...s, tailframeStatus: deriveTailframeStatus(s, approvedShot) };
    }),
  };
  return next;
}

// 下一鏡接上上一鏡尾幀：釘住上鏡核准 snapshot 並重算狀態
export function linkTailframe(ws: Workspace, shotId: ID): Workspace {
  const shot = ws.shots.find((s) => s.id === shotId);
  if (!shot?.prevShotId) return ws;
  const prev = ws.shots.find((s) => s.id === shot.prevShotId);
  if (!prev) return ws;
  const pin = prev.approvedSnapshotId ?? prev.snapshotId;
  if (!pin) return ws;
  const linked: Shot = { ...shot, tailframeSnapshotId: pin, tailframeImageId: prev.tailframeImageId };
  const withStatus = { ...linked, tailframeStatus: deriveTailframeStatus(linked, prev) };
  return touchShot(ws, withStatus);
}

export function seedDemo(now: string): Workspace {
  let ws = emptyWorkspace;
  const created = createProject(ws, "示範・星期五救援", now);
  ws = created.ws;
  const pid = created.project.id;
  ws = { ...ws, projects: ws.projects.map((p) => (p.id === pid ? { ...p, customPrompt: "長袖全身紫色緊身衣，街道車右來左往", lightingLock: { timeOfDay: "黃昏金色時刻", colorTemperature: "暖金色調", keyLightDirection: "左後方低角度", palette: "金黃加深藍" } } : p)) };
  const friday: Asset = { id: "friday", projectId: pid, kind: "character", name: "星期五", description: "女超人", heightCm: 170, contentHash: "aaa" };
  const kid: Asset = { id: "kid", projectId: pid, kind: "character", name: "孩童", description: "小學生", heightCm: 120, contentHash: "bbb" };
  const street: Asset = { id: "street", projectId: pid, kind: "scene", name: "黃昏街道", description: "斑馬線與店面", contentHash: "ccc" };
  ws = addAsset(addAsset(addAsset(ws, friday), kid), street);
  const s1 = addShot(ws, pid, "救援");
  ws = s1.ws;
  const shot1: Shot = {
    ...s1.shot,
    sceneAssetId: "street",
    castWhitelist: ["friday", "kid"],
    placements: [
      { refId: "kid", x: 0, z: 0, rotationY: 0, posture: "standing", gazeTarget: "friday", depthLayer: "mid" },
      { refId: "friday", x: -1.5, z: 1, rotationY: 90, posture: "standing", facingTarget: "kid", gazeTarget: "kid", depthLayer: "fore" },
    ],
    props: [{ localId: "car", label: "銀色轎車", type: "box", x: 2.5, z: 0.5, rotationY: -90, scale: 1 }],
    dialogue: [{ id: "d1", speakerRefId: "friday", text: "小心", startSec: 1, endSec: 2, onScreen: true }],
    beats: ["星期五衝向孩童"],
  };
  ws = touchShot(ws, shot1);
  // 示範分鏡圖建立真實 ShotImage 紀錄（blob 本體由 App 啟動時以 tinyPngBlob 寫入 IndexedDB），不留假 id
  ws = addImage(ws, { shotId: shot1.id, kind: "storyboard", blobKey: "seed/storyboard-shot-1", now }).ws;
  ws = approveStoryboard(ws, shot1.id).ws;
  const s2 = addShot(ws, pid, "抱起孩童");
  ws = s2.ws;
  const shot2: Shot = {
    ...s2.shot,
    sceneAssetId: "street",
    castWhitelist: ["friday", "kid"],
    placements: [
      { refId: "friday", x: -0.5, z: 0.5, rotationY: 90, posture: "crouching", facingTarget: "kid", gazeTarget: "kid", depthLayer: "fore" },
      { refId: "kid", x: 0, z: 0, rotationY: 0, posture: "standing", gazeTarget: "friday", depthLayer: "mid" },
    ],
    beats: ["星期五蹲下抱起孩童"],
    continuityNotes: [{ type: "position", text: "承接上一鏡站位，星期五由站立蹲下" }],
  };
  ws = touchShot(ws, shot2);
  ws = addImage(ws, { shotId: shot2.id, kind: "storyboard", blobKey: "seed/storyboard-shot-2", now }).ws;
  ws = approveStoryboard(ws, shot2.id).ws;
  return ws;
}
