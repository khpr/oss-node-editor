// SPDX-License-Identifier: MIT
import assert from "node:assert/strict";
import test from "node:test";
import { compileShot, recipeHash } from "./compiler.ts";
import { hasErrors, validateShot } from "./validate.ts";
import type { Asset, Project, Shot } from "./types.ts";

const project: Project = {
  id: "p1",
  name: "測試專案",
  customPrompt: "長袖全身紫色緊身衣，街道車右來左往",
  lightingLock: { timeOfDay: "黃昏金色時刻", colorTemperature: "暖金色調", keyLightDirection: "左後方低角度", palette: "金黃加深藍" },
  createdAt: "2026-12-25T00:00:00Z",
  updatedAt: "2026-12-25T00:00:00Z",
};

const assets: Asset[] = [
  { id: "friday", projectId: "p1", kind: "character", name: "星期五", description: "女超人", heightCm: 170, contentHash: "aaa" },
  { id: "kid", projectId: "p1", kind: "character", name: "孩童", description: "小學生", heightCm: 120, contentHash: "bbb" },
  { id: "street", projectId: "p1", kind: "scene", name: "黃昏街道", description: "斑馬線與店面", contentHash: "ccc" },
];

function baseShot(overrides: Partial<Shot> = {}): Shot {
  return {
    id: "s1",
    projectId: "p1",
    order: 1,
    title: "救援",
    durationSec: 5,
    camera: { shotSize: "全景", focalLengthMm: 35, moveType: "push", from: { x: 0, y: 1.6, z: 8 }, to: { x: 0, y: 1.6, z: 5 }, lookAt: { x: 0, y: 1.2, z: 0 } },
    sceneAssetId: "street",
    castWhitelist: ["friday", "kid"],
    placements: [
      { refId: "kid", x: 0, z: 0, rotationY: 0, posture: "standing", gazeTarget: "friday", depthLayer: "mid" },
      { refId: "friday", x: -1.5, z: 1, rotationY: 90, posture: "standing", facingTarget: "kid", gazeTarget: "kid", depthLayer: "fore" },
    ],
    props: [{ localId: "car", label: "銀色轎車", type: "box", x: 2.5, z: 0.5, rotationY: -90, scale: 1 }],
    dialogue: [
      { id: "d1", speakerRefId: "friday", text: "小心", startSec: 1, endSec: 2, onScreen: true },
    ],
    beats: ["星期五衝向孩童"],
    continuityNotes: [{ type: "wardrobe", text: "長袖緊身衣不變" }],
    customPrompt: "",
    runState: "idle",
    storyboardApproved: true,
    storyboardImageId: "img-story-1",
    greymodelApproved: false,
    tailframeStatus: "missing",
    ...overrides,
  };
}

test("compile 分系統段與使用者段，鎖定進系統段", () => {
  const result = compileShot({ project, shot: baseShot(), assets });
  assert.match(result.systemPrompt, /全片光線鎖定/);
  assert.match(result.systemPrompt, /人物白名單.*星期五、孩童|人物白名單.*孩童、星期五/);
  assert.match(result.systemPrompt, /分鏡圖已核准/);
  assert.match(result.userPrompt, /場景：黃昏街道/);
  assert.match(result.userPrompt, /星期五在前景/);
  assert.match(result.userPrompt, /推近（dolly in，不是變焦）/);
  assert.match(result.userPrompt, /對白：1 到 2 秒，星期五說「小心」/);
  assert.equal(result.compilerVersion, "1.0.0");
});

test("compile 確定性：同輸入同輸出同雜湊，站位順序不影響", () => {
  const a = compileShot({ project, shot: baseShot(), assets });
  const shuffled = baseShot({ placements: [...baseShot().placements].reverse() });
  const b = compileShot({ project, shot: shuffled, assets });
  assert.equal(a.systemPrompt, b.systemPrompt);
  assert.equal(a.userPrompt, b.userPrompt);
  assert.equal(a.recipeHash, b.recipeHash);
});

test("recipeHash 只算語意：改執行狀態不變，改視線與資產內容會變", () => {
  const base = recipeHash({ project, shot: baseShot(), assets });
  assert.equal(base, recipeHash({ project, shot: baseShot({ runState: "done", snapshotId: "snap1" }), assets }));
  const gazeChanged = baseShot({
    placements: baseShot().placements.map((p) => (p.refId === "friday" ? { ...p, gazeTarget: "camera" } : p)),
  });
  assert.notEqual(base, recipeHash({ project, shot: gazeChanged, assets }));
  const assetChanged = assets.map((a) => (a.id === "friday" ? { ...a, contentHash: "zzz" } : a));
  assert.notEqual(base, recipeHash({ project, shot: baseShot(), assets: assetChanged }));
});

test("validate 正常鏡無 error", () => {
  const issues = validateShot({ project, shot: baseShot(), assets });
  assert.equal(hasErrors(issues), false);
});

test("validate 抓白名單外站位與重複站位", () => {
  const shot = baseShot({
    placements: [
      ...baseShot().placements,
      { refId: "kid", x: 3, z: 3, rotationY: 0, posture: "sitting", depthLayer: "back" },
      { refId: "stranger", x: 4, z: 4, rotationY: 0, posture: "standing", depthLayer: "back" },
    ],
  });
  const codes = validateShot({ project, shot, assets }).map((i) => i.code);
  assert.ok(codes.includes("placement-duplicate"));
  assert.ok(codes.includes("placement-not-whitelisted"));
});

test("validate 抓說話者不在鏡內、視線未填、光線矛盾", () => {
  const shot = baseShot({
    lighting: "正午烈日，冷藍色調",
    placements: baseShot().placements.map((p) => (p.refId === "friday" ? { ...p, gazeTarget: undefined } : p)),
    dialogue: [
      { id: "d1", speakerRefId: "friday", text: "小心", onScreen: true },
      { id: "d2", speakerRefId: "driver", text: "啊", onScreen: true },
    ],
  });
  const codes = validateShot({ project, shot, assets }).map((i) => i.code);
  assert.ok(codes.includes("speaker-gaze-missing"));
  assert.ok(codes.includes("speaker-not-in-shot"));
  assert.ok(codes.includes("lighting-time-conflict"));
  assert.ok(codes.includes("lighting-temperature-conflict"));
});

test("validate 抓跨鏡濕乾矛盾、姿勢跳接、尾幀過期", () => {
  const prev = baseShot({ continuityNotes: [{ type: "wet-dry", text: "全身濕透" }] });
  const shot = baseShot({
    id: "s2",
    order: 2,
    prevShotId: "s1",
    tailframeStatus: "stale",
    beats: ["鏡頭推近"],
    continuityNotes: [{ type: "wet-dry", text: "衣服已乾" }],
    placements: baseShot().placements.map((p) => (p.refId === "friday" ? { ...p, posture: "crouching" as const } : p)),
  });
  const codes = validateShot({ project, shot, assets, prevShot: prev }).map((i) => i.code);
  assert.ok(codes.includes("continuity-wet-dry"));
  assert.ok(codes.includes("posture-jump"));
  assert.ok(codes.includes("tailframe-stale"));
});

test("尾幀接龍進系統段", () => {
  const prev = baseShot();
  const shot = baseShot({ id: "s2", order: 2, prevShotId: "s1", tailframeStatus: "linked" });
  const result = compileShot({ project, shot, assets, prevShot: prev });
  assert.match(result.systemPrompt, /首幀銜接：以上一鏡尾幀為本鏡起始畫面/);
});
