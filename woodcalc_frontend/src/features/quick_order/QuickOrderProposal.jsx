import React from 'react'
import { useCompanyBranding } from '../../api/companySettings'
import { useTranslation } from '../../i18n/LanguageContext'

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const money = (v) => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

const itemText = (item, t) => (item.kind === 'extra'
  ? `${item.label}${item.qty > 1 ? ` × ${item.qty}` : ''}`
  : `${t(`quickOrder.${item.kind}`)}${item.label ? ` · ${item.label}` : ''} · ${t('quickOrder.metersValue', { m: item.meters })}`)

function proposalHtml({ order, doc, customer, company, logoUrl, t, dir, locale }) {
  const rows = doc.lines.map(l => `<tr>
    <td>${l.no}</td>
    <td><b>${esc(l.label)}</b>${[...l.accessories, l.notes].filter(Boolean).map(x => `<div class="sub">${esc(x)}</div>`).join('')}</td>
    <td>${esc(l.size)}</td><td>${esc([l.carcass, l.front].filter(Boolean).join(' / '))}</td>
    <td class="n">${l.qty}</td><td class="n">${money(l.price)}</td></tr>`).join('')
  const items = doc.itemsPrice || doc.items.length
    ? `<tr><td></td><td colspan="4"><b>${esc(t('quickOrder.orderItems'))}</b>${doc.items.map(i => `<div class="sub">${esc(itemText(i, t))}</div>`).join('')}</td><td class="n">${money(doc.itemsPrice)}</td></tr>` : ''
  const contact = (o) => [o.address, o.phone, o.email].filter(Boolean).map(x => `<div class="sub">${esc(x)}</div>`).join('')
  return `<!DOCTYPE html><html dir="${dir}"><head><meta charset="UTF-8"><title>${esc(order.reference)}</title><style>
    *{margin:0;padding:0;box-sizing:border-box} body{font-family:Arial,sans-serif;font-size:12px;color:#1a1a1a;padding:32px}
    .head{display:flex;justify-content:space-between;gap:24px;padding-bottom:16px;margin-bottom:20px;border-bottom:3px solid ${ACCENT}}
    .name{font-size:18px;font-weight:800;color:${ACCENT}} h1{font-size:18px;text-align:end} .sub{font-size:11px;color:#555;margin-top:2px}
    table{width:100%;border-collapse:collapse} th{background:#F7F4F0;padding:7px 8px;text-align:start;font-size:10px;color:#777}
    td{padding:7px 8px;border-bottom:1px solid #F0EBE5;font-size:11px;vertical-align:top} .n{text-align:end;white-space:nowrap} tr{break-inside:avoid}
    .totals{margin-inline-start:auto;width:260px;margin-top:16px} .totals div{display:flex;justify-content:space-between;padding:5px 0}
    .grand{font-size:18px;font-weight:800;color:${ACCENT};border-top:2px solid ${ACCENT}}
  </style></head><body>
    <div class="head"><div>${logoUrl ? `<img src="${esc(logoUrl)}" alt="" style="max-height:64px;max-width:220px;display:block;margin-bottom:8px">` : ''}
      <div class="name">${esc(company.name)}</div>${contact(company)}</div>
      <div style="text-align:end"><h1>${esc(t('quickOrder.tab_proposal'))}</h1><div class="sub">${esc(order.reference)}</div>
      <div class="sub">${esc(new Date().toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }))}</div>
      <div style="font-weight:700;margin-top:10px">${esc(customer.name)}</div>${contact(customer)}</div></div>
    <table><thead><tr><th>#</th><th>${esc(t('quickOrder.item'))}</th><th>${esc(t('quickOrder.sizeMm'))}</th><th>${esc(t('quickOrder.materials'))}</th>
      <th class="n">${esc(t('quickOrder.qty'))}</th><th class="n">${esc(t('quickOrder.linePriceVat'))} (JD)</th></tr></thead><tbody>${rows}${items}</tbody></table>
    <div class="totals"><div><span>${esc(t('quickOrder.netTotal'))}</span><span>${money(doc.net)} JD</span></div>
      <div><span>${esc(t('quickOrder.vat'))}</span><span>${money(doc.vat)} JD</span></div>
      <div class="grand"><span>${esc(t('quickOrder.total'))}</span><span>${money(doc.total)} JD</span></div></div>
    <script>window.onload=()=>window.print()</script></body></html>`
}

// The customer's proposal: the order's lines and prices, no costs.
export default function QuickOrderProposal({ order, doc, customer }) {
  const { t, language } = useTranslation()
  const branding = useCompanyBranding()
  const company = branding.profile || {}
  const print = () => {
    const win = window.open('', '_blank')
    if (!win) return
    win.document.write(proposalHtml({
      order, doc, customer, company, logoUrl: branding.logoUrl, t,
      dir: language === 'ar' ? 'rtl' : 'ltr', locale: language === 'ar' ? 'ar' : 'en-GB',
    }))
    win.document.close()
  }
  const cell = { padding: '9px 10px', fontSize: 12, borderBottom: '1px solid #F0EBE5', verticalAlign: 'top', textAlign: 'start' }
  const num = { ...cell, textAlign: 'end', whiteSpace: 'nowrap' }
  const sub = { fontSize: 11, color: '#888', marginTop: 2 }
  return (
    <div data-qo-proposal style={{ background: '#fff', borderRadius: 12, padding: 22, boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap', paddingBottom: 16, marginBottom: 12, borderBottom: `3px solid ${ACCENT}` }}>
        <div>
          {branding.logoUrl && <img src={branding.logoUrl} alt="" style={{ maxHeight: 56, maxWidth: 200, objectFit: 'contain', display: 'block', marginBottom: 6 }} />}
          <div style={{ fontSize: 18, fontWeight: 800, color: ACCENT }}>{company.name}</div>
          {[company.address, company.phone].filter(Boolean).map(x => <div key={x} style={sub}>{x}</div>)}
        </div>
        <div style={{ textAlign: 'end' }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: DARK }}>{t('quickOrder.tab_proposal')} · {order.reference}</div>
          <div style={{ fontSize: 13, fontWeight: 700, marginTop: 8 }}>{customer.name}</div>
          {[customer.phone, customer.address].filter(Boolean).map(x => <div key={x} style={sub}>{x}</div>)}
          <button type="button" onClick={print} data-qo-print
            style={{ marginTop: 10, padding: '7px 14px', background: DARK, color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
            {t('quickOrder.exportPdf')}
          </button>
        </div>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 560 }}>
          <thead>
            <tr style={{ background: '#FAFAFA' }}>
              {['#', t('quickOrder.item'), t('quickOrder.sizeMm'), t('quickOrder.materials')].map(h => <th key={h} style={{ ...cell, fontSize: 10, color: '#999' }}>{h}</th>)}
              <th style={{ ...num, fontSize: 10, color: '#999' }}>{t('quickOrder.qty')}</th>
              <th style={{ ...num, fontSize: 10, color: '#999' }}>{t('quickOrder.linePriceVat')} (JD)</th>
            </tr>
          </thead>
          <tbody>
            {doc.lines.map(l => (
              <tr key={l.key}>
                <td style={{ ...cell, color: '#bbb' }}>{l.no}</td>
                <td style={{ ...cell, fontWeight: 700, color: DARK }}>
                  {l.label}
                  {[...l.accessories, l.notes].filter(Boolean).map((x, i) => <div key={i} style={{ ...sub, fontWeight: 400 }}>{x}</div>)}
                </td>
                <td style={{ ...cell, whiteSpace: 'nowrap' }}><bdi>{l.size}</bdi></td>
                <td style={cell}>{[l.carcass, l.front].filter(Boolean).join(' / ')}</td>
                <td style={num}>{l.qty}</td>
                <td style={{ ...num, fontWeight: 700 }}>{money(l.price)}</td>
              </tr>
            ))}
            {(doc.items.length > 0 || doc.itemsPrice !== 0) && (
              <tr>
                <td style={cell} />
                <td colSpan={4} style={{ ...cell, fontWeight: 700, color: DARK }}>
                  {t('quickOrder.orderItems')}
                  {doc.items.map((i, n) => <div key={n} style={{ ...sub, fontWeight: 400 }}>{itemText(i, t)}</div>)}
                </td>
                <td style={{ ...num, fontWeight: 700 }}>{money(doc.itemsPrice)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div style={{ marginInlineStart: 'auto', marginTop: 16, maxWidth: 280 }}>
        {[[t('quickOrder.netTotal'), doc.net], [t('quickOrder.vat'), doc.vat]].map(([label, v]) => (
          <div key={label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '4px 0', color: '#555' }}><span>{label}</span><span>{money(v)} JD</span></div>
        ))}
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 20, fontWeight: 800, color: ACCENT, borderTop: `2px solid ${ACCENT}`, paddingTop: 8, marginTop: 4 }}>
          <span>{t('quickOrder.total')}</span><span>{money(doc.total)} JD</span>
        </div>
      </div>
    </div>
  )
}
