// "Change it": type a change, or say it. The words go through the same agent and the board rebuilds by itself.
// Look: the text box is a strip of the device's black screen, the mic and "Change it" are aluminium keys; while
// listening the mic key turns blue and the line under it counts the seconds, so it is clear the mic is live.
// Tap the mic to start, talk as long as you like, tap again to send: a pause never stops or sends it.
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUp, Loader2, Mic, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Friendly } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { startRecording, transcribe, voiceSupported, VoiceError, type Recording } from '@/lib/voice'

type Props = {
  /** A change is running (agent, then rebuild). */
  busy: boolean
  phase?: 'agent' | 'build'
  /** The request being worked on. */
  pending?: string
  error?: Friendly & { text: string }
  onSubmit: (text: string) => void
  disabled?: boolean
  className?: string
}

type Voice = 'idle' | 'listening' | 'transcribing'

export function ChangeIt({ busy, phase, pending, error, onSubmit, disabled, className }: Props) {
  const [text, setText] = useState('')
  const [voice, setVoice] = useState<Voice>('idle')
  const [voiceError, setVoiceError] = useState<string>()
  const [listenStart, setListenStart] = useState(0)
  const [now, setNow] = useState(0)
  const recRef = useRef<Recording | null>(null)
  const levelRef = useRef<HTMLSpanElement>(null)
  const wasBusy = useRef(busy)

  // A finished change clears the box; a failed one keeps the words so "Try again" makes sense.
  useEffect(() => {
    if (wasBusy.current && !busy && !error) setText('')
    wasBusy.current = busy
  }, [busy, error])

  useEffect(() => () => recRef.current?.cancel(), [])

  // The seconds counter while the mic is live.
  useEffect(() => {
    if (voice !== 'listening') return
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [voice])

  const locked = disabled || busy || voice !== 'idle'
  const submit = (value = text) => {
    const v = value.trim()
    if (!v || disabled || busy) return
    setVoiceError(undefined)
    onSubmit(v)
  }

  async function onMic() {
    if (voice === 'listening') {
      void recRef.current?.stop()
      return
    }
    if (voice !== 'idle' || busy || disabled) return
    setVoiceError(undefined)
    try {
      const rec = await startRecording({
        onLevel: (level) => {
          if (levelRef.current) levelRef.current.style.opacity = String(Math.min(1, 0.25 + level * 12))
        },
      })
      recRef.current = rec
      const t0 = Date.now()
      setListenStart(t0)
      setNow(t0)
      setVoice('listening')
      const audio = await rec.done
      recRef.current = null
      setVoice('transcribing')
      const words = await transcribe(audio)
      setText(words)
      setVoice('idle')
      submit(words)
    } catch (err) {
      recRef.current = null
      setVoice('idle')
      if (err instanceof VoiceError && err.message === 'Recording cancelled.') return
      setVoiceError(err instanceof Error ? err.message : "Couldn't use the microphone. Type the change instead.")
    }
  }

  const seconds = Math.max(0, Math.floor((now - listenStart) / 1000))
  const status = busy
    ? phase === 'build'
      ? 'Rebuilding the board…'
      : 'Reading your change…'
    : voice === 'listening'
      ? `Listening · ${seconds} s. Tap the button again to send.`
      : voice === 'transcribing'
        ? 'Turning your words into text…'
        : undefined

  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <input
          value={busy && pending ? pending : text}
          onChange={(e) => setText(e.target.value)}
          readOnly={locked}
          disabled={disabled && !busy}
          placeholder={voice === 'listening' ? 'Listening…' : 'Change it: “make the eyes green”'}
          aria-label="Change it"
          className={cn(
            'mat-screen h-10 min-w-0 flex-1 rounded-[9px] px-4 text-sm text-screen-fg outline-none placeholder:text-screen-dim focus-visible:ring-2 focus-visible:ring-blue/70 disabled:opacity-60',
            busy && 'text-screen-dim',
          )}
        />
        {voiceSupported() && (
          <Button
            type="button"
            variant={voice === 'listening' ? 'default' : 'outline'}
            size="icon"
            className="size-10 shrink-0"
            onClick={() => void onMic()}
            disabled={disabled || busy || voice === 'transcribing'}
            aria-label={voice === 'listening' ? 'Send what you said' : 'Say the change'}
            title={voice === 'listening' ? 'Send what you said' : 'Say the change'}
          >
            {voice === 'listening' ? (
              <ArrowUp />
            ) : voice === 'transcribing' ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Mic />
            )}
          </Button>
        )}
        <Button type="submit" variant="outline" className="shrink-0" disabled={locked || !text.trim()}>
          {busy ? <Loader2 className="animate-spin" /> : <ArrowRight />} <span className="max-sm:sr-only">Change it</span>
        </Button>
      </form>

      {status ? (
        <p className="animate-in fade-in flex items-center gap-2 px-1 text-xs text-ink/65 duration-300" role="status">
          {voice === 'listening' && (
            <span ref={levelRef} className="size-2 rounded-full bg-blue opacity-25 transition-opacity duration-75" />
          )}
          {status}
        </p>
      ) : error ? (
        <div role="alert" className="animate-in fade-in flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs duration-300">
          <span className="font-medium">{error.message} The board is unchanged.</span>
          <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => submit(error.text)}>
            <RotateCcw className="size-3" /> {error.action}
          </Button>
        </div>
      ) : voiceError ? (
        <p role="alert" className="animate-in fade-in px-1 text-xs font-medium duration-300">
          {voiceError}
        </p>
      ) : null}
    </div>
  )
}
