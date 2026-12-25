// SPDX-License-Identifier: MIT
// WP-C 執行層・Run 佇列（整合代補版，小繆；WP-C 原件到件後換入）
// 行為：單鏡 Run 入列 -> 釘住入列當下的 recipeHash 與編譯結果 -> provider 執行 ->
// stale guard：執行期間語意被改（目前 recipeHash 與入列時不同）就丟棄結果、鏡頭標 dirty；
// 成功才建 snapshot、鏡頭標 done，並把下游尾幀標 stale（propagateDownstream 由 store 呼叫）。
// 提示詞隔離：request 只帶 compile 產出的 system/user 兩段，協作者自由文字只落在 user 段既定位置（compiler 已處理）。

import type { CompileResult } from "../core/compiler.ts";
import type { GenerationRequest, GenerationResult, ID, Shot } from "../core/types.ts";
import { buildResult, type GenerationProvider } from "./provider.ts";
import { createSnapshot, upstreamPinFor } from "./snapshot.ts";
import type { Snapshot, Asset } from "../core/types.ts";

export interface QueueItem {
  request: GenerationRequest;
}

export interface RunOutcome {
  request: GenerationRequest;
  result?: GenerationResult;
  snapshot?: Snapshot;
  staleDiscarded: boolean;
  error?: string;
}

let counter = 0;
function nextId(prefix: string): ID {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter}`;
}

export class RunQueue {
  private items: QueueItem[] = [];

  get pending(): QueueItem[] {
    return [...this.items];
  }

  enqueue(args: {
    shot: Shot;
    compiled: CompileResult;
    purpose?: GenerationRequest["purpose"];
    createdBy: string;
    now: string;
    referenceImageIds?: ID[];
  }): GenerationRequest {
    const request: GenerationRequest = {
      id: nextId("req"),
      shotId: args.shot.id,
      purpose: args.purpose ?? "storyboard",
      systemPrompt: args.compiled.systemPrompt,
      userPrompt: args.compiled.userPrompt,
      recipeHash: args.compiled.recipeHash,
      state: "pending",
      createdBy: args.createdBy,
      createdAt: args.now,
      idempotencyKey: `${args.shot.id}:${args.compiled.recipeHash}`,
      providerId: undefined,
      referenceImageIds: args.referenceImageIds ?? [],
    };
    // 冪等：同鏡同 recipeHash 已在列就不重複入列
    const dup = this.items.find((i) => i.request.idempotencyKey === request.idempotencyKey);
    if (dup) return dup.request;
    this.items.push({ request });
    return request;
  }

  cancel(requestId: ID): boolean {
    const item = this.items.find((i) => i.request.id === requestId);
    if (!item || item.request.state !== "pending") return false;
    item.request.state = "cancelled";
    this.items = this.items.filter((i) => i.request.id !== requestId);
    return true;
  }

  async processNext(args: {
    provider: GenerationProvider;
    currentShot: Shot;
    assets: Asset[];
    allShots: Shot[];
    now: string;
  }): Promise<RunOutcome | null> {
    const item = this.items.shift();
    if (!item) return null;
    const request = item.request;
    request.state = "running";
    request.providerId = args.provider.id;
    try {
      const providerResult = await args.provider.submit(request);
      // stale guard：執行期間鏡頭語意被改，丟棄結果
      if (args.currentShot.recipeHash && args.currentShot.recipeHash !== request.recipeHash) {
        request.state = "cancelled";
        return { request, staleDiscarded: true };
      }
      const result = buildResult(request, providerResult, nextId("res"), args.now);
      const upstream = args.allShots.find((s) => s.id === args.currentShot.prevShotId);
      const snapshot = createSnapshot({
        id: nextId("snap"),
        shot: args.currentShot,
        recipeHash: request.recipeHash,
        result,
        assets: args.assets,
        upstreamSnapshotId: upstream ? upstreamPinFor(upstream) : undefined,
        now: args.now,
      });
      request.state = "completed";
      return { request, result, snapshot, staleDiscarded: false };
    } catch (err) {
      request.state = "failed";
      return { request, staleDiscarded: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}
