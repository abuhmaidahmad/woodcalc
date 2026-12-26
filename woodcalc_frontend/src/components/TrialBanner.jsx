import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getCompany, updateCachedCompany } from '../api/auth';
import { useTranslation } from '../i18n/LanguageContext';
import { bannerForAccessDenied, computeBanner } from './trialBannerMessages';

const TONE_STYLES = {
  info: { background: '#EFE7DA', color: '#7A5A20' },
  warning: { background: '#FCE9C7', color: '#8A5A00' },
  danger: { background: '#FBDCDC', color: '#A32020' },
};

export default function TrialBanner() {
  const navigate = useNavigate();
  const { t, language } = useTranslation();
  const [banner, setBanner] = useState(() => computeBanner(getCompany(), t));

  useEffect(() => {
    const onAccessDenied = (event) => {
      const body = event.detail || {};
      if (body.code === 'no_company') updateCachedCompany(null);
      else if (body.company) updateCachedCompany(body.company);
      setBanner(bannerForAccessDenied(body, t));
    };
    const onUserUpdated = (event) => {
      const company = event.detail?.company;
      // A user without a company has nothing to compute from: keep whatever a
      // 403 already explained (e.g. noCompany) rather than clearing it.
      if (company) setBanner(computeBanner(company, t));
    };
    window.addEventListener('woodcalc:access-denied', onAccessDenied);
    window.addEventListener('woodcalc:user-updated', onUserUpdated);
    return () => {
      window.removeEventListener('woodcalc:access-denied', onAccessDenied);
      window.removeEventListener('woodcalc:user-updated', onUserUpdated);
    };
  }, [t]);

  if (!banner) return null;

  const tone = TONE_STYLES[banner.tone];
  return (
    <div dir={language === 'ar' ? 'rtl' : 'ltr'} onClick={() => navigate('/settings')} style={{ ...styles.bar, ...tone }}>
      {banner.text} <span style={styles.link}>{t('trialBanner.manageBilling')} {language === 'ar' ? '←' : '→'}</span>
    </div>
  );
}

const styles = {
  bar: {
    width: '100%',
    padding: '8px 24px',
    fontSize: 13,
    fontWeight: 600,
    textAlign: 'center',
    boxSizing: 'border-box',
    cursor: 'pointer',
  },
  link: {
    textDecoration: 'underline',
  },
};
