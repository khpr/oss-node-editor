// SPDX-License-Identifier: MIT
// WP-B 節點畫布・React Flow 單鏡畫布（整合代補版，小繆；WP-B 原件到件後換入）
// 五類節點、型別化連線、tap-to-connect 走 onConnect 並映射回語意欄位（edges.ts）、
// 排版位置存 CanvasLayout（與語意分開，不進 recipeHash）。
import { useMemo } from "react";
import { Background, Controls, ReactFlow, type Connection, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { CanvasLayout, Shot } from "../core/types.ts";
import { applyConnection, buildGraph, canConnect, type PortKind } from "./edges.ts";

const KIND_COLOR: Record<string, string> = {
  scene: "#2e7d32",
  character: "#1565c0",
  shot: "#6a1b9a",
  storyboard: "#ef6c00",
  tailframe: "#00838f",
};

export interface ShotCanvasProps {
  shot: Shot;
  assetName: (id: string) => string;
  layout?: CanvasLayout;
  onLayoutChange: (layout: CanvasLayout) => void;
  onShotChange: (shot: Shot) => void;
}

export function ShotCanvas({ shot, assetName, layout, onLayoutChange, onShotChange }: ShotCanvasProps) {
  const { nodes, edges } = useMemo(() => {
    const graph = buildGraph(shot, assetName);
    const flowNodes: Node[] = graph.nodes.map((n, i) => ({
      id: n.id,
      position: layout?.nodePositions[n.id] ?? { x: (i % 3) * 240, y: Math.floor(i / 3) * 140 },
      data: { label: n.label },
      style: { background: KIND_COLOR[n.kind] ?? "#444", color: "#fff", borderRadius: 8, padding: 6, fontSize: 12 },
    }));
    const flowEdges: Edge[] = graph.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      label: e.mapsToField,
      animated: e.mapsToField.includes("tailframe"),
    }));
    return { nodes: flowNodes, edges: flowEdges };
  }, [shot, assetName, layout]);

  return (
    <div style={{ width: "100%", height: 420 }} data-testid="shot-canvas">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        fitView
        onNodeDragStop={(_e, node) => {
          onLayoutChange({
            projectId: shot.projectId,
            nodePositions: { ...(layout?.nodePositions ?? {}), [node.id]: node.position },
          });
        }}
        onConnect={(conn: Connection) => {
          if (!conn.source || !conn.target) return;
          // 節點 id 前綴即型別埠：char: -> character，scene: -> scene，tail: -> tailframe
          const portOf = (id: string): PortKind =>
            id.startsWith("scene:") ? "scene" : id.startsWith("tail:") ? "tailframe" : id.startsWith("sb:") ? "storyboard" : "character";
          const sourcePort = portOf(conn.source);
          const targetPort = portOf(conn.target);
          if (!canConnect(sourcePort, targetPort)) return;
          const refId = conn.source.split(":").slice(1).join(":");
          const next = applyConnection(shot, sourcePort, targetPort, refId);
          if (next) onShotChange(next);
        }}
      >
        <Background />
        <Controls />
      </ReactFlow>
    </div>
  );
}
