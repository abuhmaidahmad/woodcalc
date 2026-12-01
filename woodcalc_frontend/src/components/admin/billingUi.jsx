import React from 'react'

export const ACCENT = '#C8902A'
export const DARK = '#1A1A1A'

export const FEATURE_KEYS = [
  'planner', 'closets', 'bom', 'proposals', 'contracts', 'crm', 'share_view',
  'production_board', 'cutting_optimizer', 'inventory', 'purchasing', 'edge_banding', 'installer_logins',
  'hr_payroll', 'auditor_revisions', 'custom_cabinet_standard', 'cnc_export', 'priority_support',
]

export const CURRENCIES = ['JOD', 'USD']

export const cardStyle = {
  background: '#fff', borderRadius: 12, padding: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginBottom: 16,
}

export const inputStyle = {
  width: '100%', boxSizing: 'border-box', padding: '8px 10px', border: '1px solid #E0DAD4', borderRadius: 6,
  fontSize: 13, fontFamily: 'inherit', background: '#fff', color: DARK,
}

export const primaryButton = {
  padding: '8px 16px', background: ACCENT, color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer',
  fontSize: 12, fontWeight: 700,
}

export const secondaryButton = {
  padding: '8px 14px', background: '#F7F4F0', border: '1px solid #E0DAD4', borderRadius: 6, cursor: 'pointer',
  fontSize: 12, fontWeight: 600, color: DARK,
}

export const dangerButton = { ...secondaryButton, color: '#c33', borderColor: '#f0c8c8' }

export const sectionTitle = { fontSize: 16, fontWeight: 700, color: DARK, margin: '24px 0 12px' }

export function Field({ label, children, width = 180, hint }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: `1 1 ${width}px`, minWidth: width }}>
      <span style={{ fontSize: 11, fontWeight: 600, color: '#888' }}>{label}</span>
      {children}
      {hint && <span style={{ fontSize: 10, color: '#aaa' }}>{hint}</span>}
    </label>
  )
}

export function Check({ label, checked, onChange }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: DARK, cursor: 'pointer' }}>
      <input type="checkbox" checked={!!checked} onChange={e => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

export function errorText(data) {
  if (!data) return ''
  if (typeof data === 'string') return data
  if (data.detail) return data.detail
  return Object.entries(data).map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(' ') : value}`).join(' · ')
}

export function fmtMoney(value, currency) {
  const n = parseFloat(value || 0)
  return `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency || ''}`.trim()
}

export function planName(plan, language) {
  if (!plan) return ''
  return (language === 'ar' && plan.name_ar) ? plan.name_ar : plan.name_en
}

export function Message({ text, error }) {
  if (!text) return null
  return <div style={{ fontSize: 12, color: error ? '#c33' : '#2A8A5A', marginTop: 10 }}>{text}</div>
}
