import React, { useState } from 'react'
import { errorText } from './issueMessages'
import { useNavigate } from 'react-router-dom'
import { hasFeature, isReadOnly } from '../../api/auth'
import { createQuickOrder } from '../../api/quickOrders'
import { useTranslation } from '../../i18n/LanguageContext'

// "New Quick Order" on a customer (or project) page: a draft with that customer
// (and project) already picked, opened in the editor. Only where Quick Order is
// switched on for the company.
export default function NewQuickOrderButton({ client, project = null, style }) {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  if (!hasFeature('quick_order') || isReadOnly() || !client) return null
  const start = async () => {
    setBusy(true); setError(null)
    try {
      const order = await createQuickOrder({ client: Number(client), ...(project ? { project: Number(project) } : {}), lines: [] })
      navigate(`/quick-order/${order.id}`)
    } catch (e) {
      setError(errorText(e, t))
      setBusy(false)
    }
  }
  return (
    <>
      <button type="button" onClick={start} disabled={busy} data-new-quick-order
        style={{ padding: '8px 16px', background: '#2A6ACC', color: '#fff', border: 'none', borderRadius: 7, cursor: 'pointer', fontSize: 12, fontWeight: 700, opacity: busy ? 0.6 : 1, ...style }}>
        ⚡ {t('quickOrder.newQuickOrder')}
      </button>
      {error && <span style={{ color: '#c33', fontSize: 12 }}>{error}</span>}
    </>
  )
}
