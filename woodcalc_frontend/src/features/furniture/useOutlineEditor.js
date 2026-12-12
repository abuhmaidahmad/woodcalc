import { useCallback, useMemo, useRef, useState } from 'react'
import { createHistory } from '../kitchen_planner/designHistory'
import { evaluate, normalizeArcs } from './editorOps'

export function initialSource(value) {
  const base = normalizeArcs(value)
  const r = evaluate(base)
  return r.ok ? r.source : base
}

export function useOutlineEditor(value, { onChange, onShift } = {}) {
  const [source, setSource] = useState(() => initialSource(value))
  const [draft, setDraft] = useState(null)
  const historyRef = useRef(null)
  if (!historyRef.current) historyRef.current = createHistory(source, 200)
  const [flags, setFlags] = useState({ canUndo: false, canRedo: false })
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onShiftRef = useRef(onShift)
  onShiftRef.current = onShift

  const sync = useCallback(() => {
    const h = historyRef.current
    setFlags({ canUndo: h.past.length > 0, canRedo: h.future.length > 0 })
  }, [])

  const apply = useCallback((next) => {
    const r = evaluate(next)
    const kept = r.ok ? r.source : next
    if (r.ok && (r.shift[0] || r.shift[1])) onShiftRef.current?.(r.shift)
    setSource(kept)
    setDraft(null)
    onChangeRef.current?.(kept, r)
    return kept
  }, [])

  const commit = useCallback((next) => {
    if (!next) return false
    const kept = apply(next)
    historyRef.current.commit(kept)
    sync()
    return true
  }, [apply, sync])

  const undo = useCallback(() => {
    const prev = historyRef.current.undo(historyRef.current.baseline)
    if (prev) apply(prev)
    sync()
  }, [apply, sync])

  const redo = useCallback(() => {
    const next = historyRef.current.redo(historyRef.current.baseline)
    if (next) apply(next)
    sync()
  }, [apply, sync])

  const current = draft || source
  const result = useMemo(() => evaluate(current), [current])

  return { source, current, draft, result, preview: setDraft, cancel: () => setDraft(null), commit, undo, redo, ...flags }
}
