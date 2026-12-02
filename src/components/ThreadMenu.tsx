import type { LOCAL_NOTES } from '../commands'
import { t } from '../i18n'
import type { CommandAction } from '../types'

export type MenuRun = (label: string, action: CommandAction | 'local', detail?: string, local?: keyof typeof LOCAL_NOTES) => void

/** label shown on the button, then what `onRun` gets. `said` is the text logged in the assistant when it differs. */
type Item = { label: string; said?: string; action: CommandAction | 'local'; detail?: string; local?: keyof typeof LOCAL_NOTES }

const BEFORE_LIST: Item[] = [
  { label: t('Dados do contato'), action: 'local', local: 'info' },
  { label: t('Pesquisar'), action: 'local', local: 'search' },
  { label: t('Selecionar mensagens'), action: 'local', local: 'select' },
  { label: t('Silenciar por 8 horas'), action: 'mute', detail: '8h' },
  { label: t('Silenciar por 1 semana'), action: 'mute', detail: '1w' },
  { label: t('Silenciar sempre'), said: t('Silenciar notificações'), action: 'mute', detail: 'forever' },
  { label: t('Ativar notificações'), action: 'unmute' },
  { label: t('Temporárias: 24 horas'), said: t('Mensagens temporárias: 24 horas'), action: 'disappearing', detail: '86400' },
  { label: t('Temporárias: 7 dias'), said: t('Mensagens temporárias: 7 dias'), action: 'disappearing', detail: '604800' },
  { label: t('Temporárias: 90 dias'), said: t('Mensagens temporárias: 90 dias'), action: 'disappearing', detail: '7776000' },
  { label: t('Desligar temporárias'), said: t('Desligar mensagens temporárias'), action: 'disappearing', detail: '0' },
  { label: t('Arquivar'), said: t('Arquivar conversa'), action: 'archive' },
  { label: t('Desarquivar'), said: t('Desarquivar conversa'), action: 'unarchive' },
]

const AFTER_LOCK: Item[] = [
  { label: t('Tema da conversa'), action: 'local', local: 'theme' },
  { label: t('Adicionar aos favoritos'), action: 'pin' },
]

const AFTER_LIST: Item[] = [
  { label: t('Exportar conversa'), action: 'local', local: 'export' },
  { label: t('Fechar conversa'), action: 'local', local: 'close' },
]

const LAST: Item[] = [
  { label: t('Denunciar'), action: 'local', local: 'report' },
  { label: t('Marcar como não lida'), action: 'unread' },
  { label: t('Limpar conversa'), action: 'clear' },
  { label: t('Bloquear'), said: t('Bloquear contato'), action: 'block' },
]

/** The "⋮" menu at the top of an open chat. */
export function ThreadMenu({
  locked,
  onRun,
  onAddToList,
  onCall,
}: {
  locked: boolean
  onRun: MenuRun
  onAddToList: () => void
  onCall: (video: boolean) => void
}) {
  const lockLabel = locked ? t('Destravar conversa') : t('Travar conversa')
  const buttons = (items: Item[]) =>
    items.map((item) => (
      <button key={item.label} type="button" onClick={() => onRun(item.said ?? item.label, item.action, item.detail, item.local)}>
        {item.label}
      </button>
    ))
  return (
    <div className="thread-menu" role="menu">
      {buttons(BEFORE_LIST)}
      {buttons([{ label: lockLabel, action: 'local', local: 'lock' }])}
      {buttons(AFTER_LOCK)}
      <button type="button" onClick={onAddToList}>
        {t('Adicionar à lista')}
      </button>
      {buttons(AFTER_LIST)}
      <button type="button" onClick={() => onCall(false)}>
        {t('Chamada de voz')}
      </button>
      <button type="button" onClick={() => onCall(true)}>
        {t('Chamada de vídeo')}
      </button>
      {buttons(LAST)}
    </div>
  )
}
