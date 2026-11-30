import type { LOCAL_NOTES } from '../commands'
import type { CommandAction } from '../types'

export type MenuRun = (label: string, action: CommandAction | 'local', detail?: string, local?: keyof typeof LOCAL_NOTES) => void

/** label shown on the button, then what `onRun` gets. `said` is the text logged in the assistant when it differs. */
type Item = { label: string; said?: string; action: CommandAction | 'local'; detail?: string; local?: keyof typeof LOCAL_NOTES }

const BEFORE_LIST: Item[] = [
  { label: 'Dados do contato', action: 'local', local: 'info' },
  { label: 'Pesquisar', action: 'local', local: 'search' },
  { label: 'Selecionar mensagens', action: 'local', local: 'select' },
  { label: 'Silenciar por 8 horas', action: 'mute', detail: '8h' },
  { label: 'Silenciar por 1 semana', action: 'mute', detail: '1w' },
  { label: 'Silenciar sempre', said: 'Silenciar notificações', action: 'mute', detail: 'forever' },
  { label: 'Ativar notificações', action: 'unmute' },
  { label: 'Temporárias: 24 horas', said: 'Mensagens temporárias: 24 horas', action: 'disappearing', detail: '86400' },
  { label: 'Temporárias: 7 dias', said: 'Mensagens temporárias: 7 dias', action: 'disappearing', detail: '604800' },
  { label: 'Temporárias: 90 dias', said: 'Mensagens temporárias: 90 dias', action: 'disappearing', detail: '7776000' },
  { label: 'Desligar temporárias', said: 'Desligar mensagens temporárias', action: 'disappearing', detail: '0' },
  { label: 'Arquivar', said: 'Arquivar conversa', action: 'archive' },
  { label: 'Desarquivar', said: 'Desarquivar conversa', action: 'unarchive' },
]

const AFTER_LOCK: Item[] = [
  { label: 'Tema da conversa', action: 'local', local: 'theme' },
  { label: 'Adicionar aos favoritos', action: 'pin' },
]

const AFTER_LIST: Item[] = [
  { label: 'Exportar conversa', action: 'local', local: 'export' },
  { label: 'Fechar conversa', action: 'local', local: 'close' },
]

const LAST: Item[] = [
  { label: 'Denunciar', action: 'local', local: 'report' },
  { label: 'Marcar como não lida', action: 'unread' },
  { label: 'Limpar conversa', action: 'clear' },
  { label: 'Bloquear', said: 'Bloquear contato', action: 'block' },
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
  const lockLabel = locked ? 'Destravar conversa' : 'Travar conversa'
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
        Adicionar à lista
      </button>
      {buttons(AFTER_LIST)}
      <button type="button" onClick={() => onCall(false)}>
        Chamada de voz
      </button>
      <button type="button" onClick={() => onCall(true)}>
        Chamada de vídeo
      </button>
      {buttons(LAST)}
    </div>
  )
}
