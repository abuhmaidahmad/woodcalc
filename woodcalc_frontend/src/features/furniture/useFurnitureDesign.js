import { useCallback, useEffect, useRef, useState } from 'react'
import { designApi } from './designApi'
import { nextPartPosition } from './placement'

export const SAVE_DELAY_MS = 600

export function mergePending(pending, id, patch) {
  const next = new Map(pending)
  next.set(id, { ...(next.get(id) || {}), ...patch })
  return next
}

export function withoutKeys(data, keys) {
  const out = { ...data }
  keys.forEach((k) => { delete out[k] })
  return out
}

export function replacePart(designs, id, update) {
  return designs.map((d) => (d.parts?.some((p) => p.id === id)
    ? { ...d, parts: d.parts.map((p) => (p.id === id ? update(p) : p)) }
    : d))
}

export function useFurnitureDesign(roomId, { api = designApi, delay = SAVE_DELAY_MS } = {}) {
  const [designs, setDesigns] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [status, setStatus] = useState({ saving: false, error: null, saved: false })
  const pendingRef = useRef(new Map())
  const chainRef = useRef(new Map())
  const timerRef = useRef(null)
  const busyRef = useRef(0)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const list = await api.listDesigns(roomId)
      setDesigns(list)
      setActiveId((cur) => (list.some((d) => d.id === cur) ? cur : list[0]?.id ?? null))
      setLoadError(null)
    } catch (e) {
      setLoadError(e.message)
    }
    setLoading(false)
  }, [api, roomId])

  useEffect(() => { load() }, [load])

  const track = useCallback(async (job) => {
    busyRef.current += 1
    setStatus((s) => ({ ...s, saving: true, saved: false }))
    try {
      const out = await job()
      setStatus((s) => ({ ...s, error: null }))
      return out
    } catch (e) {
      setStatus((s) => ({ ...s, error: e.message }))
      throw e
    } finally {
      busyRef.current -= 1
      if (busyRef.current === 0) setStatus((s) => ({ ...s, saving: false, saved: !s.error }))
    }
  }, [])

  const sendPart = useCallback((id, patch) => {
    const prev = chainRef.current.get(id) || Promise.resolve()
    const run = prev.catch(() => {}).then(() => track(async () => {
      const data = await api.updatePart(id, patch)
      const newer = Object.keys(pendingRef.current.get(id) || {})
      setDesigns((ds) => replacePart(ds, id, (p) => ({ ...p, ...withoutKeys(data, newer) })))
      return data
    }))
    chainRef.current.set(id, run)
    return run
  }, [api, track])

  const flush = useCallback(async () => {
    clearTimeout(timerRef.current)
    timerRef.current = null
    const entries = [...pendingRef.current.entries()]
    pendingRef.current = new Map()
    const results = await Promise.allSettled(entries.map(([id, patch]) => sendPart(id, patch)))
    return results.every((r) => r.status === 'fulfilled')
  }, [sendPart])

  useEffect(() => () => {
    clearTimeout(timerRef.current)
    pendingRef.current.forEach((patch, id) => { api.updatePart(id, patch).catch(() => {}) })
  }, [api])

  const updatePart = useCallback((id, local, remote = local) => {
    setDesigns((ds) => replacePart(ds, id, (p) => ({ ...p, ...local })))
    if (!remote || !Object.keys(remote).length) return
    pendingRef.current = mergePending(pendingRef.current, id, remote)
    setStatus((s) => ({ ...s, saved: false }))
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => { flush() }, delay)
  }, [delay, flush])

  const savePartNow = useCallback(async (id, patch) => {
    const data = await track(() => api.updatePart(id, patch))
    setDesigns((ds) => replacePart(ds, id, (p) => ({ ...p, ...data })))
    return data
  }, [api, track])

  const addDesign = useCallback(async (name, extra = {}) => {
    const design = await track(() => api.createDesign({ room: Number(roomId) || roomId, name, ...extra }))
    setDesigns((ds) => [...ds, { ...design, parts: design.parts || [] }])
    setActiveId(design.id)
    return design
  }, [api, roomId, track])

  const renameDesign = useCallback(async (id, name) => {
    const data = await track(() => api.updateDesign(id, { name }))
    setDesigns((ds) => ds.map((d) => (d.id === id ? { ...d, name: data.name } : d)))
  }, [api, track])

  const designSeqRef = useRef(new Map())
  const saveDesign = useCallback(async (id, patch) => {
    const seq = (designSeqRef.current.get(id) || 0) + 1
    designSeqRef.current.set(id, seq)
    const data = await track(() => api.updateDesign(id, patch))
    if (designSeqRef.current.get(id) === seq) {
      setDesigns((ds) => ds.map((d) => (d.id === id ? { ...d, ...data, parts: data.parts || [] } : d)))
    }
    return data
  }, [api, track])

  const deleteDesign = useCallback(async (id) => {
    await track(() => api.deleteDesign(id))
    setDesigns((ds) => {
      const rest = ds.filter((d) => d.id !== id)
      setActiveId((cur) => (cur === id ? rest[0]?.id ?? null : cur))
      return rest
    })
  }, [api, track])

  const addPart = useCallback(async (designId, fields) => {
    const design = designs.find((d) => d.id === designId)
    const position = fields.position || nextPartPosition(design?.parts || [])
    const part = await track(() => api.createPart({ design: designId, sort_order: design?.parts?.length || 0, ...fields, position }))
    setDesigns((ds) => ds.map((d) => (d.id === designId ? { ...d, parts: [...(d.parts || []), part] } : d)))
    return part
  }, [api, designs, track])

  const deletePart = useCallback(async (id) => {
    pendingRef.current.delete(id)
    await track(() => api.deletePart(id))
    setDesigns((ds) => ds.map((d) => ({ ...d, parts: (d.parts || []).filter((p) => p.id !== id) })))
  }, [api, track])

  const active = designs.find((d) => d.id === activeId) || null

  return {
    designs, active, activeId, setActiveId, loading, loadError, status, reload: load,
    addDesign, renameDesign, saveDesign, deleteDesign, addPart, updatePart, savePartNow, deletePart, flush,
    clearError: () => setStatus((s) => ({ ...s, error: null })),
  }
}
