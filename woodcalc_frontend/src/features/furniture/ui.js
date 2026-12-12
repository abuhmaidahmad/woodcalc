export const ACCENT = '#C8902A'
export const TOUCH = 44
export const card = { background: '#fff', border: '1px solid #ece5da', borderRadius: 10, padding: '10px 12px', marginBottom: 10, minWidth: 0 }
export const heading = { fontSize: 12, fontWeight: 700, color: '#5c4a33', margin: '0 0 8px', textTransform: 'uppercase', letterSpacing: 0.4 }
export const labelStyle = { fontSize: 12, color: '#7a6d5f', display: 'block', marginBottom: 3 }
export const inputStyle = { width: '100%', boxSizing: 'border-box', minHeight: TOUCH, padding: '8px 10px', border: '1px solid #ddd6cc', borderRadius: 8, fontSize: 16, background: '#fff' }
export const button = { minHeight: TOUCH, padding: '8px 12px', border: '1px solid #ddd6cc', borderRadius: 8, background: '#fff', fontSize: 14, cursor: 'pointer' }
export const primary = { ...button, background: ACCENT, borderColor: ACCENT, color: '#fff', fontWeight: 700 }
export const danger = { ...button, color: '#c0392b', borderColor: '#e6b8b2' }
export const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }
export const r2 = (v) => Math.round(v * 100) / 100
