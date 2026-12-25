// SPDX-License-Identifier: MIT
import assert from "node:assert/strict";
import test from "node:test";
import { compileShot } from "../core/compiler.ts";
import { seedDemo, sortedShots } from "../state/ops.ts";
import { LocalSimulatedProvider } from "./provider.ts";
import { RunQueue } from "./queue.ts";
import { canTransition } from "./stateMachine.ts";
import { deriveTailframeStatus } from "./tailframe.ts";

test("狀態機：合法與非法轉換", () => {
  assert.equal(canTransition("idle", "queued"), true);
  assert.equal(canTransition("idle", "done"), false);
  assert.equal(canTransition("done", "dirty"), true);
});

test("佇列：冪等入列、執行產 snapshot、stale guard 丟棄", async () => {
  const ws = seedDemo("2026-12-25T00:00:00Z");
  const project = ws.projects[0];
  const shot = sortedShots(ws, project.id)[0];
  const compiled = compileShot({ project, shot, assets: ws.assets });
  const queue = new RunQueue();
  const r1 = queue.enqueue({ shot: { ...shot, recipeHash: compiled.recipeHash }, compiled, createdBy: "test", now: "2026-12-25T00:00:00Z" });
  const r2 = queue.enqueue({ shot: { ...shot, recipeHash: compiled.recipeHash }, compiled, createdBy: "test", now: "2026-12-25T00:00:00Z" });
  assert.equal(r1.id, r2.id);
  assert.equal(queue.pending.length, 1);
  const outcome = await queue.processNext({ provider: new LocalSimulatedProvider(), currentShot: { ...shot, recipeHash: compiled.recipeHash }, assets: ws.assets, allShots: ws.shots, now: "2026-12-25T00:01:00Z" });
  assert.equal(outcome?.staleDiscarded, false);
  assert.ok(outcome?.snapshot);
  assert.equal(outcome?.snapshot?.recipeHash, compiled.recipeHash);

  const queue2 = new RunQueue();
  queue2.enqueue({ shot: { ...shot, recipeHash: compiled.recipeHash }, compiled, createdBy: "test", now: "2026-12-25T00:00:00Z" });
  const stale = await queue2.processNext({ provider: new LocalSimulatedProvider(), currentShot: { ...shot, recipeHash: "changed-hash" }, assets: ws.assets, allShots: ws.shots, now: "2026-12-25T00:02:00Z" });
  assert.equal(stale?.staleDiscarded, true);
});

test("尾幀判定：tailframeSnapshotId 對 approvedSnapshotId", () => {
  const ws = seedDemo("2026-12-25T00:00:00Z");
  const shots = sortedShots(ws, ws.projects[0].id);
  const prev = { ...shots[0], snapshotId: "snap-a", approvedSnapshotId: "snap-a" };
  assert.equal(deriveTailframeStatus({ ...shots[1], tailframeSnapshotId: "snap-a" }, prev), "linked");
  assert.equal(deriveTailframeStatus({ ...shots[1], tailframeSnapshotId: "snap-old" }, prev), "stale");
  assert.equal(deriveTailframeStatus({ ...shots[1], tailframeSnapshotId: undefined }, prev), "missing");
});
