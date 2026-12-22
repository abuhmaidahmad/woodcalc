import React, { createContext, useContext, useEffect, useState } from 'react'
import en from './en.json'
import ar from './ar.json'

const DICTIONARIES = { en, ar }
export const LanguageCtx = createContext(null)

function lookup(dict, key) {
  return key.split('.').reduce((acc, part) => (acc && typeof acc === 'object' ? acc[part] : undefined), dict)
}

function interpolate(str, vars) {
  if (!vars) return str
  return str.replace(/\{\{(\w+)\}\}/g, (match, name) => (name in vars ? vars[name] : match))
}

// t() for a language: the key's text, English when the language lacks it.
export function translator(language) {
  return (key, vars) => {
    if (typeof key !== 'string' || !key) return ''
    const value = lookup(DICTIONARIES[language], key) ?? lookup(DICTIONARIES.en, key) ?? key
    return typeof value === 'string' ? interpolate(value, vars) : value
  }
}

function detectInitialLanguage() {
  try {
    const stored = localStorage.getItem('language')
    if (stored === 'en' || stored === 'ar') return stored
  } catch {}
  return typeof navigator !== 'undefined' && navigator.language?.startsWith('ar') ? 'ar' : 'en'
}

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(detectInitialLanguage)

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  const setLanguage = (lang) => {
    setLanguageState(lang)
    try { localStorage.setItem('language', lang) } catch {}
  }

  const t = translator(language)

  return (
    <LanguageCtx.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageCtx.Provider>
  )
}

export function useTranslation() {
  const ctx = useContext(LanguageCtx)
  if (!ctx) throw new Error('useTranslation must be used within a LanguageProvider')
  return ctx
}
