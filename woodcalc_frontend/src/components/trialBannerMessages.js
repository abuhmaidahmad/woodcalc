// Picks the trial/billing banner message from a company's subscription status.
const DAY_MS = 86400000;

function daysUntil(iso, now) {
  return Math.ceil((new Date(iso) - now) / DAY_MS);
}

export function computeBanner(company, t, now = new Date()) {
  if (!company) return null;

  if (company.status === 'suspended' || company.status === 'canceled') {
    return { tone: 'danger', text: t('trialBanner.suspended') };
  }
  if (company.status === 'past_due') {
    // Still in the grace period after the renewal date: access works, but say
    // how long is left. Once it runs out (or there is none) access is gone.
    const daysLeft = company.grace_ends_at ? daysUntil(company.grace_ends_at, now) : 0;
    if (daysLeft > 0) {
      return { tone: 'danger', text: t('trialBanner.pastDue', { days: daysLeft }) };
    }
    return { tone: 'danger', text: t('trialBanner.subscriptionEnded') };
  }
  if (company.status === 'trialing') {
    if (!company.trial_ends_at) return null;
    const daysLeft = daysUntil(company.trial_ends_at, now);
    if (daysLeft <= 0) {
      return { tone: 'danger', text: t('trialBanner.expired') };
    }
    if (daysLeft <= 3) {
      return { tone: 'warning', text: t('trialBanner.endingSoon', { days: daysLeft }) };
    }
    return { tone: 'info', text: t('trialBanner.trialLeft', { days: daysLeft }) };
  }
  return null;
}

// The banner for a 403 from HasActiveCompany: event.detail is the response body
// ({detail, code, company}), which reflects the server's status right now.
export function bannerForAccessDenied(body, t) {
  if (body?.code === 'no_company') {
    return { tone: 'danger', text: t('trialBanner.noCompany') };
  }
  return computeBanner(body?.company, t) || { tone: 'danger', text: t('trialBanner.blocked') };
}
