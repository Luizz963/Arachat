import { useEffect, useRef, useState } from 'react'
import { CommandChat } from './components/CommandChat'
import { ChatPanel } from './components/ChatPanel'
import { Login } from './components/Login'
import { PetSpider, shake, stillMotion, type SpiderHandle } from './Spider'
import { DEMO, DEMO_AI } from './api'
import { t } from './i18n'
import { LanguageSwitch } from './components/LanguageSwitch'
import { usePhone } from './layout'
import { StoreProvider, useStore } from './store'

function AppLock() {
  const { appLocked, unlockApp, unlockPin } = useStore()
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [opening, setOpening] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const spider = useRef<SpiderHandle>(null)
  if (!appLocked) return null
  return (
    <form
      className="app-lock"
      onSubmit={(event) => {
        event.preventDefault()
        if (opening) return
        if (!unlockPin(pin)) {
          setError(t('PIN errado. Confira e tente de novo.'))
          shake(field.current)
          spider.current?.blink()
          return
        }
        // Right PIN: the spider hops happy and sends hearts, then the app opens.
        setError('')
        setOpening(true)
        spider.current?.hop(26)
        spider.current?.wiggle()
        spider.current?.hearts()
        window.setTimeout(() => {
          unlockApp(pin)
          setPin('')
          setOpening(false)
        }, stillMotion() ? 0 : 700)
      }}
    >
      <PetSpider ref={spider} size={88} />
      <strong>{t('Arachat travado')}</strong>
      <input
        ref={field}
        className={error ? 'is-bad' : opening ? 'is-ok' : ''}
        value={pin}
        onChange={(event) => {
          setPin(event.target.value.replace(/\D/g, '').slice(0, 4))
          setError('')
        }}
        inputMode="numeric"
        autoFocus
        aria-label={t('PIN de 4 dígitos')}
        placeholder={t('PIN de 4 dígitos')}
      />
      {error ? <em role="alert">{error}</em> : null}
      <button type="submit">{t('Abrir')}</button>
    </form>
  )
}

/**
 * Asks before anything that changes your chats for real (send, delete, rename…). A centered dialog
 * over a dimmed screen: the old thin bar at the bottom was easy to miss, so sends silently waited.
 */
function ConfirmBar() {
  const { pendingCommand, confirmPending, cancelPending } = useStore()
  // Focus the dialog, not the Confirmar button: a quick double Enter must not confirm unread.
  const dialogRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!pendingCommand) return
    dialogRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancelPending()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pendingCommand, cancelPending])
  if (!pendingCommand) return null
  return (
    <div className="confirm-overlay" onClick={cancelPending}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-text"
        onClick={(event) => event.stopPropagation()}
      >
        <strong id="confirm-title">{t('Confirmar')}</strong>
        <p id="confirm-text">{pendingCommand.label}</p>
        <span className="confirm-note">{pendingCommand.danger ? t('Não dá para desfazer.') : t('Isso muda suas conversas de verdade.')}</span>
        <div className="confirm-actions">
          <button type="button" className="confirm-cancel" onClick={cancelPending}>
            {t('Cancelar')}
          </button>
          <button type="button" className={pendingCommand.danger ? 'confirm-danger' : 'confirm-ok'} onClick={confirmPending}>
            {pendingCommand.danger || t('Confirmar')}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Online demo only: tells visitors the chats are invented and points to the code. */
function DemoBanner() {
  return (
    <p className="demo-banner">
      <strong>{t('Demonstração')}</strong>
      <span>
        {DEMO_AI
          ? t('Conversas inventadas, no seu navegador. O Assistente usa o Google Gemini: não escreva dados pessoais. Experimente “vê o que o Bruno perguntou e responde que topo”.')
          : t('Conversas inventadas: tudo roda no seu navegador e nada é enviado. Experimente “manda oi pra Ana” no Assistente.')}
      </span>
      <a href="https://github.com/Luizz963/Arachat" target="_blank" rel="noreferrer noopener">
        {t('Ver o código no GitHub')}
      </a>
      <LanguageSwitch />
    </p>
  )
}

/** The sign-in screens until someone signs in on this browser, then the app. */
function Screens() {
  const { session, assistantOpen, phoneView } = useStore()
  const phone = usePhone()
  if (!session) return <Login />
  // On a phone the Assistente is one of the screens (src/styles/phone.css shows one at a time).
  // It stays mounted there, so a request still running isn't lost when you look at a chat.
  return (
    <div className={`app view-${phoneView} ${assistantOpen ? '' : 'no-assistant'}`}>
      <ChatPanel />
      {assistantOpen || phone ? <CommandChat /> : null}
      <ConfirmBar />
      <AppLock />
    </div>
  )
}

export function App() {
  return (
    <StoreProvider>
      {DEMO ? (
        <div className="demo-shell">
          <DemoBanner />
          <Screens />
        </div>
      ) : (
        <Screens />
      )}
    </StoreProvider>
  )
}
