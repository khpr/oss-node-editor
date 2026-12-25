// SPDX-License-Identifier: MIT
// WP-C 尾幀判定（照毛毛 WP-C 回報的對照規則代補）：
// 尾幀來源以 Shot.tailframeSnapshotId 對上一鏡 approvedSnapshotId 判定；
// prevShotId 用來推導尾幀連線邊。毛毛版到件後以其版本換入對照。
import type { Shot, TailframeLinkStatus } from "../core/types.ts";

export function deriveTailframeStatus(shot: Shot, prevShot?: Shot): TailframeLinkStatus {
  if (!shot.prevShotId || !prevShot) return "missing";
  if (!shot.tailframeSnapshotId) return "missing";
  const approved = prevShot.approvedSnapshotId ?? prevShot.snapshotId;
  if (!approved) return "missing";
  return shot.tailframeSnapshotId === approved ? "linked" : "stale";
}

// 本鏡 Run 完成並核准後，下一鏡應釘住的尾幀參照
export function tailframePinForNext(shot: Shot): string | undefined {
  return shot.approvedSnapshotId ?? shot.snapshotId;
}
