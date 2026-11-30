import { splitLinks } from '../messageText'

/** Message text with its links clickable (they open in a new tab). */
export function MessageText({ text }: { text: string }) {
  return (
    <>
      {splitLinks(text).map((part, index) =>
        'link' in part ? (
          <a key={index} href={part.href} target="_blank" rel="noreferrer noopener">
            {part.link}
          </a>
        ) : (
          part.text
        ),
      )}
    </>
  )
}
