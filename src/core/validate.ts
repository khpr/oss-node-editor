// SPDX-License-Identifier: MIT
// WP-A 驗證器（小繆）：照合併規格 v1 A 批檢查組加製片守則閘門。
// error 擋 Run，warning 提醒但不擋。訊息用資產名稱，不丟 id 給使用者看。

import type { Asset, Project, Shot } from "./types.ts";

export interface ValidationIssue {
  level: "error" | "warning";
  code: string;
  message: string;
}

export interface ValidateInput {
  project: Project;
  shot: Shot;
  assets: Asset[];
  prevShot?: Shot;
}

const TIME_WORDS = ["清晨", "上午", "正午", "中午", "下午", "黃昏", "傍晚", "夜晚", "深夜", "凌晨"];

export function validateShot(input: ValidateInput): ValidationIssue[] {
  const { project, shot, assets, prevShot } = input;
  const issues: ValidationIssue[] = [];
  const error = (code: string, message: string) => issues.push({ level: "error", code, message });
  const warning = (code: string, message: string) => issues.push({ level: "warning", code, message });

  const byId = new Map(assets.map((a) => [a.id, a]));
  const nameOf = (id: string): string => {
    if (id === "camera") return "攝影機";
    return byId.get(id)?.name ?? shot.props.find((p) => p.localId === id)?.label ?? id;
  };
  const knownRef = (id: string): boolean =>
    id === "camera" || byId.has(id) || shot.props.some((p) => p.localId === id);

  if (shot.durationSec <= 0) error("duration", `鏡 ${shot.order} 時長必須大於 0 秒`);
  if (shot.camera.focalLengthMm <= 0) error("focal-length", `鏡 ${shot.order} 焦段必須大於 0mm`);
  if (!shot.camera.shotSize.trim()) error("shot-size", `鏡 ${shot.order} 未填景別，不得生成`);
  if (shot.sceneAssetId && !byId.has(shot.sceneAssetId)) {
    error("scene-missing", `鏡 ${shot.order} 的場景資產不存在`);
  }
  if (shot.styleAssetId && !byId.has(shot.styleAssetId)) {
    error("style-missing", `鏡 ${shot.order} 的風格資產不存在`);
  }

  const placedIds = shot.placements.map((p) => p.refId);
  const seen = new Set<string>();
  for (const id of placedIds) {
    if (seen.has(id)) error("placement-duplicate", `${nameOf(id)} 在本鏡有兩個站位`);
    seen.add(id);
  }

  if (shot.castWhitelist.length > 0) {
    for (const p of shot.placements) {
      if (!shot.castWhitelist.includes(p.refId)) {
        error("placement-not-whitelisted", `${nameOf(p.refId)} 有站位但不在本鏡人物白名單`);
      }
    }
  }

  for (const p of shot.placements) {
    if (!p.depthLayer) warning("depth-layer-missing", `${nameOf(p.refId)} 未標前／中／後景`);
    if (p.facingTarget && !knownRef(p.facingTarget)) {
      warning("facing-target-unknown", `${nameOf(p.refId)} 的面向目標不存在`);
    }
    if (p.gazeTarget && !knownRef(p.gazeTarget)) {
      warning("gaze-target-unknown", `${nameOf(p.refId)} 的視線目標不存在`);
    }
    const asset = byId.get(p.refId);
    if (asset?.kind === "character" && asset.heightCm !== undefined && asset.heightCm < 50) {
      warning("asset-height", `${asset.name} 身高 ${asset.heightCm}cm 小於最小值 50cm`);
    }
  }
  // 同層同位置視為衝突（距離小於 0.3m）
  for (let i = 0; i < shot.placements.length; i++) {
    for (let j = i + 1; j < shot.placements.length; j++) {
      const a = shot.placements[i];
      const b = shot.placements[j];
      if (a.depthLayer === b.depthLayer && Math.hypot(a.x - b.x, a.z - b.z) < 0.3) {
        warning("depth-layer-conflict", `${nameOf(a.refId)} 與 ${nameOf(b.refId)} 同層且位置幾乎重疊`);
      }
    }
  }

  for (const line of shot.dialogue) {
    const speakerPlaced = placedIds.includes(line.speakerRefId);
    const speakerWhitelisted = shot.castWhitelist.includes(line.speakerRefId);
    if (line.onScreen && !speakerPlaced && !speakerWhitelisted) {
      warning("speaker-not-in-shot", `對白說話者 ${nameOf(line.speakerRefId)} 不在本鏡站位或白名單`);
    }
    if (line.onScreen && speakerPlaced) {
      const placement = shot.placements.find((p) => p.refId === line.speakerRefId);
      if (placement && !placement.gazeTarget) {
        warning("speaker-gaze-missing", `${nameOf(line.speakerRefId)} 有對白但未填視線目標`);
      }
    }
    if (line.startSec !== undefined && line.endSec !== undefined && line.endSec < line.startSec) {
      warning("dialogue-timing", `${nameOf(line.speakerRefId)} 的對白結束秒早於開始秒`);
    }
    if (line.endSec !== undefined && line.endSec > shot.durationSec) {
      warning("dialogue-overflow", `${nameOf(line.speakerRefId)} 的對白超出本鏡時長`);
    }
    if (line.needsReview) {
      warning("dialogue-needs-review", `${nameOf(line.speakerRefId)} 的對白標記待人工確認`);
    }
  }

  if (prevShot) {
    const prevWet = prevShot.continuityNotes.some((n) => n.type === "wet-dry" && n.text.includes("濕"));
    const thisDry = shot.continuityNotes.some((n) => n.type === "wet-dry" && n.text.includes("乾"));
    if (prevWet && thisDry) {
      warning("continuity-wet-dry", "上一鏡標濕、本鏡標乾，連續性矛盾，確認是否有擦乾或換裝交代");
    }
    // 姿勢跨鏡跳接：同角色姿勢變了，beats 與連續性註記都沒交代轉移動作
    const transitionText = [...shot.beats, ...shot.continuityNotes.map((n) => n.text)].join(" ");
    for (const p of shot.placements) {
      const prev = prevShot.placements.find((q) => q.refId === p.refId);
      if (prev && prev.posture !== p.posture && !transitionText.includes(nameOf(p.refId))) {
        warning(
          "posture-jump",
          `${nameOf(p.refId)} 姿勢由 ${prev.posture} 變 ${p.posture}，節拍或連續性註記未交代轉移`,
        );
      }
    }
    if (shot.tailframeStatus === "stale") {
      warning("tailframe-stale", "上一鏡尾幀已過期，需重抽尾幀或照走位重建起始畫面");
    } else if (shot.tailframeStatus === "missing") {
      warning("tailframe-missing", "本鏡未接上一鏡尾幀，相鄰鏡應尾幀接龍");
    }
  }

  if (project.lightingLock && shot.lighting) {
    const lockTime = TIME_WORDS.find((w) => project.lightingLock?.timeOfDay.includes(w));
    const shotTime = TIME_WORDS.find((w) => shot.lighting?.includes(w));
    if (lockTime && shotTime && lockTime !== shotTime) {
      warning("lighting-time-conflict", `本鏡光線時段「${shotTime}」與專案鎖定「${lockTime}」矛盾`);
    }
    const lockWarm = project.lightingLock.colorTemperature.includes("暖");
    const lockCool = project.lightingLock.colorTemperature.includes("冷");
    if (lockWarm && shot.lighting.includes("冷")) {
      warning("lighting-temperature-conflict", "本鏡光線偏冷，與專案暖調鎖定矛盾");
    }
    if (lockCool && shot.lighting.includes("暖")) {
      warning("lighting-temperature-conflict", "本鏡光線偏暖，與專案冷調鎖定矛盾");
    }
  }

  if (!shot.storyboardApproved) {
    warning("storyboard-not-approved", "分鏡圖未核准，不得送影片生成（可先生成或重生分鏡圖）");
  }
  if (shot.greymodelImageId && !shot.greymodelApproved) {
    warning("greymodel-not-approved", "灰模圖未定版，核准後才能鎖構圖生成分鏡圖");
  }

  return issues;
}

export function hasErrors(issues: ValidationIssue[]): boolean {
  return issues.some((i) => i.level === "error");
}
