import '../../test/domEnv'
import { afterEach, describe, expect, it, vi } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { LanguageProvider } from '../../i18n/LanguageContext'
import SidebarBoundary from './SidebarBoundary'
import en from '../../i18n/en.json'

let root
let host
const mount = async (node) => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(<LanguageProvider>{node}</LanguageProvider>) })
}
const rerender = async (node) => act(async () => { root.render(<LanguageProvider>{node}</LanguageProvider>) })
const click = async (sel) => act(async () => { host.querySelector(sel).dispatchEvent(new MouseEvent('click', { bubbles: true })) })

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

describe('SidebarBoundary', () => {
  it('renders its content when nothing throws', async () => {
    await mount(<SidebarBoundary resetKey="1">{() => <p data-ok="1">fine</p>}</SidebarBoundary>)
    expect(host.querySelector('[data-ok]')).not.toBeNull()
    expect(host.querySelector('[data-sidebar-error]')).toBeNull()
  })

  it('catches a throw inside the render function and shows the message instead', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const onClose = vi.fn()
    await mount(
      <div>
        <p data-plan="1">plan</p>
        <SidebarBoundary resetKey="1" onClose={onClose}>{() => undefined.split('.')}</SidebarBoundary>
      </div>,
    )
    expect(host.querySelector('[data-plan]')).not.toBeNull()
    expect(host.querySelector('[data-sidebar-error]').textContent).toContain(en.kitchenPlannerModule.sidebarErrorTitle)
    await click('[data-sidebar-close]')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('recovers when the selection changes or on try again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let broken = true
    const content = () => (broken ? undefined.split('.') : <p data-ok="1">fine</p>)
    await mount(<SidebarBoundary resetKey="a">{content}</SidebarBoundary>)
    expect(host.querySelector('[data-sidebar-error]')).not.toBeNull()
    broken = false
    await rerender(<SidebarBoundary resetKey="b">{content}</SidebarBoundary>)
    expect(host.querySelector('[data-ok]')).not.toBeNull()
    broken = true
    await rerender(<SidebarBoundary resetKey="c">{content}</SidebarBoundary>)
    expect(host.querySelector('[data-sidebar-error]')).not.toBeNull()
    broken = false
    await click('[data-sidebar-retry]')
    expect(host.querySelector('[data-ok]')).not.toBeNull()
  })
})
