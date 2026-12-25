// SPDX-License-Identifier: MIT
// WP-C 執行層・snapshot 釘版（整合代補版，小繆；WP-C 原件到件後換入）
// snapshot 釘住：recipeHash、上游 snapshot id、參照資產 contentHash、輸出 hash。
// 核准與完成分開：approvedSnapshotId 指向已核准版，snapshotId 指向最新完成版。

import type { Asset, GenerationResult, ID, Shot, Snapshot } from "../core/types.ts";

export interface SnapshotInput {
  id: ID;
  shot: Shot;
  recipeHash: string;
  result: GenerationResult;
  assets: Asset[];
  upstreamSnapshotId?: ID;
  now: string;
}

export function createSnapshot(input: SnapshotInput): Snapshot {
  const { shot, assets } = input;
  const referencedIds = new Set<string>([
    ...(shot.sceneAssetId ? [shot.sceneAssetId] : []),
    ...(shot.styleAssetId ? [shot.styleAssetId] : []),
    ...shot.castWhitelist,
    ...shot.placements.map((p) => p.refId),
  ]);
  const pins = [...referencedIds]
    .sort()
    .map((id) => `asset:${id}:${assets.find((a) => a.id === id)?.contentHash ?? "none"}`);
  if (input.upstreamSnapshotId) pins.push(`snapshot:${input.upstreamSnapshotId}`);
  return {
    id: input.id,
    shotId: shot.id,
    recipeHash: input.recipeHash,
    outputImageId: input.result.id,
    outputHash: input.result.assetHash,
    inputPins: pins,
    completedAt: input.now,
  };
}

export function approveSnapshot(shot: Shot, snapshot: Snapshot, now: string): { shot: Shot; snapshot: Snapshot } {
  if (snapshot.shotId !== shot.id) throw new Error("snapshot 不屬於這支鏡");
  return {
    shot: { ...shot, approvedSnapshotId: snapshot.id },
    snapshot: { ...snapshot, approvedAt: now },
  };
}

// 下游吃上游核准版：回傳下游應釘住的上游 snapshot id（核准版優先，其次最新完成版）。
export function upstreamPinFor(shot: Shot): ID | undefined {
  return shot.approvedSnapshotId ?? shot.snapshotId;
}
