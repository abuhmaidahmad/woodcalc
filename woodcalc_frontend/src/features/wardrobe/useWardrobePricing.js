import { useMemo } from 'react'
import { priceWardrobe, pickMaterials } from './wardrobePricing'
import { pricingPicks } from './wardrobeMaterials'
import { useProductionPricing } from '../../api/companySettings'
import { normalizeProductionPricing } from '../kitchen_planner/productionPricing'
import { wardrobeMachining } from '../unitPanels/pricing'

export function usePricing(design, std, materials, result) {
  const settings = design.pricing || {}
  const picksKey = JSON.stringify(pricingPicks(design))
  const picked = useMemo(() => pickMaterials(JSON.parse(picksKey), materials, std), [picksKey, materials, std])
  const labourPct = settings.labourPct ?? std.labourPct
  const marginPct = settings.marginPct ?? std.marginPct
  const { pricing: productionRaw } = useProductionPricing()
  const production = useMemo(() => normalizeProductionPricing(productionRaw), [productionRaw])
  const machining = useMemo(() => wardrobeMachining(design, std, production), [design, std, production])
  const opts = useMemo(() => ({ picked, labourPct, marginPct, machining }), [picked, labourPct, marginPct, machining])
  const price = useMemo(() => priceWardrobe(result, std, opts), [result, std, opts])
  return { price, picked, opts }
}
