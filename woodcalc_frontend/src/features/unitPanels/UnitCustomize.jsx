import React, { useMemo } from 'react'
import CustomizePanel from './CustomizePanel'
import { closetUnitPanels } from './closetPanels'
import { unitOverrideState } from './sync'

export default function UnitCustomize({ unit, std, title, readOnly, onChange }) {
  const design = unit?.design && unit.kind ? unit.design : unit
  const panels = useMemo(() => closetUnitPanels(design, std), [design, std])
  const issues = useMemo(() => unitOverrideState(unit, panels).issues, [unit, panels])
  return <CustomizePanel unitTitle={title} panels={panels} overrides={unit?.panelOverrides || null} issues={issues} onChange={onChange} readOnly={readOnly} />
}
