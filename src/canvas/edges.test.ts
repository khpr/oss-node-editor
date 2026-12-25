// SPDX-License-Identifier: MIT
import assert from "node:assert/strict";
import test from "node:test";
import { seedDemo, sortedShots } from "../state/ops.ts";
import { applyConnection, applyDisconnection, buildGraph, canConnect } from "./edges.ts";

test("畫布：由語意欄位反推節點與連線，連線都有語意映射", () => {
  const ws = seedDemo("2026-12-25T00:00:00Z");
  const shot = sortedShots(ws, ws.projects[0].id)[0];
  const graph = buildGraph(shot, (id) => id);
  assert.ok(graph.nodes.some((n) => n.kind === "scene"));
  assert.ok(graph.nodes.some((n) => n.kind === "character"));
  assert.ok(graph.edges.every((e) => e.mapsToField.length > 0));
});

test("畫布：型別化連線合法性與映射回欄位、拔線標 needsReview", () => {
  assert.equal(canConnect("character", "character"), true);
  assert.equal(canConnect("scene", "character"), false);
  const ws = seedDemo("2026-12-25T00:00:00Z");
  const shot = sortedShots(ws, ws.projects[0].id)[0];
  const withScene = applyConnection(shot, "scene", "scene", "street");
  assert.equal(withScene?.sceneAssetId, "street");
  const reviewed = applyDisconnection(shot, "dialogue.speakerRefId", "friday");
  assert.equal(reviewed.dialogue[0].needsReview, true);
});
