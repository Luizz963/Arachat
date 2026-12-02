/**
 * How the app's connection is described to the person: the browser's link to the server first
 * (`online`), then the server's own state (`status`).
 */
export function connectionOf(status: string, online: boolean) {
  if (!online) return { key: 'lost', label: 'reconectando...' }
  if (status === 'ready') return { key: 'ready', label: 'conectado' }
  if (status === 'connecting') return { key: 'connecting', label: 'conectando...' }
  if (status === 'offline') return { key: 'offline', label: 'offline' }
  return { key: 'idle', label: 'aguardando' }
}
