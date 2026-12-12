import React, { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from '../i18n/LanguageContext'
import { DARK } from '../features/wardrobe/ui'
import WardrobeRoomBar from '../features/wardrobe/WardrobeRoomBar'
import { useInventoryMaterials } from '../features/wardrobe/useInventoryMaterials'
import { useMaterialTextureMap } from '../features/kitchen_planner/materialTextureMap'
import { roomLockState } from '../features/rooms/useRoomLockActions'
import OutlineEditor from '../features/furniture/OutlineEditor'
import GroovesEditor from '../features/furniture/GroovesEditor'
import CladdingEditor, { CladdingBom } from '../features/furniture/CladdingEditor'
import { CLADDING_KEY, defaultCladding, isCladding } from '../features/furniture/cladding'
import DesignScene from '../features/furniture/DesignScene'
import { AddPartCard, PartCard, PartsList, PlacementCard, TextField } from '../features/furniture/BuilderPanels'
import { Segmented } from '../features/furniture/OutlinePanel'
import { boardMaterials } from '../features/furniture/designApi'
import { useFurnitureDesign } from '../features/furniture/useFurnitureDesign'
import { useNarrow } from '../features/furniture/useNarrow'
import { parallelPartEdges } from '../features/furniture/snapping'
import { snapPlacement, snapRotation } from '../features/furniture/placement'
import { materialPatch, outlinePatch } from '../features/furniture/builderOps'
import { button, card, danger, heading, primary } from '../features/furniture/ui'
import FurnitureCutList from '../features/furniture/FurnitureCutList'
import { customDesignPieces } from '../features/furniture/furniturePieces'
import { useCncSettings, useFurnitureProduction } from '../features/furniture/useFurnitureProduction'
import { designZip, downloadFile, pieceDxfFile } from '../features/furniture/designExport'

const LOCK_KEYS = {
  confirmLockPrompt: 'furnitureBuilder.confirmLockPrompt',
  variantConfirmPrompt: 'furnitureBuilder.variantConfirmPrompt',
  unlockPrompt: 'furnitureBuilder.unlockPrompt',
  sendNewRevisionNotice: 'furnitureBuilder.sendNewRevisionNotice',
}
const barButton = { padding: '6px 12px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#ccc', borderRadius: 6, cursor: 'pointer', fontSize: 12, whiteSpace: 'nowrap' }

export default function FurnitureBuilder({ roomId, room, lock, onRoomAction, onBack, shareToken, shareBusy, shareMsg, onShare, onRevokeShare }) {
  const { t, language } = useTranslation()
  const store = useFurnitureDesign(roomId)
  const { materials: allMaterials } = useInventoryMaterials()
  const materials = useMemo(() => boardMaterials(allMaterials), [allMaterials])
  const textureMap = useMaterialTextureMap()
  const readOnly = roomLockState(lock).readOnly
  const [view, setView] = useState('3d')
  const [selectedId, setSelectedId] = useState(null)
  const [gizmo, setGizmo] = useState('translate')
  const [snap, setSnap] = useState(true)
  const [fitKey, setFitKey] = useState(0)
  const [quality, setQuality] = useState('low')
  const narrow = useNarrow()
  const { trimAllowance, dxfMode, minStrip } = useCncSettings()
  const production = useFurnitureProduction({ roomId, room, t, flush: store.flush })
  const pieces = useMemo(
    () => customDesignPieces(null, { room_number: room?.room_number, custom_designs: store.designs }, { trimAllowance }),
    [room?.room_number, store.designs, trimAllowance],
  )
  const excludedCount = useMemo(
    () => store.designs.reduce((n, d) => n + (d.parts || []).filter((p) => p.excluded_from_bom).length, 0),
    [store.designs],
  )

  const downloadPieceDxf = (piece) => {
    const file = pieceDxfFile(piece, { mode: dxfMode })
    downloadFile(file.data, file.name, 'application/dxf')
  }

  const downloadDesignDxf = (badge) => {
    const zip = designZip(pieces.filter((p) => p.badge === badge), { mode: dxfMode })
    downloadFile(zip.bytes, zip.name, 'application/zip')
  }

  const design = store.active
  const cladding = isCladding(design)
  const shownView = cladding
    ? (view === 'outline' || view === 'grooves' ? 'cladding' : view)
    : (view === 'cladding' ? '3d' : view)
  const viewOptions = cladding
    ? [['cladding', t('furnitureCladding.viewCladding')], ['3d', t('furnitureBuilder.view3d')], ['cutlist', t('furnitureBuilder.viewCutList')]]
    : [['3d', t('furnitureBuilder.view3d')], ['outline', t('furnitureBuilder.viewOutline')], ['grooves', t('furnitureBuilder.viewGrooves')], ['cutlist', t('furnitureBuilder.viewCutList')]]
  const parts = useMemo(() => design?.parts || [], [design])
  const selected = parts.find((p) => p.id === selectedId) || null
  const partEdges = useMemo(() => (selected ? parallelPartEdges(selected, parts) : []), [selected, parts])
  const partsRef = useRef(parts)
  partsRef.current = parts

  const currentPart = (id) => partsRef.current.find((p) => p.id === id)

  const changePart = useCallback((id, patch) => {
    if ('material' in patch) {
      const m = materialPatch(materials, patch.material)
      store.updatePart(id, m.local, m.remote)
      return
    }
    store.updatePart(id, patch)
  }, [materials, store])

  const onOutlineChange = useCallback((kept, result) => {
    const part = selectedId ? partsRef.current.find((p) => p.id === selectedId) : null
    if (!part) return
    const patch = outlinePatch(part, kept, result)
    if (patch) store.updatePart(part.id, patch.local, patch.remote)
  }, [selectedId, store])

  const onFeaturesChange = useCallback((features) => {
    if (selectedId) store.updatePart(selectedId, { features })
  }, [selectedId, store])

  const onTransformEnd = (id, placement, mode) => {
    const part = currentPart(id)
    if (!part) return null
    if (mode === 'rotate') {
      const rotation = snap ? snapRotation(placement.rotation) : placement.rotation
      store.updatePart(id, { rotation })
      return { rotation }
    }
    const moved = { ...part, position: placement.position }
    const position = snap ? snapPlacement(moved, partsRef.current).position : placement.position
    store.updatePart(id, { position })
    return { position }
  }

  const addDesign = async () => {
    const name = window.prompt(t('furnitureBuilder.newDesignPrompt'), t('furnitureBuilder.defaultDesignName', { n: store.designs.length + 1 }))
    if (name && name.trim()) await store.addDesign(name.trim()).catch(() => {})
  }

  const addCladding = async () => {
    const name = window.prompt(t('furnitureBuilder.newDesignPrompt'), t('furnitureCladding.defaultName', { n: store.designs.length + 1 }))
    if (!name || !name.trim()) return
    const created = await store.addDesign(name.trim(), { template_key: CLADDING_KEY, parameters: defaultCladding(materials[0]) }).catch(() => null)
    if (created) {
      setSelectedId(null)
      setView('cladding')
      setFitKey((k) => k + 1)
    }
  }

  const saveCladding = useCallback((parameters) => {
    if (design) store.saveDesign(design.id, { parameters }).catch(() => {})
  }, [design, store])

  const deleteDesign = async () => {
    if (design && window.confirm(t('furnitureBuilder.confirmDeleteDesign', { name: design.name }))) {
      await store.deleteDesign(design.id).catch(() => {})
      setSelectedId(null)
    }
  }

  const addPart = async (fields) => {
    const part = await store.addPart(design.id, fields)
    setSelectedId(part.id)
    setFitKey((k) => k + 1)
  }

  const deletePart = async (id) => {
    await store.deletePart(id).catch(() => {})
    setSelectedId(null)
  }

  const statusText = store.status.error
    ? store.status.error
    : store.status.saving ? t('furnitureBuilder.saving') : ''

  return (
    <div dir={language === 'ar' ? 'rtl' : 'ltr'} style={{ minHeight: '100vh', background: '#f4f1ec', fontFamily: 'Inter, sans-serif' }}>
      <div className="app-topbar" style={{ minHeight: 56, background: DARK, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '6px 124px 6px 24px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          {onBack && <button onClick={onBack} style={barButton}>{t('furnitureBuilder.back')}</button>}
          <div style={{ color: '#fff', fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{room?.name}</div>
          <span style={{ color: '#999', fontSize: 12 }}>{t('furnitureBuilder.title')}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {statusText && (
            <span role={store.status.error ? 'alert' : 'status'} style={{ fontSize: 12, color: store.status.error ? '#ff8a7a' : '#aaa' }}>{statusText}</span>
          )}
          <WardrobeRoomBar lockKeys={LOCK_KEYS} lockedTipKey="furnitureBuilder.lockedTip" roomId={roomId} lock={lock} onRoomAction={onRoomAction} onSave={() => store.flush()}
            saving={store.status.saving} savedMsg={store.status.saved ? t('furnitureBuilder.saved') : null} canSave
            onSend={() => production.send(pieces)} sending={production.sending} sentMsg={production.sentMsg}
            shareToken={shareToken} shareBusy={shareBusy} shareMsg={shareMsg} onShare={onShare} onRevokeShare={onRevokeShare} />
        </div>
      </div>

      {store.loading ? (
        <div style={{ padding: 40, textAlign: 'center', color: '#999' }}>{t('furnitureBuilder.loading')}</div>
      ) : store.loadError ? (
        <div role="alert" style={{ padding: 40, textAlign: 'center', color: '#c0392b' }}>
          {t('furnitureBuilder.loadFailed')} <button type="button" style={button} onClick={store.reload}>{t('furnitureBuilder.retry')}</button>
        </div>
      ) : !design ? (
        <div style={{ maxWidth: 520, margin: '48px auto', ...card, textAlign: 'center', padding: 24 }}>
          <p style={{ fontSize: 15, color: '#5c4a33' }}>{t('furnitureBuilder.empty')}</p>
          {!readOnly && (
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button type="button" style={primary} onClick={addDesign} data-testid="create-design">{t('furnitureBuilder.newDesign')}</button>
              <button type="button" style={button} onClick={addCladding} data-testid="create-cladding">{t('furnitureCladding.newUnit')}</button>
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, padding: 14, alignItems: 'flex-start' }}>
          <aside style={narrow
            ? { flex: '1 1 100%', order: 2, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 10, alignItems: 'start' }
            : { flex: '0 1 320px', minWidth: 280 }}>
            <div style={card}>
              <h4 style={heading}>{t('furnitureBuilder.design')}</h4>
              {store.designs.length > 1 && (
                <select value={design.id} onChange={(e) => { setSelectedId(null); store.setActiveId(Number(e.target.value)) }}
                  style={{ ...button, width: '100%', marginBottom: 8 }}>
                  {store.designs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              )}
              <TextField title={t('furnitureBuilder.designName')} value={design.name} disabled={readOnly}
                onCommit={(name) => store.renameDesign(design.id, name).catch(() => {})} />
              {!readOnly && (
                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  <button type="button" style={{ ...button, flex: 1 }} onClick={addDesign}>{t('furnitureBuilder.newDesign')}</button>
                  <button type="button" style={{ ...button, flex: 1 }} onClick={addCladding} data-testid="add-cladding">{t('furnitureCladding.newUnit')}</button>
                  <button type="button" style={{ ...danger, flex: '1 1 100%' }} onClick={deleteDesign}>{t('furnitureBuilder.deleteDesign')}</button>
                </div>
              )}
            </div>
            <div style={card}>
              <h4 style={heading}>{t('furnitureBuilder.parts')}</h4>
              <PartsList parts={parts} selectedId={selectedId} onSelect={setSelectedId} />
            </div>
            {!readOnly && !cladding && <AddPartCard materials={materials} onAdd={addPart} />}
          </aside>

          <main style={{ flex: '1000 1 560px', minWidth: 0 }}>
            <div style={{ marginBottom: 10, maxWidth: 560 }}>
              <Segmented value={shownView} onChange={setView} options={viewOptions} />
            </div>
            {shownView === 'cladding' ? (
              <CladdingEditor key={design.id} design={design} materials={materials} minStrip={minStrip} readOnly={readOnly} onSave={saveCladding} />
            ) : shownView === 'cutlist' ? (
              <>
                {store.designs.filter((d) => isCladding(d) && d.cladding?.bom).map((d) => (
                  <CladdingBom key={d.id} bom={d.cladding.bom} sheet={d.parameters?.mode === 'sheet'} title={t('furnitureCladding.bomFor', { name: d.name })} />
                ))}
                <FurnitureCutList pieces={pieces} trimAllowance={trimAllowance} excludedCount={excludedCount}
                  dxfMode={dxfMode} onPieceDxf={downloadPieceDxf} onDesignDxf={downloadDesignDxf} />
              </>
            ) : shownView === '3d' ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, maxWidth: 360 }} data-testid="quality-switch">
                  <span style={{ fontSize: 12, color: '#7a6d5f', whiteSpace: 'nowrap' }}>{t('furnitureBuilder.grooveQuality')}</span>
                  <div style={{ flex: 1 }}>
                    <Segmented value={quality} onChange={setQuality}
                      options={[['low', t('furnitureBuilder.qualityLow')], ['high', t('furnitureBuilder.qualityHigh')]]} />
                  </div>
                </div>
                <div style={{ height: '62vh', minHeight: 360, borderRadius: 10, overflow: 'hidden', border: '1px solid #ece5da' }}>
                  <DesignScene parts={parts} textureMap={textureMap} selectedId={selectedId} onSelect={setSelectedId}
                    gizmo={readOnly || cladding ? null : gizmo} snapRotation={snap} onTransformEnd={onTransformEnd} fitKey={fitKey} quality={quality}
                    extras={cladding ? design.cladding?.extras : null} grooveColor={cladding ? design.parameters?.gap_color : null} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 10, marginTop: 10 }}>
                  {cladding ? (
                    <div style={{ ...card, color: '#7a6d5f', fontSize: 13 }} data-testid="cladding-locked">{t('furnitureCladding.lockedParts')}</div>
                  ) : selected ? (
                    <>
                      <PlacementCard part={selected} parts={parts} readOnly={readOnly} gizmo={gizmo} setGizmo={setGizmo}
                        snap={snap} setSnap={setSnap} onChange={(patch) => changePart(selected.id, patch)} />
                      <PartCard part={selected} materials={materials} readOnly={readOnly}
                        onChange={(patch) => changePart(selected.id, patch)} onDelete={deletePart} />
                    </>
                  ) : (
                    <div style={{ ...card, color: '#7a6d5f', fontSize: 13 }}>{t('furnitureBuilder.selectPart3d')}</div>
                  )}
                </div>
              </>
            ) : shownView === 'grooves' ? (
              selected ? (
                <GroovesEditor key={selected.id} part={selected} onChange={onFeaturesChange} readOnly={readOnly} />
              ) : (
                <div style={{ ...card, color: '#7a6d5f', fontSize: 13 }}>{t('furnitureBuilder.selectPartGrooves')}</div>
              )
            ) : selected ? (
              <>
                <OutlineEditor key={selected.id} value={selected.outline_source} onChange={onOutlineChange}
                  partEdges={partEdges} readOnly={readOnly} />
                <div style={{ marginTop: 10, maxWidth: 640 }}>
                  <PartCard part={selected} materials={materials} readOnly={readOnly}
                    onChange={(patch) => changePart(selected.id, patch)} onDelete={deletePart} />
                </div>
              </>
            ) : (
              <div style={{ ...card, color: '#7a6d5f', fontSize: 13 }}>{t('furnitureBuilder.selectPartOutline')}</div>
            )}
          </main>
        </div>
      )}
    </div>
  )
}
