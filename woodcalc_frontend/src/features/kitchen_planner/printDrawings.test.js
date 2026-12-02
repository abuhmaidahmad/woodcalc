import { describe, it, expect } from 'vitest'
import { drawingArea, pickScale, scaleSvg, viewBoxOf, sheetsHtml } from './printDrawings'

const t = (k, p) => (p ? `${k}:${JSON.stringify(p)}` : k)

describe('print sheets', () => {
  it('A3 leaves room for the title block', () => {
    const a = drawingArea('A3')
    expect(a.w).toBe(396)
    expect(a.h).toBe(241)
  })

  it('picks the smallest standard scale that fits', () => {
    const area = drawingArea('A3')
    expect(pickScale(4000, 2700, area)).toBe(20)
    expect(pickScale(8000, 2700, area)).toBe(25)
    expect(pickScale(12000, 9000, area)).toBe(50)
    expect(pickScale(4000, 2700, drawingArea('A4'))).toBe(20)
    expect(pickScale(6000, 2700, drawingArea('A4'))).toBe(25)
  })

  it('sizes the svg in paper mm', () => {
    const svg = '<svg viewBox="-100 -50 5000 2500" width="100%" style="display:block">'
    expect(viewBoxOf(svg)).toEqual({ w: 5000, h: 2500 })
    expect(scaleSvg(svg, 25)).toContain('width="200.00mm" height="100.00mm"')
  })

  it('one sheet per drawing with scale, sheet count and escaped text', () => {
    const drawings = [
      { title: 'Floor plan', svg: '<svg viewBox="0 0 6000 5000" width="100%"></svg>' },
      { title: 'Wall 1', svg: '<svg viewBox="0 0 4000 2700" width="100%"></svg>' },
    ]
    const html = sheetsHtml({ drawings, sheet: 'A3', t, meta: { projectName: 'Smith <Kitchen>', customer: 'Ali', date: '1 Dec 2026', revision: 'R2' } })
    expect(html.match(/class="sheet"/g)).toHaveLength(2)
    expect(html).toContain('1:25')
    expect(html).toContain('1:20')
    expect(html).toContain('drawings.tbSheet:{&quot;n&quot;:2,&quot;total&quot;:2}')
    expect(html).toContain('Smith &lt;Kitchen&gt;')
    expect(html).toContain('size: A3 landscape')
    expect(html).toContain('R2')
  })

  it('omits empty customer and revision rows and is rtl for arabic', () => {
    const html = sheetsHtml({ drawings: [{ title: 'x', svg: '<svg viewBox="0 0 10 10" width="100%"></svg>' }], t, dir: 'rtl', meta: { projectName: 'P', date: 'd' } })
    expect(html).not.toContain('drawings.tbCustomer')
    expect(html).not.toContain('drawings.tbRevision')
    expect(html).toContain('dir="rtl"')
  })
})
