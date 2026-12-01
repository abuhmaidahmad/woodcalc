import React, { useEffect, useState } from 'react'
import {
  getCompanyBilling, updateCompanyBilling, issueInvoice, listInvoices, listPlans, listDiscounts,
  recordInvoicePayment, voidInvoice, updateInvoicePayment, deleteInvoicePayment,
} from '../../api/platformAdmin'
import { useTranslation } from '../../i18n/LanguageContext'
import {
  ACCENT, DARK, CURRENCIES, cardStyle, inputStyle, primaryButton, secondaryButton, dangerButton, sectionTitle,
  Field, Message, errorText, fmtMoney, planName,
} from './billingUi'

const INVOICE_COLORS = { pending: '#e07b00', partially_paid: '#2A6ACC', paid: '#2AC87A', failed: '#c33', void: '#999' }
const CHEQUE_COLORS = { pending: '#e07b00', cleared: '#2AC87A', bounced: '#c33' }
const METHODS = ['cash', 'bank_transfer', 'cliq', 'cheque', 'card']

function Badge({ color, children }) {
  return (
    <span style={{ fontSize: 10, fontWeight: 700, color, background: color + '18', padding: '3px 8px', borderRadius: 4, whiteSpace: 'nowrap' }}>
      {children}
    </span>
  )
}

function fmtDate(d, locale) {
  return d ? new Date(d).toLocaleDateString(locale) : '—'
}

function PaymentForm({ invoice, onDone, onCancel }) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState({
    method: 'cash', amount: invoice.balance_due, received_date: new Date().toISOString().slice(0, 10),
    reference: '', cheque_number: '', cheque_bank: '', cheque_due_date: '', notes: '',
  })
  const [message, setMessage] = useState({ text: '', error: false })
  const set = (key, value) => setDraft(prev => ({ ...prev, [key]: value }))

  const submit = async () => {
    const payload = { ...draft, cheque_due_date: draft.cheque_due_date || null }
    const res = await recordInvoicePayment(invoice.id, payload)
    if (res.ok) onDone(res.data)
    else setMessage({ text: errorText(res.data) || t('adminBilling.saveError'), error: true })
  }

  return (
    <div style={{ background: '#FAF8F5', borderRadius: 8, padding: 12, marginTop: 10 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
        <Field label={t('adminBilling.method')} width={130}>
          <select style={inputStyle} value={draft.method} onChange={e => set('method', e.target.value)}>
            {METHODS.map(m => <option key={m} value={m}>{t(`adminBilling.methods.${m}`)}</option>)}
          </select>
        </Field>
        <Field label={t('adminBilling.amount', { currency: invoice.currency })} width={110}>
          <input style={inputStyle} type="number" step="0.01" value={draft.amount} onChange={e => set('amount', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.receivedDate')} width={140}>
          <input style={inputStyle} type="date" value={draft.received_date} onChange={e => set('received_date', e.target.value)} />
        </Field>
        <Field label={t('adminBilling.reference')} width={140}>
          <input style={inputStyle} value={draft.reference} onChange={e => set('reference', e.target.value)} />
        </Field>
      </div>
      {draft.method === 'cheque' && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <Field label={t('adminBilling.chequeNumber')} width={120}>
            <input style={inputStyle} value={draft.cheque_number} onChange={e => set('cheque_number', e.target.value)} />
          </Field>
          <Field label={t('adminBilling.chequeBank')} width={140}>
            <input style={inputStyle} value={draft.cheque_bank} onChange={e => set('cheque_bank', e.target.value)} />
          </Field>
          <Field label={t('adminBilling.chequeDueDate')} width={140}>
            <input style={inputStyle} type="date" value={draft.cheque_due_date} onChange={e => set('cheque_due_date', e.target.value)} />
          </Field>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        <button style={primaryButton} onClick={submit}>{t('adminBilling.recordPayment')}</button>
        <button style={secondaryButton} onClick={onCancel}>{t('adminBilling.cancel')}</button>
      </div>
      <Message {...message} />
    </div>
  )
}

function InvoiceCard({ invoice, onChanged }) {
  const { t, language } = useTranslation()
  const locale = language === 'ar' ? 'ar' : 'en-US'
  const [paying, setPaying] = useState(false)
  const [message, setMessage] = useState({ text: '', error: false })
  const color = INVOICE_COLORS[invoice.status] || '#888'
  const open = !['paid', 'void', 'failed'].includes(invoice.status)

  const setCheque = async (payment, cheque_status) => {
    const res = await updateInvoicePayment(payment.id, { cheque_status })
    if (res.ok) onChanged(res.data)
    else setMessage({ text: errorText(res.data), error: true })
  }

  const removePayment = async (payment) => {
    if (!window.confirm(t('adminBilling.confirmDeletePayment'))) return
    const res = await deleteInvoicePayment(payment.id)
    if (res.ok) onChanged(null)
    else setMessage({ text: errorText(res.data), error: true })
  }

  const doVoid = async () => {
    if (!window.confirm(t('adminBilling.confirmVoid'))) return
    const res = await voidInvoice(invoice.id)
    if (res.ok) onChanged(res.data)
    else setMessage({ text: errorText(res.data), error: true })
  }

  return (
    <div style={{ padding: '14px 20px', borderBottom: '1px solid #F7F4F0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 13, color: DARK }}>
            {invoice.number || `#${invoice.id}`} · {invoice.plan} · {fmtMoney(invoice.amount, invoice.currency)}
          </div>
          <div style={{ fontSize: 12, color: '#888', marginTop: 3 }}>
            {t('adminBilling.issued')} {fmtDate(invoice.created_at, locale)}
            {invoice.due_date && <> · {t('adminBilling.due')} {fmtDate(invoice.due_date, locale)}</>}
            {invoice.billing_period_end && <> · {t('adminBilling.period')} {fmtDate(invoice.billing_period_start, locale)} – {fmtDate(invoice.billing_period_end, locale)}</>}
          </div>
          {open && parseFloat(invoice.balance_due) > 0 && (
            <div style={{ fontSize: 12, color: '#c33', marginTop: 3, fontWeight: 600 }}>
              {t('adminBilling.balanceDue')} {fmtMoney(invoice.balance_due, invoice.currency)}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Badge color={color}>{t(`adminBilling.invoiceStatus.${invoice.status}`)}</Badge>
          {open && !paying && <button style={secondaryButton} onClick={() => setPaying(true)}>{t('adminBilling.recordPayment')}</button>}
          {open && <button style={dangerButton} onClick={doVoid}>{t('adminBilling.void')}</button>}
        </div>
      </div>

      {(invoice.payments || []).length > 0 && (
        <div style={{ marginTop: 8 }}>
          {invoice.payments.map(p => (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: '#555', padding: '4px 0', flexWrap: 'wrap' }}>
              <span>{fmtDate(p.received_date, locale)}</span>
              <span style={{ fontWeight: 600, color: DARK }}>{t(`adminBilling.methods.${p.method}`)}</span>
              <span>{fmtMoney(p.amount, invoice.currency)}</span>
              {p.reference && <span style={{ color: '#888' }}>{p.reference}</span>}
              {p.method === 'cheque' && (
                <>
                  <span style={{ color: '#888' }}>#{p.cheque_number} {p.cheque_bank} {p.cheque_due_date && `· ${fmtDate(p.cheque_due_date, locale)}`}</span>
                  <Badge color={CHEQUE_COLORS[p.cheque_status] || '#888'}>{t(`adminBilling.chequeStatus.${p.cheque_status}`)}</Badge>
                  {p.cheque_status !== 'cleared' && <button style={{ ...secondaryButton, padding: '3px 8px' }} onClick={() => setCheque(p, 'cleared')}>{t('adminBilling.markCleared')}</button>}
                  {p.cheque_status !== 'bounced' && <button style={{ ...dangerButton, padding: '3px 8px' }} onClick={() => setCheque(p, 'bounced')}>{t('adminBilling.markBounced')}</button>}
                </>
              )}
              {p.method !== 'card' && <button style={{ ...dangerButton, padding: '3px 8px' }} onClick={() => removePayment(p)}>×</button>}
            </div>
          ))}
        </div>
      )}

      {paying && <PaymentForm invoice={invoice} onCancel={() => setPaying(false)} onDone={(updated) => { setPaying(false); onChanged(updated) }} />}
      <Message {...message} />
    </div>
  )
}

export default function CompanyBillingPanel({ companyId, onCompanyUpdated }) {
  const { t, language } = useTranslation()
  const [billing, setBilling] = useState(null)
  const [form, setForm] = useState(null)
  const [plans, setPlans] = useState([])
  const [discounts, setDiscounts] = useState([])
  const [invoices, setInvoices] = useState([])
  const [dueDays, setDueDays] = useState(7)
  const [message, setMessage] = useState({ text: '', error: false })
  const [invoiceMessage, setInvoiceMessage] = useState({ text: '', error: false })

  const loadBilling = async () => {
    const res = await getCompanyBilling(companyId)
    if (res.ok) {
      setBilling(res.data)
      setForm({
        plan: res.data.company.plan,
        currency: res.data.account.currency,
        extra_users: res.data.account.extra_users,
        discount: res.data.account.discount,
        custom_annual_price: res.data.account.custom_annual_price ?? '',
        billing_email: res.data.account.billing_email,
        notes: res.data.account.notes,
      })
      if (onCompanyUpdated) onCompanyUpdated(res.data.company)
    }
  }

  const loadInvoices = async () => {
    const res = await listInvoices({ company: companyId })
    if (res.ok) setInvoices(Array.isArray(res.data) ? res.data : (res.data.results || []))
  }

  useEffect(() => {
    loadBilling()
    loadInvoices()
    listPlans().then(res => res.ok && setPlans(res.data))
    listDiscounts().then(res => res.ok && setDiscounts(res.data))
  }, [companyId])

  if (!billing || !form) return null
  const set = (key, value) => setForm(prev => ({ ...prev, [key]: value }))
  const quote = billing.quote

  const save = async () => {
    setMessage({ text: '', error: false })
    const payload = {
      ...form,
      plan: form.plan || undefined,
      discount: form.discount || null,
      custom_annual_price: form.custom_annual_price === '' ? null : form.custom_annual_price,
    }
    const res = await updateCompanyBilling(companyId, payload)
    if (res.ok) {
      setBilling(res.data)
      if (onCompanyUpdated) onCompanyUpdated(res.data.company)
      setMessage({ text: t('adminBilling.saved'), error: false })
    } else {
      setMessage({ text: errorText(res.data) || t('adminBilling.saveError'), error: true })
    }
  }

  const issue = async () => {
    setInvoiceMessage({ text: '', error: false })
    const res = await issueInvoice(companyId, { due_in_days: dueDays })
    if (res.ok) {
      setInvoices(prev => [res.data, ...prev])
      setInvoiceMessage({ text: t('adminBilling.invoiceIssued', { number: res.data.number }), error: false })
    } else {
      setInvoiceMessage({ text: errorText(res.data), error: true })
    }
  }

  const onInvoiceChanged = (updated) => {
    if (updated) setInvoices(prev => prev.map(inv => inv.id === updated.id ? updated : inv))
    else loadInvoices()
    loadBilling()
  }

  const knownPlan = plans.some(p => p.code === form.plan)

  return (
    <>
      <div style={sectionTitle}>{t('adminBilling.subscriptionTitle')}</div>
      <div style={cardStyle}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
          <Field label={t('adminBilling.plan')} width={160}>
            <select style={inputStyle} value={knownPlan ? form.plan : ''} onChange={e => set('plan', e.target.value)}>
              {!knownPlan && <option value="">{form.plan || '—'}</option>}
              {plans.map(p => (
                <option key={p.code} value={p.code}>{planName(p, language)}{p.is_active ? '' : ` (${t('adminBilling.inactive')})`}</option>
              ))}
            </select>
          </Field>
          <Field label={t('adminBilling.currency')} width={90}>
            <select style={inputStyle} value={form.currency} onChange={e => set('currency', e.target.value)}>
              {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label={t('adminBilling.extraUsers')} width={90}>
            <input style={inputStyle} type="number" min="0" value={form.extra_users} onChange={e => set('extra_users', e.target.value)} />
          </Field>
          <Field label={t('adminBilling.discount')} width={160}>
            <select style={inputStyle} value={form.discount || ''} onChange={e => set('discount', e.target.value ? Number(e.target.value) : null)}>
              <option value="">{t('adminBilling.noDiscount')}</option>
              {discounts.map(d => (
                <option key={d.id} value={d.id}>{d.name} ({d.kind === 'percent' ? `${parseFloat(d.value)}%` : d.value}){d.is_active ? '' : ` · ${t('adminBilling.inactive')}`}</option>
              ))}
            </select>
          </Field>
          <Field label={t('adminBilling.customPrice', { currency: form.currency })} width={140} hint={t('adminBilling.customPriceHint')}>
            <input style={inputStyle} type="number" step="0.01" value={form.custom_annual_price} onChange={e => set('custom_annual_price', e.target.value)} />
          </Field>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
          <Field label={t('adminBilling.billingEmail')} width={220}>
            <input style={inputStyle} type="email" value={form.billing_email} onChange={e => set('billing_email', e.target.value)} />
          </Field>
          <Field label={t('adminBilling.notes')} width={300}>
            <input style={inputStyle} value={form.notes} onChange={e => set('notes', e.target.value)} />
          </Field>
        </div>
        <button style={primaryButton} onClick={save}>{t('adminBilling.save')}</button>
        <Message {...message} />

        {quote && (
          <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid #F0ECE6' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: DARK, marginBottom: 8 }}>
              {t('adminBilling.nextInvoicePreview')} · {t('adminBilling.seatLimit', { count: quote.seat_limit })}
            </div>
            {quote.lines.map((line, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#555', padding: '2px 0' }}>
                <span>{line.description}{line.quantity > 1 ? ` × ${line.quantity}` : ''}</span>
                <span>{fmtMoney(line.total, quote.currency)}</span>
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#555', padding: '2px 0' }}>
              <span>{quote.tax_name} {parseFloat(quote.tax_rate_percent)}%</span>
              <span>{fmtMoney(quote.tax_amount, quote.currency)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, fontWeight: 800, color: DARK, paddingTop: 6 }}>
              <span>{t('adminBilling.total')}</span>
              <span style={{ color: ACCENT }}>{fmtMoney(quote.total, quote.currency)}</span>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', marginTop: 12, flexWrap: 'wrap' }}>
              <Field label={t('adminBilling.dueInDays')} width={90}>
                <input style={inputStyle} type="number" min="0" value={dueDays} onChange={e => setDueDays(e.target.value)} />
              </Field>
              <button style={primaryButton} onClick={issue}>{t('adminBilling.issueInvoice')}</button>
            </div>
            <Message {...invoiceMessage} />
          </div>
        )}
      </div>

      <div style={sectionTitle}>{t('adminCompanyDetail.invoicesTitle')}</div>
      {invoices.length === 0 ? (
        <div style={{ ...cardStyle, textAlign: 'center', color: '#bbb' }}>{t('adminCompanyDetail.noInvoices')}</div>
      ) : (
        <div style={{ ...cardStyle, padding: 0, overflow: 'hidden' }}>
          {invoices.map(inv => <InvoiceCard key={inv.id} invoice={inv} onChanged={onInvoiceChanged} />)}
        </div>
      )}
    </>
  )
}
