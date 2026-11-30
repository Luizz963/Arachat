import { useEffect, useRef, useState } from 'react'
import { CommandChat } from './components/CommandChat'
import { ChatPanel } from './components/ChatPanel'
import { PetSpider, shake, stillMotion, type SpiderHandle } from './Spider'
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
          setError('PIN errado. Confira e tente de novo.')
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
      <strong>Arachat travado</strong>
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
        aria-label="PIN de 4 dígitos"
        placeholder="PIN de 4 dígitos"
      />
      {error ? <em role="alert">{error}</em> : null}
      <button type="submit">Abrir</button>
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
        <strong id="confirm-title">Confirmar</strong>
        <p id="confirm-text">{pendingCommand.label}</p>
        <span className="confirm-note">{pendingCommand.danger ? 'Não dá para desfazer.' : 'Isso muda suas conversas de verdade.'}</span>
        <div className="confirm-actions">
          <button type="button" className="confirm-cancel" onClick={cancelPending}>
            Cancelar
          </button>
          <button type="button" className={pendingCommand.danger ? 'confirm-danger' : 'confirm-ok'} onClick={confirmPending}>
            {pendingCommand.danger || 'Confirmar'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function App() {
  return (
    <StoreProvider>
      <div className="app">
        <ChatPanel />
        <CommandChat />
        <ConfirmBar />
        <AppLock />
      </div>
    </StoreProvider>
  )
}
