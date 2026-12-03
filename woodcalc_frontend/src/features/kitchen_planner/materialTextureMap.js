import { useEffect, useState } from 'react'
import { authFetch, withCompanyParam } from '../../api/auth'
import { textureMapFrom } from './textureMap'

const API_BASE = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'

const sessionCache = new Map()

function fetchAll(url, acc = []) {
  return authFetch(url).then(r => r.json()).then((data) => {
    const list = acc.concat(data.results || data || [])
    return data.next ? fetchAll(data.next.replace(/^https?:/, new URL(API_BASE).protocol), list) : list
  })
}

function loadTextureMap(companySlug) {
  const key = companySlug || ''
  if (!sessionCache.has(key)) {
    const p = fetchAll(withCompanyParam(API_BASE + '/api/inventory/materials/', companySlug))
      .then(textureMapFrom)
      .catch(() => { sessionCache.delete(key); return {} })
    sessionCache.set(key, p)
  }
  return sessionCache.get(key)
}

export function useMaterialTextureMap(companySlug) {
  const [textureMap, setTextureMap] = useState({})
  useEffect(() => {
    let live = true
    loadTextureMap(companySlug).then((map) => { if (live) setTextureMap(map) })
    return () => { live = false }
  }, [companySlug])
  return textureMap
}
