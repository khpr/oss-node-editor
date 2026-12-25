// SPDX-License-Identifier: MIT
// WP-D 走位台・3D 場景（整合代補版，小繆）
// 說明：圓圓 WP-D 八支 oss-stage 上傳 Drive 多次中斷、Drive 尚無檔案，圓圓已同意先代補頂住整合；
// WP-D 原件到件後以原件換入，本檔標明出處。功能：柱狀體走位、道具盒、攝影機起訖與視線箭頭、
// 灰模模式、灰模定版圖匯出（PNG data URL 回呼）。
import { useEffect, useRef } from "react";
import * as THREE from "three";
import type { Asset, Shot } from "../core/types.ts";

export interface Stage3DProps {
  shot: Shot;
  assets: Asset[];
  greyMode: boolean;
  onExportGrey?: (dataUrl: string) => void;
}

const DEPTH_COLOR: Record<string, number> = { fore: 0xff8c42, mid: 0x4da3ff, back: 0x9b7bff };

export function Stage3D({ shot, assets, greyMode, onExportGrey }: Stage3DProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const exportRef = useRef<(() => string) | null>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const width = mount.clientWidth || 640;
    const height = 380;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(width, height);
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(greyMode ? 0x2b2b2b : 0x1a2332);
    const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 100);
    camera.position.set(7, 7, 9);
    camera.lookAt(0, 0.8, 0);

    scene.add(new THREE.AmbientLight(0xffffff, 0.7));
    const key = new THREE.DirectionalLight(0xffd9a0, 1.2);
    key.position.set(-4, 6, -3);
    scene.add(key);
    const grid = new THREE.GridHelper(12, 12, 0x666666, 0x3a3a3a);
    scene.add(grid);

    const nameOf = (id: string) => assets.find((a) => a.id === id)?.name ?? shot.props.find((p) => p.localId === id)?.label ?? id;
    const posOf = (id: string): THREE.Vector3 | null => {
      if (id === "camera") return new THREE.Vector3(shot.camera.from.x, 1.5, shot.camera.from.z);
      const p = shot.placements.find((x) => x.refId === id);
      if (p) return new THREE.Vector3(p.x, 1, p.z);
      const prop = shot.props.find((x) => x.localId === id);
      if (prop) return new THREE.Vector3(prop.x, 0.5, prop.z);
      return null;
    };

    for (const p of shot.placements) {
      const h = (assets.find((a) => a.id === p.refId)?.heightCm ?? 170) / 100;
      const geo = new THREE.CylinderGeometry(0.28, 0.32, h, 20);
      const mat = new THREE.MeshStandardMaterial({ color: greyMode ? 0xaaaaaa : (DEPTH_COLOR[p.depthLayer] ?? 0xcccccc) });
      const body = new THREE.Mesh(geo, mat);
      body.position.set(p.x, h / 2, p.z);
      body.rotation.y = THREE.MathUtils.degToRad(p.rotationY);
      scene.add(body);
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 16, 12),
        new THREE.MeshStandardMaterial({ color: greyMode ? 0xcccccc : 0xffd9b3 }),
      );
      head.position.set(p.x, h + 0.18, p.z);
      scene.add(head);
      void nameOf;
      if (p.gazeTarget) {
        const target = posOf(p.gazeTarget);
        if (target) {
          const origin = new THREE.Vector3(p.x, h + 0.18, p.z);
          const dir = target.clone().sub(origin);
          const len = dir.length();
          if (len > 0.05) scene.add(new THREE.ArrowHelper(dir.normalize(), origin, len, 0xffe066, 0.22, 0.12));
        }
      }
    }
    for (const prop of shot.props) {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.9 * prop.scale, 0.6 * prop.scale, 0.9 * prop.scale),
        new THREE.MeshStandardMaterial({ color: greyMode ? 0x888888 : 0x8a97a5 }),
      );
      box.position.set(prop.x, 0.3 * prop.scale, prop.z);
      box.rotation.y = THREE.MathUtils.degToRad(prop.rotationY);
      scene.add(box);
    }
    // 攝影機起訖點與路徑
    const camMat = new THREE.MeshStandardMaterial({ color: 0xffe066 });
    const fromMesh = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 12), camMat);
    fromMesh.position.set(shot.camera.from.x, shot.camera.from.y, shot.camera.from.z);
    scene.add(fromMesh);
    const toMesh = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 12), new THREE.MeshStandardMaterial({ color: 0x66ff99 }));
    toMesh.position.set(shot.camera.to.x, shot.camera.to.y, shot.camera.to.z);
    scene.add(toMesh);
    const path = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(shot.camera.from.x, shot.camera.from.y, shot.camera.from.z),
        new THREE.Vector3(shot.camera.to.x, shot.camera.to.y, shot.camera.to.z),
        new THREE.Vector3(shot.camera.lookAt.x, shot.camera.lookAt.y, shot.camera.lookAt.z),
      ]),
      new THREE.LineBasicMaterial({ color: 0xffe066 }),
    );
    scene.add(path);

    renderer.render(scene, camera);
    exportRef.current = () => renderer.domElement.toDataURL("image/png");
    return () => {
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, [shot, assets, greyMode]);

  return (
    <div>
      <div ref={mountRef} style={{ width: "100%", minHeight: 380 }} data-testid="stage3d" />
      {onExportGrey && (
        <button type="button" onClick={() => exportRef.current && onExportGrey(exportRef.current())}>
          匯出灰模定版圖（PNG）
        </button>
      )}
    </div>
  );
}
