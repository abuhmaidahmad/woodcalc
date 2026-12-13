import React from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import { placedItemLines, itemsSubtotal } from './pricing'

const th = { padding: '8px 12px', fontSize: 10, color: '#888', fontWeight: 700, textAlign: 'start', textTransform: 'uppercase' }
const td = { padding: '8px 12px', fontSize: 12, borderTop: '1px solid #F0EBE5' }

export default function PlacedItemsBom({ items }) {
  const { t } = useTranslation()
  const lines = placedItemLines(items)
  if (!lines.length) return null
  return (
    <div data-bom-items style={{ background: '#fff', borderRadius: 12, overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginBottom: 24 }}>
      <div style={{ padding: '14px 16px', borderBottom: '1px solid #F0EBE5', fontWeight: 700, fontSize: 13, display: 'flex', justifyContent: 'space-between' }}>
        <span>{t('proposalTab.placedItems')}</span>
        <span>{itemsSubtotal(lines).toFixed(2)} JD</span>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr style={{ background: '#FAFAFA' }}>
          {[t('modelLibrary.field.name'), t('modelLibrary.field.kind'), t('kitchenPlannerModule.colWHD'), t('modelLibrary.bomQty'), t('modelLibrary.unitPrice'), t('modelLibrary.bomTotal'), t('modelLibrary.showInProposal')].map((h) => <th key={h} style={th}>{h}</th>)}
        </tr></thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.key} data-bom-item={l.modelId ?? l.name}>
              <td style={{ ...td, fontWeight: 600 }}>{[l.brand, l.name].filter(Boolean).join(' ')}</td>
              <td style={td}>{l.kind ? t(`modelLibrary.kind.${l.kind}`) : ''}</td>
              <td style={{ ...td, fontFamily: 'monospace' }}>{l.size}</td>
              <td style={td}>{l.qty}</td>
              <td style={td}>{l.unitPrice.toFixed(2)}</td>
              <td style={{ ...td, fontWeight: 700 }}>{l.total.toFixed(2)}</td>
              <td style={td}>{l.inProposal ? '✓' : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
