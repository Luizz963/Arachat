import { useMemo, useState } from 'react'
import { colorFor, initialsOf } from '../format'
import { CloseIcon, SearchIcon } from '../icons'
import { t } from '../i18n'
import type { Store } from '../messageActions'
import { WebLoader } from '../Spider'
import type { ChatProfile, Contact, LibraryItem, Participant } from '../types'
import { Avatar } from './Avatar'
import { MessageText } from './MessageText'

/** The side panel with a contact's or group's data: about, media, members and group actions. */
export function InfoPanel({
  active,
  profile,
  loading,
  photos,
  contacts,
  groupAction,
  onClose,
  onSearch,
  onJump,
  onOpenPerson,
}: {
  active: Contact
  profile: ChatProfile
  loading: boolean
  photos: Record<string, string>
  contacts: Contact[]
  groupAction: Store['groupAction']
  onClose: () => void
  /** Closes the panel and opens the search inside the chat. */
  onSearch: () => void
  /** Closes the panel and scrolls to a message (for links, also searches its text). */
  onJump: (messageId: string, query?: string) => void
  onOpenPerson: (person: Pick<Participant, 'id' | 'name' | 'phone'>, isGroup?: boolean) => void
}) {
  const [library, setLibrary] = useState<'media' | 'links' | 'docs' | 'starred' | null>(null)
  const [groupNote, setGroupNote] = useState('')
  const [peopleQuery, setPeopleQuery] = useState('')

  const visiblePeople = useMemo(() => {
    const needle = peopleQuery.trim().toLowerCase()
    if (!needle) return profile.participants
    return profile.participants.filter(
      (person) => person.name.toLowerCase().includes(needle) || person.phone.includes(needle),
    )
  }, [profile.participants, peopleQuery])

  return (
    <aside className="info-panel">
      <header className="info-head">
        <strong>{active.isGroup ? t('Dados do grupo') : t('Dados do contato')}</strong>
        <button type="button" className="icon-btn" aria-label={t('Fechar')} onClick={onClose}>
          <CloseIcon />
        </button>
      </header>
      <div className="info-scroll">
        <div className="info-contact">
          <Avatar contact={{ ...active, photo: photos[active.id] }} size={96} />
          <strong>{active.name}</strong>
          <span>
            {active.isGroup
              ? profile.participants.length
                ? t('{count} participantes', { count: profile.participants.length })
                : t('Grupo')
              : profile.phone || active.phone || t('Sem telefone visível')}
          </span>
          <button
            type="button"
            className="info-search"
            aria-label={t('Pesquisar na conversa')}
            onClick={onSearch}
          >
            <SearchIcon size={18} />
          </button>
        </div>
        <section className="info-section">
          <h3>{t('Sobre')}</h3>
          {profile.description ? (
            <p className="info-desc">
              <MessageText text={profile.description} />
            </p>
          ) : null}
          <button type="button" className="info-row" onClick={() => setLibrary('media')}>
            <span>{t('Mídia, links e docs')}</span>
            <em>{profile.media + profile.links + profile.docs}</em>
          </button>
          <button type="button" className="info-row" onClick={() => setLibrary('starred')}>
            <span>{t('Mensagens favoritas')}</span>
            <em>{profile.starred}</em>
          </button>
          <div className="info-row">
            <span>{t('Notificações')}</span>
            <em>{profile.muted ? t('Silenciadas') : t('Ativas')}</em>
          </div>
          <div className="info-row">
            <span>{t('Mensagens temporárias')}</span>
            <em>{profile.disappearing}</em>
          </div>
          {loading ? <WebLoader label={t('Carregando dados…')} size={64} /> : null}
          {library ? (
            <div className="library-list">
              <div className="library-tabs">
                {(['media', 'links', 'docs', 'starred'] as const).map((tab) => (
                  <button key={tab} type="button" className={library === tab ? 'is-on' : ''} onClick={() => setLibrary(tab)}>
                    {tab === 'media' ? t('Mídia') : tab === 'links' ? t('Links') : tab === 'docs' ? t('Docs') : t('Estrelas')}
                  </button>
                ))}
              </div>
              {(library === 'media' ? profile.mediaItems : library === 'links' ? profile.linkItems : library === 'docs' ? profile.docItems : profile.starredItems).map((item: LibraryItem) => (
                <button
                  key={`${item.kind}-${item.id}`}
                  type="button"
                  className="library-item"
                  onClick={() => onJump(item.id, library === 'links' ? item.text : undefined)}
                >
                  {item.text || item.kind}
                </button>
              ))}
            </div>
          ) : null}
        </section>
        {active.isGroup ? (
          <section className="info-section">
            <h3>{t('{count} participantes', { count: profile.participants.length })}</h3>
            <div className="group-actions">
              <button
                type="button"
                onClick={() => {
                  const name = window.prompt(t('Nome de quem entra'))?.trim().toLowerCase()
                  if (!name) return
                  const person = contacts.find((contact) => !contact.isGroup && contact.name.toLowerCase().includes(name))
                  if (!person) {
                    setGroupNote(t('Não achei essa pessoa nos seus contatos.'))
                    return
                  }
                  void groupAction({ contactId: active.id, action: 'add', participantId: person.id })
                    .then(setGroupNote)
                    .catch((error) => setGroupNote(error instanceof Error ? error.message : t('Falha')))
                }}
              >
                {t('Adicionar')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const name = window.prompt(t('Novo nome do grupo'))
                  if (!name) return
                  void groupAction({ contactId: active.id, action: 'subject', text: name }).then(setGroupNote).catch((error) => setGroupNote(error instanceof Error ? error.message : t('Falha')))
                }}
              >
                {t('Nome')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const text = window.prompt(t('Descrição do grupo'), profile.description)
                  if (text === null) return
                  void groupAction({ contactId: active.id, action: 'description', text }).then(setGroupNote).catch((error) => setGroupNote(error instanceof Error ? error.message : t('Falha')))
                }}
              >
                {t('Descrição')}
              </button>
              <button
                type="button"
                onClick={() => {
                  void groupAction({ contactId: active.id, action: 'invite' }).then(setGroupNote).catch((error) => setGroupNote(error instanceof Error ? error.message : t('Falha')))
                }}
              >
                {t('Link')}
              </button>
              <button
                type="button"
                onClick={() => {
                  void groupAction({ contactId: active.id, action: 'leave' }).then(setGroupNote).catch((error) => setGroupNote(error instanceof Error ? error.message : t('Falha')))
                }}
              >
                {t('Sair')}
              </button>
              <label className="file-label">
                {t('Foto')}
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(event) => {
                    const picked = event.target.files?.[0]
                    event.target.value = ''
                    if (!picked) return
                    const reader = new FileReader()
                    reader.onload = () => {
                      const data = String(reader.result || '').split(',')[1] || ''
                      void groupAction({
                        contactId: active.id,
                        action: 'picture',
                        file: { name: picked.name, mimetype: picked.type || 'image/jpeg', data },
                      })
                        .then(setGroupNote)
                        .catch((error) => setGroupNote(error instanceof Error ? error.message : t('Falha')))
                    }
                    reader.readAsDataURL(picked)
                  }}
                />
              </label>
            </div>
            {groupNote ? <p className="list-hint">{groupNote}</p> : null}
            <div className="chat-search">
              <label className="chat-search-box">
                <SearchIcon size={16} />
                <input
                  value={peopleQuery}
                  onChange={(event) => setPeopleQuery(event.target.value)}
                  placeholder={t('Pesquisar participante')}
                />
              </label>
            </div>
            {!loading && visiblePeople.length === 0 ? (
              <p className="list-hint">{t('Nenhum participante encontrado.')}</p>
            ) : null}
            {visiblePeople.map((person) => (
              <div
                key={person.id}
                className="chat-row"
                onClick={() => onOpenPerson(person)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') onOpenPerson(person)
                }}
                role="button"
                tabIndex={0}
              >
                <Avatar
                  contact={{
                    initials: initialsOf(person.name),
                    color: colorFor(person.id),
                    photo: photos[person.id],
                  }}
                  size={36}
                />
                <div className="chat-row-body">
                  <div className="chat-row-top">
                    <span className="chat-row-name">{person.name}</span>
                    {person.isAdmin ? <span className="admin-tag">{t('admin')}</span> : null}
                  </div>
                  <div className="chat-row-preview">
                    <span>{person.phone || t('abrir conversa')}</span>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        void groupAction({ contactId: active.id, action: 'promote', participantId: person.id }).then(setGroupNote).catch((error) => setGroupNote(error instanceof Error ? error.message : t('Falha')))
                      }}
                    >
                      {t('Admin')}
                    </button>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        void groupAction({ contactId: active.id, action: person.isAdmin ? 'demote' : 'remove', participantId: person.id }).then(setGroupNote).catch((error) => setGroupNote(error instanceof Error ? error.message : t('Falha')))
                      }}
                    >
                      {person.isAdmin ? t('Rebaixar') : t('Remover')}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </section>
        ) : (
          <section className="info-section">
            <h3>
              {profile.commonGroups.length
                ? t('{count} grupos em comum', { count: profile.commonGroups.length })
                : t('Grupos em comum')}
            </h3>
            {!loading && profile.commonGroups.length === 0 ? (
              <p className="list-hint">{t('Nenhum grupo em comum.')}</p>
            ) : null}
            {profile.commonGroups.map((group) => (
              <button
                key={group.id}
                type="button"
                className="chat-row"
                onClick={() => onOpenPerson({ id: group.id, name: group.name, phone: '' }, true)}
              >
                <Avatar
                  contact={{
                    initials: initialsOf(group.name),
                    color: colorFor(group.id),
                    photo: photos[group.id],
                  }}
                  size={36}
                />
                <div className="chat-row-body">
                  <div className="chat-row-top">
                    <span className="chat-row-name">{group.name}</span>
                  </div>
                  {group.preview ? (
                    <div className="chat-row-preview">
                      <span>{group.preview}</span>
                    </div>
                  ) : null}
                </div>
              </button>
            ))}
          </section>
        )}
      </div>
    </aside>
  )
}
