import React from 'react'
import { useTranslation } from '../../i18n/LanguageContext'

const box = { margin: 4, padding: 12, borderRadius: 8, border: '1px solid #f3b8b2', background: '#fdecea', color: '#8a2a1f', fontSize: 13, lineHeight: 1.4 }
const btn = { minHeight: 40, padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd6cc', background: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600 }

function Fallback({ onRetry, onClose }) {
  const { t } = useTranslation()
  return (
    <div role="alert" style={box} data-sidebar-error="1">
      <div style={{ fontWeight: 700, marginBottom: 4 }}>{t('kitchenPlannerModule.sidebarErrorTitle')}</div>
      <div style={{ marginBottom: 10 }}>{t('kitchenPlannerModule.sidebarErrorBody')}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={btn} onClick={onRetry} data-sidebar-retry="1">{t('kitchenPlannerModule.sidebarErrorRetry')}</button>
        {onClose && <button type="button" style={btn} onClick={onClose} data-sidebar-close="1">{t('kitchenPlannerModule.sidebarErrorClose')}</button>}
      </div>
    </div>
  )
}

function Content({ render }) {
  return typeof render === 'function' ? render() : render
}

export default class SidebarBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null, resetKey: props.resetKey }
    this.retry = () => this.setState({ error: null })
  }

  static getDerivedStateFromProps(props, state) {
    return props.resetKey === state.resetKey ? null : { error: null, resetKey: props.resetKey }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('Planner sidebar failed to render', error, info?.componentStack)
  }

  render() {
    if (this.state.error) return <Fallback onRetry={this.retry} onClose={this.props.onClose} />
    return <Content render={this.props.children} />
  }
}
