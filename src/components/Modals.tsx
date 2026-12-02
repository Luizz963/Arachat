import { useState } from 'react'
import { t } from '../i18n'
import type { Store } from '../messageActions'

/** "Nova conversa": open a chat by phone number. */
export function NewChatModal({ openNumber, onClose }: { openNumber: Store['openNumber']; onClose: () => void }) {
  const [phone, setPhone] = useState('')
  const [error, setError] = useState('')
  return (
    <form
      className="modal"
      onSubmit={(event) => {
        event.preventDefault()
        openNumber(phone)
          .then(onClose)
          .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : t('Número inválido')))
      }}
    >
      <strong>{t('Nova conversa')}</strong>
      <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder={t('Número com DDI e DDD')} autoFocus />
      {error ? <em>{error}</em> : null}
      <div>
        <button type="button" onClick={onClose}>
          {t('Cancelar')}
        </button>
        <button type="submit">{t('Abrir')}</button>
      </div>
    </form>
  )
}

/** Creates the 4-digit PIN and locks the app. */
export function LockSetupModal({ lockApp, onClose }: { lockApp: Store['lockApp']; onClose: () => void }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  return (
    <form
      className="modal"
      onSubmit={(event) => {
        event.preventDefault()
        if (!lockApp(pin)) {
          setError(t('Use 4 dígitos. Se já existe um PIN, ele precisa ser o mesmo.'))
          return
        }
        onClose()
      }}
    >
      <strong>{t('Travar o Arachat')}</strong>
      <input
        value={pin}
        onChange={(event) => {
          setPin(event.target.value.replace(/\D/g, '').slice(0, 4))
          setError('')
        }}
        inputMode="numeric"
        placeholder={t('Crie um PIN de 4 dígitos')}
        autoFocus
      />
      {error ? <em>{error}</em> : null}
      <div>
        <button type="button" onClick={onClose}>
          {t('Cancelar')}
        </button>
        <button type="submit">{t('Travar')}</button>
      </div>
    </form>
  )
}
