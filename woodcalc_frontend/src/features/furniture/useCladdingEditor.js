import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createHistory } from '../kitchen_planner/designHistory'
import { evaluateCladding } from './cladding'
import { materialInfo } from './claddingOps'

export const CLADDING_SAVE_DELAY_MS = 500

export function useCladdingEditor(initial, { materials, minStrip, onSave, delay = CLADDING_SAVE_DELAY_MS } = {}) {
  const [params, setParams] = useState(initial)
  const historyRef = useRef(null)
  if (!historyRef.current) historyRef.current = createHistory(initial, 200)
  const [flags, setFlags] = useState({ canUndo: false, canRedo: false })
  const onSaveRef = useRef(onSave)
  onSaveRef.current = onSave
  const timerRef = useRef(null)
  const pendingRef = useRef(null)
  const lastValidRef = useRef(null)

  const result = useMemo(() => evaluateCladding(params, materialInfo(materials, params.material), minStrip), [params, materials, minStrip])
  if (!result.error) lastValidRef.current = result

  const sync = useCallback(() => {
    const h = historyRef.current
    setFlags({ canUndo: h.past.length > 0, canRedo: h.future.length > 0 })
  }, [])

  const flush = useCallback(() => {
    clearTimeout(timerRef.current)
    timerRef.current = null
    const spec = pendingRef.current
    pendingRef.current = null
    if (spec) return onSaveRef.current?.(spec)
    return null
  }, [])

  useEffect(() => () => { flush() }, [flush])

  const apply = useCallback((next) => {
    setParams(next)
    const r = evaluateCladding(next, materialInfo(materials, next.material), minStrip)
    if (r.error) return r
    pendingRef.current = r.spec
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(flush, delay)
    return r
  }, [materials, minStrip, delay, flush])

  const commit = useCallback((next) => {
    if (!next) return null
    historyRef.current.commit(next)
    sync()
    return apply(next)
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

  return { params, result, shown: result.error ? lastValidRef.current : result, commit, undo, redo, flush, ...flags }
}
