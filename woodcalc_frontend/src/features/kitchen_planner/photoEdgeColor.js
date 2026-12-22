import { useEffect, useState } from 'react'

const EDGE_SHADE = 0.75
const SAMPLE_PX = 32

const colors = new Map()
const pending = new Map()

export function edgeColorFromPixels(data, shade = EDGE_SHADE) {
  const sum = [0, 0, 0]
  const n = data.length / 4
  for (let i = 0; i < data.length; i += 4) {
    sum[0] += data[i]
    sum[1] += data[i + 1]
    sum[2] += data[i + 2]
  }
  return '#' + sum.map(v => Math.round((v / n) * shade).toString(16).padStart(2, '0')).join('')
}

function loadEdgeColor(url) {
  if (!pending.has(url)) {
    pending.set(url, new Promise((resolve, reject) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = SAMPLE_PX
          const ctx = canvas.getContext('2d')
          ctx.imageSmoothingQuality = 'high'
          ctx.drawImage(img, 0, 0, SAMPLE_PX, SAMPLE_PX)
          const color = edgeColorFromPixels(ctx.getImageData(0, 0, SAMPLE_PX, SAMPLE_PX).data)
          colors.set(url, color)
          resolve(color)
        } catch (e) { reject(e) }
      }
      img.onerror = reject
      img.src = url
    }).catch(() => { pending.delete(url); return null }))
  }
  return pending.get(url)
}

export function usePhotoEdgeColor(url, fallback) {
  const [, setLoaded] = useState(null)
  useEffect(() => {
    if (!url || colors.has(url)) return undefined
    let live = true
    loadEdgeColor(url).then((color) => { if (live && color) setLoaded(color) })
    return () => { live = false }
  }, [url])
  return (url && colors.get(url)) || fallback
}
