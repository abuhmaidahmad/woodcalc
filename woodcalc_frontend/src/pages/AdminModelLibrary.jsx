import React from 'react'
import { useTranslation } from '../i18n/LanguageContext'
import { globalModels } from '../api/library'
import { LibraryManager } from './ModelLibrary'

export default function AdminModelLibrary() {
  const { t } = useTranslation()
  return <LibraryManager api={globalModels} manageGlobal title={t('modelLibrary.globalTitle')} subtitle={t('modelLibrary.globalSubtitle')} />
}
