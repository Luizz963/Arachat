import { language, switchLanguage, t } from '../i18n'

/** Português / English. Switching reloads the page in the other language. */
export function LanguageSwitch({ className = '' }: { className?: string }) {
  const current = language()
  return (
    <span className={`lang-switch ${className}`} role="group" aria-label={t('Idioma')}>
      <button type="button" lang="pt-BR" aria-pressed={current === 'pt'} onClick={() => switchLanguage('pt')}>
        PT
      </button>
      <button type="button" lang="en" aria-pressed={current === 'en'} onClick={() => switchLanguage('en')}>
        EN
      </button>
    </span>
  )
}
