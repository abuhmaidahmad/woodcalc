import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import ElevationDrawing from './ElevationDrawing'
import FloorPlanDrawing from './FloorPlanDrawing'

// Print / PDF sheets for the Drawings tab (docs/elevation-drawings-spec.md,
// Phase 3): one sheet per drawing at a standard scale, with a title block.
// Same print-window approach as the Proposal PDF.

export const SHEETS = { A3: { w: 420, h: 297 }, A4: { w: 297, h: 210 } }
export const STANDARD_SCALES = [5, 10, 20, 25, 50, 75, 100, 200, 500]
const MARGIN = 10
const TITLE_BLOCK_H = 30

// Printable area for the drawing on a landscape sheet (mm).
export function drawingArea(sheet) {
  const { w, h } = SHEETS[sheet] || SHEETS.A3
  return { w: w - 2 * MARGIN - 4, h: h - 2 * MARGIN - TITLE_BLOCK_H - 6 }
}

// The largest drawing a standard scale allows: the smallest 1:n that fits.
export function pickScale(extentW, extentH, area) {
  const fit = Math.max(extentW / area.w, extentH / area.h)
  return STANDARD_SCALES.find(s => s >= fit) || Math.ceil(fit)
}

export function viewBoxOf(svgMarkup) {
  const m = /viewBox="([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+)"/.exec(svgMarkup)
  return m ? { w: Number(m[3]), h: Number(m[4]) } : null
}

// Sets the drawing's printed size so 1 mm on paper = `scale` mm in the room.
export function scaleSvg(svgMarkup, scale) {
  const vb = viewBoxOf(svgMarkup)
  if (!vb) return svgMarkup
  const w = (vb.w / scale).toFixed(2), h = (vb.h / scale).toFixed(2)
  return svgMarkup.replace('width="100%"', `width="${w}mm" height="${h}mm"`)
}

// Crops a viewBox to what is actually drawn, so screen padding doesn't push
// the sheet to a smaller scale.
export function tightViewBox(box, margin = 0.03) {
  const m = Math.max(box.width, box.height) * margin
  return `${box.x - m} ${box.y - m} ${box.width + 2 * m} ${box.height + 2 * m}`
}

function toMarkup(element) {
  const host = document.createElement('div')
  host.style.cssText = 'position:absolute;left:-20000px;top:0;width:1200px;visibility:hidden'
  document.body.appendChild(host)
  const root = createRoot(host)
  flushSync(() => root.render(element))
  const svg = host.querySelector('svg')
  try {
    const box = svg.getBBox()
    if (box.width > 0 && box.height > 0) svg.setAttribute('viewBox', tightViewBox(box))
  } catch { /* keep the drawing's own viewBox */ }
  const html = host.innerHTML
  root.unmount()
  host.remove()
  return html
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

export function sheetsHtml({ drawings, sheet = 'A3', meta, t, dir = 'ltr' }) {
  const { w, h } = SHEETS[sheet] || SHEETS.A3
  const area = drawingArea(sheet)
  const pages = drawings.map((d, i) => {
    const vb = viewBoxOf(d.svg) || { w: 1, h: 1 }
    const scale = pickScale(vb.w, vb.h, area)
    const brand = meta.logoUrl
      ? `<img src="${esc(meta.logoUrl)}" alt="" style="max-height:20mm;max-width:46mm;object-fit:contain" />`
      : `<div class="brand">${esc(meta.brandName || 'WoodCalc')}</div>`
    return `
    <section class="sheet">
      <div class="draw">${scaleSvg(d.svg, scale)}</div>
      <div class="tb">
        <div class="cell logo">${brand}</div>
        <div class="cell">
          <div class="k">${esc(t('drawings.tbProject'))}</div><div class="v">${esc(meta.projectName)}</div>
          ${meta.customer ? `<div class="k">${esc(t('drawings.tbCustomer'))}</div><div class="v">${esc(meta.customer)}</div>` : ''}
        </div>
        <div class="cell">
          <div class="k">${esc(t('drawings.tbDrawing'))}</div><div class="v big">${esc(d.title)}</div>
          <div class="k">${esc(t('drawings.tbScale'))} 1:${scale} · ${esc(t('drawings.mm'))}</div>
        </div>
        <div class="cell">
          <div class="k">${esc(t('drawings.tbDate'))}</div><div class="v">${esc(meta.date)}</div>
          ${meta.revision ? `<div class="k">${esc(t('drawings.tbRevision'))}</div><div class="v">${esc(meta.revision)}</div>` : ''}
          <div class="k">${esc(t('drawings.tbSheet', { n: i + 1, total: drawings.length }))}</div>
        </div>
      </div>
    </section>`
  }).join('')
  return `<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><title>${esc(meta.projectName)} — ${esc(t('drawings.tab'))}</title>
  <style>
    @page { size: ${sheet} landscape; margin: ${MARGIN}mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Helvetica, Arial, sans-serif; color: #2b2b2b; }
    .sheet { width: ${w - 2 * MARGIN}mm; height: ${h - 2 * MARGIN}mm; display: flex; flex-direction: column; page-break-after: always; break-after: page; border: 0.3mm solid #2b2b2b; }
    .sheet:last-child { page-break-after: auto; break-after: auto; }
    .draw { flex: 1; display: flex; align-items: center; justify-content: center; overflow: hidden; direction: ltr; }
    .tb { height: ${TITLE_BLOCK_H}mm; display: grid; grid-template-columns: 52mm 1fr 1fr 48mm; border-top: 0.3mm solid #2b2b2b; }
    .cell { padding: 2mm 3mm; border-inline-start: 0.3mm solid #2b2b2b; overflow: hidden; }
    .cell:first-child { border-inline-start: none; display: flex; align-items: center; justify-content: center; }
    .k { font-size: 7pt; color: #777; text-transform: uppercase; letter-spacing: 0.03em; margin-top: 0.6mm; }
    .v { font-size: 9.5pt; font-weight: 700; }
    .v.big { font-size: 12pt; }
    .brand { font-size: 13pt; font-weight: 800; color: #C8902A; }
    @media screen { body { background: #888; padding: 10mm; } .sheet { background: #fff; margin: 0 auto 10mm; } }
  </style></head><body>${pages}
  <script>window.onload = () => setTimeout(() => window.print(), 300)</script>
  </body></html>`
}

// Builds every drawing's SVG and opens the print window.
export function printDrawings({ plan, groups, countertopThickness, labels, nameOf, sheet, meta, t, dir }) {
  const drawings = []
  if (plan && plan.walls.length) {
    drawings.push({ title: t('drawings.floorPlan'), svg: toMarkup(<FloorPlanDrawing model={plan} />) })
  }
  groups.forEach(g => {
    drawings.push({ title: nameOf(g), svg: toMarkup(<ElevationDrawing group={g} countertopThickness={countertopThickness} labels={labels} />) })
  })
  const win = window.open('', '_blank')
  if (!win) return false
  win.document.write(sheetsHtml({ drawings, sheet, meta, t, dir }))
  win.document.close()
  return true
}
