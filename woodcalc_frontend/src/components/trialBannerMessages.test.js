import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import ar from '../i18n/ar.json'
import { bannerForAccessDenied, computeBanner } from './trialBannerMessages'

// Minimal t(): looks up trialBanner keys and fills {{vars}}.
const makeT = (dict) => (key, vars = {}) => key.split('.').reduce((o, k) => o?.[k], dict)
  .replace(/\{\{(\w+)\}\}/g, (_, v) => vars[v])
const t = makeT(en)
const now = new Date('2026-12-18T12:00:00Z')
const day = 86400000
const iso = (offsetDays) => new Date(now.getTime() + offsetDays * day).toISOString()

describe('computeBanner', () => {
  it('shows days left in the grace period for past_due', () => {
    const b = computeBanner({ status: 'past_due', grace_ends_at: iso(5) }, t, now)
    expect(b.text).toBe(en.trialBanner.pastDue.replace('{{days}}', '5'))
  })

  it('says the subscription ended once the grace period is over', () => {
    expect(computeBanner({ status: 'past_due', grace_ends_at: iso(-1) }, t, now).text).toBe(en.trialBanner.subscriptionEnded)
    expect(computeBanner({ status: 'past_due', grace_ends_at: null }, t, now).text).toBe(en.trialBanner.subscriptionEnded)
  })

  it('keeps the suspended, expired and trial messages', () => {
    expect(computeBanner({ status: 'suspended' }, t, now).text).toBe(en.trialBanner.suspended)
    expect(computeBanner({ status: 'trialing', trial_ends_at: iso(-1) }, t, now).text).toBe(en.trialBanner.expired)
    expect(computeBanner({ status: 'trialing', trial_ends_at: iso(2) }, t, now).tone).toBe('warning')
    expect(computeBanner({ status: 'trialing', trial_ends_at: iso(10) }, t, now).tone).toBe('info')
    expect(computeBanner({ status: 'active' }, t, now)).toBeNull()
  })
})

describe('bannerForAccessDenied', () => {
  it('uses the company status from the 403 body, not the cache', () => {
    const body = { code: 'company_inactive', company: { status: 'suspended' } }
    expect(bannerForAccessDenied(body, t).text).toBe(en.trialBanner.suspended)
  })

  it('explains a missing company', () => {
    expect(bannerForAccessDenied({ code: 'no_company' }, t).text).toBe(en.trialBanner.noCompany)
  })

  it('falls back to blocked only when nothing explains it', () => {
    expect(bannerForAccessDenied({ code: 'company_inactive', company: { status: 'active' } }, t).text).toBe(en.trialBanner.blocked)
    expect(bannerForAccessDenied({ code: 'company_inactive' }, t).text).toBe(en.trialBanner.blocked)
  })
})

describe('banner strings', () => {
  it('exist in both languages, with {{days}} in pastDue', () => {
    for (const dict of [en, ar]) {
      for (const key of ['pastDue', 'subscriptionEnded', 'noCompany', 'expired', 'suspended', 'endingSoon', 'trialLeft', 'blocked']) {
        expect(typeof dict.trialBanner[key]).toBe('string')
      }
      expect(dict.trialBanner.pastDue).toContain('{{days}}')
    }
  })
})
