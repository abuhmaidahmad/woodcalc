import React from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import { card, heading } from './ui'

const cell = { padding: '10px 12px', fontSize: 13, textAlign: 'start', borderBottom: '1px solid #f3eee7', whiteSpace: 'nowrap' }
const head = { ...cell, fontSize: 11, fontWeight: 700, color: '#7a6d5f', background: '#faf7f2' }

export default function FurnitureCutList({ pieces, trimAllowance = 0, excludedCount = 0 }) {
  const { t } = useTranslation()
  return (
    <div style={card}>
      <h4 style={heading}>{t('furnitureBuilder.cutList')}</h4>
      <div style={{ fontSize: 12, color: '#7a6d5f', marginBottom: 8 }}>
        {t('furnitureBuilder.cutListHint', { mm: trimAllowance })}
        {excludedCount > 0 && <> {t('furnitureBuilder.cutListExcluded', { count: excludedCount })}</>}
      </div>
      {pieces.length === 0 ? (
        <div style={{ fontSize: 13, color: '#8a7d6f' }}>{t('furnitureBuilder.cutListEmpty')}</div>
      ) : (
        <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }} data-testid="furniture-cut-list">
            <thead>
              <tr>
                {['colPiece', 'colPart', 'colFinished', 'colCut', 'colMaterial', 'colGrain', 'colShape'].map((k) => (
                  <th key={k} style={head}>{t(`furnitureBuilder.${k}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pieces.map((p) => (
                <tr key={p.id} data-piece-id={p.id}>
                  <td style={{ ...cell, fontFamily: 'monospace', fontWeight: 700 }}>{p.code}</td>
                  <td style={cell}>{p.label}<div style={{ fontSize: 11, color: '#8a7d6f' }}>{p.cabinet}</div></td>
                  <td style={{ ...cell, fontFamily: 'monospace' }}>{p.finishedWidth} × {p.finishedHeight}</td>
                  <td style={{ ...cell, fontFamily: 'monospace', fontWeight: 700 }}>{p.length} × {p.width} × {p.thickness}</td>
                  <td style={cell}>{p.materialName}</td>
                  <td style={cell}>{t(`furnitureBuilder.grains.${p.grainDirection}`)}</td>
                  <td style={cell}>
                    {p.irregular
                      ? <span style={{ color: '#8a5a12', fontWeight: 700 }}>{t('furnitureBuilder.shapedNoRotate')}</span>
                      : <span style={{ color: '#8a7d6f' }}>{t('furnitureBuilder.rectangle')}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
