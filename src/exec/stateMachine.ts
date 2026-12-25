// SPDX-License-Identifier: MIT
// WP-C 執行層・runState 六態狀態機（整合代補版，小繆；WP-C 原件到件後換入）
// 六態：idle / dirty / queued / running / done / failed。
// 規則：排版變更不進狀態機；語意變更使 recipeHash 改變才標 dirty；
// 上游重跑完成只把下游標 dirty 並把其尾幀連結標 stale，不自動重跑、不自動失效。

import type { RunState, Shot } from "../core/types.ts";

const TRANSITIONS: Record<RunState, RunState[]> = {
  idle: ["queued", "dirty"],
  dirty: ["queued", "idle"],
  queued: ["running", "idle", "failed"],
  running: ["done", "failed", "dirty"],
  done: ["dirty", "queued"],
  failed: ["queued", "dirty", "idle"],
};

export function canTransition(from: RunState, to: RunState): boolean {
  return from === to || TRANSITIONS[from].includes(to);
}

export function transition(shot: Shot, to: RunState): Shot {
  if (!canTransition(shot.runState, to)) {
    throw new Error(`runState 不可由 ${shot.runState} 轉到 ${to}`);
  }
  return { ...shot, runState: to };
}

// 語意變更後呼叫：已有 snapshot 且新 hash 與釘版 hash 不同 -> dirty；尚未跑過維持 idle。
export function markDirtyIfRecipeChanged(shot: Shot, newRecipeHash: string, snapshotRecipeHash?: string): Shot {
  if (shot.runState === "queued" || shot.runState === "running") return shot;
  if (snapshotRecipeHash && snapshotRecipeHash !== newRecipeHash) {
    return { ...shot, recipeHash: newRecipeHash, runState: "dirty" };
  }
  return { ...shot, recipeHash: newRecipeHash };
}

// 上游鏡完成新 snapshot 後，下游（prevShotId 指向它）的連動：尾幀標 stale；已 done 的下游標 dirty。
export function propagateDownstream(shots: Shot[], upstreamShotId: string): Shot[] {
  return shots.map((s) => {
    if (s.prevShotId !== upstreamShotId) return s;
    const next: Shot = { ...s, tailframeStatus: s.tailframeStatus === "missing" ? "missing" : "stale" };
    if (next.runState === "done") next.runState = "dirty";
    return next;
  });
}
