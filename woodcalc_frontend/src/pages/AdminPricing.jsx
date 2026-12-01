import React, { useEffect, useState } from 'react'
import Logo from '../components/Logo'
import { useNavigate } from 'react-router-dom'
import {
  listPlans, createPlan, updatePlan, deletePlan,
  listDiscounts, createDiscount, updateDiscount, deleteDiscount,
  getBillingSettings, updateBillingSettings,
} from '../api/platformAdmin'
import { useTranslation } from '../i18n/LanguageContext'
import {
  ACCENT, DARK, FEATURE_KEYS, CURRENCIES, cardStyle, inputStyle, primaryButton, secondaryButton, dangerButton,
  sectionTitle, Field, Check, Message, errorText,
} from '../components/admin/billingUi'

const EMPTY_PLAN = {
  code: '', name_en: '', name_ar: '', description_en: '', description_ar: '',
  annual_price_jod: '0.00', annual_price_usd: '0.00', included_users: 1,
  extra_user_price_jod: '0.00', extra_user_price_usd: '0.00', features: [],
  is_public: true, is_active: true, sort_order: 0,
}

const EMPTY_DISCOUNT = { name: '', kind: 'percent', value: '0', applies_forever: true, valid_until: null, is_active: true }

function PlanCard({ initial, onSaved, onDeleted }) {
  const { t } = useTranslation()
  const [plan, setPlan] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState({ text: '', error: false })
  const set = (key, value) => setPlan(prev => ({ ...prev, [key]: value }))
  const isNew = !plan.id

  const toggleFeature = (key, on) => {
    const features = new Set(plan.features || [])
    if (on) features.add(key)
    else features.delete(key)
    set('features', FEATURE_KEYS.filter(k => features.has(k)).concat([...features].filter(k => !FEATURE_KEYS.includes(k))))
  }

  const save = async () => {
    setSaving(true)
    setMessage({ text: '', error: false })
    const { companies_on_plan, created_at, updated_at, id, ...payload } = plan
    const res = isNew ? await createPlan(payload) : await updatePlan(plan.id, payload)
    setSaving(false)
    if (res.ok) {
      setPlan(res.data)
      setMessage({ text: t('adminBilling.saved'), error: false })
      onSaved(res.data, isNew)
    } else {
      setMessage({ text: errorText(res.data) || t('adminBilling.saveError'), error: true })
    }
  }

  const remove = async () => {
    if (isNew) return onDeleted(plan)
    if (!window.confirm(t('adminBilling.confirmDeletePlan'))) return
    const res = await deletePlan(plan.id)
    if (res.ok) onDeleted(plan)
    else setMessage({ text: errorText(res.data), error: true })
  }

  return (
    <div style={{ ...cardStyle, borderTop: `3px solid ${plan.is_active ? ACCENT : '#ccc'}` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 8, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, fontWeight: 800, color: DARK }}>
          {plan.name_en || t('adminBilling.newPlan')}
          {!isNew && <span style={{ fontSize: 11, color: '#888', fontWeight: 500, marginInlineStart: 8 }}>
            {t('adminBilling.companiesOnPlan', { count: plan.companies_on_plan ?? 0 })}
          </span>}
        </div>
        <div style={{ display: 'flex', gap: 14 }}>
          <Check label={t('adminBilling.isActive')} checked={plan.is_active} onChange={v => set('is_active', v)} />
          <Check label={t('adminBilling.isPublic')} checked={plan.is_public} onChange={v => set('is_public', v)} />
        </div>
      </div>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <Field label={t('adminBilling.code')} width={120} hint={t('adminBilling.codeHint')}>
          <input style={inputStyle} value={plan.code} onChange={e => set('code', e.target.value.toLowerCase().replace(/[^a-z0-9-_]/g, ''))} />
        </Field>
        <Field label={t('adminBilling.nameEn')}>
          <input style={inputStyle} value={plan.name_en} onChange={e => set('name_en', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.nameAr')}>
          <input style={inputStyle} dir="rtl" value={plan.name_ar} onChange={e => set('name_ar', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.sortOrder')} width={80}>
          <input style={inputStyle} type="number" value={plan.sort_order} onChange={e => set('sort_order', e.target.value)} />
        </Field>
      </div>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <Field label={t('adminBilling.priceJod')} width={120}>
          <input style={inputStyle} type="number" step="0.01" value={plan.annual_price_jod} onChange={e => set('annual_price_jod', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.priceUsd')} width={120}>
          <input style={inputStyle} type="number" step="0.01" value={plan.annual_price_usd} onChange={e => set('annual_price_usd', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.includedUsers')} width={100}>
          <input style={inputStyle} type="number" min="1" value={plan.included_users} onChange={e => set('included_users', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.extraUserJod')} width={120}>
          <input style={inputStyle} type="number" step="0.01" value={plan.extra_user_price_jod} onChange={e => set('extra_user_price_jod', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.extraUserUsd')} width={120}>
          <input style={inputStyle} type="number" step="0.01" value={plan.extra_user_price_usd} onChange={e => set('extra_user_price_usd', e.target.value)} />
        </Field>
      </div>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <Field label={t('adminBilling.descriptionEn')} width={260}>
          <textarea style={{ ...inputStyle, minHeight: 56 }} value={plan.description_en} onChange={e => set('description_en', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.descriptionAr')} width={260}>
          <textarea style={{ ...inputStyle, minHeight: 56 }} dir="rtl" value={plan.description_ar} onChange={e => set('description_ar', e.target.value)} />
        </Field>
      </div>

      <div style={{ fontSize: 11, fontWeight: 600, color: '#888', marginBottom: 6 }}>{t('adminBilling.features')}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', marginBottom: 14 }}>
        {FEATURE_KEYS.map(key => (
          <Check key={key} label={t(`adminBilling.feature.${key}`)} checked={(plan.features || []).includes(key)} onChange={v => toggleFeature(key, v)} />
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <button style={primaryButton} onClick={save} disabled={saving}>{saving ? t('adminBilling.saving') : t('adminBilling.save')}</button>
        <button style={dangerButton} onClick={remove}>{isNew ? t('adminBilling.cancel') : t('adminBilling.delete')}</button>
      </div>
      <Message {...message} />
    </div>
  )
}

function DiscountRow({ initial, onSaved, onDeleted }) {
  const { t } = useTranslation()
  const [discount, setDiscount] = useState(initial)
  const [message, setMessage] = useState({ text: '', error: false })
  const set = (key, value) => setDiscount(prev => ({ ...prev, [key]: value }))
  const isNew = !discount.id

  const save = async () => {
    const { id, created_at, ...payload } = discount
    const res = isNew ? await createDiscount(payload) : await updateDiscount(discount.id, payload)
    if (res.ok) {
      setDiscount(res.data)
      setMessage({ text: t('adminBilling.saved'), error: false })
      onSaved(res.data, isNew)
    } else {
      setMessage({ text: errorText(res.data) || t('adminBilling.saveError'), error: true })
    }
  }

  const remove = async () => {
    if (isNew) return onDeleted(discount)
    if (!window.confirm(t('adminBilling.confirmDeleteDiscount'))) return
    const res = await deleteDiscount(discount.id)
    if (res.ok) onDeleted(discount)
    else setMessage({ text: errorText(res.data), error: true })
  }

  return (
    <div style={{ padding: '12px 0', borderBottom: '1px solid #F7F4F0' }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <Field label={t('adminBilling.discountName')}>
          <input style={inputStyle} value={discount.name} onChange={e => set('name', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.discountKind')} width={120}>
          <select style={inputStyle} value={discount.kind} onChange={e => set('kind', e.target.value)}>
            <option value="percent">{t('adminBilling.kindPercent')}</option>
            <option value="fixed">{t('adminBilling.kindFixed')}</option>
          </select>
        </Field>
        <Field label={t('adminBilling.discountValue')} width={90}>
          <input style={inputStyle} type="number" step="0.01" value={discount.value} onChange={e => set('value', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.validUntil')} width={140}>
          <input style={inputStyle} type="date" value={discount.valid_until || ''} onChange={e => set('valid_until', e.target.value || null)} />
        </Field>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 4 }}>
          <Check label={t('adminBilling.appliesForever')} checked={discount.applies_forever} onChange={v => set('applies_forever', v)} />
          <Check label={t('adminBilling.isActive')} checked={discount.is_active} onChange={v => set('is_active', v)} />
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button style={primaryButton} onClick={save}>{t('adminBilling.save')}</button>
          <button style={dangerButton} onClick={remove}>{isNew ? t('adminBilling.cancel') : t('adminBilling.delete')}</button>
        </div>
      </div>
      <Message {...message} />
    </div>
  )
}

function SettingsCard() {
  const { t } = useTranslation()
  const [settings, setSettings] = useState(null)
  const [reminders, setReminders] = useState('')
  const [message, setMessage] = useState({ text: '', error: false })

  useEffect(() => {
    getBillingSettings().then(res => {
      if (res.ok) {
        setSettings(res.data)
        setReminders((res.data.reminder_days_before || []).join(', '))
      }
    })
  }, [])

  if (!settings) return null
  const set = (key, value) => setSettings(prev => ({ ...prev, [key]: value }))

  const save = async () => {
    const reminder_days_before = reminders.split(',').map(s => s.trim()).filter(Boolean).map(Number)
    if (reminder_days_before.some(n => !Number.isInteger(n) || n < 0)) {
      setMessage({ text: t('adminBilling.remindersInvalid'), error: true })
      return
    }
    const { updated_at, ...payload } = settings
    const res = await updateBillingSettings({ ...payload, reminder_days_before })
    if (res.ok) {
      setSettings(res.data)
      setReminders(res.data.reminder_days_before.join(', '))
      setMessage({ text: t('adminBilling.saved'), error: false })
    } else {
      setMessage({ text: errorText(res.data) || t('adminBilling.saveError'), error: true })
    }
  }

  return (
    <div style={cardStyle}>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <Field label={t('adminBilling.defaultCurrency')} width={110}>
          <select style={inputStyle} value={settings.default_currency} onChange={e => set('default_currency', e.target.value)}>
            {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <Field label={t('adminBilling.taxName')} width={140}>
          <input style={inputStyle} value={settings.tax_name} onChange={e => set('tax_name', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.taxRate')} width={100}>
          <input style={inputStyle} type="number" step="0.01" value={settings.tax_rate_percent} onChange={e => set('tax_rate_percent', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.trialDays')} width={100}>
          <input style={inputStyle} type="number" min="0" value={settings.trial_days} onChange={e => set('trial_days', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.graceDays')} width={100}>
          <input style={inputStyle} type="number" min="0" value={settings.grace_days} onChange={e => set('grace_days', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.reminderDays')} width={140} hint={t('adminBilling.reminderHint')}>
          <input style={inputStyle} value={reminders} onChange={e => setReminders(e.target.value)} />
        </Field>
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <Field label={t('adminBilling.invoicePrefix')} width={100}>
          <input style={inputStyle} value={settings.invoice_prefix} onChange={e => set('invoice_prefix', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.nextInvoiceNumber')} width={120}>
          <input style={inputStyle} type="number" min="1" value={settings.next_invoice_number} onChange={e => set('next_invoice_number', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.invoiceFooter')} width={320} hint={t('adminBilling.invoiceFooterHint')}>
          <textarea style={{ ...inputStyle, minHeight: 64 }} value={settings.invoice_footer_text} onChange={e => set('invoice_footer_text', e.target.value)} />
        </Field>
      </div>
      <button style={primaryButton} onClick={save}>{t('adminBilling.save')}</button>
      <Message {...message} />
    </div>
  )
}

export default function AdminPricing() {
  const navigate = useNavigate()
  const { t, language } = useTranslation()
  const dir = language === 'ar' ? 'rtl' : 'ltr'
  const [plans, setPlans] = useState([])
  const [discounts, setDiscounts] = useState([])
  const [loading, setLoading] = useState(true)
  const [nextKey, setNextKey] = useState(1)

  useEffect(() => {
    Promise.all([listPlans(), listDiscounts()]).then(([p, d]) => {
      if (p.ok) setPlans(p.data.map(plan => ({ ...plan, _key: `p${plan.id}` })))
      if (d.ok) setDiscounts(d.data.map(discount => ({ ...discount, _key: `d${discount.id}` })))
      setLoading(false)
    })
  }, [])

  const addPlan = () => {
    setPlans(prev => [...prev, { ...EMPTY_PLAN, sort_order: prev.length + 1, _key: `new${nextKey}` }])
    setNextKey(k => k + 1)
  }
  const addDiscount = () => {
    setDiscounts(prev => [...prev, { ...EMPTY_DISCOUNT, _key: `new${nextKey}` }])
    setNextKey(k => k + 1)
  }
  const dropByKey = (setter) => (item) => setter(prev => prev.filter(x => x._key !== item._key))

  return (
    <div dir={dir} style={{ minHeight: '100vh', background: '#F7F4F0', fontFamily: "'Inter', sans-serif" }}>
      <div className="app-topbar" style={{ height: 56, background: DARK, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <Logo forDarkBg onClick={() => navigate('/dashboard')} height={22} />
          <span style={{ color: '#666', fontSize: 12 }}>|</span>
          <span onClick={() => navigate('/admin/companies')} style={{ color: '#888', fontSize: 13, cursor: 'pointer' }}>{t('adminCompanies.title')}</span>
          <span style={{ color: '#666', fontSize: 12 }}>{language === 'ar' ? '‹' : '›'}</span>
          <span style={{ color: '#fff', fontWeight: 600, fontSize: 13 }}>{t('adminBilling.pricingTitle')}</span>
        </div>
        <button onClick={() => navigate('/admin/companies')}
          style={{ padding: '6px 14px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#ccc', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
          {language === 'ar' ? '→' : '←'} {t('common.back')}
        </button>
      </div>

      <div className="app-content" style={{ maxWidth: 1000, margin: '0 auto', padding: 24 }}>
        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#bbb' }}>{t('adminCompanies.loading')}</div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '0 0 12px' }}>
              <div style={{ ...sectionTitle, margin: 0 }}>{t('adminBilling.plansTitle')}</div>
              <button style={secondaryButton} onClick={addPlan}>+ {t('adminBilling.addPlan')}</button>
            </div>
            <div style={{ fontSize: 12, color: '#888', marginBottom: 12 }}>{t('adminBilling.plansHelp')}</div>
            {plans.map(plan => (
              <PlanCard key={plan._key} initial={plan} onSaved={() => {}} onDeleted={dropByKey(setPlans)} />
            ))}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '24px 0 12px' }}>
              <div style={{ ...sectionTitle, margin: 0 }}>{t('adminBilling.discountsTitle')}</div>
              <button style={secondaryButton} onClick={addDiscount}>+ {t('adminBilling.addDiscount')}</button>
            </div>
            <div style={cardStyle}>
              {discounts.length === 0
                ? <div style={{ color: '#bbb', fontSize: 13, textAlign: 'center' }}>{t('adminBilling.noDiscounts')}</div>
                : discounts.map(d => <DiscountRow key={d._key} initial={d} onSaved={() => {}} onDeleted={dropByKey(setDiscounts)} />)}
            </div>

            <div style={sectionTitle}>{t('adminBilling.settingsTitle')}</div>
            <SettingsCard />
          </>
        )}
      </div>
    </div>
  )
}
