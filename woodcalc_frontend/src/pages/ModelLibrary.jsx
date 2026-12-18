import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Logo from '../components/Logo'
import { useTranslation } from '../i18n/LanguageContext'
import { isReadOnly } from '../api/auth'
import { companyModels, copyToCompany, setFavorite } from '../api/library'
import ModelForm from '../features/library/ModelForm'
import { CATEGORIES } from '../features/library/categories'

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const TOUCH = 44
const card = { background: '#fff', border: '1px solid #ece5da', borderRadius: 12, padding: 16, marginBottom: 16 }
const chip = (on) => ({ minHeight: TOUCH, padding: '8px 14px', borderRadius: 22, border: `1px solid ${on ? ACCENT : '#ddd6cc'}`, background: on ? ACCENT : '#fff', color: on ? '#fff' : DARK, fontSize: 14, fontWeight: 600, cursor: 'pointer' })
const button = { minHeight: TOUCH, minWidth: TOUCH, padding: '8px 12px', borderRadius: 8, border: '1px solid #ddd6cc', background: '#fff', fontSize: 13, cursor: 'pointer' }

export function ModelCard({ item, onFavorite, onEdit, onDelete, onCopy, readOnly, manageGlobal = false }) {
  const { t } = useTranslation()
  return (
    <div style={{ background: '#fff', border: '1px solid #ece5da', borderRadius: 12, overflow: 'hidden', display: 'flex', flexDirection: 'column' }} data-model-card={item.id}>
      <div style={{ position: 'relative', aspectRatio: '1 / 1', background: '#f1ece4', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {item.thumbnail ? <img src={item.thumbnail} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : <span style={{ color: '#9a8b78', fontSize: 12 }}>{t('modelLibrary.noPreview')}</span>}
        {onFavorite && <button type="button" onClick={() => onFavorite(item)} aria-pressed={!!item.is_favorite} aria-label={t('modelLibrary.favorite')} data-favorite={item.id}
          style={{ position: 'absolute', top: 6, right: 6, width: TOUCH, height: TOUCH, borderRadius: 22, border: 'none', background: 'rgba(255,255,255,0.9)', fontSize: 22, cursor: 'pointer', color: item.is_favorite ? ACCENT : '#b9ad9c' }}>
          {item.is_favorite ? '★' : '☆'}
        </button>}
        {item.is_global && <span style={{ position: 'absolute', left: 8, top: 8, fontSize: 11, fontWeight: 700, background: DARK, color: '#fff', borderRadius: 6, padding: '2px 6px' }}>{t('modelLibrary.global')}</span>}
      </div>
      <div style={{ padding: 10, flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ fontWeight: 700, fontSize: 14, color: DARK }}>{item.name}</div>
        <div style={{ fontSize: 12, color: '#7a6d5f' }}>{[item.brand, t(`modelLibrary.kind.${item.kind}`)].filter(Boolean).join(' · ')}</div>
        <div style={{ fontSize: 12, color: '#555' }}>{item.width_mm} x {item.height_mm} x {item.depth_mm} mm · {t(`modelLibrary.mount.${item.mount_type}`)}</div>
        <div style={{ fontSize: 13, fontWeight: 700, color: DARK }}>
          {Number(item.unit_price) > 0 ? `${Number(item.unit_price).toFixed(2)} JD` : t('modelLibrary.noPrice')}
          <span style={{ fontWeight: 400, fontSize: 12, color: item.in_proposal ? '#2a7a4a' : '#8a7a68' }}> · {item.in_proposal ? t('modelLibrary.inProposal') : t('modelLibrary.notInProposal')}</span>
        </div>
        {!!item.checks?.warnings?.length && <div style={{ fontSize: 11, color: '#8a4b0f' }}>{t('modelLibrary.warningCount', { count: item.checks.warnings.length })}</div>}
        {!readOnly && item.is_global && !manageGlobal && onCopy && (
          <button type="button" style={{ ...button, marginTop: 'auto' }} onClick={() => onCopy(item)} data-copy-model={item.id}>{t('modelLibrary.copyToMine')}</button>
        )}
        {!readOnly && (!item.is_global || manageGlobal) && (
          <div style={{ display: 'flex', gap: 6, marginTop: 'auto', paddingTop: 6 }}>
            <button type="button" style={{ ...button, flex: 1 }} onClick={() => onEdit(item)} data-edit-model={item.id}>{t('modelLibrary.edit')}</button>
            <button type="button" style={{ ...button, color: '#c0392b', borderColor: '#e6b8b2' }} onClick={() => onDelete(item)} data-delete-model={item.id}>{t('modelLibrary.delete')}</button>
          </div>
        )}
      </div>
    </div>
  )
}

export function LibraryManager({ api = companyModels, manageGlobal = false, title, subtitle }) {
  const { t, language } = useTranslation()
  const navigate = useNavigate()
  const readOnly = !manageGlobal && isReadOnly()
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [view, setView] = useState('all')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)

  const load = useCallback(() => {
    const opts = manageGlobal ? { search, category } : {
      search, category, favorites: view === 'favorites', recent: view === 'recent',
      scope: view === 'global' ? 'global' : view === 'company' ? 'company' : '',
    }
    api.list(opts).then((list) => { setItems(list); setError(null) }).catch((e) => setError(e.message))
  }, [api, manageGlobal, search, category, view])

  useEffect(() => {
    const id = setTimeout(load, search ? 250 : 0)
    return () => clearTimeout(id)
  }, [load, search])

  const toggleFavorite = async (item) => {
    const next = !item.is_favorite
    setItems((list) => list.map((m) => (m.id === item.id ? { ...m, is_favorite: next } : m)).filter((m) => view !== 'favorites' || m.is_favorite))
    try { await setFavorite(item.id, next) } catch { load() }
  }

  const remove = async (item) => {
    if (!window.confirm(t('modelLibrary.deleteConfirm', { name: item.name }))) return
    await api.remove(item.id).catch((e) => setError(e.message))
    load()
  }

  const copy = async (item) => {
    try {
      const made = await copyToCompany(item.id)
      setNotice(t('modelLibrary.copied', { name: made.name }))
      setView('company')
    } catch (e) {
      setError(e.message)
    }
  }

  const saved = () => { setAdding(false); setEditing(null); load() }
  const views = manageGlobal ? [] : ['all', 'company', 'global', 'recent', 'favorites']
  const filtered = search || category || view !== 'all'

  return (
    <div dir={language === 'ar' ? 'rtl' : 'ltr'} style={{ minHeight: '100vh', background: '#F7F4F0', fontFamily: "'Inter', sans-serif" }}>
      <div className="app-topbar" style={{ height: 56, background: DARK, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 124px 0 24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <Logo forDarkBg onClick={() => navigate('/dashboard')} height={22} />
          <span style={{ color: '#fff', fontWeight: 600, fontSize: 14 }}>{title}</span>
        </div>
        <button onClick={() => navigate('/dashboard')} style={{ padding: '6px 14px', minHeight: 36, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#ccc', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
          {t('modelLibrary.back')}
        </button>
      </div>
      <div className="app-content" style={{ maxWidth: 1100, margin: '0 auto', padding: 24 }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
          <div style={{ flex: 1, minWidth: 240 }}>
            <h1 style={{ margin: '0 0 4px', fontSize: 22, fontWeight: 800, color: DARK }}>{title}</h1>
            <div style={{ color: '#888', fontSize: 13 }}>{subtitle}</div>
          </div>
          {!readOnly && !adding && (
            <button type="button" onClick={() => { setAdding(true); setEditing(null) }} data-add-model="1"
              style={{ minHeight: TOUCH, padding: '8px 18px', borderRadius: 8, border: 'none', background: ACCENT, color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}>
              {t('modelLibrary.upload')}
            </button>
          )}
        </div>
        {(adding || editing) && (
          <div style={card}>
            <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 12 }}>{editing ? t('modelLibrary.editTitle', { name: editing.name }) : t('modelLibrary.uploadTitle')}</div>
            <ModelForm key={editing?.id || 'new'} item={editing} api={api} onSaved={saved} onCancel={() => { setAdding(false); setEditing(null) }} />
          </div>
        )}
        {views.length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }} role="tablist">
            {views.map((v) => (
              <button type="button" key={v} role="tab" aria-selected={view === v} style={chip(view === v)} onClick={() => { setView(v); setNotice(null) }} data-library-view={v}>
                {v === 'favorites' ? '★ ' : ''}{t(`modelLibrary.view.${v}`)}
              </button>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('modelLibrary.search')} data-library-search="1"
            style={{ flex: '1 1 220px', minHeight: TOUCH, padding: '8px 12px', border: '1px solid #ddd6cc', borderRadius: 8, fontSize: 15 }} />
          <select value={category} onChange={(e) => setCategory(e.target.value)} data-category-filter="1"
            style={{ minHeight: TOUCH, padding: '0 10px', borderRadius: 8, border: '1px solid #ddd6cc', fontSize: 14, background: '#fff' }}>
            <option value="">{t('modelLibrary.all')}</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{t(`modelLibrary.category.${c}`)}</option>)}
          </select>
        </div>
        {notice && <div style={{ color: '#2a7a4a', fontSize: 13, marginBottom: 10 }} data-library-notice="1">{notice}</div>}
        {error && <div style={{ color: '#c0392b', fontSize: 13, marginBottom: 10 }}>{error}</div>}
        {items === null ? (
          <div style={{ color: '#999', fontSize: 13 }}>{t('common.loading')}</div>
        ) : items.length === 0 ? (
          <div style={{ ...card, color: '#888', fontSize: 14, textAlign: 'center' }} data-library-empty="1">{filtered ? t('modelLibrary.noMatches') : t('modelLibrary.empty')}</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 12 }} data-library-grid="1">
            {items.map((item) => (
              <ModelCard key={item.id} item={item} readOnly={readOnly} manageGlobal={manageGlobal} onFavorite={manageGlobal ? null : toggleFavorite} onCopy={copy}
                onEdit={(m) => { setEditing(m); setAdding(false) }} onDelete={remove} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default function ModelLibrary() {
  const { t } = useTranslation()
  return <LibraryManager title={t('modelLibrary.title')} subtitle={t('modelLibrary.subtitle')} />
}
