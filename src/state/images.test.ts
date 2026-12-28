// SPDX-License-Identifier: MIT
// WP-A 圖片儲存層整合測試：核准必須對得到真實 ShotImage 紀錄，假 id 一律擋下。
import assert from "node:assert/strict";
import test from "node:test";
import {
  addImage,
  addShot,
  approveGreymodel,
  approveStoryboard,
  createProject,
  emptyWorkspace,
  removeImage,
  replaceShot,
  touchShot,
  type Workspace,
} from "./ops.ts";

const NOW = "2026-12-28T12:00:00Z";

function baseWs(): { ws: Workspace; projectId: string; shotId: string } {
  const created = createProject(emptyWorkspace, "圖片層測試", NOW);
  const s = addShot(created.ws, created.project.id, "第一鏡");
  return { ws: s.ws, projectId: created.project.id, shotId: s.shot.id };
}

test("假 id 擋下：storyboardImageId 是佔位字串、images 查不到紀錄", () => {
  const { ws, shotId } = baseWs();
  const shot = ws.shots.find((s) => s.id === shotId)!;
  const withFake = replaceShot(ws, { ...shot, storyboardImageId: "img-story-1" });
  const r = approveStoryboard(withFake, shotId);
  assert.equal(r.check.ok, false);
  assert.equal(r.check.reason, "imageRecordNotFound");
  assert.equal(r.ws.shots.find((s) => s.id === shotId)!.storyboardApproved, false);
});

test("無圖擋下：missingImageId", () => {
  const { ws, shotId } = baseWs();
  const r = approveStoryboard(ws, shotId);
  assert.equal(r.check.ok, false);
  assert.equal(r.check.reason, "missingImageId");
});

test("真紀錄放行：addImage 建紀錄後可核准", () => {
  const { ws, shotId } = baseWs();
  const added = addImage(ws, { shotId, kind: "storyboard", blobKey: "blob-real-1", contentHash: "h1", now: NOW });
  assert.equal(added.ws.images.length, 1);
  const r = approveStoryboard(added.ws, shotId);
  assert.equal(r.check.ok, true);
  assert.equal(r.ws.shots.find((s) => s.id === shotId)!.storyboardApproved, true);
});

test("別支鏡的紀錄擋下：imageShotMismatch", () => {
  const { ws, projectId, shotId } = baseWs();
  const s2 = addShot(ws, projectId, "第二鏡");
  const added = addImage(s2.ws, { shotId, kind: "storyboard", blobKey: "blob-x", now: NOW });
  const shot2 = added.ws.shots.find((s) => s.id === s2.shot.id)!;
  const pointed = replaceShot(added.ws, { ...shot2, storyboardImageId: added.image.id });
  const r = approveStoryboard(pointed, s2.shot.id);
  assert.equal(r.check.ok, false);
  assert.equal(r.check.reason, "imageShotMismatch");
});

test("灰模 stale 擋下：greymodelNotCurrent", () => {
  const { ws, shotId } = baseWs();
  const added = addImage(ws, { shotId, kind: "greymodel", blobKey: "blob-grey", geometryHash: "geo1", now: NOW });
  const okRun = approveGreymodel(added.ws, shotId);
  assert.equal(okRun.check.ok, true);
  // 語意變更後灰模轉 stale 並撤核准，再核准被擋
  let ws2 = touchShot(okRun.ws, okRun.ws.shots.find((s) => s.id === shotId)!);
  const cur = ws2.shots.find((s) => s.id === shotId)!;
  ws2 = touchShot(ws2, { ...cur, placements: [{ refId: "x", x: 1, z: 1, rotationY: 0, posture: "standing", depthLayer: "mid" }] });
  const stale = ws2.shots.find((s) => s.id === shotId)!;
  assert.equal(stale.greymodelStatus, "stale");
  assert.equal(stale.greymodelApproved, false);
  const r = approveGreymodel(ws2, shotId);
  assert.equal(r.check.ok, false);
  assert.equal(r.check.reason, "greymodelNotCurrent");
});

test("換圖後舊紀錄不可核准：舊紀錄已移除、核准重置", () => {
  const { ws, shotId } = baseWs();
  const v1 = addImage(ws, { shotId, kind: "storyboard", blobKey: "blob-v1", now: NOW });
  const approved = approveStoryboard(v1.ws, shotId).ws;
  assert.equal(approved.shots.find((s) => s.id === shotId)!.storyboardApproved, true);
  const v2 = addImage(approved, { shotId, kind: "storyboard", blobKey: "blob-v2", now: NOW });
  assert.equal(v2.replaced?.id, v1.image.id);
  assert.equal(v2.ws.images.some((i) => i.id === v1.image.id), false);
  assert.equal(v2.ws.shots.find((s) => s.id === shotId)!.storyboardApproved, false);
  // 把欄位指回舊圖 id 再核准：紀錄不存在，擋下
  const shot = v2.ws.shots.find((s) => s.id === shotId)!;
  const pointedOld = replaceShot(v2.ws, { ...shot, storyboardImageId: v1.image.id });
  const r = approveStoryboard(pointedOld, shotId);
  assert.equal(r.check.ok, false);
  assert.equal(r.check.reason, "imageRecordNotFound");
});

test("刪圖後不可核准：紀錄與欄位一併清除", () => {
  const { ws, shotId } = baseWs();
  const added = addImage(ws, { shotId, kind: "storyboard", blobKey: "blob-del", now: NOW });
  const removed = removeImage(added.ws, added.image.id);
  assert.equal(removed.ws.images.length, 0);
  assert.equal(removed.ws.shots.find((s) => s.id === shotId)!.storyboardImageId, undefined);
  const r = approveStoryboard(removed.ws, shotId);
  assert.equal(r.check.ok, false);
  assert.equal(r.check.reason, "missingImageId");
});
