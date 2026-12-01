// Print-style floor plan: walls, openings, cabinets and the dimensions a
// fitter or customer needs, as plain shapes in mm for FloorPlanDrawing.jsx
// (docs/elevation-drawings-spec.md, Phase 2). Walls are stored in planner px
// (mm * PLANNER_SCALE); everything returned here is in mm.

import { PLANNER_SCALE, computeWallBodies, getWallThickness } from './wallGeometry';
import { cabinetBadges, isCarcassCabinet } from './formulaEngine';
import { countertopOutline } from './countertopOverhang';
import { elevationGroups, widthChain, cabinetFrame } from './elevations';

const S = PLANNER_SCALE;
const pt = (p) => ({ x: p.x / S, y: p.y / S });
const add = (a, b, k = 1) => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const len = (v) => Math.hypot(v.x, v.y);
const unit = (v) => { const l = len(v) || 1; return { x: v.x / l, y: v.y / l }; };
const dot = (a, b) => a.x * b.x + a.y * b.y;
const r0 = (v) => Math.round(v);

const WALL_DIM_GAP = 350;     // wall length dimension, past the wall's outer face
const OPENING_DIM_GAP = 170;  // opening chain, between the wall and its length
const RUN_DIM_GAP = 250;      // cabinet chain, in front of the deepest unit

function dimension(a, b, normal, offset, extFrom = 0) {
  return { a, b, n: normal, offset, extFrom, label: r0(len(sub(b, a))) };
}

function cabinetCorners(cab) {
  const { center, front, right } = cabinetFrame(cab);
  const hw = (Number(cab.width) || 0) / 2, hd = (Number(cab.depth) || 0) / 2;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sr, sf]) => add(add(center, right, sr * hw), front, sf * hd));
}

export function floorPlanModel({ cabinets = [], walls = [], elements = [], room = {} } = {}) {
  const bodies = walls.length ? computeWallBodies(walls, S) : [];
  const wallShapes = [];
  const dims = [];
  const openings = [];

  walls.forEach((wall, i) => {
    const body = bodies[i];
    const a = pt(body.faceStart), b = pt(body.faceEnd);
    const L = len(sub(b, a));
    if (!L) return;
    const u = unit(sub(b, a));
    const t = getWallThickness(wall);
    const outward = body.outerStart ? unit(sub(pt(body.outerStart), a)) : { x: -u.y, y: u.x };
    // Only the part of outerStart-faceStart across the wall is its outward side.
    const across = dot(outward, { x: -u.y, y: u.x }) >= 0 ? { x: -u.y, y: u.x } : { x: u.y, y: -u.x };
    const outerA = body.outerStart ? pt(body.outerStart) : add(a, across, t);
    const outerB = body.outerEnd ? pt(body.outerEnd) : add(b, across, t);
    wallShapes.push({ index: i, pts: [a, b, outerB, outerA] });
    dims.push({ ...dimension(a, b, across, t + WALL_DIM_GAP, t), kind: 'wall' });

    const onWall = elements
      .filter(el => el.embeddedInWall && el.wallIndex === i && (el.type === 'window' || el.type === 'door'))
      .map(el => {
        const w = Number(el.w) || 900;
        const along = dot(sub({ x: el.x, y: el.y }, a), u);
        return { el, w, s0: Math.max(0, along - w / 2), s1: Math.min(L, along + w / 2) };
      })
      .sort((p, q) => p.s0 - q.s0);
    onWall.forEach(({ el, s0, s1 }) => {
      const p0 = add(a, u, s0), p1 = add(a, u, s1);
      const room = { x: -across.x, y: -across.y };
      openings.push({
        id: el.id, type: el.type,
        rect: [p0, p1, add(p1, across, t), add(p0, across, t)],
        // Door: hinged at the opening's start on the room-side face, swinging into the room.
        hinge: p0, closedEnd: p1, openEnd: add(p0, room, s1 - s0),
        sweep: (u.x * room.y - u.y * room.x) > 0 ? 1 : 0,
        along: u, across,
      });
    });
    if (onWall.length) {
      const marks = [0, ...onWall.flatMap(o => [o.s0, o.s1]), L];
      for (let k = 1; k < marks.length; k++) {
        if (marks[k] - marks[k - 1] < 1) continue;
        dims.push({ ...dimension(add(a, u, marks[k - 1]), add(a, u, marks[k]), across, t + OPENING_DIM_GAP, t), kind: 'opening' });
      }
    }
  });

  const badges = cabinetBadges(cabinets);
  const units = cabinets.map(cab => ({
    id: cab.id, badge: badges.get(cab.id),
    pts: cabinetCorners(cab),
    center: cabinetFrame(cab).center,
    wall: cab.category === 'wall',
    appliance: !isCarcassCabinet(cab),
  }));

  elevationGroups({ cabinets, walls, elements, room }).forEach(group => {
    const floor = group.items.filter(it => it.category !== 'wall');
    if (!floor.length) return;
    const { origin, right, normal } = group.frame;
    const depth = Math.max(...floor.map(it => Number(cabinets.find(c => c.id === it.id)?.depth) || 0));
    const chain = widthChain(floor, group.kind === 'wall' ? { from: 0, to: group.length } : null);
    // Walls: chain in front of the units; islands: behind them.
    const side = group.kind === 'wall' ? normal : { x: -normal.x, y: -normal.y };
    const offset = group.kind === 'wall' ? depth + RUN_DIM_GAP : RUN_DIM_GAP;
    chain.segments.forEach(s => {
      dims.push({ ...dimension(add(origin, right, s.x0), add(origin, right, s.x1), side, offset, group.kind === 'wall' ? depth : 0), kind: 'run' });
    });
  });

  const all = [...wallShapes.flatMap(w => w.pts), ...units.flatMap(c => c.pts)];
  const bbox = all.length
    ? { x0: Math.min(...all.map(p => p.x)), y0: Math.min(...all.map(p => p.y)), x1: Math.max(...all.map(p => p.x)), y1: Math.max(...all.map(p => p.y)) }
    : { x0: 0, y0: 0, x1: 1000, y1: 1000 };
  if (wallShapes.length) {
    const gap = 950;
    dims.push({ ...dimension({ x: bbox.x0, y: bbox.y0 }, { x: bbox.x1, y: bbox.y0 }, { x: 0, y: -1 }, gap), kind: 'overall' });
    dims.push({ ...dimension({ x: bbox.x0, y: bbox.y1 }, { x: bbox.x0, y: bbox.y0 }, { x: -1, y: 0 }, gap), kind: 'overall' });
  }

  const countertop = countertopOutline(cabinets).map(([p, q]) => [{ x: p[0], y: p[1] }, { x: q[0], y: q[1] }]);
  return { walls: wallShapes, openings, units, countertop, dims, bbox };
}
