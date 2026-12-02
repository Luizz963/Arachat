import { useEffect, useState } from 'react'
import { t } from '../i18n'
import type { Store } from '../messageActions'
import type { CommandFile } from '../types'

type StatusItem = Awaited<ReturnType<Store['loadStatuses']>>[number]

/** Reads a picked image as base64, the way the server expects files. */
function readImage(picked: File): Promise<CommandFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const comma = result.indexOf(',')
      resolve({ name: picked.name, mimetype: picked.type || 'image/jpeg', data: comma >= 0 ? result.slice(comma + 1) : result })
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(picked)
  })
}

/** The Status side panel: post a text or photo status and see the others. */
export function StatusPanel({
  loadStatuses,
  postStatus,
  onClose,
}: {
  loadStatuses: Store['loadStatuses']
  postStatus: Store['postStatus']
  onClose: () => void
}) {
  const [statuses, setStatuses] = useState<StatusItem[]>([])
  const [text, setText] = useState('')
  const [file, setFile] = useState<CommandFile | null>(null)
  const [note, setNote] = useState('')

  useEffect(() => {
    void loadStatuses().then(setStatuses)
  }, [loadStatuses])

  async function publish() {
    if (!text.trim() && !file) return
    try {
      setNote(await postStatus(text, file ?? undefined))
      setText('')
      setFile(null)
      setStatuses(await loadStatuses())
    } catch (error) {
      setNote(error instanceof Error ? error.message : t('Falha ao publicar'))
    }
  }

  return (
    <aside className="status-panel">
      <header>
        <strong>{t('Status')}</strong>
        <button type="button" onClick={onClose}>
          {t('Fechar')}
        </button>
      </header>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void publish()
        }}
      >
        <input value={text} onChange={(event) => setText(event.target.value)} placeholder={t('Texto do status')} />
        <label className="text-btn">
          {t('Foto')}
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => {
              const picked = event.target.files?.[0]
              event.target.value = ''
              if (!picked) return
              readImage(picked)
                .then(setFile)
                .catch(() => setNote(t('Não deu para ler essa imagem.')))
            }}
          />
        </label>
        {file ? <img className="status-preview" src={`data:${file.mimetype};base64,${file.data}`} alt="" /> : null}
        <button type="submit">{t('Publicar')}</button>
      </form>
      {note ? <p>{note}</p> : null}
      {statuses.length === 0 ? <p>{t('Nenhum status carregado.')}</p> : null}
      {statuses.map((item) => (
        <article key={item.id}>
          <strong>{item.name}</strong>
          <span>{item.text || t('Status sem texto')}</span>
        </article>
      ))}
    </aside>
  )
}
