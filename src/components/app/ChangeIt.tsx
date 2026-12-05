// "Change it": type a change, or say it. The words go through the same agent and the board rebuilds by itself.
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Loader2, Mic, RotateCcw, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
  const recRef = useRef<Recording | null>(null)
  const levelRef = useRef<HTMLSpanElement>(null)
  const wasBusy = useRef(busy)

  // A finished change clears the box; a failed one keeps the words so "Try again" makes sense.
  useEffect(() => {
    if (wasBusy.current && !busy && !error) setText('')
    wasBusy.current = busy
  }, [busy, error])

  useEffect(() => () => recRef.current?.cancel(), [])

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

  const status = busy
    ? phase === 'build'
      ? 'Rebuilding the board…'
      : 'Reading your change…'
    : voice === 'listening'
      ? 'Listening. Click the mic to stop.'
      : voice === 'transcribing'
        ? 'Turning your words into text…'
        : undefined

  return (
    <div className={cn('space-y-1.5', className)}>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <Input
          value={busy && pending ? pending : text}
          onChange={(e) => setText(e.target.value)}
          readOnly={locked}
          placeholder={voice === 'listening' ? 'Listening…' : 'Change it: "make the eyes green"'}
          aria-label="Change it"
          className="h-9"
        />
        {voiceSupported() && (
          <Button
            type="button"
            variant={voice === 'listening' ? 'default' : 'outline'}
            size="icon"
            className="size-9 shrink-0"
            onClick={() => void onMic()}
            disabled={disabled || busy || voice === 'transcribing'}
            aria-label={voice === 'listening' ? 'Stop recording' : 'Say the change'}
            title={voice === 'listening' ? 'Stop recording' : 'Say the change'}
          >
            {voice === 'listening' ? <Square className="size-3.5 fill-current" /> : voice === 'transcribing' ? <Loader2 className="animate-spin" /> : <Mic />}
          </Button>
        )}
        <Button type="submit" className="h-9 shrink-0" disabled={locked || !text.trim()}>
          {busy ? <Loader2 className="animate-spin" /> : <ArrowRight />} Change it
        </Button>
      </form>

      {status ? (
        <p className="text-muted-foreground animate-in fade-in flex items-center gap-2 text-xs duration-300">
          {voice === 'listening' && <span ref={levelRef} className="bg-foreground size-2 rounded-full opacity-25 transition-opacity duration-75" />}
          {status}
        </p>
      ) : error ? (
        <div role="alert" className="animate-in fade-in flex flex-wrap items-center gap-x-3 gap-y-1 text-xs duration-300">
          <span className="font-medium">{error.message} The board is unchanged.</span>
          <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => submit(error.text)}>
            <RotateCcw className="size-3" /> {error.action}
          </Button>
        </div>
      ) : voiceError ? (
        <p role="alert" className="animate-in fade-in text-xs font-medium duration-300">
          {voiceError}
        </p>
      ) : null}
    </div>
  )
}
