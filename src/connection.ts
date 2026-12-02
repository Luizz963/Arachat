import { t } from './i18n'

/**
 * How the app's connection is described to the person: the browser's link to the server first
 * (`online`), then the server's own state (`status`).
 */
export function connectionOf(status: string, online: boolean) {
  if (!online) return { key: 'lost', label: t('reconectando...') }
  if (status === 'ready') return { key: 'ready', label: t('conectado') }
  if (status === 'connecting') return { key: 'connecting', label: t('conectando...') }
  if (status === 'offline') return { key: 'offline', label: t('offline') }
  return { key: 'idle', label: t('aguardando') }
}
