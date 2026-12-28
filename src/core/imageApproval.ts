// SPDX-License-Identifier: MIT
// WP-A 圖片核准檢查：核准必須對得到 Workspace.images 裡的真實 ShotImage 紀錄，
// 不再只驗 id 字串存在。原因碼比照 WP-C 毛毛原檔風格，UI 與測試共用。
import type { Shot, ShotImage } from "./types.ts";

export type ImageApprovalDenyReason =
  | "missingImageId"       // 鏡上根本沒有圖片 id
  | "imageRecordNotFound"  // images 集合查不到這個 id（佔位／假 id 在此擋下）
  | "imageShotMismatch"    // 紀錄存在但屬於別支鏡
  | "imageKindMismatch"    // 紀錄用途不對（如拿 result 圖核准分鏡）
  | "greymodelNotCurrent"; // 灰模圖已與目前幾何脫節（stale）

export interface ImageApprovalCheck {
  ok: boolean;
  reason?: ImageApprovalDenyReason;
  message?: string;
  image?: ShotImage;
}

function checkImage(
  images: ShotImage[],
  shot: Shot,
  imageId: string | undefined,
  kind: ShotImage["kind"],
  label: string,
): ImageApprovalCheck {
  if (!imageId) {
    return { ok: false, reason: "missingImageId", message: `尚無${label}，不可核准` };
  }
  const image = images.find((i) => i.id === imageId);
  if (!image) {
    return { ok: false, reason: "imageRecordNotFound", message: `${label}紀錄不存在（id ${imageId}），不可核准` };
  }
  if (image.shotId !== shot.id) {
    return { ok: false, reason: "imageShotMismatch", message: `${label}紀錄屬於其他鏡，不可核准` };
  }
  if (image.kind !== kind) {
    return { ok: false, reason: "imageKindMismatch", message: `${label}紀錄用途為 ${image.kind}，不可核准` };
  }
  return { ok: true, image };
}

export function checkStoryboardApproval(images: ShotImage[], shot: Shot): ImageApprovalCheck {
  return checkImage(images, shot, shot.storyboardImageId, "storyboard", "分鏡圖");
}

export function checkGreymodelApproval(images: ShotImage[], shot: Shot): ImageApprovalCheck {
  const base = checkImage(images, shot, shot.greymodelImageId, "greymodel", "灰模圖");
  if (!base.ok) return base;
  if (shot.greymodelStatus !== "current") {
    return { ok: false, reason: "greymodelNotCurrent", message: "灰模圖已過期（走位變更後未重新匯出），不可核准", image: base.image };
  }
  return base;
}

export function canApproveStoryboard(images: ShotImage[], shot: Shot): boolean {
  return checkStoryboardApproval(images, shot).ok;
}

export function canApproveGreymodel(images: ShotImage[], shot: Shot): boolean {
  return checkGreymodelApproval(images, shot).ok;
}
