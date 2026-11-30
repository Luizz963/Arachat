import type { Contact } from '../types'

/** A round photo, or the person's initials on their color when there's no photo. */
export function Avatar({
  contact,
  size = 40,
}: {
  contact: Pick<Contact, 'initials' | 'color'> & { photo?: string }
  size?: number
}) {
  if (contact.photo) {
    return <img className="avatar" src={contact.photo} alt="" style={{ width: size, height: size }} />
  }
  return (
    <div className="avatar" style={{ width: size, height: size, background: contact.color, fontSize: size * 0.34 }}>
      {contact.initials}
    </div>
  )
}
