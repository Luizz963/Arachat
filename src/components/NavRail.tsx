import { useEffect, useState, type ReactNode } from 'react'
import { connectionOf } from '../connection'
import { t } from '../i18n'
import { LockIcon, LogoutIcon, MessageIcon, SparkleIcon, StatusIcon } from '../icons'
import { Spider } from '../Spider'
import { useStore } from '../store'
import { Avatar } from './Avatar'
import { LanguageSwitch } from './LanguageSwitch'

function RailButton({
  label,
  active = false,
  pressed,
  badge = 0,
  onClick,
  children,
}: {
  label: string
  active?: boolean
  /** For toggles (the Assistente button): whether it's switched on. */
  pressed?: boolean
  badge?: number
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={`rail-btn ${active ? 'is-on' : ''}`}
      aria-label={badge ? `${label} (${badge})` : label}
      aria-pressed={pressed}
      title={label}
      onClick={onClick}
    >
      {children}
      {badge ? <b className="rail-badge">{badge > 99 ? '99+' : badge}</b> : null}
    </button>
  )
}

/**
 * The slim bar on the far left, like WhatsApp's: chats, status and the Assistente on top;
 * lock and my profile (with "Sair") at the bottom.
 */
export function NavRail({
  unreadChats,
  onChats,
  onStatus,
  onLock,
}: {
  /** How many chats have unread messages. */
  unreadChats: number
  onChats: () => void
  onStatus: () => void
  onLock: () => void
}) {
  const { me, photos, session, status, online, assistantOpen, setAssistantOpen, logout } = useStore()
  const [menuOpen, setMenuOpen] = useState(false)
  const connection = connectionOf(status, online)
  const ready = status === 'ready'
  const name = me?.name ?? session?.name ?? 'Arachat'
  const picture = { initials: me?.initials ?? 'AR', color: '#2e8bff', photo: me ? photos[me.id] : undefined }

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])

  return (
    <nav className="rail" aria-label={t('Menu principal')}>
      <span className="rail-logo">
        <Spider size={36} shape="tile" label="Arachat" />
      </span>
      <RailButton label={t('Conversas')} active badge={unreadChats} onClick={onChats}>
        <MessageIcon size={22} />
      </RailButton>
      <RailButton label={t('Status')} onClick={onStatus}>
        <StatusIcon size={22} />
      </RailButton>
      <RailButton
        label={assistantOpen ? t('Esconder o Assistente') : t('Mostrar o Assistente')}
        active={assistantOpen}
        pressed={assistantOpen}
        onClick={() => setAssistantOpen(!assistantOpen)}
      >
        <SparkleIcon size={22} />
      </RailButton>

      <span className="rail-gap" />

      {ready ? (
        <RailButton label={t('Travar o Arachat')} onClick={onLock}>
          <LockIcon size={22} />
        </RailButton>
      ) : null}
      <button
        type="button"
        className="rail-me"
        aria-label={t('Seu perfil: {name}, {status}', { name, status: connection.label })}
        aria-expanded={menuOpen}
        title={`${name} · ${connection.label}`}
        onClick={() => setMenuOpen((open) => !open)}
      >
        <Avatar contact={picture} size={36} />
        <i className={`rail-dot is-${connection.key}`} aria-hidden="true" />
      </button>

      {menuOpen ? (
        <>
          <button type="button" className="scrim" aria-label={t('Fechar o menu')} onClick={() => setMenuOpen(false)} />
          <div className="rail-menu" role="menu" aria-label={t('Seu perfil')}>
            <div className="rail-menu-me">
              <Avatar contact={picture} size={48} />
              <div>
                <strong>{name}</strong>
                {session?.phoneLabel ? <span>{session.phoneLabel}</span> : null}
                <span className={`rail-menu-status is-${connection.key}`}>
                  <i aria-hidden="true" />
                  {connection.label}
                </span>
              </div>
            </div>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false)
                logout()
              }}
            >
              <LogoutIcon size={18} />
              {t('Sair')}
            </button>
            <div className="rail-menu-lang">
              <span>{t('Idioma')}</span>
              <LanguageSwitch />
            </div>
          </div>
        </>
      ) : null}
    </nav>
  )
}
