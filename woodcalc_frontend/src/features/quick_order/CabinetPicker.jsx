import React, { useMemo, useRef, useState } from 'react'
import { searchTemplates } from './cabinetSearch'

// The tag beside each result: the cabinet's category (a blind corner listed
// with the base cabinets says Corner), or for panels, fillers and other loose
// items their own kind (Side Panel, Filler...).
export function templateTag(tpl, t) {
  return tpl.category === 'accessories' ? tpl.subtype : t(`quickOrder.group_${tpl.category}`)
}

// One box for every cabinet: type the first letters of its name, pick with the
// arrow keys and Enter (or a click). Most-used cabinets come first.
export default function CabinetPicker({ all, usage, onPick, t, inputId, disabled }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listRef = useRef(null)
  const results = useMemo(() => searchTemplates(all, query, usage), [all, query, usage])

  const pick = (tpl) => {
    if (!tpl) return
    setQuery('')
    setOpen(false)
    setActive(0)
    onPick(tpl)
  }

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault(); setOpen(true)
      setActive(i => Math.min(results.length - 1, i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault(); setActive(i => Math.max(0, i - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (open || query) pick(results[active])
      else setOpen(true)
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div style={{ position: 'relative', minWidth: 0 }}>
      <input id={inputId} data-qo-cabinet-search disabled={disabled} autoComplete="off" role="combobox"
        aria-expanded={open} aria-controls={`${inputId}-list`} aria-label={t('quickOrder.cabinetSearch')}
        placeholder={t('quickOrder.cabinetSearchPlaceholder')} value={query}
        onChange={e => { setQuery(e.target.value); setActive(0); setOpen(true) }}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={onKeyDown}
        style={{ padding: '8px 10px', border: '1.5px solid #C8902A', borderRadius: 6, fontSize: 13, width: '100%', boxSizing: 'border-box', background: '#fff' }} />
      {open && results.length > 0 && (
        <ul id={`${inputId}-list`} role="listbox" ref={listRef}
          style={{ position: 'absolute', zIndex: 20, top: '100%', insetInlineStart: 0, marginTop: 4, padding: 4, listStyle: 'none', width: 'max(100%, 320px)', maxHeight: 320, overflowY: 'auto',
            background: '#fff', border: '1px solid #ddd', borderRadius: 8, boxShadow: '0 6px 20px rgba(0,0,0,0.12)' }}>
          {!query && <li style={{ fontSize: 10, color: '#999', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em', padding: '4px 8px' }}>{t('quickOrder.mostUsed')}</li>}
          {results.map((tpl, i) => (
            <li key={tpl.id} role="option" aria-selected={i === active} data-template-id={tpl.id}
              // mousedown, not click: the input's blur would close the list first.
              onMouseDown={e => { e.preventDefault(); pick(tpl) }} onMouseEnter={() => setActive(i)}
              style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', padding: '7px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 13,
                background: i === active ? '#f3efe8' : 'transparent' }}>
              <span>{tpl.label}</span>
              <span style={{ fontSize: 10, fontWeight: 700, color: '#7a6a50', background: '#efe7d8', borderRadius: 10, padding: '2px 8px', whiteSpace: 'nowrap' }}>{templateTag(tpl, t)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
