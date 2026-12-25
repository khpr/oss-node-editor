// SPDX-License-Identifier: MIT
// 主流程整合測試：建專案 -> 建鏡 -> 編譯 -> Run 佇列 -> snapshot 釘版 -> 核准 -> 下一鏡尾幀接龍 linked。
import assert from "node:assert/strict";
import test from "node:test";
import { addShot, approveShotSnapshot, compileFor, createProject, emptyWorkspace, linkTailframe, runShot, seedDemo, sortedShots, validateFor } from "../state/ops.ts";
import { hasErrors } from "../core/validate.ts";

const NOW = "2026-12-25T12:00:00Z";

test("主流程：建專案、建鏡、編譯確定性", () => {
  let ws = emptyWorkspace;
  const created = createProject(ws, "整合測試專案", NOW);
  ws = created.ws;
  const s1 = addShot(ws, created.project.id, "第一鏡");
  ws = s1.ws;
  const s2 = addShot(ws, created.project.id, "第二鏡");
  ws = s2.ws;
  const shots = sortedShots(ws, created.project.id);
  assert.equal(shots.length, 2);
  assert.equal(shots[1].prevShotId, shots[0].id);
  const a = compileFor(ws, shots[0]);
  const b = compileFor(ws, shots[0]);
  assert.equal(a.systemPrompt, b.systemPrompt);
  assert.equal(a.userPrompt, b.userPrompt);
  assert.equal(a.recipeHash, b.recipeHash);
});

test("主流程：示範專案 Run -> snapshot -> 核准 -> 下一鏡尾幀 linked", async () => {
  let ws = seedDemo(NOW);
  const shots = sortedShots(ws, ws.projects[0].id);
  assert.equal(hasErrors(validateFor(ws, shots[0])), false);
  const run = await runShot(ws, shots[0].id, NOW);
  assert.equal(run.outcome, "done");
  assert.ok(run.snapshot);
  ws = run.ws;
  const after = sortedShots(ws, ws.projects[0].id);
  assert.equal(after[0].runState, "done");
  assert.equal(after[0].snapshotId, run.snapshot!.id);
  // 上游完成後下游尚未接尾幀，維持 missing（接龍提醒）
  assert.equal(after[1].tailframeStatus, "missing");
  ws = approveShotSnapshot(ws, after[0].id, NOW);
  ws = linkTailframe(ws, after[1].id);
  const linked = sortedShots(ws, ws.projects[0].id);
  assert.equal(linked[1].tailframeStatus, "linked");
  assert.equal(linked[1].tailframeSnapshotId, linked[0].approvedSnapshotId);
  // 第二鏡也能 Run（接龍狀態進編譯系統段，不擋流程）
  const run2 = await runShot(ws, linked[1].id, NOW);
  assert.equal(run2.outcome, "done");
  // 上游重跑後，已接龍的下游尾幀轉 stale
  const rerun = await runShot(run2.ws, linked[0].id, NOW);
  assert.equal(rerun.outcome, "done");
  const afterRerun = sortedShots(rerun.ws, ws.projects[0].id);
  assert.equal(afterRerun[1].tailframeStatus, "stale");
});

test("主流程：驗證 error 擋 Run", async () => {
  let ws = seedDemo(NOW);
  const shots = sortedShots(ws, ws.projects[0].id);
  const bad = { ...shots[0], durationSec: 0 };
  ws = { ...ws, shots: ws.shots.map((s) => (s.id === bad.id ? bad : s)) };
  const run = await runShot(ws, bad.id, NOW);
  assert.equal(run.outcome, "validation-error");
});
