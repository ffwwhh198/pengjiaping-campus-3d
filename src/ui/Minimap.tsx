import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import {
  CAMPUS_BUILDINGS,
  CAMPUS_ROADS,
  EAST_STADIUM_PITCH,
  LANDMARKS,
  WEST_STADIUM_PITCH,
  YIHAI_LAKE,
} from '../data/campusData';

export interface MinimapHandle {
  updatePose: (playerX: number, playerZ: number, headingRad: number) => void;
}

interface MinimapProps {
  visitedIds: Set<string>;
  onOpenTeleport: () => void;
}

const MAP_W = 204;
const MAP_H = 188;
const WORLD_MIN_X = -465;
const WORLD_MAX_X = 640;
const WORLD_MIN_Z = -430;
const WORLD_MAX_Z = 560;

function worldToCanvas(x: number, z: number): [number, number] {
  const pad = 10;
  const nx = (x - WORLD_MIN_X) / (WORLD_MAX_X - WORLD_MIN_X);
  const nz = (z - WORLD_MIN_Z) / (WORLD_MAX_Z - WORLD_MIN_Z);
  return [pad + nx * (MAP_W - pad * 2), pad + nz * (MAP_H - pad * 2)];
}

/**
 * Zero-React-Rerender Direct-Canvas Minimap:
 * Static campus base map is baked once to an offscreen canvas; player position & heading sector
 * are drawn imperatively via `ref.updatePose(x, z, heading)` at 15Hz without triggering React state updates!
 */
export const Minimap = React.memo(
  forwardRef<MinimapHandle, MinimapProps>(({ visitedIds, onOpenTeleport }, ref) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const baseLayerRef = useRef<HTMLCanvasElement | null>(null);
    const visitedRef = useRef<Set<string>>(visitedIds);
    const lastPoseRef = useRef<{ x: number; z: number; h: number }>({ x: -366, z: -201, h: 1.2 });

    const drawOverlay = (playerX: number, playerZ: number, headingRad: number) => {
      const canvas = canvasRef.current;
      const base = baseLayerRef.current;
      if (!canvas || !base) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, MAP_W, MAP_H);
      ctx.drawImage(base, 0, 0, MAP_W, MAP_H);

      const visited = visitedRef.current;
      for (const lm of LANDMARKS) {
        const [lx, ly] = worldToCanvas(lm.beaconPos[0], lm.beaconPos[1]);
        const done = visited.has(lm.id);
        ctx.beginPath();
        ctx.arc(lx, ly, done ? 3.2 : 3.8, 0, Math.PI * 2);
        ctx.fillStyle = done ? '#34D399' : '#FBBF24';
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = done ? '#064E3B' : '#451A03';
        ctx.stroke();
      }

      const [px, py] = worldToCanvas(playerX, playerZ);
      const clampedX = Math.max(8, Math.min(MAP_W - 8, px));
      const clampedY = Math.max(8, Math.min(MAP_H - 8, py));
      const dirAngle = headingRad - Math.PI / 2;
      const fovHalf = 0.52;

      const grad = ctx.createRadialGradient(clampedX, clampedY, 2, clampedX, clampedY, 26);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.58)');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0.0)');

      ctx.beginPath();
      ctx.moveTo(clampedX, clampedY);
      ctx.arc(clampedX, clampedY, 26, dirAngle - fovHalf, dirAngle + fovHalf);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(clampedX, clampedY, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#38BDF8';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      ctx.restore();
    };

    useImperativeHandle(ref, () => ({
      updatePose: (x: number, z: number, headingRad: number) => {
        lastPoseRef.current.x = x;
        lastPoseRef.current.z = z;
        lastPoseRef.current.h = headingRad;
        drawOverlay(x, z, headingRad);
      },
    }));

    useEffect(() => {
      visitedRef.current = visitedIds;
      const p = lastPoseRef.current;
      drawOverlay(p.x, p.z, p.h);
    }, [visitedIds]);

    useEffect(() => {
      const off = document.createElement('canvas');
      off.width = MAP_W * 2;
      off.height = MAP_H * 2;
      const ctx = off.getContext('2d');
      if (!ctx) return;

      ctx.scale(2, 2);
      ctx.fillStyle = 'rgba(11, 18, 32, 0.92)';
      ctx.fillRect(0, 0, MAP_W, MAP_H);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 0.7;
      for (let x = 24; x < MAP_W; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, MAP_H);
        ctx.stroke();
      }
      for (let y = 24; y < MAP_H; y += 28) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(MAP_W, y);
        ctx.stroke();
      }

      const drawPoly = (pts: [number, number][], fill: string, stroke?: string) => {
        if (pts.length < 3) return;
        ctx.beginPath();
        const [sx, sy] = worldToCanvas(pts[0][0], pts[0][1]);
        ctx.moveTo(sx, sy);
        for (let i = 1; i < pts.length; i++) {
          const [px, py] = worldToCanvas(pts[i][0], pts[i][1]);
          ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        if (stroke) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      };

      if (WEST_STADIUM_PITCH) {
        drawPoly(WEST_STADIUM_PITCH.points, 'rgba(52, 211, 153, 0.34)', 'rgba(239, 108, 77, 0.75)');
      }
      if (EAST_STADIUM_PITCH) {
        drawPoly(EAST_STADIUM_PITCH.points, 'rgba(52, 211, 153, 0.28)', 'rgba(239, 108, 77, 0.65)');
      }

      if (YIHAI_LAKE.outer.length >= 3) {
        drawPoly(YIHAI_LAKE.outer, 'rgba(45, 212, 191, 0.55)', 'rgba(94, 234, 212, 0.85)');
        for (const isl of YIHAI_LAKE.islands) {
          drawPoly(isl, 'rgba(74, 130, 82, 0.9)');
        }
      }

      ctx.strokeStyle = 'rgba(203, 213, 225, 0.24)';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const road of CAMPUS_ROADS) {
        if (road.points.length < 2) continue;
        ctx.lineWidth = road.width >= 9 ? 1.5 : 0.85;
        ctx.beginPath();
        const [rx0, ry0] = worldToCanvas(road.points[0][0], road.points[0][1]);
        ctx.moveTo(rx0, ry0);
        for (let i = 1; i < road.points.length; i++) {
          const [rx, ry] = worldToCanvas(road.points[i][0], road.points[i][1]);
          ctx.lineTo(rx, ry);
        }
        ctx.stroke();
      }

      for (const b of CAMPUS_BUILDINGS) {
        if (!b.outers[0]) continue;
        const fill =
          b.name === '问鼎堂'
            ? 'rgba(248, 250, 252, 0.9)'
            : b.name === '大学生活动中心'
              ? 'rgba(249, 115, 22, 0.78)'
              : b.style === 'dorm'
                ? 'rgba(226, 146, 118, 0.58)'
                : 'rgba(218, 128, 104, 0.72)';
        drawPoly(b.outers[0], fill);
      }

      baseLayerRef.current = off;
      const p = lastPoseRef.current;
      drawOverlay(p.x, p.z, p.h);
    }, []);

    return (
      <div
        className="glass-panel rounded-2xl p-2 pointer-events-auto select-none transition hover:border-white/25 cursor-pointer"
        onClick={onOpenTeleport}
        title="点击打开快捷传送菜单 (M)"
      >
        <div className="relative overflow-hidden rounded-xl border border-white/10">
          <canvas
            ref={canvasRef}
            width={MAP_W * 2}
            height={MAP_H * 2}
            style={{ width: MAP_W, height: MAP_H }}
            className="block"
          />
          <span className="absolute top-1.5 right-2 text-[10px] font-bold tracking-wider text-sky-300/90 bg-slate-950/65 px-1.5 py-0.5 rounded">
            N ↑
          </span>
          <span className="absolute bottom-1.5 left-2 text-[10px] text-slate-100 bg-slate-950/80 px-1.5 py-0.5 rounded">
            M 传送 · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer"
              title="地图数据与许可" onClick={e => e.stopPropagation()}>© OpenStreetMap</a>
          </span>
        </div>
      </div>
    );
  })
);
