// Wall elevations: which cabinets and openings stand against which wall, where
// they sit along it as seen standing in the room facing it, and what their
// fronts look like. Pure data for ElevationDrawing.jsx (docs/elevation-drawings-spec.md).
//
// Units: everything returned is in mm. Walls are stored in planner px
// (mm * PLANNER_SCALE); cabinets and elements in mm. A cabinet's (x, y) is
// its unrotated footprint's top-left corner, rotation is about its centre,
// and unrotated it faces +y.

import { blindPanelWidth } from './blindCorner';
import { PLANNER_SCALE } from './wallGeometry';
import {
  getDefaultDoorCount, resolveZonePreset, BLIND_PANEL_WIDTH, BLIND_FILLER_WIDTH,
  APPLIANCE_SUBTYPES, isCarcassCabinet, isOpenBox, shelfCountFor, cabinetBadges,
} from './formulaEngine';
import { liftEntry, liftIsBiFold, liftSplit, biFoldHeights, pullOutEntry, pullOutMount } from './accessories';
import { hasCountertop, countertopOverhang } from './countertopOverhang';
import { isFloating } from './floating';
import { legHeightFor } from './heights';

const WALL_REACH_MM = 150;   // back edge this close to a wall's face counts as against it
const ALIGN_TOL = 0.09;      // ~5 degrees
const GAP = 3;               // front gaps, as in the cut list
const GOLA_DROP = 27;        // base Gola slot top under the carcass top (front cut H-30 after the 3mm gap)

const dot = (a, b) => a.x * b.x + a.y * b.y;
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const r1 = (v) => Math.round(v * 10) / 10;

export function cabinetFrame(cab) {
  const rad = ((cab.rotation || 0) * Math.PI) / 180;
  const front = { x: -Math.sin(rad), y: Math.cos(rad) };
  const right = { x: Math.cos(rad), y: Math.sin(rad) };
  const center = { x: (Number(cab.x) || 0) + (Number(cab.width) || 0) / 2, y: (Number(cab.y) || 0) + (Number(cab.depth) || 0) / 2 };
  const back = { x: center.x - front.x * cab.depth / 2, y: center.y - front.y * cab.depth / 2 };
  return { front, right, center, back };
}

// Viewer facing a wall whose room side is `roomNormal`: their right hand.
const rightOf = (roomNormal) => ({ x: roomNormal.y, y: -roomNormal.x });

function wallSegment(wall) {
  const a = { x: wall.x1 / PLANNER_SCALE, y: wall.y1 / PLANNER_SCALE };
  const b = { x: wall.x2 / PLANNER_SCALE, y: wall.y2 / PLANNER_SCALE };
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  return { a, b, len, u: len ? { x: (b.x - a.x) / len, y: (b.y - a.y) / len } : { x: 1, y: 0 } };
}

// The wall a cabinet stands against, or -1.
export function wallForCabinet(cab, walls) {
  const { front, back } = cabinetFrame(cab);
  let best = -1, bestDist = Infinity;
  walls.forEach((wall, i) => {
    const seg = wallSegment(wall);
    if (!seg.len || Math.abs(dot(front, seg.u)) > ALIGN_TOL) return;
    const along = dot(sub(back, seg.a), seg.u);
    if (along < -50 || along > seg.len + 50) return;
    // How far the back edge stands in front of the wall's face.
    const gap = dot(sub(back, seg.a), front);
    if (gap < -20 || gap > WALL_REACH_MM) return;
    if (gap < bestDist) { bestDist = gap; best = i; }
  });
  return best;
}

const isFloorUnit = (cab) => ['base', 'vanity', 'corner', 'tall'].includes(cab.category) || cab.subtype === 'Freestanding Dishwasher';
const isPanelPiece = (cab) => ['Side Panel', 'Filler', 'Panel', 'Top Panel', 'Toe Kick', 'Shelf'].includes(cab.subtype);

// Bottom and top of the cabinet box above the floor (mm).
export function cabinetHeights(cab) {
  const elevation = Number(cab.elevation) || 0;
  const leg = elevation === 0 && (isFloorUnit(cab) || isPanelPiece(cab)) && cab.category !== 'wall' ? legHeightFor(cab) : 0;
  const bottom = elevation + leg;
  return { bottom, top: bottom + (Number(cab.height) || 0), leg };
}

const doorHinge = (i, count, single = 'left') => (count <= 1 ? (single === 'right' ? 'right' : 'left') : (i % 2 === 0 ? 'left' : 'right'));

// A slot's front, inset half a gap all round so neighbours sit 3mm apart.
const slot = (kind, x, y, w, h, extra = {}) => ({ kind, x: r1(x + GAP / 2), y: r1(y + GAP / 2), w: r1(w - GAP), h: r1(h - GAP), ...extra });

// Fronts of one cabinet in its own front-view box: x 0..width from its left as
// seen from the front, y 0..height up from the box bottom.
export function cabinetFronts(cab) {
  const W = Number(cab.width) || 0, H = Number(cab.height) || 0;
  const st = cab.subtype;
  const handle = cab.doorStyle || 'Handle';
  const handlePos = cab.handlePosition || 'bottom';
  const items = [];
  if (APPLIANCE_SUBTYPES.includes(st) || st === 'Hob + Oven' || st === 'Freestanding Hood' || st === 'Hood Cabinet') {
    items.push({ kind: 'appliance', x: 0, y: 0, w: W, h: H, label: st });
    return { items, handle, golaTop: false };
  }
  if (!isCarcassCabinet(cab) || isPanelPiece(cab)) {
    items.push({ kind: 'panel', x: 0, y: 0, w: W, h: H });
    return { items, handle, golaTop: false };
  }
  const isBase = cab.category !== 'wall' && cab.category !== 'tall';
  const golaTop = handle === 'Gola' && isBase;
  const frontTop = golaTop ? H - GOLA_DROP : H;
  if (isOpenBox(cab)) {
    const n = shelfCountFor(cab);
    for (let k = 1; k <= n; k++) items.push({ kind: 'shelf', x: 0, y: r1((H * k) / (n + 1)), w: W });
    return { items, handle, golaTop: false, open: true };
  }
  const glass = st === 'Glass Door';
  const lift = liftEntry(cab);
  if (lift) {
    if (liftIsBiFold(lift)) {
      const { upper, lower } = biFoldHeights(frontTop - GAP, liftSplit(lift));
      items.push(slot('lift', 0, lower + GAP, W, upper + GAP, { part: 'upper' }));
      items.push(slot('lift', 0, 0, W, lower + GAP, { part: 'lower', pull: true }));
    } else {
      items.push(slot('lift', 0, 0, W, frontTop, { pull: true }));
    }
    return { items, handle, handlePos, golaTop };
  }
  const pull = pullOutEntry(cab);
  if (pull && pullOutMount(pull) === 'front') {
    items.push(slot('drawer', 0, 0, W, frontTop, { pullOut: true }));
    return { items, handle, handlePos, golaTop };
  }
  const zones = resolveZonePreset(cab);
  if (zones) {
    const total = zones.zones.reduce((sum, z) => sum + (Number(z.h) || 0), 0) || frontTop;
    let yTop = frontTop;
    zones.zones.forEach((z) => {
      const h = (Number(z.h) || 0) * (frontTop / total);
      const y = yTop - h;
      if (z.type === 'door') {
        const n = zones.doorCount === 2 ? 2 : 1;
        for (let i = 0; i < n; i++) items.push(slot('door', (W / n) * i, y, W / n, h, { hinge: doorHinge(i, n, cab.hingeSide) }));
      } else {
        items.push(slot('drawer', 0, y, W, h));
      }
      yTop = y;
    });
    return { items, handle, handlePos, golaTop };
  }
  if (st === 'Blind') {
    const blindLeft = (cab.blindSide || 'left') === 'left';
    const blindW = blindPanelWidth(cab);
    const doorW = W - blindW;
    const doorX = blindLeft ? blindW : 0;
    const fasciaX = blindLeft ? blindW - BLIND_FILLER_WIDTH : doorW;
    items.push({ kind: 'blind', x: blindLeft ? 0 : doorW + BLIND_FILLER_WIDTH, y: 0, w: blindW - BLIND_FILLER_WIDTH, h: frontTop });
    items.push(slot('fixed', fasciaX, 0, BLIND_FILLER_WIDTH, frontTop));
    items.push(slot('door', doorX, 0, doorW, frontTop, { hinge: blindLeft ? 'left' : 'right' }));
    return { items, handle, handlePos, golaTop };
  }
  const requested = Number(cab.doorCount ?? getDefaultDoorCount(W)) || 1;
  const tallSplit = cab.category === 'tall' && requested > 1 && st !== 'Broom/Linen';
  const cols = tallSplit ? Math.max(1, Math.round(requested / 2)) : requested;
  const colW = W / cols;
  if (tallSplit) {
    const split = Number(cab.baseHeight) || 800;
    for (let i = 0; i < cols; i++) {
      const hinge = doorHinge(i, cols, cab.hingeSide);
      // The lower door lines up with the base run's fronts (cut 30mm under the split).
      items.push(slot('door', colW * i, 0, colW, split - GOLA_DROP, { hinge, glass }));
      items.push(slot('door', colW * i, split, colW, frontTop - split, { hinge, glass }));
    }
  } else {
    for (let i = 0; i < cols; i++) items.push(slot('door', colW * i, 0, colW, frontTop, { hinge: doorHinge(i, cols, cab.hingeSide), glass }));
  }
  return { items, handle, handlePos, golaTop };
}

function placeCabinet(cab, right, origin, badges) {
  const { center } = cabinetFrame(cab);
  const x = dot(center, right) - origin - cab.width / 2;
  const { bottom, top, leg } = cabinetHeights(cab);
  const ov = hasCountertop(cab) ? countertopOverhang(cab) : null;
  return {
    id: cab.id, badge: badges.get(cab.id), label: cab.label, category: cab.category, subtype: cab.subtype,
    x: r1(x), w: Number(cab.width) || 0, bottom, top, leg,
    countertop: ov ? { left: ov.left, right: ov.right } : null,
    ...(isFloating(cab) ? { floating: true } : {}),
    ...cabinetFronts(cab),
  };
}

function openingsOnWall(elements, wallIndex, right, origin) {
  return (elements || [])
    .filter(el => el.embeddedInWall && el.wallIndex === wallIndex && (el.type === 'window' || el.type === 'door'))
    .map(el => {
      const w = Number(el.w) || 900;
      const xc = dot({ x: el.x, y: el.y }, right) - origin;
      const bottom = el.type === 'window' ? (el.elevation ?? 900) : 0;
      const h = Number(el.h) || (el.type === 'window' ? 1200 : 2300);
      return { id: el.id, type: el.type, x: r1(xc - w / 2), w, bottom, top: bottom + h };
    })
    .sort((p, q) => p.x - q.x);
}

// One elevation per wall that has cabinets against it, then one per island run
// (free-standing cabinets facing the same way).
export function elevationGroups({ cabinets = [], walls = [], elements = [], room = {} } = {}) {
  const badges = cabinetBadges(cabinets);
  const byWall = new Map();
  const loose = [];
  cabinets.forEach(cab => {
    const i = wallForCabinet(cab, walls);
    if (i < 0) loose.push(cab);
    else byWall.set(i, [...(byWall.get(i) || []), cab]);
  });
  const ceiling = Number(room.ceilingHeight) || 2800;
  const groups = [];
  [...byWall.keys()].sort((p, q) => p - q).forEach(i => {
    const cabs = byWall.get(i);
    const roomNormal = cabinetFrame(cabs[0]).front;
    const right = rightOf(roomNormal);
    const seg = wallSegment(walls[i]);
    const origin = Math.min(dot(seg.a, right), dot(seg.b, right));
    const originPoint = dot(seg.a, right) <= dot(seg.b, right) ? seg.a : seg.b;
    groups.push({
      key: `wall-${i}`, kind: 'wall', wallIndex: i, length: r1(seg.len), ceiling,
      // Plan frame: elevation x runs from originPoint along `right`; the room is on `normal`'s side.
      frame: { origin: originPoint, right, normal: roomNormal },
      items: cabs.map(c => placeCabinet(c, right, origin, badges)).sort((p, q) => p.x - q.x),
      openings: openingsOnWall(elements, i, right, origin),
    });
  });
  const facing = new Map();
  loose.forEach(cab => {
    const k = Math.round((((cab.rotation || 0) % 360) + 360) % 360);
    facing.set(k, [...(facing.get(k) || []), cab]);
  });
  [...facing.keys()].sort((p, q) => p - q).forEach((k, n) => {
    const cabs = facing.get(k);
    const right = cabinetFrame(cabs[0]).right;
    const origin = Math.min(...cabs.map(c => dot(cabinetFrame(c).center, right) - c.width / 2));
    const items = cabs.map(c => placeCabinet(c, right, origin, badges)).sort((p, q) => p.x - q.x);
    const length = Math.max(...items.map(it => it.x + it.w));
    const { back, front } = cabinetFrame(cabs[0]);
    const originPoint = { x: back.x - right.x * (dot(back, right) - origin), y: back.y - right.y * (dot(back, right) - origin) };
    groups.push({
      key: `island-${k}`, kind: 'island', islandIndex: n, length: r1(length), ceiling, items, openings: [],
      frame: { origin: originPoint, right, normal: front },
    });
  });
  return groups;
}

// Width chains for a row of items: each item's span, gaps between them as
// their own segments, and the overall run. With bounds (a wall's 0..length),
// the free space before the first and after the last item is chained too, so
// every unit is located from the wall's corners.
export function widthChain(items, bounds = null) {
  const spans = [...items].sort((p, q) => p.x - q.x).map(it => [it.x, r1(it.x + it.w)]);
  if (!spans.length) return { segments: [], overall: null };
  const segments = [];
  let cursor = spans[0][0];
  if (bounds && cursor - bounds.from > 1) segments.push({ x0: bounds.from, x1: cursor, gap: true });
  spans.forEach(([x0, x1]) => {
    if (x1 <= cursor) return;
    const start = Math.max(x0, cursor);
    if (start - cursor > 1) segments.push({ x0: cursor, x1: start, gap: true });
    segments.push({ x0: start, x1 });
    cursor = x1;
  });
  const overall = { x0: spans[0][0], x1: cursor };
  if (bounds && bounds.to - cursor > 1) segments.push({ x0: cursor, x1: bounds.to, gap: true });
  return { segments, overall };
}

// Heights for the vertical chain at the side: floor, toe kick, worktop top,
// wall unit bottom and top, ceiling (only those present), ascending.
export function heightLevels(group, countertopThickness = 30) {
  const floor = group.items.filter(it => it.category !== 'wall' && (it.bottom <= 200 || it.floating));
  const wall = group.items.filter(it => it.category === 'wall');
  const levels = new Set([0, group.ceiling]);
  const base = floor.filter(it => it.countertop);
  if (base.length) {
    levels.add(Math.max(...base.map(it => it.leg)));
    levels.add(Math.max(...base.map(it => it.top)) + countertopThickness);
  }
  floor.filter(it => it.floating).forEach(it => levels.add(it.bottom));
  if (wall.length) {
    levels.add(Math.min(...wall.map(it => it.bottom)));
    levels.add(Math.max(...wall.map(it => it.top)));
  }
  return [...levels].sort((p, q) => p - q);
}
