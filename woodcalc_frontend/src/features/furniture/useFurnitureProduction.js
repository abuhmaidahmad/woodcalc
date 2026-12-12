import { useEffect, useState } from 'react'
import { authFetch, getToken } from '../../api/auth'
import { getCladdingMinStrip, getCncCutTool, getCncTrimAllowance, getDxfOutlineMode, loadCompanyStandards } from '../../api/companySettings'
import { workOrderItems } from '../wardrobe/wardrobePieces'

const API = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'

const cncSettings = () => ({ trimAllowance: getCncTrimAllowance(), dxfMode: getDxfOutlineMode(), cutTool: getCncCutTool(), minStrip: getCladdingMinStrip() })

export function useCncSettings() {
  const [value, setValue] = useState(cncSettings)
  useEffect(() => {
    if (!getToken()) return undefined
    let alive = true
    loadCompanyStandards().then(() => { if (alive) setValue(cncSettings()) })
    return () => { alive = false }
  }, [])
  return value
}

export function useFurnitureProduction({ roomId, room, t, flush }) {
  const [sending, setSending] = useState(false)
  const [sentMsg, setSentMsg] = useState('')

  const send = async (pieces) => {
    setSending(true)
    setSentMsg('')
    try {
      if (flush && !(await flush())) {
        setSentMsg(t('furnitureBuilder.saveFirst'))
        return
      }
      if (!pieces.length) {
        setSentMsg(t('furnitureBuilder.cutListEmpty'))
        return
      }
      const priorRes = await authFetch(API + `/api/manufacturing/work-orders/?room_id_ref=${roomId}`)
      const priorData = priorRes.ok ? await priorRes.json() : []
      const prior = (Array.isArray(priorData) ? priorData : (priorData.results || [])).filter((o) => o.status !== 'CANCELLED')
      if (prior.length) {
        setSentMsg(t('wardrobe.room.alreadySent', { orders: prior.map((o) => o.order_number).join(', ') }))
        return
      }
      let customerName = 'N/A'
      try {
        const pRes = await authFetch(API + `/api/crm/projects/${room.project}/`)
        if (pRes.ok) customerName = (await pRes.json()).client_name || 'N/A'
      } catch {
        customerName = 'N/A'
      }
      const res = await authFetch(API + '/api/manufacturing/work-orders/', {
        method: 'POST',
        body: JSON.stringify({
          product_name: `${room?.name || t('furnitureBuilder.title')} (${t('wardrobe.room.pieceCount', { count: pieces.length })})`,
          customer_name: customerName,
          quantity: 1,
          status: 'NEW',
          room_id_ref: roomId,
          is_back_order: false,
          sent_cabinet_ids: [],
        }),
      })
      if (!res.ok) {
        setSentMsg(t('kitchenPlannerModule.sendFailed', { status: res.status }))
        return
      }
      const wo = await res.json()
      await authFetch(API + `/api/manufacturing/work-orders/${wo.id}/items/`, { method: 'POST', body: JSON.stringify({ items: workOrderItems(pieces) }) })
      setSentMsg(t('wardrobe.room.workOrderSent', { orderNumber: wo.order_number, count: pieces.length }))
    } catch {
      setSentMsg(t('kitchenPlannerModule.sendCannotConnect'))
    } finally {
      setSending(false)
    }
  }

  return { send, sending, sentMsg }
}
