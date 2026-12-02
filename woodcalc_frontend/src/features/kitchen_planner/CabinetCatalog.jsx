import React, { useState, useEffect } from 'react'
import MaterialLibrary from './MaterialLibrary'
import { planProjectDefaultsApply } from './projectDefaultsApply'
import { useHeightStandards } from '../../api/companySettings'
import { setupHeightOptions, projectHeightFields, wallTopFor, standardForBaseHeight, wallElevationFor, roomHeightStandard } from './heights'
import { authFetch, withCompanyParam } from '../../api/auth'
import { COUNTERTOP_MATERIALS, COUNTERTOP_CATEGORIES, COUNTERTOP_BRANDS, MATERIAL_DB, lamToCt } from './materialData'
import { useTranslation } from '../../i18n/LanguageContext'
export { COUNTERTOP_MATERIALS }

const API_URL = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'

function forceHttps(url) {
  if (!url) return url
  return url.replace(/^http:\/\//i, 'https://')
}

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'

export const LAMINATE_MATERIALS = [
  { id: 'gloss_white',      label: 'Gloss White',      color: '#FFFFFF', finish: 'gloss' },
  { id: 'gloss_cream',      label: 'Gloss Cream',      color: '#F5F0E8', finish: 'gloss' },
  { id: 'gloss_light_grey', label: 'Gloss Light Grey', color: '#D0D0D0', finish: 'gloss' },
  { id: 'gloss_anthracite', label: 'Gloss Anthracite', color: '#3A3A3A', finish: 'gloss' },
  { id: 'gloss_black',      label: 'Gloss Black',      color: '#1A1A1A', finish: 'gloss' },
  { id: 'gloss_navy',       label: 'Gloss Navy',       color: '#1B3A5C', finish: 'gloss' },
  { id: 'gloss_sage',       label: 'Gloss Sage',       color: '#7A9E7E', finish: 'gloss' },
  { id: 'matt_white',       label: 'Matt White',       color: '#F8F8F6', finish: 'matt' },
  { id: 'matt_cream',       label: 'Matt Cream',       color: '#EDE8DF', finish: 'matt' },
  { id: 'matt_light_grey',  label: 'Matt Light Grey',  color: '#C8C8C8', finish: 'matt' },
  { id: 'matt_anthracite',  label: 'Matt Anthracite',  color: '#404040', finish: 'matt' },
  { id: 'matt_black',       label: 'Matt Black',       color: '#1A1A1A', finish: 'matt' },
  { id: 'matt_navy',        label: 'Matt Navy',        color: '#1B3A5C', finish: 'matt' },
  { id: 'matt_sage',        label: 'Matt Sage',        color: '#7A9E7E', finish: 'matt' },
  { id: 'matt_terracotta',  label: 'Matt Terracotta',  color: '#C4703A', finish: 'matt' },
  { id: 'wood_light_oak',   label: 'Light Oak',        color: '#D4A96A', finish: 'wood' },
  { id: 'wood_natural_oak', label: 'Natural Oak',      color: '#C8902A', finish: 'wood' },
  { id: 'wood_dark_oak',    label: 'Dark Oak',         color: '#8B6330', finish: 'wood' },
  { id: 'wood_walnut',      label: 'Walnut',           color: '#7B5B3A', finish: 'wood' },
  { id: 'wood_wenge',       label: 'Wenge',            color: '#3D2B1A', finish: 'wood' },
  { id: 'wood_pine',        label: 'Pine',             color: '#E0C080', finish: 'wood' },
]


const Icons = {
  base_standard: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="8" width="40" height="30" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="4" y="34" width="40" height="4" rx="1" fill="#e0d5c5" stroke="#2c3e50" strokeWidth="1.5"/><line x1="24" y1="8" x2="24" y2="34" stroke="#2c3e50" strokeWidth="1"/><circle cx="21" cy="21" r="1.5" fill="#2c3e50"/><circle cx="27" cy="21" r="1.5" fill="#2c3e50"/><rect x="6" y="38" width="4" height="4" rx="1" fill="#888"/><rect x="38" y="38" width="4" height="4" rx="1" fill="#888"/></svg>),
  base_sink: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="8" width="40" height="30" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="4" y="34" width="40" height="4" rx="1" fill="#e0d5c5" stroke="#2c3e50" strokeWidth="1.5"/><rect x="12" y="13" width="24" height="16" rx="2" stroke="#4FC3F7" strokeWidth="1.5" fill="#e8f4fd"/><circle cx="24" cy="21" r="2" fill="#4FC3F7"/><rect x="6" y="38" width="4" height="4" rx="1" fill="#888"/><rect x="38" y="38" width="4" height="4" rx="1" fill="#888"/></svg>),
  base_drawers: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="8" width="40" height="30" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="4" y="34" width="40" height="4" rx="1" fill="#e0d5c5" stroke="#2c3e50" strokeWidth="1.5"/><line x1="4" y1="18" x2="44" y2="18" stroke="#2c3e50" strokeWidth="1"/><line x1="4" y1="26" x2="44" y2="26" stroke="#2c3e50" strokeWidth="1"/><rect x="18" y="12" width="12" height="4" rx="1" fill="#C8902A" opacity="0.4"/><rect x="18" y="20" width="12" height="4" rx="1" fill="#C8902A" opacity="0.4"/><rect x="18" y="28" width="12" height="4" rx="1" fill="#C8902A" opacity="0.4"/><rect x="6" y="38" width="4" height="4" rx="1" fill="#888"/><rect x="38" y="38" width="4" height="4" rx="1" fill="#888"/></svg>),
  base_drawer_door: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="8" width="40" height="30" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="4" y="34" width="40" height="4" rx="1" fill="#e0d5c5" stroke="#2c3e50" strokeWidth="1.5"/><line x1="4" y1="18" x2="44" y2="18" stroke="#2c3e50" strokeWidth="1"/><line x1="4" y1="24" x2="44" y2="24" stroke="#2c3e50" strokeWidth="1"/><rect x="6" y="10" width="36" height="6" rx="1" fill="#C8902A" opacity="0.3"/><rect x="6" y="16" width="36" height="6" rx="1" fill="#C8902A" opacity="0.3"/><line x1="24" y1="24" x2="24" y2="34" stroke="#2c3e50" strokeWidth="1"/><circle cx="21" cy="29" r="1.5" fill="#2c3e50"/><circle cx="27" cy="29" r="1.5" fill="#2c3e50"/><rect x="6" y="38" width="4" height="4" rx="1" fill="#888"/><rect x="38" y="38" width="4" height="4" rx="1" fill="#888"/></svg>),
  base_island: (<svg viewBox="0 0 48 48" fill="none"><rect x="2" y="10" width="44" height="28" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="2" y="34" width="44" height="4" rx="1" fill="#e0d5c5" stroke="#2c3e50" strokeWidth="1.5"/><line x1="24" y1="10" x2="24" y2="34" stroke="#2c3e50" strokeWidth="1"/><circle cx="21" cy="22" r="1.5" fill="#2c3e50"/><circle cx="27" cy="22" r="1.5" fill="#2c3e50"/><rect x="4" y="38" width="4" height="4" rx="1" fill="#888"/><rect x="20" y="38" width="4" height="4" rx="1" fill="#888"/><rect x="40" y="38" width="4" height="4" rx="1" fill="#888"/></svg>),
  wall_standard: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="6" width="40" height="32" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><line x1="24" y1="6" x2="24" y2="38" stroke="#2c3e50" strokeWidth="1"/><circle cx="21" cy="22" r="1.5" fill="#2c3e50"/><circle cx="27" cy="22" r="1.5" fill="#2c3e50"/></svg>),
  wall_open: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="6" width="40" height="32" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><line x1="4" y1="22" x2="44" y2="22" stroke="#2c3e50" strokeWidth="1"/></svg>),
  wall_hood: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="6" width="40" height="32" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><line x1="24" y1="6" x2="24" y2="30" stroke="#2c3e50" strokeWidth="1"/><circle cx="21" cy="26" r="1.5" fill="#2c3e50"/><circle cx="27" cy="26" r="1.5" fill="#2c3e50"/><rect x="4" y="30" width="40" height="8" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#c9cccf"/><circle cx="38" cy="34" r="1" fill="#2c3e50"/><circle cx="34" cy="34" r="1" fill="#2c3e50"/></svg>),
  wall_glass: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="6" width="40" height="32" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#e8f4fd"/><line x1="24" y1="6" x2="24" y2="38" stroke="#2c3e50" strokeWidth="1"/><rect x="6" y="8" width="16" height="28" rx="1" fill="#87CEEB" opacity="0.3" stroke="#87CEEB" strokeWidth="1"/><rect x="26" y="8" width="16" height="28" rx="1" fill="#87CEEB" opacity="0.3" stroke="#87CEEB" strokeWidth="1"/></svg>),
  wall_appliance: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="6" width="40" height="32" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="8" y="10" width="32" height="24" rx="1" fill="#333" opacity="0.15" stroke="#555" strokeWidth="1"/><circle cx="38" cy="12" r="2" fill="#C8902A"/><line x1="24" y1="14" x2="24" y2="30" stroke="#888" strokeWidth="0.5" strokeDasharray="2,2"/></svg>),
  tall_pantry: (<svg viewBox="0 0 48 48" fill="none"><rect x="10" y="2" width="28" height="44" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><line x1="24" y1="2" x2="24" y2="46" stroke="#2c3e50" strokeWidth="1"/><circle cx="21" cy="16" r="1.5" fill="#2c3e50"/><circle cx="27" cy="16" r="1.5" fill="#2c3e50"/><circle cx="21" cy="30" r="1.5" fill="#2c3e50"/><circle cx="27" cy="30" r="1.5" fill="#2c3e50"/><line x1="10" y1="24" x2="38" y2="24" stroke="#2c3e50" strokeWidth="0.75"/></svg>),
  tall_oven: (<svg viewBox="0 0 48 48" fill="none"><rect x="10" y="2" width="28" height="44" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="13" y="18" width="22" height="18" rx="1" stroke="#888" strokeWidth="1" fill="#e0e0e0"/><rect x="15" y="20" width="18" height="14" rx="1" fill="#555" opacity="0.3"/><line x1="10" y1="16" x2="38" y2="16" stroke="#2c3e50" strokeWidth="1"/><line x1="10" y1="38" x2="38" y2="38" stroke="#2c3e50" strokeWidth="1"/></svg>),
  base_hob_oven: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="14" width="40" height="28" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="4" y="4" width="40" height="10" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#2b2b2b"/><circle cx="12" cy="9" r="2.4" fill="#c0392b"/><circle cx="21" cy="9" r="2.4" fill="#555"/><circle cx="30" cy="9" r="2.4" fill="#555"/><circle cx="39" cy="9" r="2.4" fill="#555"/><rect x="10" y="20" width="28" height="18" rx="1" stroke="#888" strokeWidth="1" fill="#e0e0e0"/><rect x="12" y="22" width="24" height="14" rx="1" fill="#555" opacity="0.3"/><rect x="18" y="38" width="12" height="2" rx="1" fill="#888"/></svg>),
  base_hob_drawers: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="14" width="40" height="28" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="4" y="4" width="40" height="10" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#2b2b2b"/><circle cx="12" cy="9" r="2.4" fill="#c0392b"/><circle cx="21" cy="9" r="2.4" fill="#555"/><circle cx="30" cy="9" r="2.4" fill="#555"/><circle cx="39" cy="9" r="2.4" fill="#555"/><line x1="4" y1="23" x2="44" y2="23" stroke="#2c3e50" strokeWidth="1"/><line x1="4" y1="32" x2="44" y2="32" stroke="#2c3e50" strokeWidth="1"/><rect x="18" y="17" width="12" height="3" rx="1" fill="#C8902A" opacity="0.4"/><rect x="18" y="26" width="12" height="3" rx="1" fill="#C8902A" opacity="0.4"/><rect x="18" y="35" width="12" height="3" rx="1" fill="#C8902A" opacity="0.4"/></svg>),
  base_hob_doors: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="14" width="40" height="28" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="4" y="4" width="40" height="10" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#2b2b2b"/><circle cx="12" cy="9" r="2.4" fill="#c0392b"/><circle cx="21" cy="9" r="2.4" fill="#555"/><circle cx="30" cy="9" r="2.4" fill="#555"/><circle cx="39" cy="9" r="2.4" fill="#555"/><line x1="24" y1="14" x2="24" y2="42" stroke="#2c3e50" strokeWidth="1"/><circle cx="21" cy="28" r="1.5" fill="#2c3e50"/><circle cx="27" cy="28" r="1.5" fill="#2c3e50"/></svg>),
  tall_fridge: (<svg viewBox="0 0 48 48" fill="none"><rect x="10" y="2" width="28" height="44" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#e8f0f8"/><line x1="10" y1="20" x2="38" y2="20" stroke="#2c3e50" strokeWidth="1.5"/><circle cx="34" cy="11" r="1.5" fill="#2c3e50"/><circle cx="34" cy="30" r="1.5" fill="#2c3e50"/></svg>),
  tall_broom: (<svg viewBox="0 0 48 48" fill="none"><rect x="10" y="2" width="28" height="44" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><circle cx="24" cy="24" r="2" fill="#2c3e50"/><line x1="24" y1="6" x2="24" y2="42" stroke="#2c3e50" strokeWidth="0.75" strokeDasharray="3,3"/></svg>),
  tall_niche: (<svg viewBox="0 0 48 48" fill="none"><rect x="10" y="2" width="28" height="44" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="12" y="17" width="24" height="12" fill="#cfc8bd"/><line x1="10" y1="17" x2="38" y2="17" stroke="#2c3e50" strokeWidth="1"/><line x1="10" y1="29" x2="38" y2="29" stroke="#2c3e50" strokeWidth="1"/><rect x="19" y="19" width="10" height="10" rx="1" fill="#7fb3d5"/></svg>),
  tall_oven_micro: (<svg viewBox="0 0 48 48" fill="none"><rect x="10" y="2" width="28" height="44" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><line x1="24" y1="2" x2="24" y2="15" stroke="#2c3e50" strokeWidth="1"/><line x1="10" y1="15" x2="38" y2="15" stroke="#2c3e50" strokeWidth="1"/><rect x="14" y="16" width="20" height="8" rx="1" fill="#555" opacity="0.6"/><line x1="14" y1="16" x2="14" y2="24" stroke="#2c3e50" strokeWidth="1"/><line x1="34" y1="16" x2="34" y2="24" stroke="#2c3e50" strokeWidth="1"/><rect x="12" y="25" width="24" height="12" rx="1" stroke="#888" strokeWidth="1" fill="#e0e0e0"/><rect x="14" y="27" width="20" height="8" rx="1" fill="#555" opacity="0.3"/><rect x="12" y="38" width="24" height="2" fill="#555"/><line x1="10" y1="41" x2="38" y2="41" stroke="#2c3e50" strokeWidth="1"/><rect x="20" y="42.5" width="8" height="1.2" rx="0.6" fill="#888"/></svg>),
  tall_double_oven: (<svg viewBox="0 0 48 48" fill="none"><rect x="10" y="2" width="28" height="44" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="13" y="6" width="22" height="14" rx="1" stroke="#888" strokeWidth="1" fill="#e0e0e0"/><rect x="15" y="8" width="18" height="10" rx="1" fill="#555" opacity="0.3"/><rect x="13" y="24" width="22" height="14" rx="1" stroke="#888" strokeWidth="1" fill="#e0e0e0"/><rect x="15" y="26" width="18" height="10" rx="1" fill="#555" opacity="0.3"/></svg>),
  vanity_sink: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="10" width="40" height="26" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="4" y="32" width="40" height="4" rx="1" fill="#e0d5c5" stroke="#2c3e50" strokeWidth="1.5"/><ellipse cx="24" cy="21" rx="10" ry="7" stroke="#4FC3F7" strokeWidth="1.5" fill="#e8f4fd"/><circle cx="24" cy="21" r="2" fill="#4FC3F7"/><rect x="6" y="36" width="4" height="6" rx="1" fill="#888"/><rect x="38" y="36" width="4" height="6" rx="1" fill="#888"/></svg>),
  vanity_drawers: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="10" width="40" height="26" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="4" y="32" width="40" height="4" rx="1" fill="#e0d5c5" stroke="#2c3e50" strokeWidth="1.5"/><line x1="4" y1="22" x2="44" y2="22" stroke="#2c3e50" strokeWidth="1"/><rect x="16" y="14" width="16" height="6" rx="1" fill="#C8902A" opacity="0.4"/><rect x="16" y="24" width="16" height="6" rx="1" fill="#C8902A" opacity="0.4"/><rect x="6" y="36" width="4" height="6" rx="1" fill="#888"/><rect x="38" y="36" width="4" height="6" rx="1" fill="#888"/></svg>),
  corner_blind: (<svg viewBox="0 0 48 48" fill="none"><path d="M4 8 L44 8 L44 38 L24 38 L24 44 L4 44 Z" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><line x1="24" y1="8" x2="24" y2="38" stroke="#2c3e50" strokeWidth="1"/><circle cx="33" cy="23" r="1.5" fill="#2c3e50"/><circle cx="14" cy="36" r="1.5" fill="#2c3e50"/></svg>),
  corner_l: (<svg viewBox="0 0 48 48" fill="none"><path d="M4 4 L44 4 L44 24 L24 24 L24 44 L4 44 Z" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><line x1="4" y1="24" x2="24" y2="24" stroke="#2c3e50" strokeWidth="1"/><line x1="24" y1="4" x2="24" y2="24" stroke="#2c3e50" strokeWidth="1"/></svg>),
  corner_diagonal: (<svg viewBox="0 0 48 48" fill="none"><path d="M14 4 L44 4 L44 34 Z" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><line x1="14" y1="4" x2="44" y2="34" stroke="#2c3e50" strokeWidth="1"/></svg>),
  specialty_tv: (<svg viewBox="0 0 48 48" fill="none"><rect x="2" y="8" width="44" height="26" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="2" y="30" width="44" height="8" rx="1" fill="#e0d5c5" stroke="#2c3e50" strokeWidth="1.5"/><rect x="6" y="11" width="36" height="16" rx="1" fill="#333" opacity="0.15"/><line x1="16" y1="30" x2="16" y2="38" stroke="#2c3e50" strokeWidth="1"/><line x1="32" y1="30" x2="32" y2="38" stroke="#2c3e50" strokeWidth="1"/></svg>),
  specialty_custom: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="8" width="40" height="32" rx="1" stroke="#C8902A" strokeWidth="1.5" fill="#C8902A" fillOpacity="0.08" strokeDasharray="4,3"/><text x="24" y="28" textAnchor="middle" fontSize="18" fill="#C8902A" fontFamily="Inter,sans-serif">?</text></svg>),
  accessory_filler: (<svg viewBox="0 0 48 48" fill="none"><rect x="18" y="4" width="12" height="40" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#e8e4df" strokeDasharray="3,2"/><line x1="18" y1="12" x2="30" y2="12" stroke="#888" strokeWidth="0.75"/><line x1="18" y1="20" x2="30" y2="20" stroke="#888" strokeWidth="0.75"/><line x1="18" y1="28" x2="30" y2="28" stroke="#888" strokeWidth="0.75"/><line x1="18" y1="36" x2="30" y2="36" stroke="#888" strokeWidth="0.75"/></svg>),
  accessory_shelf: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="20" width="40" height="6" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#f5f0e8"/><rect x="8" y="26" width="3" height="14" rx="1" fill="#888"/><rect x="37" y="26" width="3" height="14" rx="1" fill="#888"/></svg>),
  accessory_gap_oven: (<svg viewBox="0 0 48 48" fill="none"><rect x="6" y="18" width="36" height="24" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#2b2b2b" fillOpacity="0.85"/><rect x="10" y="24" width="28" height="14" rx="1" fill="#111"/><rect x="6" y="10" width="36" height="8" rx="1" fill="#ddd" stroke="#2c3e50" strokeWidth="1"/><circle cx="14" cy="14" r="2" fill="#333"/><circle cx="24" cy="14" r="2" fill="#333"/><circle cx="34" cy="14" r="2" fill="#333"/></svg>),
  accessory_gap_fridge: (<svg viewBox="0 0 48 48" fill="none"><rect x="10" y="2" width="28" height="44" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#e8f0f8"/><line x1="10" y1="26" x2="38" y2="26" stroke="#2c3e50" strokeWidth="1.5"/><circle cx="34" cy="14" r="1.5" fill="#2c3e50"/><circle cx="34" cy="34" r="1.5" fill="#2c3e50"/></svg>),
  accessory_gap_dish: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="8" width="40" height="32" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#eef0f1"/><rect x="8" y="12" width="32" height="6" rx="1" fill="#3d3d3d"/><circle cx="14" cy="15" r="1" fill="#111"/><circle cx="20" cy="15" r="1" fill="#111"/></svg>),
  accessory_gap_hood: (<svg viewBox="0 0 48 48" fill="none"><rect x="4" y="4" width="40" height="10" rx="1" stroke="#2c3e50" strokeWidth="1.5" fill="#c9cccf"/><path d="M12 14 L36 14 L26 26 L22 26 Z" stroke="#2c3e50" strokeWidth="1.5" fill="#c9cccf"/><line x1="20" y1="26" x2="20" y2="34" stroke="#888" strokeWidth="1.5"/><line x1="28" y1="26" x2="28" y2="34" stroke="#888" strokeWidth="1.5"/></svg>),
}

// Cabinet catalog labels/subtypes generated below (e.g. "Base 200", "Standard") stay in
// English — they're stored on cabinet objects saved into room designs and read by exact
// string match across RoomCanvas, ProposalTab, ContractTab and the cut-list/proposal
// generators. Translating them would split saved designs by language, same reasoning as
// materialData.js. Only the surrounding UI chrome (category tabs, filters, buttons) is
// translated here.
//
// buildLibrary(standard) takes the room's height standard (heights.js): base
// items at its base height, tall items at its tall height, one set of wall
// items per wall height, each hung per its wall_mount rule (tops on one line,
// or all from the same bottom). A plain base height (rooms set up before
// height standards) means the matching built-in H720/H800 preset.
export function buildLibrary(standardOrBaseHeight) {
  const std = standardOrBaseHeight && typeof standardOrBaseHeight === 'object'
    ? standardOrBaseHeight
    : standardForBaseHeight(standardOrBaseHeight)
  const baseHeight = std.base_height_mm
  const tallHeight = std.tall_height_mm
  const wallHeights = std.wall_heights_mm
  const defaultWallHeight = std.default_wall_height_mm
  const hang = h => wallElevationFor(std, h)
  // Where wall units start: the one fixed bottom, or the default wall height's
  // bottom on a top line.
  const wallElevation = hang(defaultWallHeight)
  const topLine = std.wall_mount === 'top_line'
  const baseWidths  = [200, 300, 400, 500, 600, 700, 800, 900, 1000, 1200]
  const wallWidths  = [200, 300, 400, 500, 600, 700, 800, 900]
  const tallWidths  = [300, 400, 500, 600, 700, 800, 900, 1000]
  const vanityWidths = [450, 600, 750, 900]
  const islandWidths = [600, 700, 800, 900, 1000, 1200]

  const base = [
    ...baseWidths.map(w => ({ id: `base_std_${w}`, label: `Base ${w}`, subtype: 'Standard', width: w, height: baseHeight, depth: 560, icon: 'base_standard', category: 'base' })),
    // Same "Glass Door" subtype as the wall glass cabinets below, just at base
    // depth/height -- the 3D renderer (KitchenPlanner3D's Cabinet/HollowGlassCarcass)
    // keys its legs/countertop/Gola-channel behavior off `category`/`doorStyle`,
    // not off the subtype, so a base-category glass cabinet automatically picks up
    // legs, the countertop above it, and (if the project's door style is Gola) the
    // same milled notch + channel a solid Gola base door would get.
    ...baseWidths.map(w => ({ id: `base_glass_${w}`, label: `Glass ${w}`, subtype: 'Glass Door', width: w, height: baseHeight, depth: 560, icon: 'wall_glass', category: 'base' })),
    // "Open box" base cabinet — same hollow, doorless 'Open Shelf' subtype as the
    // wall version below, at base depth/height. It still gets the countertop
    // running across its top like any other base unit (see the Open-Shelf
    // special case added next to the Filler one in KitchenPlanner3D's Cabinet).
    ...baseWidths.map(w => ({ id: `base_open_${w}`, label: `Open ${w}`, subtype: 'Open Shelf', width: w, height: baseHeight, depth: 560, icon: 'wall_open', category: 'base' })),
    ...baseWidths.filter(w => w >= 400).map(w => ({ id: `base_sink_${w}`, label: `Sink ${w}`, subtype: 'Sink', width: w, height: baseHeight, depth: 560, icon: 'base_sink', category: 'base' })),
    { id: 'base_hob_oven_900', label: 'Hob + Oven 900', subtype: 'Hob + Oven', filterGroup: 'Hob', width: 900, height: baseHeight, depth: 560, icon: 'base_hob_oven', category: 'base' },
    ...[600, 800, 900].map(w => ({ id: `base_hob_drw_${w}`, label: `Hob Drawers ${w}`, subtype: 'Drawers', hob: true, filterGroup: 'Hob', width: w, height: baseHeight, depth: 560, icon: 'base_hob_drawers', category: 'base' })),
    ...[600, 800, 900].map(w => ({ id: `base_hob_door_${w}`, label: `Hob Doors ${w}`, subtype: 'Standard', hob: true, filterGroup: 'Hob', width: w, height: baseHeight, depth: 560, icon: 'base_hob_doors', category: 'base' })),
    ...[300, 400, 450, 500, 600].map(w => ({ id: `base_drw_${w}`, label: `Drawers ${w}`, subtype: 'Drawers', width: w, height: baseHeight, depth: 560, icon: 'base_drawers', category: 'base' })),
    ...[400, 500, 600, 700, 800].map(w => ({ id: `base_dd_${w}`, label: `2Drw+Door ${w}`, subtype: '2Drw+Door', width: w, height: baseHeight, depth: 560, icon: 'base_drawer_door', category: 'base' })),
    ...islandWidths.map(w => ({ id: `base_isl_${w}`, label: `Island ${w}`, subtype: 'Island', width: w, height: baseHeight, depth: 600, icon: 'base_island', category: 'base' })),
    // Blind corner cabinets are floor-standing (base-height) units, so they're also listed
    // here for discoverability under the Base tab. These duplicate the entries in `corner`
    // below (same label/subtype/dimensions/icon) — only the `id` differs, to keep React keys
    // unique across the catalog. `category` stays 'corner' intentionally: it's read elsewhere
    // (formulaEngine.js, KitchenPlanner3D.jsx) to drive pricing/cut-list/3D behavior, and must
    // behave identically to picking the same cabinet from the Corner tab.
    { id: 'base_blind_1000', label: 'Blind 1000', subtype: 'Blind', width: 1000, height: baseHeight, depth: 560, icon: 'corner_blind', category: 'corner' },
    { id: 'base_blind_1100', label: 'Blind 1100', subtype: 'Blind', width: 1100, height: baseHeight, depth: 560, icon: 'corner_blind', category: 'corner' },
    { id: 'base_blind_1200', label: 'Blind 1200', subtype: 'Blind', width: 1200, height: baseHeight, depth: 560, icon: 'corner_blind', category: 'corner' },
  ]

  const wall = wallWidths.flatMap(w => wallHeights.flatMap(h => [
    { id: `wall_std_${w}_${h}`,  label: `Wall ${w}`,      subtype: 'Standard',   width: w, height: h, depth: 300, icon: 'wall_standard',  category: 'wall', wallHeight: h, elevation: hang(h), isDefaultHeight: h === defaultWallHeight },
    { id: `wall_open_${w}_${h}`, label: `Open ${w}`,      subtype: 'Open Shelf', width: w, height: h, depth: 300, icon: 'wall_open',       category: 'wall', wallHeight: h, elevation: hang(h), isDefaultHeight: h === defaultWallHeight },
    { id: `wall_glass_${w}_${h}`,label: `Glass ${w}`,     subtype: 'Glass Door', width: w, height: h, depth: 300, icon: 'wall_glass',      category: 'wall', wallHeight: h, elevation: hang(h), isDefaultHeight: h === defaultWallHeight },
    ...((w === 600 || w === 900) && h >= 500 ? [
      { id: `wall_hood_${w}_${h}`, label: `Hood Cabinet ${w}`, subtype: 'Hood Cabinet', width: w, height: h, depth: 300, icon: 'wall_hood', category: 'wall', wallHeight: h, elevation: hang(h), isDefaultHeight: h === defaultWallHeight },
    ] : []),
  ]))

  const tall = [
    ...tallWidths.map(w => ({ id: `tall_pantry_${w}`,      label: `Pantry ${w}`,       subtype: 'Pantry',       width: w, height: tallHeight, depth: 560, icon: 'tall_pantry',      category: 'tall' })),
    // Same 'Glass Door'/'Open Shelf' subtypes as the wall and base entries above,
    // at tall depth/height. Legs (isTall) and the hollow glass-shelf carcass
    // already key off category, not subtype, so these just work; a tall Gola
    // glass door falls back to a plain glass panel with no top profile piece
    // (see the isTall guard added to GlassDoor), same gap plain tall Gola doors
    // already have outside the lower/upper split case.
    ...tallWidths.map(w => ({ id: `tall_glass_${w}`, label: `Glass ${w}`, subtype: 'Glass Door', width: w, height: tallHeight, depth: 560, icon: 'wall_glass', category: 'tall' })),
    ...tallWidths.map(w => ({ id: `tall_open_${w}`,  label: `Open ${w}`,  subtype: 'Open Shelf', width: w, height: tallHeight, depth: 560, icon: 'wall_open',  category: 'tall' })),
    ...tallWidths.filter(w => w >= 600).map(w => ({ id: `tall_oven_${w}`, label: `Oven Tower ${w}`, subtype: 'Oven Tower', width: w, height: tallHeight, depth: 560, icon: 'tall_oven', category: 'tall' })),
    ...tallWidths.filter(w => w >= 600).map(w => ({ id: `tall_doven_${w}`,label: `Dbl Oven ${w}`,   subtype: 'Double Oven',width: w, height: tallHeight, depth: 560, icon: 'tall_double_oven', category: 'tall' })),
    ...tallWidths.filter(w => w >= 600).map(w => ({ id: `tall_ovenmicro_${w}`, label: `Oven + Micro ${w}`, subtype: 'Oven + Microwave', width: w, height: tallHeight, depth: 560, icon: 'tall_oven_micro', category: 'tall' })),
    // Door below + door above an open niche for a free-standing appliance (water
    // dispenser etc.); both door heights are typed in the properties panel.
    ...tallWidths.map(w => ({ id: `tall_niche_${w}`, label: `Appliance Niche ${w}`, subtype: 'Appliance Niche', width: w, height: tallHeight, depth: 560, icon: 'tall_niche', category: 'tall' })),
    ...[600, 700, 800, 900].map(w => ({ id: `tall_fridge_${w}`, label: `Fridge ${w}`,  subtype: 'Fridge',       width: w, height: tallHeight, depth: 600, icon: 'tall_fridge',      category: 'tall' })),
    ...tallWidths.map(w => ({ id: `tall_broom_${w}`,        label: `Broom ${w}`,        subtype: 'Broom/Linen',  width: w, height: tallHeight, depth: 560, icon: 'tall_broom',       category: 'tall' })),
    ...[1100, 1200].map(w => ({ id: `tall_blind_${w}`,       label: `Blind Tall ${w}`,   subtype: 'Blind',        width: w, height: tallHeight, depth: 560, icon: 'corner_blind',     category: 'tall' })),
  ]

  const vanity = [
    ...vanityWidths.map(w => ({ id: `van_sink_${w}`,  label: `Vanity ${w}`,       subtype: 'Single Sink',  width: w, height: baseHeight, depth: 550, icon: 'vanity_sink',    category: 'vanity' })),
    ...[750, 900].map(w =>    ({ id: `van_dsink_${w}`, label: `Double Sink ${w}`,  subtype: 'Double Sink',  width: w, height: baseHeight, depth: 550, icon: 'vanity_sink',    category: 'vanity' })),
    ...vanityWidths.map(w => ({ id: `van_drw_${w}`,   label: `Vanity Drw ${w}`,   subtype: 'Drawers',      width: w, height: baseHeight, depth: 550, icon: 'vanity_drawers', category: 'vanity' })),
  ]

  const diagonalHeight = topLine ? defaultWallHeight : (wallHeights[1] ?? defaultWallHeight)
  const corner = [
    { id: 'corner_blind_1000', label: 'Blind 1000',    subtype: 'Blind',   width: 1000, height: baseHeight, depth: 560,  icon: 'corner_blind',    category: 'corner' },
    { id: 'corner_blind_1100', label: 'Blind 1100',    subtype: 'Blind',   width: 1100, height: baseHeight, depth: 560,  icon: 'corner_blind',    category: 'corner' },
    { id: 'corner_blind_1200', label: 'Blind 1200',    subtype: 'Blind',   width: 1200, height: baseHeight, depth: 560,  icon: 'corner_blind',    category: 'corner' },
    { id: 'corner_l_900',      label: 'L-Shape 900',   subtype: 'L-Shape', width: 900,  height: baseHeight, depth: 900,  icon: 'corner_l',        category: 'corner' },
    { id: 'corner_l_1000',     label: 'L-Shape 1000',  subtype: 'L-Shape', width: 1000, height: baseHeight, depth: 1000, icon: 'corner_l',        category: 'corner' },
    // Hung like the other wall units. Built-in presets keep their 2nd wall height
    // (360 / 400); top-line presets use the default so it lines up with them.
    { id: 'corner_diag',       label: 'Diagonal Wall', subtype: 'Diagonal',width: 900,  height: diagonalHeight, depth: 300, icon: 'corner_diagonal', category: 'corner', elevation: hang(diagonalHeight) },
  ]

  const specialty = [
    { id: 'spec_tv',      label: 'TV Unit',      subtype: 'Custom', width: 1800, height: 600,        depth: 400, icon: 'specialty_tv',     category: 'specialty', isCustom: true },
    { id: 'spec_laundry', label: 'Laundry',      subtype: 'Custom', width: 600,  height: baseHeight, depth: 560, icon: 'specialty_custom', category: 'specialty', isCustom: true },
    { id: 'spec_linen',   label: 'Linen Tower',  subtype: 'Custom', width: 450,  height: tallHeight,       depth: 400, icon: 'tall_pantry',      category: 'specialty', isCustom: true },
    { id: 'spec_bar',     label: 'Bar Unit',     subtype: 'Custom', width: 900,  height: baseHeight, depth: 560, icon: 'base_standard',    category: 'specialty', isCustom: true },
    { id: 'spec_coffee',  label: 'Coffee Station',subtype: 'Custom', width: 600,  height: tallHeight,       depth: 400, icon: 'tall_oven',        category: 'specialty', isCustom: true },
  ]

  const accessories = [
    { id: 'acc_sidepanel_base', label: 'Side Panel Base', subtype: 'Side Panel', width: 18, height: baseHeight, depth: 581, icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_sidepanel_wall', label: 'Side Panel Wall', subtype: 'Side Panel', width: 18, height: wallHeights[0], depth: 321, icon: 'accessory_filler', category: 'accessories', wallHeight: wallHeights[0], elevation: hang(wallHeights[0]) },
    { id: 'acc_sidepanel_tall', label: 'Side Panel Tall', subtype: 'Side Panel', width: 18, height: tallHeight, depth: 581, icon: 'accessory_filler', category: 'accessories' },
    // Top Panel is the Side Panel laid flat: an 18mm cover board capping a wall run,
    // a hood or a tall unit. Height is its thickness and Width its length; it's lifted
    // to the top of the run it covers (wall cabinets at the default wall height's top,
    // tall units at tall + skirting) and stays editable like any other elevation.
    { id: 'acc_toppanel_wall', label: 'Top Panel Wall', subtype: 'Top Panel', width: 600, height: 18, depth: 321, icon: 'accessory_shelf', category: 'accessories', elevation: hang(defaultWallHeight) + defaultWallHeight },
    { id: 'acc_toppanel_hood', label: 'Top Panel Hood', subtype: 'Top Panel', width: 900, height: 18, depth: 320, icon: 'accessory_shelf', category: 'accessories', elevation: hang(850) + 850 },
    { id: 'acc_toppanel_tall', label: 'Top Panel Tall', subtype: 'Top Panel', width: 600, height: 18, depth: 581, icon: 'accessory_shelf', category: 'accessories', elevation: tallHeight + std.skirting_height_mm },
    { id: 'acc_filler_50',   label: 'Filler 50mm',   subtype: 'Filler',    width: 50,   height: baseHeight, depth: 560, icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_filler_100',  label: 'Filler 100mm',  subtype: 'Filler',    width: 100,  height: baseHeight, depth: 560, icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_filler_150',  label: 'Filler 150mm',  subtype: 'Filler',    width: 150,  height: baseHeight, depth: 560, icon: 'accessory_filler', category: 'accessories' },
    // Wall/tall fillers follow Side Panel Wall/Tall's own pattern: wall height defaults
    // to the shortest wall-cabinet option (editable afterwards like any other height),
    // hung at the same elevation wall cabinets start; depth matches the host run's own
    // cabinet depth, same as the base filler matching the base cabinet's 560mm depth.
    { id: 'acc_filler_wall_50',  label: 'Filler Wall 50mm',  subtype: 'Filler', width: 50,  height: wallHeights[0], depth: 300, icon: 'accessory_filler', category: 'accessories', wallHeight: wallHeights[0], elevation: hang(wallHeights[0]) },
    { id: 'acc_filler_wall_100', label: 'Filler Wall 100mm', subtype: 'Filler', width: 100, height: wallHeights[0], depth: 300, icon: 'accessory_filler', category: 'accessories', wallHeight: wallHeights[0], elevation: hang(wallHeights[0]) },
    { id: 'acc_filler_wall_150', label: 'Filler Wall 150mm', subtype: 'Filler', width: 150, height: wallHeights[0], depth: 300, icon: 'accessory_filler', category: 'accessories', wallHeight: wallHeights[0], elevation: hang(wallHeights[0]) },
    { id: 'acc_filler_tall_50',  label: 'Filler Tall 50mm',  subtype: 'Filler', width: 50,  height: tallHeight, depth: 560, icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_filler_tall_100', label: 'Filler Tall 100mm', subtype: 'Filler', width: 100, height: tallHeight, depth: 560, icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_filler_tall_150', label: 'Filler Tall 150mm', subtype: 'Filler', width: 150, height: tallHeight, depth: 560, icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_sidepanel',   label: 'Side Panel',    subtype: 'Panel',     width: 18,   height: baseHeight, depth: 560, icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_shelf_400',   label: 'Shelf 400',     subtype: 'Shelf',     width: 400,  height: 30,         depth: 250, icon: 'accessory_shelf',  category: 'accessories' },
    { id: 'acc_shelf_600',   label: 'Shelf 600',     subtype: 'Shelf',     width: 600,  height: 30,         depth: 250, icon: 'accessory_shelf',  category: 'accessories' },
    { id: 'acc_shelf_900',   label: 'Shelf 900',     subtype: 'Shelf',     width: 900,  height: 30,         depth: 250, icon: 'accessory_shelf',  category: 'accessories' },
    { id: 'acc_shelf_1200',  label: 'Shelf 1200',    subtype: 'Shelf',     width: 1200, height: 30,         depth: 250, icon: 'accessory_shelf',  category: 'accessories' },
    { id: 'acc_toekick_600', label: 'Toe Kick 600',  subtype: 'Toe Kick',  width: 600,  height: 100,        depth: 60,  icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_toekick_900', label: 'Toe Kick 900',  subtype: 'Toe Kick',  width: 900,  height: 100,        depth: 60,  icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_toekick_1200',label: 'Toe Kick 1200', subtype: 'Toe Kick',  width: 1200, height: 100,        depth: 60,  icon: 'accessory_filler', category: 'accessories' },
    { id: 'acc_free_oven',       label: 'Freestanding Oven',       subtype: 'Freestanding Oven',       width: 600, height: 850,  depth: 600, icon: 'accessory_gap_oven',   category: 'accessories' },
    { id: 'acc_free_fridge_700', label: 'Freestanding Fridge 700', subtype: 'Freestanding Fridge',     width: 700, height: 1800, depth: 700, icon: 'accessory_gap_fridge', category: 'accessories' },
    { id: 'acc_free_fridge_900', label: 'Freestanding Fridge 900', subtype: 'Freestanding Fridge',     width: 900, height: 1800, depth: 750, icon: 'accessory_gap_fridge', category: 'accessories' },
    // Unlike the oven/fridge above, a freestanding dishwasher sits under the countertop
    // like a base cabinet, so its height tracks the project's baseHeight (matching the
    // base run's carcass height) rather than a fixed appliance height — see isBase in
    // KitchenPlanner3D, which now includes this subtype so it gets legs + a countertop.
    { id: 'acc_free_dish',       label: 'Freestanding Dishwasher', subtype: 'Freestanding Dishwasher', width: 600, height: baseHeight, depth: 560, icon: 'accessory_gap_dish',   category: 'accessories' },
    // A hood has no host wall cabinet underneath it (unlike other wall units), so it's a
    // standalone accessory even for the wall-mounted look -- `cab.hoodMount` ('wall' | 'island',
    // set in the properties panel) picks which 3D component renders it. Hung like an 850 wall
    // unit: from the wall units' bottom, or with its top on the top line.
    { id: 'acc_free_hood', label: 'Freestanding Hood', subtype: 'Freestanding Hood', width: 900, height: 850, depth: 450, icon: 'accessory_gap_hood', category: 'accessories', elevation: hang(850) },
  ]

  // heights is an object, not an array: callers walk the arrays above as cabinet lists.
  return { base, wall, tall, vanity, corner, specialty, accessories, wallElevation, heights: { wall: wallHeights, defaultWall: defaultWallHeight } }
}

export function CountertopPicker({ selected, onSelect, companySlug }) {
  const { t } = useTranslation()
  const [brand, setBrand] = useState('my_library')
  const [category, setCategory] = useState('all')
  const [search, setSearch] = useState('')
  const [catalogWorktops, setCatalogWorktops] = useState([])

  useEffect(() => {
    authFetch(withCompanyParam(API_URL + '/api/inventory/materials/?material_type=worktop', companySlug))
      .then(r => r.json())
      .then(data => {
        const list = Array.isArray(data) ? data : (data.results || [])
        setCatalogWorktops(list)
      })
      .catch(() => {})
  }, [companySlug])

  const myMaterials = catalogWorktops.map(t => ({
    id: `custom-${t.id}`,
    name: t.name,
    brand: t.supplier_name || 'My Library',
    code: t.sku || '',
    color: t.fallback_hex || '#C0C0C0',
    category: 'custom',
    textureUrl: forceHttps(t.texture_image),
    roughness: t.roughness ?? 0.3,
    metalness: t.metalness ?? 0.0,
    physical_width_mm:  t.texture_physical_width_mm  || 600,
    physical_height_mm: t.texture_physical_height_mm || 600,
  }))

  const isMyLibrary = brand === 'my_library'
  const isLaminateBrand = Object.keys(MATERIAL_DB).includes(brand)

  const activeMaterials = isMyLibrary
    ? myMaterials
    : isLaminateBrand
      ? MATERIAL_DB[brand].materials.map(m => lamToCt(m, MATERIAL_DB[brand].label))
      : COUNTERTOP_MATERIALS.filter(m => brand === 'All' || m.brand === brand)

  const filtered = activeMaterials.filter(m => {
    if (!isMyLibrary && category !== 'all' && m.category !== category) return false
    if (search) {
      const q = search.toLowerCase()
      return m.name.toLowerCase().includes(q) || (m.code || '').toLowerCase().includes(q) || (m.brand || '').toLowerCase().includes(q)
    }
    return true
  })

  const allLamMaterials = Object.entries(MATERIAL_DB).flatMap(([, b]) => b.materials.map(m => lamToCt(m, b.label)))
  const allMaterials = [...myMaterials, ...COUNTERTOP_MATERIALS, ...allLamMaterials]
  const selectedMat = allMaterials.find(m => m.id === selected)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {/* Brand tabs */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
        <button onClick={() => { setBrand('my_library'); setCategory('all') }}
          style={{ padding: '3px 7px', borderRadius: 5, border: '1.5px solid', fontSize: 10, fontWeight: 600, cursor: 'pointer',
            borderColor: brand === 'my_library' ? ACCENT : '#E0DAD4', background: brand === 'my_library' ? ACCENT+'18' : '#fff', color: brand === 'my_library' ? ACCENT : '#666' }}>
          {t('cabinetCatalog.myLibrary')} {catalogWorktops.length > 0 ? `(${catalogWorktops.length})` : ''}
        </button>
        {COUNTERTOP_BRANDS.map(b => (
          <button key={b} onClick={() => { setBrand(b); setCategory('all') }}
            style={{ padding: '3px 7px', borderRadius: 5, border: '1.5px solid', fontSize: 10, fontWeight: 600, cursor: 'pointer',
              borderColor: brand === b ? ACCENT : '#E0DAD4', background: brand === b ? ACCENT+'18' : '#fff', color: brand === b ? ACCENT : '#666' }}>
            {b}
          </button>
        ))}
        <span style={{ width: '100%', borderTop: '1px solid #E0DAD4', margin: '2px 0', fontSize: 9, color: '#bbb', letterSpacing: '0.06em', paddingTop: 3 }}>
          {t('cabinetCatalog.laminateBoards')}
        </span>
        {Object.entries(MATERIAL_DB).map(([key, b]) => (
          <button key={key} onClick={() => { setBrand(key); setCategory('all') }}
            style={{ padding: '3px 7px', borderRadius: 5, border: '1.5px solid', fontSize: 10, fontWeight: 600, cursor: 'pointer',
              borderColor: brand === key ? ACCENT : '#E0DAD4', background: brand === key ? ACCENT+'18' : '#fff', color: brand === key ? ACCENT : '#666' }}>
            {b.logo} {b.label}
          </button>
        ))}
      </div>

      {/* Search */}
      <input placeholder={t('cabinetCatalog.searchMaterial')} value={search} onChange={e => setSearch(e.target.value)}
        style={{ padding: '5px 8px', border: '1.5px solid #E0DAD4', borderRadius: 6, fontSize: 11, outline: 'none', width: '100%', boxSizing: 'border-box' }} />

      {/* Category filter */}
      {!isMyLibrary && (
        <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
          {(isLaminateBrand
            ? [['all', t('cabinetCatalog.filterAll')], ['solid', t('cabinetCatalog.filterSolid')], ['wood', t('cabinetCatalog.filterWood')]]
            : COUNTERTOP_CATEGORIES.map(c => [c, c])
          ).map(([c, label]) => (
            <button key={c} onClick={() => setCategory(c)}
              style={{ padding: '3px 6px', borderRadius: 5, border: '1.5px solid', fontSize: 9, fontWeight: 600, cursor: 'pointer', textTransform: 'capitalize',
                borderColor: category === c ? ACCENT : '#E0DAD4', background: category === c ? ACCENT+'18' : '#fff', color: category === c ? ACCENT : '#666' }}>
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Swatch grid */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5, maxHeight: 260, overflowY: 'auto' }}>
        {filtered.length === 0 && (
          <div style={{ gridColumn: '1/-1', fontSize: 11, color: '#bbb', padding: '12px 0', textAlign: 'center' }}>
            {isMyLibrary ? t('cabinetCatalog.emptyWorktopLibrary') : t('cabinetCatalog.noResults')}
          </div>
        )}
        {filtered.map(mat => {
          const isSel = selected === mat.id
          return (
            <div key={mat.id} onClick={() => onSelect(mat)}
              style={{ borderRadius: 7, border: `2px solid ${isSel ? ACCENT : '#E0DAD4'}`, background: isSel ? ACCENT+'08' : '#FAFAFA', cursor: 'pointer', overflow: 'hidden' }}
              onMouseEnter={e => { if (!isSel) e.currentTarget.style.borderColor = '#C8A06A' }}
              onMouseLeave={e => { if (!isSel) e.currentTarget.style.borderColor = '#E0DAD4' }}>
              {/* Swatch — photo if catalog, else color */}
              <div style={{ height: 40, background: mat.color, position: 'relative', overflow: 'hidden',
                backgroundImage: !mat.textureUrl ? (
                  mat.category === 'marble' ? `linear-gradient(125deg, rgba(255,255,255,0.15) 0%, transparent 40%, rgba(255,255,255,0.08) 60%, transparent 100%)` :
                  mat.category === 'wood'   ? `repeating-linear-gradient(90deg, transparent, transparent 4px, rgba(0,0,0,0.04) 4px, rgba(0,0,0,0.04) 5px)` :
                  mat.category === 'concrete' ? `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='4'%3E%3Ccircle cx='1' cy='1' r='0.5' fill='rgba(0,0,0,0.08)'/%3E%3C/svg%3E")` : 'none'
                ) : 'none' }}>
                {mat.textureUrl && (
                  <img src={mat.textureUrl} alt={mat.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    onError={e => { e.target.style.display = 'none' }} />
                )}
              </div>
              <div style={{ padding: '4px 6px' }}>
                <div style={{ fontSize: 9, fontWeight: 700, color: '#333', lineHeight: 1.2 }}>{mat.name}</div>
                <div style={{ fontSize: 8, color: '#888' }}>{mat.brand}{mat.code ? ` · ${mat.code}` : ''}</div>
              </div>
            </div>
          )
        })}
      </div>

      {/* Selected display */}
      {selectedMat && (
        <div style={{ padding: '6px 8px', background: '#F5F0E8', borderRadius: 7, border: `1.5px solid ${ACCENT}33`, display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 28, height: 28, borderRadius: 4, background: selectedMat.color, border: '1px solid #ddd', flexShrink: 0, overflow: 'hidden' }}>
            {selectedMat.textureUrl && (
              <img src={selectedMat.textureUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                onError={e => { e.target.style.display = 'none' }} />
            )}
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: DARK }}>{selectedMat.name}</div>
            <div style={{ fontSize: 9, color: '#888' }}>{selectedMat.brand}{selectedMat.code ? ` · ${selectedMat.code}` : ''}</div>
          </div>
        </div>
      )}
    </div>
  )
}

function ProjectSetup({ onConfirm, initial, companySlug, getCabinets }) {
  const { t } = useTranslation()
  // Height cards: the company's presets (Settings → Cabinet Heights), the
  // default preselected for a new room and the room's own preset on reopening.
  const { standards: companyHeights, defaultId: defaultHeightId } = useHeightStandards()
  const heightOptions = setupHeightOptions(companyHeights, defaultHeightId, initial)
  const [pickedHeightKey, setPickedHeightKey] = useState(null)
  const heightKey = heightOptions.options.some(o => o.key === pickedHeightKey) ? pickedHeightKey : heightOptions.selectedKey
  const heightStandard = heightOptions.options.find(o => o.key === heightKey).standard
  const baseHeight = heightStandard.base_height_mm
  const [doorStyle, setDoorStyle]       = useState(initial?.doorStyle || null)
  const [golaColor, setGolaColor]       = useState(initial?.golaColor || 'black')
  const [handlePos, setHandlePos]       = useState(initial?.handlePos || 'bottom')
  const [carcassColor, setCarcassColor] = useState(initial?.carcassColor || '#F5F0E8')
  const [carcassMaterial, setCarcassMaterial] = useState(initial?.carcassMaterial || 'matt')
  const [carcassMaterialCode, setCarcassMaterialCode] = useState(initial?.carcassMaterialCode || null)
  const [carcassMaterialName, setCarcassMaterialName] = useState(initial?.carcassMaterialName || null)
  const [carcassTextureUrl, setCarcassTextureUrl] = useState(initial?.carcassTextureUrl || null)
  const [frontColor, setFrontColor]     = useState(initial?.frontColor || '#FFFFFF')
  const [frontMaterialCode, setFrontMaterialCode] = useState(initial?.frontMaterialCode || null)
  const [frontMaterialName, setFrontMaterialName] = useState(initial?.frontMaterialName || null)
  const [frontTextureUrl, setFrontTextureUrl] = useState(initial?.frontTextureUrl || null)
  const [resetFronts, setResetFronts] = useState(false)
  const [drawerSystems, setDrawerSystems] = useState([])
  const [drawerSystem, setDrawerSystem] = useState(null)
  useEffect(() => {
    authFetch(withCompanyParam(API_URL + '/api/inventory/drawer-systems/', companySlug))
      .then(r => r.json())
      .then(data => {
        const list = Array.isArray(data) ? data : (data.results || [])
        setDrawerSystems(list)
        const saved = initial?.drawerSystem ? list.find(s => s.name === initial.drawerSystem) : null
        if (saved) setDrawerSystem(saved)
        else if (list.length && !drawerSystem) setDrawerSystem(list[0])
      })
      .catch(() => {})
  }, [companySlug])
  const [frontMaterialThickness, setFrontMaterialThickness] = useState(initial?.frontMaterialThickness || 18)
  const [frontFinish, setFrontFinish]   = useState(initial?.frontFinish || 'matt')
  const [skirtingMaterial, setSkirtingMaterial] = useState(initial?.skirtingMaterial || 'match_countertop')
  const ready = baseHeight && doorStyle
  const nextSetup = { ...projectHeightFields(heightStandard), baseHeight, doorStyle, golaColor, handlePos, carcassColor, carcassMaterial, carcassMaterialCode, carcassMaterialName, carcassTextureUrl, frontColor, frontFinish, frontMaterialCode, frontMaterialName, frontTextureUrl, frontMaterialThickness, skirtingMaterial, drawerSystem: drawerSystem?.name || 'Local Bearing', drawerBoxConstruction: drawerSystem?.box_construction || 'wood_box' }
  // Preview of what saving pushes onto the cabinets already in the room.
  const applyPlan = initial && getCabinets ? planProjectDefaultsApply(initial, nextSetup, getCabinets(), { resetFronts }) : null
  const otherChanges = applyPlan ? [
    (applyPlan.diff.baseHeight || applyPlan.diff.heights) && t('cabinetCatalog.baseCabinetHeight'),
    applyPlan.diff.doorStyle && t('cabinetCatalog.defaultDoorStyle'),
    applyPlan.diff.handlePos && t('cabinetCatalog.handlePosition'),
    applyPlan.diff.golaColor && t('cabinetCatalog.golaColor'),
    applyPlan.diff.drawer && t('cabinetCatalog.drawerSystem'),
    applyPlan.diff.skirtingMaterial && t('cabinetCatalog.skirtingBoardMaterial'),
  ].filter(Boolean) : []

  const SKIRTING_OPTIONS = [
    { id: 'match_countertop', label: t('cabinetCatalog.skirtingMatchCountertop'), swatch: null },
    { id: 'pvc_black', label: t('cabinetCatalog.skirtingPvcBlack'), swatch: '#1a1a1a' },
    { id: 'pvc_champagne', label: t('cabinetCatalog.skirtingPvcChampagne'), swatch: '#c8a96e' },
    { id: 'pvc_silver', label: t('cabinetCatalog.skirtingPvcSilver'), swatch: '#c0c0c0' },
  ]


  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: '#fff', borderRadius: 16, padding: 28, width: 440, maxWidth: 'calc(100vw - 32px)', boxShadow: '0 20px 60px rgba(0,0,0,0.25)', maxHeight: '92vh', overflowY: 'auto' }}>
        <div style={{ fontSize: 20, fontWeight: 800, color: DARK, marginBottom: 4 }}>{t('cabinetCatalog.projectSetupTitle')}</div>
        <div style={{ fontSize: 12, color: '#888', marginBottom: 20 }}>{t('cabinetCatalog.projectSetupDesc')}</div>

        <div style={{ fontSize: 11, fontWeight: 700, color: '#999', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>{t('cabinetCatalog.baseCabinetHeight')}</div>
        <div style={{ display: 'flex', gap: 10, marginBottom: 18, flexWrap: 'wrap' }}>
          {heightOptions.options.map(({ key, standard: s, roomOnly }) => {
            const on = key === heightKey
            return (
              <div key={key} role="button" tabIndex={0} onClick={() => setPickedHeightKey(key)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') setPickedHeightKey(key) }}
                style={{ flex: '1 1 120px', padding: '12px 10px', border: `2px solid ${on ? ACCENT : '#E0DAD4'}`, borderRadius: 10, cursor: 'pointer', background: on ? ACCENT+'10' : '#FAFAFA', textAlign: 'center' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: on ? ACCENT : '#666' }}>{s.name}{roomOnly ? ` · ${t('cabinetCatalog.heightThisRoom')}` : ''}</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: on ? ACCENT : DARK }}>{s.base_height_mm}mm</div>
                <div style={{ fontSize: 10, color: '#888', marginTop: 2 }}>{t('cabinetCatalog.heightCardDetail', { skirting: s.skirting_height_mm, tall: s.tall_height_mm })}</div>
                <div style={{ fontSize: 10, color: '#888' }}>{s.wall_mount === 'top_line'
                  ? t('cabinetCatalog.heightCardTopLine', { mm: wallTopFor(s) })
                  : t('cabinetCatalog.heightCardWalls', { walls: s.wall_heights_mm.join('/') })}</div>
              </div>
            )
          })}
        </div>

        <div style={{ fontSize: 11, fontWeight: 700, color: '#999', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>{t('cabinetCatalog.defaultDoorStyle')}</div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
          {[
            { id: 'Handle', icon: '🔲', labelKey: 'cabinetCatalog.doorStyleHandle', descKey: 'cabinetCatalog.doorStyleHandleDesc' },
            { id: 'Push', icon: '👆', labelKey: 'cabinetCatalog.doorStylePush', descKey: 'cabinetCatalog.doorStylePushDesc' },
            { id: 'Gola', icon: '▬', labelKey: 'cabinetCatalog.doorStyleGola', descKey: 'cabinetCatalog.doorStyleGolaDesc' },
          ].map(s => (
            <div key={s.id} onClick={() => setDoorStyle(s.id)} style={{ flex: 1, padding: '10px 6px', border: `2px solid ${doorStyle === s.id ? ACCENT : '#E0DAD4'}`, borderRadius: 8, cursor: 'pointer', background: doorStyle === s.id ? ACCENT+'10' : '#FAFAFA', textAlign: 'center' }}>
              <div style={{ fontSize: 18, marginBottom: 2 }}>{s.icon}</div>
              <div style={{ fontSize: 11, fontWeight: 700, color: doorStyle === s.id ? ACCENT : DARK }}>{t(s.labelKey)}</div>
              <div style={{ fontSize: 9, color: '#999' }}>{t(s.descKey)}</div>
            </div>
          ))}
        </div>

        {doorStyle === 'Handle' && (
          <>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#999', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>{t('cabinetCatalog.handlePosition')}</div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
              {[{ id: 'top', icon: '⬆', labelKey: 'cabinetCatalog.handlePosTop' }, { id: 'bottom', icon: '⬇', labelKey: 'cabinetCatalog.handlePosBottom' }].map(p => (
                <div key={p.id} onClick={() => setHandlePos(p.id)} style={{ flex: 1, padding: '10px', border: `2px solid ${handlePos === p.id ? ACCENT : '#E0DAD4'}`, borderRadius: 8, cursor: 'pointer', background: handlePos === p.id ? ACCENT+'10' : '#FAFAFA', textAlign: 'center' }}>
                  <div style={{ fontSize: 16 }}>{p.icon}</div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: handlePos === p.id ? ACCENT : DARK }}>{t(p.labelKey)}</div>
                </div>
              ))}
            </div>
          </>
        )}

        {doorStyle === 'Gola' && (
          <>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#999', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>{t('cabinetCatalog.golaColor')}</div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
              {[{ id: 'black', color: '#1a1a1a', labelKey: 'cabinetCatalog.golaColorBlack' }, { id: 'silver', color: '#c0c0c0', labelKey: 'cabinetCatalog.golaColorSilver' }, { id: 'champagne', color: '#c8a96e', labelKey: 'cabinetCatalog.golaColorChampagne' }].map(g => (
                <div key={g.id} onClick={() => setGolaColor(g.id)} style={{ flex: 1, padding: '10px 6px', border: `2px solid ${golaColor === g.id ? ACCENT : '#E0DAD4'}`, borderRadius: 8, cursor: 'pointer', background: golaColor === g.id ? ACCENT+'10' : '#FAFAFA', textAlign: 'center' }}>
                  <div style={{ width: 28, height: 8, borderRadius: 4, background: g.color, margin: '0 auto 5px' }} />
                  <div style={{ fontSize: 10, fontWeight: 700, color: golaColor === g.id ? ACCENT : DARK, textTransform: 'capitalize' }}>{t(g.labelKey)}</div>
                </div>
              ))}
            </div>
          </>
        )}

        <div style={{ fontSize: 11, fontWeight: 700, color: '#999', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>{t('cabinetCatalog.defaultCarcassColor')}</div>
        <MaterialLibrary
          target="carcass"
          companySlug={companySlug}
          selectedCode={carcassMaterialCode}
          onSelect={mat => {
            setCarcassColor(mat.hex)
            setCarcassMaterial(mat.finish)
            setCarcassMaterialCode(mat.code)
            setCarcassMaterialName(mat.name)
            setCarcassTextureUrl(mat.textureUrl || null)
          }}
        />
        {carcassMaterialCode && (
          <div style={{ fontSize: 11, color: '#888', marginBottom: 4 }}>
            {t('cabinetCatalog.selected')} <strong style={{ color: DARK }}>{carcassMaterialCode}</strong>
          </div>
        )}
        <div style={{ marginBottom: 16 }} />

        <div style={{ fontSize: 11, fontWeight: 700, color: '#999', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>{t('cabinetCatalog.defaultFrontMaterial')}</div>
        <MaterialLibrary
          target="front"
          companySlug={companySlug}
          selectedCode={frontMaterialCode}
          onSelect={mat => {
            setFrontColor(mat.hex)
            setFrontFinish(mat.finish)
            setFrontMaterialCode(mat.code)
            setFrontMaterialName(mat.name || null)
            setFrontTextureUrl(mat.textureUrl || null)
            setFrontMaterialThickness(mat.thickness || (mat.finish === 'wood' ? 22 : 18))
          }}
        />
        {frontMaterialCode && (
          <div style={{ fontSize: 11, color: '#888', marginBottom: 4 }}>
            {t('cabinetCatalog.selected')} <strong style={{ color: DARK }}>{frontMaterialCode}</strong>
          </div>
        )}
        <div style={{ marginBottom: 16 }} />

        <div style={{ fontSize: 11, fontWeight: 700, color: '#999', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>{t('cabinetCatalog.drawerSystem')}</div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 24, flexWrap: 'wrap' }}>
          {drawerSystems.map(sys => (
            <div key={sys.id} onClick={() => setDrawerSystem(sys)}
              style={{ flex: '1 1 30%', padding: '8px 6px', border: `2px solid ${drawerSystem?.id === sys.id ? ACCENT : '#E0DAD4'}`, borderRadius: 8, cursor: 'pointer',
                background: drawerSystem?.id === sys.id ? ACCENT + '10' : '#FAFAFA', textAlign: 'center' }}>
              <div style={{ fontSize: 10, fontWeight: 700, color: drawerSystem?.id === sys.id ? ACCENT : DARK }}>{sys.name}</div>
              <div style={{ fontSize: 8, color: '#999', marginTop: 2 }}>{sys.brand}{sys.box_construction === 'wood_box' ? t('cabinetCatalog.woodBox') : ''}</div>
            </div>
          ))}
        </div>

        <div style={{ fontSize: 11, fontWeight: 700, color: '#999', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>{t('cabinetCatalog.skirtingBoardMaterial')}</div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 24, flexWrap: 'wrap' }}>
          {SKIRTING_OPTIONS.map(opt => (
            <div key={opt.id} onClick={() => setSkirtingMaterial(opt.id)} style={{ flex: '1 1 45%', padding: '8px 6px', border: `2px solid ${skirtingMaterial === opt.id ? ACCENT : '#E0DAD4'}`, borderRadius: 8, cursor: 'pointer', background: skirtingMaterial === opt.id ? ACCENT+'10' : '#FAFAFA', textAlign: 'center', display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'center' }}>
              {opt.swatch ? (
                <div style={{ width: 16, height: 16, borderRadius: 3, background: opt.swatch, flexShrink: 0 }} />
              ) : (
                <span style={{ fontSize: 13 }}>🪨</span>
              )}
              <div style={{ fontSize: 10, fontWeight: 700, color: skirtingMaterial === opt.id ? ACCENT : DARK }}>{opt.label}</div>
            </div>
          ))}
        </div>

        {applyPlan && applyPlan.total > 0 && (
          <div style={{ marginBottom: 14, padding: '10px 12px', background: '#FAF7F2', border: '1px solid #E8E0D4', borderRadius: 8, fontSize: 11, color: '#555', lineHeight: 1.5 }}>
            {applyPlan.diff.carcass && (
              <div>
                {t('cabinetCatalog.applyCarcass', { name: carcassMaterialName || carcassMaterialCode || carcassColor, count: applyPlan.carcassCount })}
                {applyPlan.carcassKeptCount > 0 && ' ' + t('cabinetCatalog.applyKeptCustom', { count: applyPlan.carcassKeptCount })}
              </div>
            )}
            {applyPlan.frontCount > 0 ? (
              <div>
                {t('cabinetCatalog.applyFront', { name: frontMaterialName || frontMaterialCode || frontColor, count: applyPlan.frontCount })}
                {applyPlan.frontKeptCount > 0 && ' ' + t('cabinetCatalog.applyKeptCustom', { count: applyPlan.frontKeptCount })}
              </div>
            ) : (
              <div>{t('cabinetCatalog.applyFrontsUnchanged')}</div>
            )}
            {otherChanges.length > 0 && (
              <div>{t('cabinetCatalog.applyOther', { fields: otherChanges.join(', '), count: applyPlan.total })}</div>
            )}
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, cursor: 'pointer', color: DARK }}>
              <input type="checkbox" checked={resetFronts} onChange={e => setResetFronts(e.target.checked)} />
              {t('cabinetCatalog.alsoResetFronts')}
            </label>
          </div>
        )}

        <button onClick={() => ready && onConfirm({ ...nextSetup, resetFronts })}
          disabled={!ready}
          style={{ width: '100%', padding: '13px', background: ready ? ACCENT : '#E0DAD4', color: '#fff', border: 'none', borderRadius: 8, cursor: ready ? 'pointer' : 'not-allowed', fontSize: 14, fontWeight: 700 }}>
          {t('cabinetCatalog.startDesigning')}
        </button>
      </div>
    </div>
  )
}

function CabinetCard({ item, onAdd }) {
  const [hovered, setHovered] = useState(false)
  return (
    <div onClick={() => onAdd(item)} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      style={{ border: `1.5px solid ${hovered ? ACCENT : '#E8E4DF'}`, borderRadius: 10, padding: '10px 8px', cursor: 'pointer', background: hovered ? ACCENT+'08' : '#FAFAFA', transition: 'all 0.15s', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      <div style={{ width: 44, height: 44 }}>{Icons[item.icon] || Icons.specialty_custom}</div>
      <div style={{ fontSize: 10, fontWeight: 700, color: DARK, lineHeight: 1.2 }}>{item.label}</div>
      <div style={{ fontSize: 9, color: '#999', fontFamily: 'monospace' }}>{item.width}×{item.depth}mm</div>
      {item.category === 'wall' && item.wallHeight && (
        <div style={{ fontSize: 9, fontFamily: 'monospace', color: item.isDefaultHeight ? ACCENT : '#999', fontWeight: item.isDefaultHeight ? 700 : 400 }}>H{item.wallHeight}{item.isDefaultHeight ? ' ★' : ''}</div>
      )}
      {item.subtype && item.subtype !== 'Standard' && <div style={{ fontSize: 8, color: ACCENT, fontWeight: 600, background: ACCENT+'15', padding: '1px 5px', borderRadius: 4 }}>{item.subtype}</div>}
    </div>
  )
}

// The room's wall heights (its height standard's wall_heights_mm), default starred.
function WallHeightFilter({ heights, defaultHeight, selected, onChange }) {
  const { t } = useTranslation()
  return (
    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>
      <button onClick={() => onChange(null)} style={{ padding: '3px 7px', borderRadius: 10, border: `1px solid ${!selected ? ACCENT : '#E0DAD4'}`, background: !selected ? ACCENT : '#fff', color: !selected ? '#fff' : '#666', fontSize: 9, fontWeight: 600, cursor: 'pointer' }}>{t('cabinetCatalog.all')}</button>
      {heights.map(h => <button key={h} onClick={() => onChange(h)} style={{ padding: '3px 7px', borderRadius: 10, border: `1px solid ${selected === h ? ACCENT : h === defaultHeight ? ACCENT + '80' : '#E0DAD4'}`, background: selected === h ? ACCENT : '#fff', color: selected === h ? '#fff' : '#666', fontSize: 9, fontWeight: 600, cursor: 'pointer' }}>{h}{h === defaultHeight ? ' ★' : ''}</button>)}
    </div>
  )
}

function SubtypeFilter({ items, selected, onChange }) {
  const { t } = useTranslation()
  const subtypes = ['All', ...new Set(items.map(i => i.filterGroup || i.subtype).filter(Boolean))]
  return (
    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>
      {subtypes.map(s => <button key={s} onClick={() => onChange(s === 'All' ? null : s)} style={{ padding: '3px 7px', borderRadius: 10, border: `1px solid ${(selected === s || (!selected && s === 'All')) ? ACCENT : '#E0DAD4'}`, background: (selected === s || (!selected && s === 'All')) ? ACCENT : '#fff', color: (selected === s || (!selected && s === 'All')) ? '#fff' : '#666', fontSize: 9, fontWeight: 600, cursor: 'pointer' }}>{s === 'All' ? t('cabinetCatalog.all') : s}</button>)}
    </div>
  )
}

const CATEGORIES = [
  { id: 'base',        icon: '🗄',  labelKey: 'cabinetCatalog.categoryBase'    },
  { id: 'wall',        icon: '🪟',  labelKey: 'cabinetCatalog.categoryWall'    },
  { id: 'tall',        icon: '🏛',  labelKey: 'cabinetCatalog.categoryTall'    },
  { id: 'vanity',      icon: '🚿',  labelKey: 'cabinetCatalog.categoryVanity'  },
  { id: 'corner',      icon: '📐',  labelKey: 'cabinetCatalog.categoryCorner'  },
  { id: 'specialty',   icon: '✨',  labelKey: 'cabinetCatalog.categorySpecial' },
  { id: 'accessories', icon: '🔧',  labelKey: 'cabinetCatalog.categoryAcc'    },
  { id: 'myLibrary',   icon: '⭐',  labelKey: 'cabinetCatalog.categoryMyLibrary' },
]

// Cabinet templates saved via the Designer Agent (AI chat) come back from the API
// in snake_case with a status field. Map them onto the same shape buildLibrary()
// produces so CabinetCard/handleAdd/addCabinet all work unmodified.
function templateToItem(tpl) {
  return {
    id: `tpl-${tpl.id}`,
    label: tpl.name,
    category: tpl.category,
    subtype: tpl.subtype || 'Custom',
    width: tpl.width,
    height: tpl.height,
    depth: tpl.depth,
    wallHeight: tpl.wall_height || undefined,
    elevation: tpl.elevation || 0,
    doorCount: tpl.door_count ?? undefined,
    shelves: tpl.shelves ?? undefined,
    drawerSystem: tpl.drawer_system || undefined,
    icon: tpl.icon || 'specialty_custom',
    isCustom: true,
    status: tpl.status,
  }
}

function MyLibraryPanel({ companySlug, onAdd }) {
  const { t } = useTranslation()
  const [templates, setTemplates] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    authFetch(withCompanyParam(API_URL + '/api/inventory/cabinet-templates/', companySlug))
      .then(r => r.json())
      .then(data => {
        const list = Array.isArray(data) ? data : (data.results || [])
        setTemplates(list)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [companySlug])

  const items = templates.map(templateToItem)

  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: '10px 8px 12px' }}>
      <div style={{ fontSize: 9, color: '#aaa', marginBottom: 6 }}>{t('cabinetCatalog.myLibraryDesc')}</div>
      {loading ? (
        <div style={{ textAlign: 'center', color: '#ccc', fontSize: 11, paddingTop: 20 }}>{t('common.loading')}</div>
      ) : items.length === 0 ? (
        <div style={{ textAlign: 'center', color: '#ccc', fontSize: 11, paddingTop: 20 }}>{t('cabinetCatalog.myLibraryEmpty')}</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>
          {items.map(item => (
            <div key={item.id} style={{ position: 'relative' }}>
              <CabinetCard item={item} onAdd={onAdd} />
              {item.status === 'pending' && (
                <div style={{ position: 'absolute', top: 4, insetInlineEnd: 4, fontSize: 7, fontWeight: 700, color: '#996600', background: '#FFF3CD', border: '1px solid #FFE3A3', borderRadius: 4, padding: '1px 4px' }}>
                  {t('cabinetCatalog.pendingReview')}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// Memoized: this panel sits beside the 2D canvas and doesn't depend on
// cabinet positions, but with no memo it re-rendered on every rAF-throttled
// drag commit anyway (its parent's `cabinets` state changing forces the
// whole tree to re-render). At ~60 commits/sec while dragging, that added a
// fixed per-frame cost on top of the per-cabinet one, contributing to
// stutter. Requires baseHeight/projectDefaults/companySlug/onAddCabinet/
// onSetupComplete to all stay referentially stable across drag frames (see
// handleSetupComplete in KitchenPlannerModule).
function CabinetCatalog({ baseHeight, projectDefaults, onSetupComplete, onAddCabinet, companySlug, getCabinets }) {
  const { t } = useTranslation()
  const [activeCategory, setActiveCategory] = useState('base')
  const [wallHeightFilter, setWallHeightFilter] = useState(null)
  const [subtypeFilter, setSubtypeFilter] = useState(null)
  const [search, setSearch] = useState('')

  if (!baseHeight || !projectDefaults) return <ProjectSetup onConfirm={onSetupComplete} initial={projectDefaults ? { ...projectDefaults, baseHeight: baseHeight || projectDefaults.baseHeight } : null} companySlug={companySlug} getCabinets={getCabinets} />

  const library = buildLibrary(roomHeightStandard(projectDefaults, baseHeight))
  const items = library[activeCategory] || []
  let filtered = items
  if (activeCategory === 'wall' && wallHeightFilter) filtered = filtered.filter(i => i.wallHeight === wallHeightFilter)
  if (subtypeFilter) filtered = filtered.filter(i => (i.filterGroup || i.subtype) === subtypeFilter)
  if (search.trim()) filtered = filtered.filter(i => i.label.toLowerCase().includes(search.toLowerCase()) || String(i.width).includes(search))
  const displayItems = activeCategory === 'wall' && !subtypeFilter
    ? filtered.filter((item, idx, arr) => arr.findIndex(x => x.label === item.label && x.wallHeight === item.wallHeight) === idx)
    : filtered

  const handleAdd = ({ filterGroup, ...item }) => onAddCabinet({
    ...item,
    doorStyle:    projectDefaults.doorStyle,
    golaColor:    projectDefaults.golaColor,
    handlePosition: projectDefaults.handlePos,
    elevation:    item.elevation || 0,
    carcassColor: projectDefaults.carcassColor || '#F5F0E8',
    frontColor:   projectDefaults.frontColor   || '#FFFFFF',
    frontMaterial: projectDefaults.frontFinish || 'matt',
  })

  const isMyLibrary = activeCategory === 'myLibrary'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', borderBottom: '1px solid #E8E4DF', flexShrink: 0 }}>
        {CATEGORIES.map(cat => (
          <button key={cat.id} onClick={() => { setActiveCategory(cat.id); setSubtypeFilter(null); setWallHeightFilter(null); setSearch('') }}
            style={{ padding: '7px 2px', border: 'none', borderBottom: `2px solid ${activeCategory === cat.id ? ACCENT : 'transparent'}`, background: activeCategory === cat.id ? ACCENT+'10' : 'transparent', color: activeCategory === cat.id ? ACCENT : '#888', fontSize: 8, fontWeight: 700, cursor: 'pointer', textAlign: 'center', lineHeight: 1.4 }}>
            {cat.icon}<br/>{t(cat.labelKey)}
          </button>
        ))}
      </div>
      {isMyLibrary ? (
        <MyLibraryPanel companySlug={companySlug} onAdd={handleAdd} />
      ) : (
      <>
      <div style={{ padding: '8px 8px 4px' }}>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('cabinetCatalog.searchEllipsis')} style={{ width: '100%', padding: '5px 8px', border: '1.5px solid #E0DAD4', borderRadius: 6, fontSize: 11, outline: 'none', boxSizing: 'border-box', color: DARK }} />
      </div>
      <div style={{ padding: '0 8px', flexShrink: 0 }}>
        {activeCategory === 'wall'
          ? <WallHeightFilter heights={library.heights.wall} defaultHeight={library.heights.defaultWall} selected={wallHeightFilter} onChange={setWallHeightFilter} />
          : <SubtypeFilter items={items} selected={subtypeFilter} onChange={setSubtypeFilter} />}
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '4px 8px 12px' }}>
        <div style={{ fontSize: 9, color: '#aaa', marginBottom: 6, display: 'flex', justifyContent: 'space-between' }}>
          <span>{activeCategory === 'wall' && <span>{t('cabinetCatalog.elevation')} <strong style={{ color: ACCENT }}>{library.wallElevation}mm</strong> · </span>}{t('cabinetCatalog.defaultLabel')} <strong style={{ color: ACCENT }}>{projectDefaults.doorStyle}</strong></span>
          <span style={{ color: '#ccc' }}>{displayItems.length}</span>
        </div>
        {displayItems.length === 0
          ? <div style={{ textAlign: 'center', color: '#ccc', fontSize: 11, paddingTop: 20 }}>{t('cabinetCatalog.noItemsFound')}</div>
          : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>{displayItems.map(item => <CabinetCard key={item.id} item={item} onAdd={handleAdd} />)}</div>}
      </div>
      </>
      )}
      <div style={{ padding: '8px', borderTop: '1px solid #E8E4DF', flexShrink: 0, background: '#FAFAFA' }}>
        <div style={{ fontSize: 9, color: '#999', marginBottom: 4, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{t('cabinetCatalog.projectDefaults')}</div>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 9, background: ACCENT+'15', color: ACCENT, padding: '2px 6px', borderRadius: 4, fontWeight: 600 }}>H{baseHeight}</span>
          <span style={{ fontSize: 9, background: '#f0f0f0', color: '#555', padding: '2px 6px', borderRadius: 4, fontWeight: 600 }}>{projectDefaults.doorStyle}</span>
          <div style={{ width: 14, height: 14, borderRadius: 3, background: projectDefaults.carcassColor || '#F5F0E8', border: '1px solid #ddd' }} title={t('cabinetCatalog.carcassTitle')} />
          <div style={{ width: 14, height: 14, borderRadius: 3, background: projectDefaults.frontColor || '#FFFFFF', border: '1px solid #ddd' }} title={t('cabinetCatalog.frontTitle')} />
        </div>
      </div>
    </div>
  )
}

export default React.memo(CabinetCatalog)

export function SinkPicker({ selected, onSelect, companySlug }) {
  const { t } = useTranslation()
  const [sinks, setSinks] = useState([])
  const [search, setSearch] = useState('')

  useEffect(() => {
    authFetch(withCompanyParam(API_URL + '/api/inventory/sinks/', companySlug))
      .then(r => r.json())
      .then(data => {
        const list = Array.isArray(data) ? data : (data.results || [])
        setSinks(list)
      })
      .catch(() => {})
  }, [companySlug])

  const filtered = sinks.filter(s => {
    if (!search) return true
    const q = search.toLowerCase()
    return (s.brand || '').toLowerCase().includes(q) || (s.model_name || '').toLowerCase().includes(q) || (s.color || '').toLowerCase().includes(q)
  })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <input placeholder={t('cabinetCatalog.searchSinks')} value={search} onChange={e => setSearch(e.target.value)}
        style={{ padding: '5px 8px', border: '1.5px solid #E0DAD4', borderRadius: 6, fontSize: 11, outline: 'none', width: '100%', boxSizing: 'border-box' }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 320, overflowY: 'auto' }}>
        {filtered.length === 0 && (
          <div style={{ fontSize: 11, color: '#bbb', padding: '12px 0', textAlign: 'center' }}>
            {t('cabinetCatalog.emptySinks')}
          </div>
        )}
        {filtered.map(sink => {
          const isSel = selected === sink.id
          return (
            <div key={sink.id} onClick={() => onSelect(sink)}
              style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 8, borderRadius: 7,
                border: `2px solid ${isSel ? ACCENT : '#E0DAD4'}`, background: isSel ? ACCENT+'08' : '#FAFAFA', cursor: 'pointer' }}>
              <div style={{ width: 36, height: 36, borderRadius: 5, background: sink.color_hex || '#999', border: '1.5px solid #ddd', flexShrink: 0, overflow: 'hidden' }}>
                {sink.image && <img src={forceHttps(sink.image)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={e => { e.target.style.display = 'none' }} />}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: DARK }}>{sink.brand} {sink.model_name}</div>
                <div style={{ fontSize: 10, color: '#888' }}>
                  {sink.cavity_count === 2 ? t('cabinetCatalog.doubleBowl') : t('cabinetCatalog.singleBowl')} · {sink.material === 'stainless_steel' ? t('cabinetCatalog.stainlessSteel') : sink.material === 'granite_composite' ? t('cabinetCatalog.graniteComposite') : sink.material} · {sink.width_mm}×{sink.depth_mm}mm
                </div>
              </div>
              {sink.price && <div style={{ fontSize: 11, fontWeight: 700, color: ACCENT }}>{sink.price}</div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
