import { useEffect, useRef, useState } from 'react'
import { formatDuration } from '../format'
import { t } from '../i18n'

/** An audio message: play/pause, a progress bar and the time. */
export function VoiceNote({ src, duration }: { src: string; duration?: number }) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [decoded, setDecoded] = useState(0)
  const total = duration && duration > 0 ? duration : decoded

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    const onTime = () => setCurrent(audio.currentTime || 0)
    const onMeta = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) setDecoded(Math.round(audio.duration))
    }
    const onEnd = () => {
      setPlaying(false)
      setCurrent(0)
    }
    audio.addEventListener('timeupdate', onTime)
    audio.addEventListener('loadedmetadata', onMeta)
    audio.addEventListener('durationchange', onMeta)
    audio.addEventListener('ended', onEnd)
    return () => {
      audio.removeEventListener('timeupdate', onTime)
      audio.removeEventListener('loadedmetadata', onMeta)
      audio.removeEventListener('durationchange', onMeta)
      audio.removeEventListener('ended', onEnd)
    }
  }, [src])

  async function toggle() {
    const audio = audioRef.current
    if (!audio) return
    if (playing) {
      audio.pause()
      setPlaying(false)
      return
    }
    try {
      await audio.play()
      setPlaying(true)
    } catch {
      // The browser refused to play (a broken file, or no permission): stay on "play".
      setPlaying(false)
    }
  }

  return (
    <div className="voice">
      <button type="button" className="voice-play" onClick={() => void toggle()} aria-label={playing ? t('Pausar') : t('Ouvir')}>
        {playing ? '❚❚' : '▶'}
      </button>
      <span className="voice-track" aria-hidden="true">
        <i style={{ width: `${total ? Math.min(100, (current / total) * 100) : 0}%` }} />
      </span>
      <span className="voice-time">
        {formatDuration(current)}/{formatDuration(total)}
      </span>
      <audio ref={audioRef} src={src} preload="metadata" />
    </div>
  )
}
