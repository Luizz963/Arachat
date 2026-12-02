import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { COUNTRIES, formatInternational, formatNational, isCountry, phoneDigits, type CountryCode } from '../../server/phone.ts'
import { DEMO, request } from '../api'
import { language, t } from '../i18n'
import type { Session } from '../session'
import { PetSpider, shake, stillMotion, type SpiderHandle } from '../Spider'
import { useStore } from '../store'
import { LanguageSwitch } from './LanguageSwitch'

/**
 * Sign-in, as designed on the "Centralizado" board: welcome → phone number → 6-digit code →
 * profile. Everything is centered, and each field's name sits on its border.
 */

type Step = 'welcome' | 'phone' | 'code' | 'profile'

const RESEND_SECONDS = 45

const COUNTRY_NAMES: Record<CountryCode, string> = { BR: t('Brasil'), PT: t('Portugal'), US: t('Estados Unidos') }

/** The browser's country when we know it (en-US → US, pt-PT → PT), else Brazil, or the US in English. */
function startingCountry(): CountryCode {
  const region = (typeof navigator === 'undefined' ? '' : navigator.language).split('-')[1]?.toUpperCase() || ''
  if (isCountry(region)) return region
  return language() === 'en' ? 'US' : 'BR'
}

/** A field with its name on the border (the label floats over the top line). */
function Field({ label, children, error }: { label: string; children: (id: string) => ReactNode; error?: string }) {
  const id = useId()
  return (
    <div className={`login-field ${error ? 'is-bad' : ''}`}>
      {children(id)}
      <label htmlFor={id}>{label}</label>
      {error ? <em role="alert">{error}</em> : null}
    </div>
  )
}

/** Shrinks a picked photo to a 256 px square JPEG, so it fits in the browser's storage. */
function squarePhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const side = Math.min(img.width, img.height)
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 256
      canvas.getContext('2d')?.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg', 0.85))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error(t('Não deu para abrir essa imagem')))
    }
    img.src = url
  })
}

function ChatIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path d="M4 6h16v11H8l-4 3V6Z" />
      <path d="M9 11.5h.01M12 11.5h.01M15 11.5h.01" />
    </svg>
  )
}

export function Login() {
  const { signIn } = useStore()
  const [step, setStep] = useState<Step>('welcome')
  const [country, setCountry] = useState<CountryCode>(startingCountry)
  const [phone, setPhone] = useState('')
  const [remember, setRemember] = useState(true)
  const [fullPhone, setFullPhone] = useState('')
  const [devCode, setDevCode] = useState('')
  const [code, setCode] = useState('')
  const [resendIn, setResendIn] = useState(0)
  const [name, setName] = useState('')
  const [about, setAbout] = useState('')
  const [photo, setPhoto] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const spider = useRef<SpiderHandle>(null)
  const codeField = useRef<HTMLInputElement>(null)
  const phoneLabel = formatInternational(country, phone)

  // The "Reenviar SMS" countdown.
  useEffect(() => {
    if (step !== 'code' || resendIn <= 0) return
    const timer = window.setTimeout(() => setResendIn((left) => left - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [step, resendIn])

  function go(next: Step) {
    setError('')
    setStep(next)
  }

  async function sendCode() {
    if (busy) return
    setBusy(true)
    setError('')
    const res = await request<{ phone?: string; devCode?: string }>('auth:request-code', { country, phone }, 15_000)
    setBusy(false)
    if (!res.ok || !res.phone) {
      setError(res.error || t('Não deu para mandar o código'))
      return
    }
    setFullPhone(res.phone)
    setDevCode(res.devCode || '')
    setCode('')
    setResendIn(RESEND_SECONDS)
    go('code')
  }

  async function checkCode(value: string) {
    if (busy) return
    setBusy(true)
    const res = await request('auth:verify', { phone: fullPhone, code: value }, 15_000)
    if (!res.ok) {
      setBusy(false)
      setError(res.error || t('Código errado'))
      shake(codeField.current)
      spider.current?.blink()
      return
    }
    // Right code: the spider hops happy and sends hearts, then the profile step.
    setError('')
    spider.current?.hop(26)
    spider.current?.hearts()
    window.setTimeout(() => {
      setBusy(false)
      go('profile')
    }, stillMotion() ? 0 : 700)
  }

  async function finish() {
    if (busy) return
    if (!name.trim()) {
      setError(t('Digite seu nome'))
      return
    }
    setBusy(true)
    const session: Session = { phone: fullPhone, phoneLabel, name: name.trim(), about: about.trim() || undefined, photo: photo || undefined }
    const res = await request('auth:profile', { name: session.name, about: session.about, photo: session.photo, phone: session.phone }, 15_000)
    setBusy(false)
    if (!res.ok) {
      setError(res.error || t('Não deu para salvar o perfil'))
      return
    }
    signIn(session, remember)
  }

  return (
    <main className="login">
      <div className={`login-card step-${step}`} key={step}>
        {step === 'welcome' ? (
          <>
            <PetSpider ref={spider} size={140} />
            <h1 className="login-brand">Arachat</h1>
            <p>{t('Suas conversas, com um assistente que faz as coisas por você.')}</p>
            <button type="button" className="login-main" onClick={() => go('phone')}>
              {t('Entrar com meu número')}
            </button>
            <LanguageSwitch className="login-lang" />
          </>
        ) : null}

        {step === 'phone' ? (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void sendCode()
            }}
          >
            <PetSpider ref={spider} size={88} />
            <h1>{t('Entre no Arachat')}</h1>
            <p>{t('Confirme o país e digite seu número de telefone.')}</p>
            <div className="login-fields">
              <Field label={t('País')}>
                {(id) => (
                  <select
                    id={id}
                    value={country}
                    onChange={(event) => {
                      if (!isCountry(event.target.value)) return
                      setCountry(event.target.value)
                      setPhone('')
                      setError('')
                    }}
                  >
                    {Object.entries(COUNTRIES).map(([code, item]) => (
                      <option key={code} value={code}>
                        {COUNTRY_NAMES[code as CountryCode]} (+{item.dial})
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label={t('Número de telefone')} error={error}>
                {(id) => (
                  <input
                    id={id}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel-national"
                    autoFocus
                    value={formatNational(country, phone)}
                    placeholder={COUNTRIES[country].example}
                    onChange={(event) => {
                      const next = phoneDigits(country, event.target.value)
                      // Backspace over a "(", ")", " " or "-" removes the digit before it.
                      const shrank = event.target.value.length < formatNational(country, phone).length
                      setPhone(shrank && next === phone ? phone.slice(0, -1) : next)
                      setError('')
                    }}
                  />
                )}
              </Field>
              <label className="login-check">
                <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
                {t('Continuar conectado neste aparelho')}
              </label>
            </div>
            {DEMO ? <p className="login-hint">{t('Na demonstração, qualquer número com o tamanho certo serve.')}</p> : null}
            <button type="submit" className="login-main" disabled={busy}>
              {busy ? t('Enviando...') : t('Avançar')}
            </button>
            <button type="button" className="login-back" onClick={() => go('welcome')}>
              {t('Voltar')}
            </button>
          </form>
        ) : null}

        {step === 'code' ? (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (code.length === 6) void checkCode(code)
            }}
          >
            <PetSpider ref={spider} size={88} />
            <div className="login-number">
              <h1>{phoneLabel}</h1>
              <button type="button" aria-label={t('Mudar o número')} onClick={() => go('phone')}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
                </svg>
              </button>
            </div>
            <p>{t('Mandamos um SMS com o código. Digite os 6 números abaixo.')}</p>
            <div className="login-fields">
              <Field label={t('Código')} error={error}>
                {(id) => (
                  <input
                    id={id}
                    ref={codeField}
                    className="login-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    maxLength={6}
                    placeholder="······"
                    value={code}
                    onChange={(event) => {
                      const value = event.target.value.replace(/\D/g, '').slice(0, 6)
                      setCode(value)
                      setError('')
                      // Six digits: check right away, like the phone apps do.
                      if (value.length === 6) void checkCode(value)
                    }}
                  />
                )}
              </Field>
            </div>
            {devCode ? (
              <div className="login-sms" role="status">
                <ChatIcon />
                <span>
                  {t('Ainda não há SMS de verdade. Seu código é')} <strong>{devCode.replace(/(\d{3})(\d{3})/, '$1 $2')}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCode(devCode)
                    void checkCode(devCode)
                  }}
                >
                  {t('Usar')}
                </button>
              </div>
            ) : null}
            {resendIn > 0 ? (
              <span className="login-resend">{t('Reenviar SMS em {time}', { time: `0:${String(resendIn).padStart(2, '0')}` })}</span>
            ) : (
              <button type="button" className="login-back" onClick={() => void sendCode()} disabled={busy}>
                {t('Reenviar SMS')}
              </button>
            )}
          </form>
        ) : null}

        {step === 'profile' ? (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void finish()
            }}
          >
            <label className="login-photo" aria-label={photo ? t('Trocar a foto') : t('Adicionar foto')}>
              {photo ? (
                <img src={photo} alt="" />
              ) : (
                <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                  <circle cx="12" cy="9" r="4" />
                  <path d="M4.5 20c1-3.8 4-6 7.5-6s6.5 2.2 7.5 6" />
                </svg>
              )}
              <span className="login-photo-badge" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.3-2h5.2l1.3 2h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-8Z" />
                  <circle cx="12" cy="12.5" r="3" />
                </svg>
              </span>
              <input
                type="file"
                accept="image/*"
                onChange={(event) => {
                  const picked = event.target.files?.[0]
                  event.target.value = ''
                  if (!picked) return
                  squarePhoto(picked)
                    .then(setPhoto)
                    .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : t('Não deu para abrir essa imagem')))
                }}
              />
            </label>
            <h1>{t('Seu perfil')}</h1>
            <p>{t('Coloque seu nome e uma foto. Quem conversa com você vai ver.')}</p>
            <div className="login-fields">
              <Field label={t('Nome')} error={error}>
                {(id) => (
                  <input
                    id={id}
                    type="text"
                    autoComplete="name"
                    autoFocus
                    maxLength={40}
                    placeholder={t('Como você quer aparecer')}
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value)
                      setError('')
                    }}
                  />
                )}
              </Field>
              <Field label={t('Recado (opcional)')}>
                {(id) => <input id={id} type="text" maxLength={140} placeholder={t('Disponível')} value={about} onChange={(event) => setAbout(event.target.value)} />}
              </Field>
            </div>
            <button type="submit" className="login-main" disabled={busy}>
              {busy ? t('Salvando...') : t('Pronto')}
            </button>
          </form>
        ) : null}
      </div>
    </main>
  )
}
