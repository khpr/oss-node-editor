// SPDX-License-Identifier: MIT
// WP-B 節點畫布・語意連線（整合代補版，小繆）
// 說明：毛球 WP-B 六支 oss-canvas-* 已回報寫完，但 Drive 交件連結未到、Drive 讀取受限，
// 先照 v0.4 型別與毛球 P1 定版規格代補頂住整合；WP-B 原件到件後以原件換入，本檔標明出處。
// 原則：拖線必須映射回既有語意欄位，沒有無語意的線；排版存檔不進 recipeHash。

import type { Shot } from "../core/types.ts";

export type NodeKind = "scene" | "character" | "shot" | "storyboard" | "tailframe";
export type PortKind = "scene" | "character" | "dialogue-speaker" | "tailframe" | "storyboard";

export interface SemanticNode {
  id: string;
  kind: NodeKind;
  label: string;
  refId?: string;
}

export interface SemanticEdge {
  id: string;
  source: string;
  target: string;
  sourcePort: PortKind;
  targetPort: PortKind;
  mapsToField: string;
}

const ALLOWED: Array<[PortKind, PortKind, string]> = [
  ["scene", "scene", "sceneAssetId"],
  ["character", "character", "placements+castWhitelist"],
  ["character", "dialogue-speaker", "dialogue.speakerRefId"],
  ["tailframe", "tailframe", "prevShotId+tailframeSnapshotId"],
  ["storyboard", "storyboard", "storyboardImageId"],
];

export function edgeRule(sourcePort: PortKind, targetPort: PortKind): string | null {
  const rule = ALLOWED.find(([s, t]) => s === sourcePort && t === targetPort);
  return rule ? rule[2] : null;
}

export function canConnect(sourcePort: PortKind, targetPort: PortKind): boolean {
  return edgeRule(sourcePort, targetPort) !== null;
}

// 由鏡頭語意欄位反推節點與連線（畫布是單鏡層檢視，不是另一份資料）
export function buildGraph(shot: Shot, assetName: (id: string) => string): { nodes: SemanticNode[]; edges: SemanticEdge[] } {
  const nodes: SemanticNode[] = [{ id: `shot:${shot.id}`, kind: "shot", label: `鏡 ${shot.order} ${shot.title}`, refId: shot.id }];
  const edges: SemanticEdge[] = [];
  const addNode = (n: SemanticNode) => {
    if (!nodes.some((x) => x.id === n.id)) nodes.push(n);
  };
  if (shot.sceneAssetId) {
    addNode({ id: `scene:${shot.sceneAssetId}`, kind: "scene", label: assetName(shot.sceneAssetId), refId: shot.sceneAssetId });
    edges.push({ id: `e-scene-${shot.id}`, source: `scene:${shot.sceneAssetId}`, target: `shot:${shot.id}`, sourcePort: "scene", targetPort: "scene", mapsToField: "sceneAssetId" });
  }
  for (const p of shot.placements) {
    addNode({ id: `char:${p.refId}`, kind: "character", label: assetName(p.refId), refId: p.refId });
    edges.push({ id: `e-char-${shot.id}-${p.refId}`, source: `char:${p.refId}`, target: `shot:${shot.id}`, sourcePort: "character", targetPort: "character", mapsToField: "placements+castWhitelist" });
  }
  for (const d of shot.dialogue) {
    if (!shot.placements.some((p) => p.refId === d.speakerRefId)) {
      addNode({ id: `char:${d.speakerRefId}`, kind: "character", label: assetName(d.speakerRefId), refId: d.speakerRefId });
    }
    edges.push({ id: `e-spk-${shot.id}-${d.id}`, source: `char:${d.speakerRefId}`, target: `shot:${shot.id}`, sourcePort: "character", targetPort: "dialogue-speaker", mapsToField: "dialogue.speakerRefId" });
  }
  if (shot.prevShotId) {
    addNode({ id: `tail:${shot.prevShotId}`, kind: "tailframe", label: "上一鏡尾幀", refId: shot.prevShotId });
    edges.push({ id: `e-tail-${shot.id}`, source: `tail:${shot.prevShotId}`, target: `shot:${shot.id}`, sourcePort: "tailframe", targetPort: "tailframe", mapsToField: "prevShotId+tailframeSnapshotId" });
  }
  if (shot.storyboardImageId) {
    addNode({ id: `sb:${shot.storyboardImageId}`, kind: "storyboard", label: shot.storyboardApproved ? "分鏡圖（已核准）" : "分鏡圖（未核准）", refId: shot.storyboardImageId });
    edges.push({ id: `e-sb-${shot.id}`, source: `sb:${shot.storyboardImageId}`, target: `shot:${shot.id}`, sourcePort: "storyboard", targetPort: "storyboard", mapsToField: "storyboardImageId" });
  }
  return { nodes, edges };
}

// tap-to-connect 落地：連線意圖映射回欄位變更（回傳新 Shot，不改原物件）
export function applyConnection(shot: Shot, sourcePort: PortKind, targetPort: PortKind, refId: string): Shot | null {
  const field = edgeRule(sourcePort, targetPort);
  if (!field) return null;
  if (field === "sceneAssetId") return { ...shot, sceneAssetId: refId };
  if (field === "placements+castWhitelist") {
    if (shot.placements.some((p) => p.refId === refId)) return shot;
    return {
      ...shot,
      placements: [...shot.placements, { refId, x: 0, z: 0, rotationY: 0, posture: "standing", depthLayer: "mid" }],
      castWhitelist: shot.castWhitelist.length > 0 && !shot.castWhitelist.includes(refId) ? [...shot.castWhitelist, refId] : shot.castWhitelist,
    };
  }
  if (field === "prevShotId+tailframeSnapshotId") return { ...shot, prevShotId: refId, tailframeStatus: "missing" };
  return shot;
}

// 拔線：對白接線被拔除時，該對白標 needsReview（照 WP-B 審查意見）
export function applyDisconnection(shot: Shot, mapsToField: string, refId: string): Shot {
  if (mapsToField === "dialogue.speakerRefId") {
    return { ...shot, dialogue: shot.dialogue.map((d) => (d.speakerRefId === refId ? { ...d, needsReview: true } : d)) };
  }
  if (mapsToField === "placements+castWhitelist") {
    return { ...shot, placements: shot.placements.filter((p) => p.refId !== refId) };
  }
  if (mapsToField === "sceneAssetId") return { ...shot, sceneAssetId: undefined };
  return shot;
}
