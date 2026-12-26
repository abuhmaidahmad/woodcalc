import React, { useState, useEffect } from 'react'
import Logo from '../components/Logo'
import { authFetch, isReadOnly } from '../api/auth'
import { useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from '../i18n/LanguageContext'
import NewQuickOrderButton from '../features/quick_order/NewQuickOrderButton'
import {
  ActionsMenu, DeleteClientsModal, Toast, archiveClient, canArchiveClients, canDeleteClients,
} from '../features/crm/customerArchive'

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const API = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'

const headers = () => ({
  'Content-Type': 'application/json',
  'Authorization': 'Bearer ' + localStorage.getItem('access_token'),
})

const STATUS_COLORS = {
  DRAFT: '#888', ACTIVE: '#2AC87A', ON_HOLD: '#F39C12',
  COMPLETED: '#3498DB', CANCELLED: '#E74C3C',
}

const STATUS_KEYS = {
  DRAFT: 'common.statusDraft', ACTIVE: 'common.statusActive', ON_HOLD: 'common.statusOnHold',
  COMPLETED: 'common.statusCompleted', CANCELLED: 'common.statusCancelled',
}

export default function CustomerDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { t, language } = useTranslation()
  const readOnly = isReadOnly()
  const [customer, setCustomer] = useState(null)
  const [projects, setProjects] = useState([])
  const [loading, setLoading] = useState(true)
  const [showAddProject, setShowAddProject] = useState(false)
  const [form, setForm] = useState({ name: '', address: '', notes: '', status: 'DRAFT' })
  const [saving, setSaving] = useState(false)
  const [showEditCustomer, setShowEditCustomer] = useState(false)
  const [customerForm, setCustomerForm] = useState({ name: '', phone: '', email: '', address: '', company: '' })
  const [savingCustomer, setSavingCustomer] = useState(false)
  const [showDelete, setShowDelete] = useState(false)
  const [toast, setToast] = useState(null)
  const canArchive = canArchiveClients()
  const canDelete = canDeleteClients()

  const fetchData = async () => {
    setLoading(true)
    try {
      const [cRes, pRes] = await Promise.all([
        fetch(API + `/api/crm/clients/${id}/`, { headers: headers() }),
        fetch(API + `/api/crm/projects/?client=${id}`, { headers: headers() }),
      ])
      const cData = await cRes.json()
      const pData = await pRes.json()
      setCustomer(cData)
setProjects(Array.isArray(pData) ? pData : (pData.results || []))
    } catch {}
    setLoading(false)
  }

  useEffect(() => { fetchData() }, [id])

  const openEditCustomer = () => {
    setCustomerForm({
      name: customer.name || '', phone: customer.phone || '', email: customer.email || '',
      address: customer.address || '', company: customer.company || '',
    })
    setShowEditCustomer(true)
  }

  const saveCustomer = async () => {
    if (!customerForm.name.trim()) return
    setSavingCustomer(true)
    try {
      const res = await authFetch(API + `/api/crm/clients/${id}/`, { method: 'PATCH',
        body: JSON.stringify(customerForm),
      })
      if (res.ok) {
        setShowEditCustomer(false)
        fetchData()
      }
    } catch {}
    setSavingCustomer(false)
  }

  const saveProject = async () => {
    if (!form.name.trim()) return
    setSaving(true)
    try {
      const res = await authFetch(API + '/api/crm/projects/', { method: 'POST',
        body: JSON.stringify({ ...form, client: id }),
      })
      if (res.ok) {
        setForm({ name: '', address: '', notes: '', status: 'DRAFT' })
        setShowAddProject(false)
        fetchData()
      }
    } catch {}
    setSaving(false)
  }

  const setArchived = async archived => {
    try {
      const updated = await archiveClient(id, archived)
      setCustomer(c => ({ ...c, ...updated }))
    } catch {
      setToast({ message: t('customerArchive.actionFailed') })
      return
    }
    setToast({
      message: archived ? t('customerArchive.archivedToast', { n: 1 }) : t('customerArchive.restoredToast', { n: 1 }),
      action: { label: t('customerArchive.undo'), onClick: () => setArchived(!archived) },
    })
  }

  const onDeleteDone = ({ deleted, archived }) => {
    setShowDelete(false)
    if (deleted.length) navigate('/customers')
    else if (archived.length) fetchData()
  }

  const totalValue = projects.reduce((s, p) => s + parseFloat(p.total_value || 0), 0)

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: '#bbb', fontFamily: 'Inter, sans-serif' }}>{t('customerDetail.loading')}</div>
  if (!customer) return <div style={{ padding: 40, textAlign: 'center', color: '#bbb', fontFamily: 'Inter, sans-serif' }}>{t('customerDetail.notFound')}</div>

  return (
    <div dir={language === 'ar' ? 'rtl' : 'ltr'} style={{ minHeight: '100vh', background: '#F7F4F0', fontFamily: "'Inter', sans-serif" }}>
      {/* Top bar */}
      <div className="app-topbar" style={{ height: 56, background: DARK, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <Logo forDarkBg onClick={() => navigate('/dashboard')} height={22} />
          <span style={{ color: '#666', fontSize: 12 }}>|</span>
          <span onClick={() => navigate('/customers')} style={{ color: '#888', fontSize: 13, cursor: 'pointer' }}>{t('common.navCustomers')}</span>
          <span style={{ color: '#666', fontSize: 12 }}>{language === 'ar' ? '‹' : '›'}</span>
          <span style={{ color: '#fff', fontWeight: 600, fontSize: 13 }}>{customer.name}</span>
        </div>
        <button onClick={() => navigate('/customers')}
          style={{ padding: '6px 14px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#ccc', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
          {language === 'ar' ? '→' : '←'} {t('common.back')}
        </button>
      </div>

      <div className="app-content" style={{ maxWidth: 900, margin: '0 auto', padding: 24 }}>

        {customer.is_archived && (
          <div role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
            background: '#ECEAE7', border: '1px solid #D9D5D0', borderRadius: 10, padding: '10px 16px', marginBottom: 14, color: '#555', fontSize: 13 }}>
            <span>
              🗄 {customer.archived_by_name
                ? t('customerArchive.archivedBannerBy', { date: new Date(customer.archived_at).toLocaleDateString('en-GB'), user: customer.archived_by_name })
                : t('customerArchive.archivedBanner', { date: new Date(customer.archived_at).toLocaleDateString('en-GB') })}
            </span>
            {canArchive && (
              <button onClick={() => setArchived(false)}
                style={{ padding: '6px 14px', background: DARK, color: '#fff', border: 'none', borderRadius: 7, cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
                {t('customerArchive.restore')}
              </button>
            )}
          </div>
        )}

        {/* Customer card */}
        <div style={{ background: '#fff', borderRadius: 14, padding: 24, marginBottom: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div style={{ width: 56, height: 56, borderRadius: 28, background: ACCENT + '22', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, fontWeight: 800, color: ACCENT }}>
              {customer.name.charAt(0).toUpperCase()}
            </div>
            <div>
              <div style={{ fontSize: 20, fontWeight: 800, color: DARK }}>{customer.name}</div>
              {customer.company && <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{customer.company}</div>}
              <div style={{ display: 'flex', gap: 12, marginTop: 6 }}>
                {customer.phone && <span style={{ fontSize: 12, color: '#555' }}>📱 {customer.phone}</span>}
                {customer.email && <span style={{ fontSize: 12, color: '#555' }}>✉️ {customer.email}</span>}
                {customer.address && <span style={{ fontSize: 12, color: '#555' }}>📍 {customer.address}</span>}
              </div>
            </div>
          </div>
          <div style={{ textAlign: 'end' }}>
            {!readOnly && (
              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', alignItems: 'flex-start', marginBottom: 10 }}>
                <button onClick={openEditCustomer}
                  style={{ padding: '6px 12px', background: '#F7F4F0', border: '1.5px solid #E0DAD4', borderRadius: 7, cursor: 'pointer', fontSize: 11, fontWeight: 700, color: DARK }}>
                  ✎ {t('customerDetail.editCustomer')}
                </button>
                <ActionsMenu items={[
                  ...(canArchive ? [customer.is_archived
                    ? { label: t('customerArchive.restore'), onClick: () => setArchived(false) }
                    : { label: t('customerArchive.archive'), onClick: () => setArchived(true) }] : []),
                  ...(canDelete ? [{ label: t('customerArchive.delete'), danger: true, onClick: () => setShowDelete(true) }] : []),
                ]} />
              </div>
            )}
            <div style={{ fontSize: 11, color: '#888', marginBottom: 2 }}>{t('customerDetail.totalValue')}</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: ACCENT }}>{totalValue.toFixed(2)} JD</div>
            <div style={{ fontSize: 11, color: '#888', marginTop: 2 }}>{projects.length} {projects.length !== 1 ? t('customerDetail.projects_plural') : t('customerDetail.project')}</div>
          </div>
        </div>

        {/* Projects */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: DARK }}>{t('customerDetail.projectsTitle')}</div>
          {!readOnly && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <NewQuickOrderButton client={id} />
              <button onClick={() => setShowAddProject(true)}
                style={{ padding: '8px 16px', background: ACCENT, color: '#fff', border: 'none', borderRadius: 7, cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
                + {t('customerDetail.newProject')}
              </button>
            </div>
          )}
        </div>

        {projects.length === 0 ? (
          <div style={{ background: '#fff', borderRadius: 12, padding: 40, textAlign: 'center', color: '#bbb', boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
            <div style={{ fontSize: 36, marginBottom: 10 }}>📁</div>
            <div style={{ fontWeight: 600 }}>{t('customerDetail.emptyTitle')}</div>
            <div style={{ fontSize: 12, marginTop: 4 }}>{t('customerDetail.emptyHint')}</div>
          </div>
        ) : (
          <div style={{ background: '#fff', borderRadius: 12, overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
            {projects.map((p, i) => (
              <div key={p.id} onClick={() => navigate(`/projects/${p.id}`)}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 20px', borderBottom: i < projects.length - 1 ? '1px solid #F7F4F0' : 'none', cursor: 'pointer' }}
                onMouseEnter={e => e.currentTarget.style.background = '#FDFAF6'}
                onMouseLeave={e => e.currentTarget.style.background = '#fff'}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14, color: DARK }}>{p.name}</div>
                  <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>
                    {p.room_count} {p.room_count !== 1 ? t('customerDetail.rooms_plural') : t('customerDetail.room')} · {new Date(p.created_at).toLocaleDateString('en-GB')}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span style={{ fontSize: 14, fontWeight: 700, color: DARK }}>{parseFloat(p.total_value).toFixed(2)} JD</span>
                  <span style={{ fontSize: 10, fontWeight: 700, color: STATUS_COLORS[p.status] || '#888', background: (STATUS_COLORS[p.status] || '#888') + '18', padding: '3px 8px', borderRadius: 4 }}>
                    {STATUS_KEYS[p.status] ? t(STATUS_KEYS[p.status]) : p.status}
                  </span>
                  <span style={{ color: '#ccc', fontSize: 18 }}>{language === 'ar' ? '‹' : '›'}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {showDelete && (
        <DeleteClientsModal clients={[{ id: customer.id, name: customer.name }]} onClose={() => setShowDelete(false)} onDone={onDeleteDone} />
      )}
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Add Project Modal */}
      {showAddProject && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#fff', borderRadius: 14, padding: 28, width: 400, maxWidth: 'calc(100vw - 32px)', boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}>
            <div style={{ fontSize: 18, fontWeight: 800, color: DARK, marginBottom: 4 }}>{t('customerDetail.modalTitle')}</div>
            <div style={{ fontSize: 12, color: '#888', marginBottom: 20 }}>{t('customerDetail.modalFor')} {customer.name}</div>
            {[['name', t('customerDetail.fieldProjectName')], ['address', t('customerDetail.fieldSiteAddress')], ['notes', t('customerDetail.fieldNotes')]].map(([key, label]) => (
              <div key={key} style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 500 }}>{label}</div>
                <input value={form[key]} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', border: '1.5px solid #E0DAD4', borderRadius: 7, fontSize: 12, outline: 'none', boxSizing: 'border-box', color: DARK }} />
              </div>
            ))}
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 500 }}>{t('customerDetail.fieldStatus')}</div>
              <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))}
                style={{ width: '100%', padding: '8px 10px', border: '1.5px solid #E0DAD4', borderRadius: 7, fontSize: 12, outline: 'none', color: DARK, background: '#fff' }}>
                {['DRAFT', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'].map(s => <option key={s} value={s}>{t(STATUS_KEYS[s])}</option>)}
              </select>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
              <button onClick={() => setShowAddProject(false)}
                style={{ flex: 1, padding: '10px', background: '#F7F4F0', border: '1.5px solid #E0DAD4', borderRadius: 8, cursor: 'pointer', fontSize: 13, color: '#666' }}>
                {t('common.cancel')}
              </button>
              <button onClick={saveProject} disabled={saving || !form.name.trim()}
                style={{ flex: 2, padding: '10px', background: form.name.trim() ? ACCENT : '#E0DAD4', color: '#fff', border: 'none', borderRadius: 8, cursor: form.name.trim() ? 'pointer' : 'not-allowed', fontSize: 13, fontWeight: 700 }}>
                {saving ? t('common.saving') : t('customerDetail.saveProject')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Customer Modal */}
      {showEditCustomer && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#fff', borderRadius: 14, padding: 28, width: 400, maxWidth: 'calc(100vw - 32px)', boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}>
            <div style={{ fontSize: 18, fontWeight: 800, color: DARK, marginBottom: 20 }}>{t('customerDetail.editCustomer')}</div>
            {[['name', t('customerDetail.fieldName')], ['phone', t('customerDetail.fieldPhone')], ['email', t('customerDetail.fieldEmail')], ['company', t('customerDetail.fieldCompany')], ['address', t('customerDetail.fieldAddress')]].map(([key, label]) => (
              <div key={key} style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 500 }}>{label}</div>
                <input value={customerForm[key]} onChange={e => setCustomerForm(f => ({ ...f, [key]: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', border: '1.5px solid #E0DAD4', borderRadius: 7, fontSize: 12, outline: 'none', boxSizing: 'border-box', color: DARK }} />
              </div>
            ))}
            <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
              <button onClick={() => setShowEditCustomer(false)}
                style={{ flex: 1, padding: '10px', background: '#F7F4F0', border: '1.5px solid #E0DAD4', borderRadius: 8, cursor: 'pointer', fontSize: 13, color: '#666' }}>
                {t('common.cancel')}
              </button>
              <button onClick={saveCustomer} disabled={savingCustomer || !customerForm.name.trim()}
                style={{ flex: 2, padding: '10px', background: customerForm.name.trim() ? ACCENT : '#E0DAD4', color: '#fff', border: 'none', borderRadius: 8, cursor: customerForm.name.trim() ? 'pointer' : 'not-allowed', fontSize: 13, fontWeight: 700 }}>
                {savingCustomer ? t('common.saving') : t('customerDetail.saveCustomer')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
