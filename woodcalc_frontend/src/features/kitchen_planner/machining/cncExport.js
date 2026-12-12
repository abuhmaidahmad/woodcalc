// CNC export of one work order: a ZIP with one DXF per piece, named by its
// piece ID (the ID on its label and in the cutting layout), plus parts.csv --
// part ID, cabinet, part name, L x W x T, material and how many machining ops.
// Pieces the CNC doesn't drill still get a DXF (their outline), so every piece
// in the cut list has a file. errors lists buildMachining's problems, piece by
// piece, so they can be shown before anything is sent to the machine.
import { roomPieces } from '../../rooms/roomPieces';
import { partToDxf } from './dxf';
import { makeZip } from './zip';
import { grooveTable, pieceOutlineDxf } from '../../furniture/outlineDxf';
import { partGrooves } from '../../furniture/features';
import { getDxfOutlineMode } from '../../../api/companySettings';

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function partsCsv(pieces) {
  const rows = [['Part ID', 'Cabinet', 'Part name', 'L x W x T (mm)', 'Material', 'Ops']];
  pieces.forEach(p => rows.push([
    p.id, p.cabinet, p.name, `${p.length} x ${p.width} x ${p.thickness}`, p.sku || p.materialName,
    p.part ? p.part.machining_ops.length : 0,
  ]));
  // The byte-order mark makes Excel read it as UTF-8.
  return '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function grooveToolRows(pieces) {
  return pieces.flatMap(p => (p.outline && p.features?.length ? grooveTable(partGrooves(p).resolved) : []).map(t => ({ id: p.id, ...t })));
}

export function toolsCsv(rows) {
  const out = [['Part ID', 'Layer', 'Profile', 'V angle (deg)', 'Tool width (mm)', 'Bit', 'Depth (mm)', 'Cut width (mm)', 'Face', 'Grooves', 'Length (mm)']];
  rows.forEach(t => out.push([t.id, t.layer, t.profile, t.angle ?? '', t.toolWidth ?? '', t.bit, t.depth, t.cutWidth, t.face, t.count, t.length]));
  return '\ufeff' + out.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function pieceDxf(p, { dxfMode } = {}) {
  if (p.outline) return pieceOutlineDxf(p, { mode: dxfMode ?? getDxfOutlineMode() });
  const part = p.part || { length: p.length, width: p.width, thickness: p.thickness, visibleFace: 'TOP', machining_ops: [] };
  return partToDxf({ ...part, id: p.id });
}

// { pieces, errors: [{ id, message }], files: [{ name, data }] }
export function cncExport(workOrder, room, options = {}) {
  const pieces = roomPieces(workOrder, room, options);
  const errors = pieces.flatMap(p => p.errors.map(message => ({ id: p.id, message })));
  const files = [
    ...pieces.map(p => ({ name: `${p.id}.dxf`, data: pieceDxf(p, options) })),
    { name: 'parts.csv', data: partsCsv(pieces) },
  ];
  const tools = grooveToolRows(pieces);
  if (tools.length) files.push({ name: 'tools.csv', data: toolsCsv(tools) });
  return { pieces, errors, files };
}

export function cncZip(files) {
  return makeZip(files);
}
