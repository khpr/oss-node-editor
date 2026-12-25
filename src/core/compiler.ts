// SPDX-License-Identifier: MIT
// WP-A 編譯器（小繆）：把一鏡的語意欄位確定性編譯成系統段／使用者段提示詞。
// 欄位優先序寫死：專案鎖定（系統段）> 鏡頭欄位（使用者段）> 單鏡補充文字。
// 同一份輸入永遠編出同一份輸出，recipeHash 只算語意欄位，排版與執行狀態不進雜湊。

import type { Asset, Project, Shot } from "./types.ts";

export const COMPILER_VERSION = "1.0.0";

export interface CompileInput {
  project: Project;
  shot: Shot;
  assets: Asset[];
  prevShot?: Shot;
}

export interface CompileResult {
  systemPrompt: string;
  userPrompt: string;
  recipeHash: string;
  compilerVersion: string;
}

const DEPTH_ORDER: Record<string, number> = { fore: 0, mid: 1, back: 2 };
const DEPTH_LABEL: Record<string, string> = { fore: "前景", mid: "中景", back: "後景" };
const POSTURE_LABEL: Record<string, string> = {
  standing: "站立",
  sitting: "坐著",
  lying: "躺臥",
  crouching: "蹲伏",
  walking: "行走中",
  jumping: "跳躍定格",
};
const MOVE_LABEL: Record<string, string> = {
  fixed: "固定機位",
  push: "推近（dolly in，不是變焦）",
  pull: "拉遠（dolly out，不是變焦）",
  truck: "橫移（truck）",
  follow: "跟拍",
  ots: "過肩鏡頭",
  orbit: "環繞",
  crane: "升降（crane）",
  pan: "搖攝（pan）",
};

function assetById(assets: Asset[]): Map<string, Asset> {
  return new Map(assets.map((a) => [a.id, a]));
}

function nameOf(id: string, byId: Map<string, Asset>, shot: Shot): string {
  if (id === "camera") return "攝影機";
  const asset = byId.get(id);
  if (asset) return asset.name;
  const prop = shot.props.find((p) => p.localId === id);
  if (prop) return prop.label;
  return id;
}

function sortedPlacements(shot: Shot) {
  return [...shot.placements].sort((a, b) => {
    const d = (DEPTH_ORDER[a.depthLayer] ?? 1) - (DEPTH_ORDER[b.depthLayer] ?? 1);
    return d !== 0 ? d : a.refId.localeCompare(b.refId);
  });
}

export function compileShot(input: CompileInput): CompileResult {
  const { project, shot, assets, prevShot } = input;
  const byId = assetById(assets);
  const system: string[] = [];
  const user: string[] = [];

  system.push(`編譯器版本 ${COMPILER_VERSION}。本鏡是唯一執行單位，照下列鎖定生成，不得自行增刪人物或改動地理關係。`);

  if (project.customPrompt.trim()) {
    system.push(`專案鎖定：${project.customPrompt.trim()}`);
  }
  if (project.lightingLock) {
    const l = project.lightingLock;
    system.push(
      `全片光線鎖定（每一鏡一致，不得漂移）：時段 ${l.timeOfDay}，色溫 ${l.colorTemperature}，主光方向 ${l.keyLightDirection}，色盤 ${l.palette}。`,
    );
  }
  if (prevShot && shot.tailframeStatus === "linked") {
    system.push("首幀銜接：以上一鏡尾幀為本鏡起始畫面，人物位置、姿勢、光線照尾幀延續。");
  } else if (prevShot && shot.tailframeStatus === "stale") {
    system.push("注意：上一鏡尾幀已過期，本鏡起始畫面須照走位欄位重新建立，不得沿用舊尾幀構圖。");
  }
  if (shot.storyboardApproved && shot.storyboardImageId) {
    system.push("構圖鎖：本鏡分鏡圖已核准，構圖、相對位置與視線照分鏡圖，不得搬動。");
  }
  if (shot.greymodelApproved && shot.greymodelImageId) {
    system.push("灰模定版：站位幾何照灰模定版圖，人物與道具的相對位置不得搬動。");
  }
  const whitelist = shot.castWhitelist.length > 0 ? shot.castWhitelist : shot.placements.map((p) => p.refId);
  if (whitelist.length > 0) {
    system.push(`畫面內人物白名單（只有這些可以入鏡）：${whitelist.map((id) => nameOf(id, byId, shot)).join("、")}。`);
  }

  user.push(`鏡 ${shot.order}「${shot.title}」，時長 ${shot.durationSec} 秒。`);
  const scene = shot.sceneAssetId ? byId.get(shot.sceneAssetId) : undefined;
  if (scene) user.push(`場景：${scene.name}。${scene.description}`);
  const style = shot.styleAssetId ? byId.get(shot.styleAssetId) : undefined;
  if (style) user.push(`風格：${style.name}。${style.description}`);

  for (const p of sortedPlacements(shot)) {
    const parts = [
      `${nameOf(p.refId, byId, shot)}在${DEPTH_LABEL[p.depthLayer] ?? p.depthLayer}`,
      `位置 x=${p.x} z=${p.z}`,
      POSTURE_LABEL[p.posture] ?? p.posture,
    ];
    if (p.facingTarget) parts.push(`面向${nameOf(p.facingTarget, byId, shot)}`);
    if (p.gazeTarget) parts.push(`視線落在${nameOf(p.gazeTarget, byId, shot)}`);
    user.push(`站位：${parts.join("，")}。`);
  }
  for (const prop of [...shot.props].sort((a, b) => a.localId.localeCompare(b.localId))) {
    user.push(`道具：${prop.label}在 x=${prop.x} z=${prop.z}，旋轉 ${prop.rotationY} 度，縮放 ${prop.scale}。`);
  }

  const cam = shot.camera;
  user.push(
    `攝影機：${cam.shotSize}，焦段 ${cam.focalLengthMm}mm，${MOVE_LABEL[cam.moveType] ?? cam.moveType}，` +
      `由 (${cam.from.x}, ${cam.from.y}, ${cam.from.z}) 到 (${cam.to.x}, ${cam.to.y}, ${cam.to.z})，` +
      `看向 (${cam.lookAt.x}, ${cam.lookAt.y}, ${cam.lookAt.z})。`,
  );

  shot.beats.forEach((beat, i) => user.push(`節拍 ${i + 1}：${beat}`));

  const dialogue = [...shot.dialogue].sort((a, b) => (a.startSec ?? 0) - (b.startSec ?? 0) || a.id.localeCompare(b.id));
  for (const line of dialogue) {
    const when = line.startSec !== undefined ? `${line.startSec} 到 ${line.endSec ?? "?"} 秒，` : "";
    const where = line.onScreen ? "" : "（畫外音）";
    const delivery = line.delivery ? `，${line.delivery}` : "";
    user.push(`對白：${when}${nameOf(line.speakerRefId, byId, shot)}${where}說「${line.text}」${delivery}。`);
  }

  for (const note of shot.continuityNotes) {
    user.push(`連續性（${note.type}）：${note.text}`);
  }
  if (shot.lighting?.trim()) user.push(`本鏡光線補充（不得牴觸專案鎖定）：${shot.lighting.trim()}`);
  if (shot.customPrompt.trim()) user.push(`本鏡補充：${shot.customPrompt.trim()}`);

  return {
    systemPrompt: system.join("\n"),
    userPrompt: user.join("\n"),
    recipeHash: recipeHash(input),
    compilerVersion: COMPILER_VERSION,
  };
}

// 穩定序列化：物件鍵排序，undefined 欄位略過，陣列保持原序（呼叫端先排序語意清單）。
export function stableStringify(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

// cyrb53 雙種子，輸出 16 位 hex。跨平台確定性，不依賴 Node crypto，瀏覽器可跑。
export function hashString(text: string): string {
  const run = (seed: number): number => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  };
  return run(0).toString(16).padStart(14, "0") + run(1).toString(16).padStart(14, "0");
}

// 只算語意輸入：專案鎖定、鏡頭欄位、參照資產的 contentHash、已核准的構圖參照。
// 不算：排版、runState、snapshot 釘版、未核准圖片、時間戳。
export function recipeHash(input: CompileInput): string {
  const { project, shot, assets } = input;
  const byId = assetById(assets);
  const referencedIds = new Set<string>([
    ...(shot.sceneAssetId ? [shot.sceneAssetId] : []),
    ...(shot.styleAssetId ? [shot.styleAssetId] : []),
    ...shot.castWhitelist,
    ...shot.placements.map((p) => p.refId),
    ...shot.dialogue.map((d) => d.speakerRefId),
  ]);
  const assetHashes = [...referencedIds]
    .sort()
    .map((id) => ({ id, contentHash: byId.get(id)?.contentHash ?? null, name: byId.get(id)?.name ?? null }));

  const recipe = {
    compilerVersion: COMPILER_VERSION,
    project: { customPrompt: project.customPrompt, lightingLock: project.lightingLock ?? null },
    shot: {
      order: shot.order,
      prevShotId: shot.prevShotId ?? null,
      title: shot.title,
      durationSec: shot.durationSec,
      camera: shot.camera,
      sceneAssetId: shot.sceneAssetId ?? null,
      styleAssetId: shot.styleAssetId ?? null,
      castWhitelist: [...shot.castWhitelist].sort(),
      placements: sortedPlacements(shot),
      props: [...shot.props].sort((a, b) => a.localId.localeCompare(b.localId)),
      dialogue: shot.dialogue,
      beats: shot.beats,
      continuityNotes: shot.continuityNotes,
      lighting: shot.lighting ?? null,
      customPrompt: shot.customPrompt,
      tailframeStatus: shot.tailframeStatus,
      approvedStoryboardImageId: shot.storyboardApproved ? (shot.storyboardImageId ?? null) : null,
      approvedGreymodelGeometryHash: shot.greymodelApproved ? (shot.greymodelGeometryHash ?? null) : null,
    },
    assetHashes,
  };
  return hashString(stableStringify(recipe));
}
