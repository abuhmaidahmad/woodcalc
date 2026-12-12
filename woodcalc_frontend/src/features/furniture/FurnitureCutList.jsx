import React from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import { TOUCH, card, heading } from './ui'

const cell = { padding: '10px 12px', fontSize: 13, textAlign: 'start', borderBottom: '1px solid #f3eee7', whiteSpace: 'nowrap' }
const head = { ...cell, fontSize: 11, fontWeight: 700, color: '#7a6d5f', background: '#faf7f2' }

const dxfButton = { minHeight: TOUCH, minWidth: TOUCH, padding: '0 14px', border: '1.5px solid #2c3e50', background: '#fff', color: '#2c3e50', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700 }

function designsOf(pieces) {
  const seen = new Map()
  pieces.forEach((p) => { if (!seen.has(p.badge)) seen.set(p.badge, { badge: p.badge, name: p.cabinet }) })
  return [...seen.values()]
}

export default function FurnitureCutList({ pieces, trimAllowance = 0, excludedCount = 0, dxfMode = 'lines', onPieceDxf, onDesignDxf }) {
  const { t } = useTranslation()
  const canExport = Boolean(onPieceDxf || onDesignDxf)
  return (
    <div style={card}>
      <h4 style={heading}>{t('furnitureBuilder.cutList')}</h4>
      <div style={{ fontSize: 12, color: '#7a6d5f', marginBottom: 8 }}>
        {t('furnitureBuilder.cutListHint', { mm: trimAllowance })}
        {excludedCount > 0 && <> {t('furnitureBuilder.cutListExcluded', { count: excludedCount })}</>}
      </div>
      {canExport && pieces.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          {onDesignDxf && designsOf(pieces).map((d) => (
            <button key={d.badge} type="button" style={dxfButton} data-design-dxf={d.badge} onClick={() => onDesignDxf(d.badge)}>
              {t('furnitureBuilder.downloadDesignDxf', { name: d.name })}
            </button>
          ))}
          <span style={{ fontSize: 12, color: '#7a6d5f' }}>
            {t('furnitureBuilder.dxfFormatNote', { format: t(dxfMode === 'polyline' ? 'furnitureBuilder.dxfFormatPolyline' : 'furnitureBuilder.dxfFormatLines') })}
          </span>
        </div>
      )}
      {pieces.length === 0 ? (
        <div style={{ fontSize: 13, color: '#8a7d6f' }}>{t('furnitureBuilder.cutListEmpty')}</div>
      ) : (
        <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }} data-testid="furniture-cut-list">
            <thead>
              <tr>
                {['colPiece', 'colPart', 'colFinished', 'colCut', 'colMaterial', 'colGrain', 'colShape', 'colGrooves', ...(onPieceDxf ? ['colDxf'] : [])].map((k) => (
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
                  <td style={{ ...cell, fontFamily: 'monospace' }} data-grooves={p.grooveCount || 0}>
                    {p.grooveCount
                      ? t('furnitureBuilder.grooveCell', { count: p.grooveCount, length: p.grooveLength })
                      : <span style={{ color: '#8a7d6f' }}>{t('furnitureBuilder.noGrooves')}</span>}
                    {p.errors?.length > 0 && <div role="alert" style={{ fontFamily: 'inherit', fontSize: 11, color: '#c0392b', whiteSpace: 'normal', maxWidth: 260 }}>{p.errors[0]}</div>}
                  </td>
                  {onPieceDxf && (
                    <td style={{ ...cell, padding: '4px 12px' }}>
                      <button type="button" style={dxfButton} data-piece-dxf={p.id} title={t('furnitureBuilder.downloadDxfTitle', { part: p.label })}
                        aria-label={t('furnitureBuilder.downloadDxfTitle', { part: p.label })} onClick={() => onPieceDxf(p)}>
                        {t('furnitureBuilder.downloadDxf')}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
