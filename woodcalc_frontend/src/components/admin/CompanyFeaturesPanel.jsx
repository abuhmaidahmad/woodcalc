import React, { useEffect, useState } from 'react'
import { getCompanyFeatures, setCompanyFeatures } from '../../api/platformAdmin'
import { useTranslation } from '../../i18n/LanguageContext'

const DARK = '#1A1A1A'
const ACCENT = '#C8902A'
// Keys match tenants.models.KNOWN_FEATURES.
const FEATURES = [{ key: 'quick_order', label: 'adminCompanyDetail.featureQuickOrder', hint: 'adminCompanyDetail.featureQuickOrderHint' }]

// Optional modules switched on per company. Platform staff only: the backend
// refuses anyone else, and company owners can't change these from Settings.
export default function CompanyFeaturesPanel({ companyId }) {
  const { t } = useTranslation()
  const [features, setFeatures] = useState(null)
  const [saving, setSaving] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    getCompanyFeatures(companyId).then(setFeatures).catch(e => setError(e.message))
  }, [companyId])

  const toggle = async (key) => {
    setSaving(key); setError('')
    try { setFeatures(await setCompanyFeatures(companyId, { [key]: !features[key] })) }
    catch (e) { setError(e.message) }
    setSaving(null)
  }

  return (
    <>
      <div style={{ fontSize: 16, fontWeight: 700, color: DARK, margin: '24px 0 12px' }}>{t('adminCompanyDetail.featuresTitle')}</div>
      <div style={{ background: '#fff', borderRadius: 12, padding: 16, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
        {error && <div style={{ color: '#c33', fontSize: 12, marginBottom: 8 }}>{t('adminCompanyDetail.featuresError', { error })}</div>}
        {!features ? <div style={{ color: '#bbb', fontSize: 13 }}>{t('adminCompanies.loading')}</div> : FEATURES.map(f => (
          <label key={f.key} style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
            <input type="checkbox" checked={!!features[f.key]} disabled={saving === f.key} onChange={() => toggle(f.key)}
              style={{ width: 18, height: 18, accentColor: ACCENT }} />
            <span>
              <div style={{ fontSize: 13, fontWeight: 600, color: DARK }}>{t(f.label)}</div>
              <div style={{ fontSize: 11, color: '#888' }}>{t(f.hint)}</div>
            </span>
          </label>
        ))}
      </div>
    </>
  )
}
