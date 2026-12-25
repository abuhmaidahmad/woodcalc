import { describe, it, expect } from 'vitest'
import { translator } from '../../i18n/LanguageContext'
import { errorText, issueShort, issueSummary, issueText, serverIssues } from './issueMessages'
import { validateOrder, engineContext } from './quickOrderQuote'
import { INPUTS, ORDER, line } from './quoteFixtures'

const en = translator('en')
const ar = translator('ar')
const blind = line(9, { category: 'corner', subtype: 'Blind', width: 1200, options: { templateId: 'base_blind_1200', blindSide: 'left' } })
const order = (fields) => ({ ...ORDER, lines: [ORDER.lines[0], { ...blind, ...fields }] })
const label = () => 'Blind 1200'
const summaries = (o, t) => validateOrder(o, engineContext(INPUTS)).map(i => issueSummary(i, o.lines, label, t))

describe('validation messages, English and Arabic', () => {
  it('empty width', () => {
    const o = order({ width: '' })
    expect(summaries(o, en)).toEqual(['Line 2 (Blind 1200): Enter the width in mm.'])
    expect(summaries(o, ar)).toEqual(['السطر 2 (Blind 1200): أدخل العرض بالمليمتر.'])
  })

  it('zero width gets the same message', () => {
    expect(summaries(order({ width: 0 }), en)).toEqual(['Line 2 (Blind 1200): Enter the width in mm.'])
    expect(summaries(order({ width: '0' }), ar)).toEqual(['السطر 2 (Blind 1200): أدخل العرض بالمليمتر.'])
  })

  it('zero quantity', () => {
    const o = order({ qty: 0 })
    expect(summaries(o, en)).toEqual(['Line 2 (Blind 1200): Enter a quantity between 1 and 500.'])
    expect(summaries(o, ar)).toEqual(['السطر 2 (Blind 1200): أدخل كمية بين 1 و500.'])
  })

  it('out of range size, with the allowed range', () => {
    const o = order({ width: 4000 })
    expect(summaries(o, en)).toEqual(['Line 2 (Blind 1200): The width must be between 600 and 1600 mm.'])
    expect(summaries(o, ar)).toEqual(['السطر 2 (Blind 1200): يجب أن يكون العرض بين 600 و1600 مم.'])
    const [issue] = validateOrder(o, engineContext(INPUTS))
    expect(issueShort(issue, en)).toBe('600–1600 mm')
    expect(issueShort(issue, ar)).toBe('600–1600 مم')
  })

  it('a missing height and depth name the dimension', () => {
    const o = order({ height: null, depth: '' })
    expect(summaries(o, en)).toEqual(['Line 2 (Blind 1200): Enter the height in mm.', 'Line 2 (Blind 1200): Enter the depth in mm.'])
    expect(summaries(o, ar)).toEqual(['السطر 2 (Blind 1200): أدخل الارتفاع بالمليمتر.', 'السطر 2 (Blind 1200): أدخل العمق بالمليمتر.'])
  })

  it('header and send checks are sentences too, with a short field message', () => {
    const o = { ...ORDER, client: null, lines: [{ ...blind, options: { templateId: 'base_blind_1200' } }] }
    expect(summaries(o, en)).toEqual(['Pick a client.', 'Line 1 (Blind 1200): Pick the blind side (L or R) of the blind corner.'])
    expect(summaries(o, ar)[1]).toBe('السطر 1 (Blind 1200): اختر الجهة العمياء (يسار أو يمين) لخزانة الزاوية العمياء.')
    expect(issueShort({ code: 'no_client' }, ar)).toBe('اختر عميلاً')
  })

  it('has every issue code in both languages', () => {
    const codes = ['no_client', 'no_lines', 'no_carcass', 'no_front', 'no_countertop', 'no_height_standard', 'unknown_material',
      'unresolved_material', 'no_hinge', 'no_blind_side', 'bad_blind_width', 'size_required', 'size_range', 'qty_range',
      'project_mismatch', 'unknown_drawer_system', 'margin_range', 'too_many_lines', 'server_accessory', 'server_line']
    for (const t of [en, ar]) for (const code of codes) {
      const text = issueText({ code, params: { dim: 'width', min: 1, max: 2 } }, t)
      expect(text).not.toMatch(/quickOrder\.|\{\{/)
    }
  })
})

describe('server errors are shown translated, never raw', () => {
  const lines = [{ id: 4 }, { uid: 'n1' }]

  it('maps DRF field errors on lines and the header to the same issues', () => {
    const body = { lines: [{}, { width: ['Ensure this value is greater than or equal to 1.'], qty: ['Quantity must be between 1 and 500.'] }], project: ['Project not found for this client.'] }
    const found = serverIssues(body, lines)
    expect(found).toEqual([
      { code: 'size_required', field: 'width', params: { dim: 'width' }, line: 'n1' },
      { code: 'qty_range', field: 'qty', params: { min: 1, max: 500 }, line: 'n1' },
      { code: 'project_mismatch', field: 'project' },
    ])
    const text = found.map(i => issueSummary(i, lines, () => 'Base 600', ar)).join(' ')
    expect(text).toContain('السطر 2 (Base 600): أدخل العرض بالمليمتر.')
    expect(text).not.toMatch(/Ensure|Quantity must|\{|\[/)
  })

  it('takes the send issues as they come (same codes as the browser)', () => {
    expect(serverIssues({ code: 'issues', detail: 'The order is not complete.', issues: [{ code: 'no_hinge', line: 4, field: 'hinge' }] })).toEqual([{ code: 'no_hinge', line: 4, field: 'hinge' }])
  })

  it('anything else becomes a sentence for its status', () => {
    expect(errorText({ status: 500, body: { detail: 'Traceback…' } }, en)).toBe('Something went wrong on the server. Try again in a moment.')
    expect(errorText({ status: 403, body: { detail: 'You do not have permission to perform this action.' } }, ar)).toBe('ليست لديك صلاحية للقيام بذلك.')
    expect(errorText({ status: 400, body: { weird: ['x'] } }, en)).toBe("Some values aren't valid. Check the order and try again.")
    expect(errorText(new TypeError('Failed to fetch'), ar)).toBe('لا يوجد اتصال بالخادم. تحقّق من الإنترنت وحاول مرة أخرى.')
    expect(errorText({ status: 409, code: 'price_mismatch' }, en)).toBe('The price changed on the server. The order was reloaded: check it and send again.')
  })
})
