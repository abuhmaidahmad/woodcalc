import React from 'react'

// Shown to sales on a Quick Order (list and editor) once the factory has edited its cut list.
export default function BomChangedBadge({ t }) {
  return (
    <span data-bom-changed style={{ fontSize: 11, fontWeight: 700, color: '#8a4b00', background: '#ffe2b8', padding: '2px 8px', borderRadius: 10, whiteSpace: 'nowrap' }}>
      {t('quickOrder.bomChanged')}
    </span>
  )
}
