import { JSDOM } from 'jsdom'

const dom = new JSDOM('<!DOCTYPE html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true })
const win = dom.window

for (const key of Object.getOwnPropertyNames(win)) {
  if (key in globalThis) continue
  try { globalThis[key] = win[key] } catch { void 0 }
}
globalThis.window = win
globalThis.document = win.document
Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true })
globalThis.IS_REACT_ACT_ENVIRONMENT = true

class NoopObserver { observe() {} unobserve() {} disconnect() {} }
win.ResizeObserver = globalThis.ResizeObserver = NoopObserver
win.IntersectionObserver = globalThis.IntersectionObserver = NoopObserver
win.matchMedia = globalThis.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
win.HTMLCanvasElement.prototype.getContext = () => null
win.scrollTo = () => {}

const identity = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse() { return identity }, multiply() { return identity } }
win.SVGElement.prototype.getScreenCTM = function () { return identity }
win.SVGElement.prototype.getBBox = function () { return { x: 0, y: 0, width: 0, height: 0 } }
win.SVGElement.prototype.createSVGPoint = function () { return { x: 0, y: 0, matrixTransform() { return { x: this.x, y: this.y } } } }

const offline = () => Promise.resolve(new win.Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }))
win.fetch = globalThis.fetch = offline
win.XMLHttpRequest = globalThis.XMLHttpRequest = class { open() {} send() {} setRequestHeader() {} abort() {} addEventListener() {} }

export { dom }
