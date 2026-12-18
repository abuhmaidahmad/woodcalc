import React, { useEffect, useState } from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import { listModels, markUsed } from '../../api/library'
import { CATEGORIES } from './categories'

const ACCENT = '#C8902A'
const TOUCH = 44
const RECENT = '__recent'

export function PickerList({ items, onAdd }) {
  const { t } = useTranslation()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-picker-list>
      {items.map((m) => (
        <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid #ece5da', borderRadius: 8, padding: 4, background: '#fff' }} data-picker-item={m.id}>
          <div style={{ width: 40, height: 40, borderRadius: 6, background: '#f1ece4', flexShrink: 0, overflow: 'hidden' }}>
            {m.thumbnail && <img src={m.thumbnail} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.name}</div>
            <div style={{ fontSize: 10, color: '#7a6d5f' }}>{m.width_mm}x{m.height_mm}x{m.depth_mm} · {t(`modelLibrary.mount.${m.mount_type}`)}</div>
          </div>
          <button type="button" onClick={() => { onAdd(m); markUsed(m.id).catch(() => {}) }} data-add-placed={m.id}
            style={{ minWidth: TOUCH, minHeight: TOUCH, borderRadius: 8, border: `1px solid ${ACCENT}`, background: ACCENT, color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
            {t('modelLibrary.add')}
          </button>
        </div>
      ))}
    </div>
  )
}

export default function LibraryPicker({ onAdd }) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    const id = setTimeout(() => {
      listModels(category === RECENT ? { search, recent: true } : { search, category })
        .then((rows) => { if (live) { setItems(rows); setError('') } })
        .catch((e) => { if (live) { setItems([]); setError(e.message || String(e)) } })
    }, 250)
    return () => { live = false; clearTimeout(id) }
  }, [search, category])

  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: 8, display: 'flex', flexDirection: 'column', gap: 8 }} data-library-picker>
      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('modelLibrary.pickerSearch')}
        style={{ minHeight: TOUCH, padding: '0 10px', borderRadius: 8, border: '1px solid #ddd6cc', fontSize: 13 }} data-picker-search />
      <select value={category} onChange={(e) => setCategory(e.target.value)}
        style={{ minHeight: TOUCH, padding: '0 8px', borderRadius: 8, border: '1px solid #ddd6cc', fontSize: 13, background: '#fff' }} data-picker-category>
        <option value="">{t('modelLibrary.all')}</option>
        <option value={RECENT}>{t('modelLibrary.view.recent')}</option>
        {CATEGORIES.map((c) => <option key={c} value={c}>{t(`modelLibrary.category.${c}`)}</option>)}
      </select>
      {error && <div style={{ fontSize: 12, color: '#b3261e' }}>{error}</div>}
      {items && !items.length && !error && <div style={{ fontSize: 12, color: '#7a6d5f' }}>{t('modelLibrary.pickerEmpty')}</div>}
      {items && <PickerList items={items} onAdd={onAdd} />}
      <a href="/library" target="_blank" rel="noreferrer" style={{ fontSize: 12, color: ACCENT, fontWeight: 600, minHeight: TOUCH, display: 'flex', alignItems: 'center' }}>{t('modelLibrary.openLibrary')}</a>
    </div>
  )
}
