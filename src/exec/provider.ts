// SPDX-License-Identifier: MIT
// WP-C 執行層・provider 介面（整合代補版，小繆）
// 說明：毛毛 WP-C 原件交件連結未到、Drive 讀取受限，先照 v0.4 型別與規格代補頂住整合；
// WP-C 原件到件後以原件換入，本檔標明出處以便對照。
// provider 不綁平台：開源版內建 manual（手動匯入）與 local-simulated（本機模擬，供離線驗證主流程）。

import { hashString } from "../core/compiler.ts";
import type { GenerationRequest, GenerationResult, ID } from "../core/types.ts";

export interface ProviderResult {
  providerJobId: string;
  seed: number;
  assetHash: string;
  note: string;
}

export interface GenerationProvider {
  id: string;
  label: string;
  submit(request: GenerationRequest): Promise<ProviderResult>;
}

// 本機模擬 provider：不呼叫任何外部生成服務，依 recipeHash 確定性產生結果參照。
// 用途：離線驗證 Run 佇列、snapshot 釘版與尾幀接龍主流程；接真實生成端時換實作即可。
export class LocalSimulatedProvider implements GenerationProvider {
  id = "local-simulated";
  label = "本機模擬（離線驗證用）";
  async submit(request: GenerationRequest): Promise<ProviderResult> {
    const seedText = hashString(request.recipeHash + request.id);
    const seed = parseInt(seedText.slice(0, 8), 16);
    return {
      providerJobId: `sim-${request.id}`,
      seed,
      assetHash: hashString(`result:${request.shotId}:${request.recipeHash}:${seed}`),
      note: "本機模擬結果（未呼叫外部生成服務）",
    };
  }
}

// 手動匯入 provider：使用者在外部生成後把結果回填，complete 時驗證 request 對應與呼叫者標記。
export class ManualImportProvider implements GenerationProvider {
  id = "manual-import";
  label = "手動匯入";
  async submit(_request: GenerationRequest): Promise<ProviderResult> {
    throw new Error("manual-import 不自動送出：請以 completeManualResult 回填結果");
  }
}

export function buildResult(
  request: GenerationRequest,
  provider: ProviderResult,
  resultId: ID,
  now: string,
): GenerationResult {
  return {
    id: resultId,
    shotId: request.shotId,
    requestId: request.id,
    mediaKind: request.purpose === "video" ? "video" : "image",
    blobKey: `local://${request.shotId}/${provider.assetHash}`,
    note: provider.note,
    score: 0,
    createdAt: now,
    assetHash: provider.assetHash,
    seed: provider.seed,
    providerJobId: provider.providerJobId,
  };
}
