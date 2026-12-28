// SPDX-License-Identifier: MIT
// 介面（整合版，小繆；含 WP-D 代補的看板與 Director 時間軸）
// 頁面：專案首頁／分鏡表／節點畫布／走位台／Director 時間軸，主流程串 compile、validate、Run、snapshot、尾幀接龍。
import { useEffect, useMemo, useState } from "react";
import { ShotCanvas } from "../canvas/ShotCanvas.tsx";
import { addImage, compileFor, createProject, addShot, approveShotSnapshot, linkTailframe, runShot, seedDemo, setGreymodelApproved, setStoryboardApproved, sortedShots, touchShot, validateFor, type Workspace } from "../state/ops.ts";
import { emptyWorkspace } from "../state/ops.ts";
import { checkGreymodelApproval, checkStoryboardApproval } from "../core/imageApproval.ts";
import { getDefaultImageStore, tinyPngBlob } from "../storage/imageStore.ts";
import { Stage3D } from "../stage/Stage3D.tsx";
import type { Shot } from "../core/types.ts";

const STORAGE_KEY = "oss-node-editor-workspace-v1";
type View = "projects" | "shots" | "canvas" | "stage" | "director";

function loadWorkspace(): Workspace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...emptyWorkspace, ...(JSON.parse(raw) as Workspace) };
  } catch { /* ignore */ }
  return seedDemo(new Date().toISOString());
}

const RUN_LABEL: Record<string, string> = { idle: "未跑", dirty: "dirty", queued: "排隊", running: "執行中", done: "完成", failed: "失敗" };
const TAIL_LABEL: Record<string, string> = { linked: "尾幀已接", missing: "尾幀未接", stale: "尾幀過期" };

export function App() {
  const [ws, setWs] = useState<Workspace>(loadWorkspace);
  const [view, setView] = useState<View>("shots");
  const [projectId, setProjectId] = useState<string | undefined>(() => loadWorkspace().projects[0]?.id);
  const [shotId, setShotId] = useState<string | undefined>();
  const [greyMode, setGreyMode] = useState(false);
  const [runMsg, setRunMsg] = useState("");
  const [stageMsg, setStageMsg] = useState("");

  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(ws)); }, [ws]);
  // seed 圖片紀錄的 blob 本體落地到 IndexedDB（紀錄先行、本體補寫），確保 blobKey 查得到真圖
  useEffect(() => {
    const store = getDefaultImageStore();
    for (const img of ws.images) {
      if (img.blobKey.startsWith("seed/")) {
        void store.ensureImage(img.blobKey, tinyPngBlob()).catch(() => { /* IndexedDB 不可用時核准仍以紀錄為準，儲存錯誤不靜默吞：見 docs/image-storage.md */ });
      }
    }
  }, [ws.images]);
  const project = ws.projects.find((p) => p.id === projectId) ?? ws.projects[0];
  const shots = useMemo(() => (project ? sortedShots(ws, project.id) : []), [ws, project]);
  const shot: Shot | undefined = shots.find((s) => s.id === shotId) ?? shots[0];
  const assets = ws.assets.filter((a) => a.projectId === project?.id);
  const assetName = (id: string) => assets.find((a) => a.id === id)?.name ?? shot?.props.find((p) => p.localId === id)?.label ?? id;
  const now = () => new Date().toISOString();

  const compiled = shot && project ? compileFor(ws, shot) : null;
  const issues = shot && project ? validateFor(ws, shot) : [];

  return (
    <div className="app">
      <header>
        <h1>影片鏡頭節點編輯器（開源版）</h1>
        <nav>
          <button onClick={() => setView("projects")} className={view === "projects" ? "active" : ""}>專案首頁</button>
          <button onClick={() => setView("shots")} className={view === "shots" ? "active" : ""}>分鏡表</button>
          <button onClick={() => setView("canvas")} className={view === "canvas" ? "active" : ""}>節點畫布</button>
          <button onClick={() => setView("stage")} className={view === "stage" ? "active" : ""}>走位台</button>
          <button onClick={() => setView("director")} className={view === "director" ? "active" : ""}>Director 時間軸</button>
        </nav>
      </header>

      {view === "projects" && (
        <section>
          <h2>專案</h2>
          <ul>
            {ws.projects.map((p) => (
              <li key={p.id}>
                <button onClick={() => { setProjectId(p.id); setView("shots"); }}>{p.name}</button>
                <span> {sortedShots(ws, p.id).length} 鏡</span>
              </li>
            ))}
          </ul>
          <button onClick={() => { const r = createProject(ws, `新專案 ${ws.projects.length + 1}`, now()); setWs(r.ws); setProjectId(r.project.id); }}>
            建專案
          </button>
          <button onClick={() => { const demo = seedDemo(now()); setWs(demo); setProjectId(demo.projects[0]?.id); }}>載入示範專案</button>
          <button onClick={() => { setWs(emptyWorkspace); setProjectId(undefined); }}>清空</button>
        </section>
      )}

      {project && view !== "projects" && (
        <section>
          <h2>{project.name}</h2>
          {view === "shots" && (
            <div>
              <table>
                <thead><tr><th>鏡</th><th>標題</th><th>時長</th><th>Run 狀態</th><th>尾幀</th><th>recipeHash</th></tr></thead>
                <tbody>
                  {shots.map((s) => (
                    <tr key={s.id} onClick={() => setShotId(s.id)} className={shot?.id === s.id ? "selected" : ""}>
                      <td>{s.order}</td><td>{s.title}</td><td>{s.durationSec}s</td>
                      <td>{RUN_LABEL[s.runState]}</td><td>{s.order === 1 ? "—" : TAIL_LABEL[s.tailframeStatus]}</td>
                      <td><code>{s.recipeHash?.slice(0, 10) ?? "—"}</code></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button onClick={() => { const r = addShot(ws, project.id, `新鏡頭 ${shots.length + 1}`); setWs(r.ws); setShotId(r.shot.id); }}>建鏡</button>
              {shot && (
                <div className="editor">
                  <h3>鏡 {shot.order} 編輯</h3>
                  <label>標題 <input value={shot.title} onChange={(e) => setWs(touchShot(ws, { ...shot, title: e.target.value }))} /></label>
                  <label>時長（秒） <input type="number" value={shot.durationSec} onChange={(e) => setWs(touchShot(ws, { ...shot, durationSec: Number(e.target.value) }))} /></label>
                  <label>景別 <input value={shot.camera.shotSize} onChange={(e) => setWs(touchShot(ws, { ...shot, camera: { ...shot.camera, shotSize: e.target.value } }))} /></label>
                  <label>焦段 mm <input type="number" value={shot.camera.focalLengthMm} onChange={(e) => setWs(touchShot(ws, { ...shot, camera: { ...shot.camera, focalLengthMm: Number(e.target.value) } }))} /></label>
                  {(() => { const c = checkStoryboardApproval(ws.images, shot); return (<>
                  <label>分鏡圖核准 <input type="checkbox" checked={shot.storyboardApproved} disabled={!shot.storyboardApproved && !c.ok} onChange={(e) => { const r = setStoryboardApproved(ws, shot.id, e.target.checked); setWs(r.ws); if (!r.check.ok) setRunMsg(`分鏡核准被擋：${r.check.message}`); }} /></label>
                  {!c.ok && <span>{c.message}</span>}
                  </>); })()}
                  {(() => { const c = checkGreymodelApproval(ws.images, shot); return (<>
                  <label>灰模核准 <input type="checkbox" checked={shot.greymodelApproved} disabled={!shot.greymodelApproved && !c.ok} onChange={(e) => { const r = setGreymodelApproved(ws, shot.id, e.target.checked); setWs(r.ws); if (!r.check.ok) setRunMsg(`灰模核准被擋：${r.check.message}`); }} /></label>
                  {!c.ok && <span>{c.message}</span>}
                  </>); })()}
                  <div className="panel">
                    <h4>驗證</h4>
                    {issues.length === 0 ? <p>無問題</p> : issues.map((i, idx) => <p key={idx} className={i.level}>{i.level === "error" ? "錯誤" : "警告"}：{i.message}</p>)}
                  </div>
                  <div className="panel">
                    <h4>編譯結果（recipeHash <code>{compiled?.recipeHash.slice(0, 12)}</code>）</h4>
                    <details><summary>系統段</summary><pre>{compiled?.systemPrompt}</pre></details>
                    <details open><summary>使用者段</summary><pre>{compiled?.userPrompt}</pre></details>
                  </div>
                  <button onClick={async () => {
                    const r = await runShot(ws, shot.id, now());
                    setWs(r.ws);
                    setRunMsg(r.outcome === "done" ? `Run 完成，snapshot ${r.snapshot?.id} 已釘版` : r.outcome === "validation-error" ? "驗證有錯誤，已擋下 Run" : `Run 結果：${r.outcome} ${r.error ?? ""}`);
                  }}>單鏡 Run</button>
                  <button onClick={() => setWs(approveShotSnapshot(ws, shot.id, now()))}>核准 snapshot</button>
                  <button onClick={() => setWs(linkTailframe(ws, shot.id))}>接上一鏡尾幀</button>
                  {runMsg && <p role="status">{runMsg}</p>}
                </div>
              )}
            </div>
          )}
          {view === "canvas" && shot && (
            <ShotCanvas
              shot={shot}
              assetName={assetName}
              layout={ws.layouts.find((l) => l.projectId === project.id)}
              onLayoutChange={(layout) => setWs({ ...ws, layouts: [...ws.layouts.filter((l) => l.projectId !== project.id), layout] })}
              onShotChange={(next) => setWs(touchShot(ws, next))}
            />
          )}
          {view === "stage" && shot && (
            <div>
              <label>灰模模式 <input type="checkbox" checked={greyMode} onChange={(e) => setGreyMode(e.target.checked)} /></label>
              <Stage3D shot={shot} assets={assets} greyMode={greyMode} onExportGrey={async (url) => {
                const a = document.createElement("a");
                a.href = url;
                a.download = `greymodel-shot-${shot.order}.png`;
                a.click();
                // 灰模圖存入 IndexedDB 並建立真實 ShotImage 紀錄，不再用佔位 id
                try {
                  const blob = await (await fetch(url)).blob();
                  const store = getDefaultImageStore();
                  const put = await store.putImage(blob);
                  const r = addImage(ws, { shotId: shot.id, kind: "greymodel", blobKey: put.blobKey, contentHash: put.contentHash, geometryHash: shot.greymodelGeometryHash, now: now() });
                  if (r.replaced) await store.deleteImage(r.replaced.blobKey);
                  setWs(r.ws);
                  setStageMsg("灰模圖已存入本地圖片庫並建立紀錄（未核准），回分鏡表看板核准。");
                } catch (err) {
                  setStageMsg(`灰模圖存入失敗：${err instanceof Error ? err.message : String(err)}`);
                }
              }} />
              <p>灰模匯出後一律未核准，回分鏡表看板核准（greymodelApproved 只由看板寫入）。</p>
              {stageMsg && <p role="status">{stageMsg}</p>}
            </div>
          )}
          {view === "director" && (
            <div className="timeline">
              {shots.map((s) => (
                <button key={s.id} className={`clip ${shot?.id === s.id ? "selected" : ""}`} onClick={() => { setShotId(s.id); setView("shots"); }}>
                  <strong>鏡 {s.order}</strong><span>{s.title}</span>
                  <span>{RUN_LABEL[s.runState]}</span>
                  <span>{s.order === 1 ? "首鏡" : TAIL_LABEL[s.tailframeStatus]}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}
      {!project && view !== "projects" && <p>尚無專案，先到專案首頁建專案或載入示範專案。</p>}
      <footer><small>MIT License・本地優先，無後端・生成端為可插拔 provider（內建本機模擬與手動匯入）</small></footer>
    </div>
  );
}
