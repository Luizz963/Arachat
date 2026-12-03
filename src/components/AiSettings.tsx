import { useEffect, useRef, useState } from 'react'
import { DEMO, request, socket } from '../api'
import { t } from '../i18n'
import { CloseIcon } from '../icons'

export type AiProvider = 'off' | 'gemini' | 'ollama' | 'custom'
/** `ready`: the assistant can use an AI right now (for Ollama: it is installed and answering). */
export type AiSettingsView = { provider: AiProvider; model: string; baseUrl: string; hasKey: boolean; keyHint: string; ready?: boolean }

const GEMINI_KEY_PAGE = 'https://aistudio.google.com/apikey'

export function aiLabel(settings: AiSettingsView | null) {
  if (!settings) return t('IA')
  if (settings.provider === 'off') return t('IA desligada')
  if (settings.provider === 'gemini') return settings.hasKey ? t('IA: Gemini') : t('IA: falta a chave')
  // With nothing set up the app only looks for Ollama, so say "Sem IA" unless it really answered.
  if (settings.provider === 'ollama') return settings.ready ? t('IA: Ollama') : t('Sem IA')
  return t('IA: outro serviço')
}

/** Which option the dialog opens on: "Sem IA" when Ollama is only a guess that didn't answer. */
function shownProvider(settings: AiSettingsView | null): AiProvider {
  if (!settings) return 'off'
  return settings.provider === 'ollama' && settings.ready === false ? 'off' : settings.provider
}

/** Current AI settings from the server, kept fresh when they change (in this tab or another). */
export function useAiSettings() {
  const [settings, setSettings] = useState<AiSettingsView | null>(null)
  useEffect(() => {
    const load = () => {
      void request<{ settings?: AiSettingsView }>('ai-settings:get', undefined, 10_000).then((res) => {
        if (res.settings) setSettings(res.settings)
      })
    }
    load()
    socket.on('connect', load)
    socket.on('ai-settings', setSettings)
    return () => {
      socket.off('connect', load)
      socket.off('ai-settings', setSettings)
    }
  }, [])
  return [settings, setSettings] as const
}

const ALL_OPTIONS: { id: AiProvider; title: string; text: string }[] = [
  { id: 'off', title: t('Sem IA'), text: t('Só as regras do app. Rápido, grátis, e nada sai do seu computador.') },
  { id: 'gemini', title: 'Gemini (Google)', text: t('Entende pedidos mais livres. Precisa de uma chave do Google AI Studio.') },
  { id: 'ollama', title: t('Ollama (neste computador)'), text: t('Grátis e privado. Precisa do Ollama instalado e de um computador mais forte.') },
  { id: 'custom', title: t('Outro serviço'), text: t('Qualquer serviço compatível com a API da OpenAI.') },
]
// A web page can only reach Gemini, so the online demo offers just that (with the visitor's key).
const OPTIONS = DEMO ? ALL_OPTIONS.filter((option) => option.id === 'off' || option.id === 'gemini') : ALL_OPTIONS

type Note = { kind: 'ok' | 'error'; text: string } | null

export function AiSettingsDialog({
  settings,
  onClose,
  onSaved,
}: {
  settings: AiSettingsView | null
  onClose: () => void
  onSaved: (settings: AiSettingsView) => void
}) {
  const [provider, setProvider] = useState<AiProvider>(shownProvider(settings))
  const [key, setKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [model, setModel] = useState(settings?.model ?? '')
  const [baseUrl, setBaseUrl] = useState(settings?.baseUrl ?? '')
  const [busy, setBusy] = useState<'test' | 'save' | null>(null)
  const [note, setNote] = useState<Note>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  // Focus once when it opens (not on every render, or typing would lose the cursor).
  useEffect(() => {
    dialogRef.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // The model typed for one service means nothing for another.
  function pick(next: AiProvider) {
    setProvider(next)
    setNote(null)
    setKey('')
    setModel(next === settings?.provider ? settings.model : '')
    setBaseUrl(next === 'custom' ? settings?.baseUrl ?? '' : '')
  }

  const form = { provider, key, model, baseUrl }
  const savedGeminiKey = settings?.provider === 'gemini' && settings.hasKey
  const keyWillBeErased = savedGeminiKey && (provider === 'ollama' || provider === 'custom')
  const keepingKey = settings?.hasKey && settings.provider === provider && !key

  async function test() {
    setBusy('test')
    setNote(null)
    const res = await request<{ model?: string }>('ai-settings:test', form, 150_000)
    setBusy(null)
    setNote(res.ok ? { kind: 'ok', text: t('Funcionou! Modelo: {model}.', { model: res.model ?? '' }) } : { kind: 'error', text: res.error || t('Não funcionou.') })
  }

  async function save() {
    setBusy('save')
    setNote(null)
    const res = await request<{ settings?: AiSettingsView }>('ai-settings:save', form, 15_000)
    setBusy(null)
    if (!res.ok || !res.settings) {
      setNote({ kind: 'error', text: res.error || t('Não deu para salvar.') })
      return
    }
    onSaved(res.settings)
    onClose()
  }

  async function eraseKey() {
    if (!window.confirm(t('Apagar a chave salva neste computador? A IA fica desligada.'))) return
    setBusy('save')
    const res = await request<{ settings?: AiSettingsView }>('ai-settings:save', { clearKey: true }, 15_000)
    setBusy(null)
    if (!res.ok || !res.settings) {
      setNote({ kind: 'error', text: res.error || t('Não deu para apagar.') })
      return
    }
    onSaved(res.settings)
    setProvider('off')
    setKey('')
    setNote({ kind: 'ok', text: t('Chave apagada. A IA está desligada.') })
  }

  const needsKey = provider === 'gemini' || provider === 'custom'

  return (
    <div className="confirm-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        className="confirm-dialog ai-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="ai-head">
          <strong id="ai-title">{t('Inteligência artificial')}</strong>
          <button type="button" className="icon-btn ai-close" aria-label={t('Fechar')} onClick={onClose}>
            <CloseIcon size={14} />
          </button>
        </div>
        <p className="ai-intro">
          {t('Os comandos normais (tipo “manda oi pra Ana”) funcionam sem IA. Com a IA, a Fofa entende pedidos livres e com várias partes, e lê as conversas antes de agir.')}
        </p>

        <fieldset className="ai-options">
          <legend className="sr-only">{t('Qual IA usar')}</legend>
          {OPTIONS.map((option) => (
            <label key={option.id} className={`ai-option ${provider === option.id ? 'is-on' : ''}`}>
              <input type="radio" name="ai-provider" checked={provider === option.id} onChange={() => pick(option.id)} />
              <span>
                <strong>{option.title}</strong>
                <small>{option.text}</small>
              </span>
            </label>
          ))}
        </fieldset>

        {provider === 'custom' ? (
          <label className="ai-field">
            <span>{t('Endereço do serviço')}</span>
            <input
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder={t('https://api.exemplo.com/v1')}
              spellCheck={false}
              autoComplete="off"
            />
          </label>
        ) : null}

        {needsKey ? (
          <label className="ai-field">
            <span>
              {t('Chave da API')} {provider === 'custom' ? t('(se o serviço pedir)') : ''}
              {provider === 'gemini' ? (
                <a href={GEMINI_KEY_PAGE} target="_blank" rel="noreferrer">
                  {t('Criar uma chave')}
                </a>
              ) : null}
            </span>
            <span className="ai-key">
              <input
                type={showKey ? 'text' : 'password'}
                value={key}
                onChange={(event) => setKey(event.target.value)}
                placeholder={keepingKey ? t('Chave salva ({hint}). Deixe vazio para manter.', { hint: settings?.keyHint ?? '' }) : t('Cole a chave aqui')}
                spellCheck={false}
                autoComplete="off"
              />
              <button type="button" onClick={() => setShowKey((value) => !value)}>
                {showKey ? t('Ocultar') : t('Mostrar')}
              </button>
            </span>
          </label>
        ) : null}

        {provider !== 'off' && !DEMO ? (
          <label className="ai-field">
            <span>{provider === 'custom' ? t('Modelo') : t('Modelo (opcional)')}</span>
            <input
              value={model}
              onChange={(event) => setModel(event.target.value)}
              placeholder={
                provider === 'gemini'
                  ? 'gemini-3.5-flash-lite'
                  : provider === 'ollama'
                    ? t('Vazio: usa o primeiro modelo instalado')
                    : t('Nome do modelo no serviço')
              }
              spellCheck={false}
              autoComplete="off"
            />
          </label>
        ) : null}

        {keyWillBeErased ? <p className="ai-warn">{t('A chave do Gemini salva será apagada ao salvar.')}</p> : null}

        <p className="confirm-note">
          {provider === 'off' || provider === 'ollama'
            ? t('Nada sai do seu computador.')
            : DEMO
              ? t('Use a SUA chave: ela fica só nesta aba do navegador e some quando você a fecha. Os pedidos vão direto do seu navegador para o Google, junto com as conversas inventadas que a Fofa ler.')
              : t('A chave fica só neste computador, no arquivo .env. Quando a IA é usada, o seu pedido e as conversas que a Fofa ler para responder vão para o serviço escolhido.')}
        </p>

        {note ? (
          <p className={`ai-note is-${note.kind}`} role={note.kind === 'error' ? 'alert' : 'status'}>
            {note.text}
          </p>
        ) : null}

        <div className="confirm-actions ai-actions">
          {settings?.hasKey ? (
            <button type="button" className="confirm-cancel ai-erase" onClick={() => void eraseKey()} disabled={busy !== null}>
              {t('Apagar chave')}
            </button>
          ) : null}
          {provider !== 'off' ? (
            <button type="button" className="confirm-cancel" onClick={() => void test()} disabled={busy !== null}>
              {busy === 'test' ? t('Testando...') : t('Testar')}
            </button>
          ) : null}
          <button type="button" className="confirm-ok" onClick={() => void save()} disabled={busy !== null}>
            {busy === 'save' ? t('Salvando...') : t('Salvar')}
          </button>
        </div>
      </div>
    </div>
  )
}
