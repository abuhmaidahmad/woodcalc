import { useCallback, useMemo, useRef, useState } from 'react'
import { createHistory } from '../kitchen_planner/designHistory'
import { evaluateFeatures } from './features'

export function useGroovesEditor(value, { outline, thickness, onChange } = {}) {
  const [features, setFeatures] = useState(() => (Array.isArray(value) ? value : []))
  const [draft, setDraft] = useState(null)
  const historyRef = useRef(null)
  if (!historyRef.current) historyRef.current = createHistory(features, 200)
  const [flags, setFlags] = useState({ canUndo: false, canRedo: false })
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const contextRef = useRef({ outline, thickness })
  contextRef.current = { outline, thickness }

  const sync = useCallback(() => {
    const h = historyRef.current
    setFlags({ canUndo: h.past.length > 0, canRedo: h.future.length > 0 })
  }, [])

  const apply = useCallback((next) => {
    setFeatures(next)
    setDraft(null)
    const { outline: o, thickness: th } = contextRef.current
    const r = evaluateFeatures(next, o, th)
    if (!r.error) onChangeRef.current?.(r.features)
    return r
  }, [])

  const commit = useCallback((next) => {
    if (!next) return false
    apply(next)
    historyRef.current.commit(next)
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

  const current = draft || features
  const result = useMemo(() => evaluateFeatures(current, outline, thickness), [current, outline, thickness])

  return { features, current, draft, result, preview: setDraft, cancel: () => setDraft(null), commit, undo, redo, ...flags }
}
