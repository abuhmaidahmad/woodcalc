import { useEffect, useMemo, useState } from 'react'

export const FRONT_CLOSE_MS = 1200

export function mergeKeys(held, open) {
  return open.every(k => held.includes(k)) ? held : [...new Set([...held, ...open])]
}

export function useShownKeys(openKeys) {
  const [held, setHeld] = useState(openKeys)
  const shown = useMemo(() => mergeKeys(held, openKeys), [held, openKeys])
  useEffect(() => {
    if (shown !== held) { setHeld(shown); return undefined }
    if (held.every(k => openKeys.includes(k))) return undefined
    const id = setTimeout(() => setHeld(openKeys), FRONT_CLOSE_MS)
    return () => clearTimeout(id)
  }, [held, openKeys, shown])
  return shown
}
