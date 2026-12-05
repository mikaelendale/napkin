// One page, three states: Draw -> Understand -> Board. The drawing stays on paper on the left; the right side is the
// step's own material (docs/DESIGN.md): the studio with a finished board, the agent's screen, then the studio again.
import { useEffect, useRef, useState } from 'react'
import { Play, RotateCcw, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { BoardPanel } from '@/components/app/BoardPanel'
import { DrawPanel } from '@/components/app/DrawPanel'
import { HintPanel } from '@/components/app/HintPanel'
import { History } from '@/components/app/History'
import { LightEditor } from '@/components/app/LightEditor'
import { PhotoFrame } from '@/components/app/PhotoFrame'
import { UnderstandPanel } from '@/components/app/UnderstandPanel'
import { Button } from '@/components/ui/button'
import { Mascot } from '@/components/brand/Mascot'
import { Engraved, Sheet } from '@/components/brand/materials'
import { useNapkin, type Stage } from '@/hooks/use-napkin'
import { useSession } from '@/hooks/use-session'
import type { DraftSpec } from '../core/designer.js'
import type { IntentSpec } from '../core/schema.js'
import { hasLight } from '@/lib/edit-spec'
import { friendlyError } from '@/lib/errors'
import { loadPhoto, loadPhotoFromUrl } from '@/lib/photo'
import { cn } from '@/lib/utils'
import type { Sample } from '@/lib/samples'
import type { SessionMeta } from '@/lib/sessions'

type Editing = { at: string; from: 'photo' | 'list' }

export default function App() {
  const napkin = useNapkin()
  const { state, choosePhoto, retry, buildIt, editSpec, changeIt, setLook, replayLastGood, reset } = napkin
  // Every drawing is saved in this browser and comes back on reload, with its conversation (use-session.ts).
  const session = useSession(napkin)
  const { stage, photo, spec, board, agentMs, lastGood, thinking } = state
  const fileRef = useRef<HTMLInputElement>(null)
  const [loadingSample, setLoadingSample] = useState<string>()
  const [editing, setEditing] = useState<Editing>()

  const upload = () => fileRef.current?.click()

  async function onFile(file?: File) {
    if (!file) return
    setEditing(undefined)
    try {
      choosePhoto(await loadPhoto(file, file.name), { kind: 'upload' })
    } catch (err) {
      toast.error(friendlyError(err, 'photo').message)
    }
  }

  // Paste a photo anywhere (Ctrl/Cmd+V): a copied image or screenshot starts a new read, like an upload.
  // Text pasted into a text field is left alone; an image pasted there still counts as a photo.
  const onFileRef = useRef(onFile)
  useEffect(() => {
    onFileRef.current = onFile
  })
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const image = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
      if (!image) return
      const target = e.target as HTMLElement | null
      const inField = target?.closest('input, textarea, [contenteditable="true"]')
      if (inField && e.clipboardData?.types.includes('text/plain')) return
      e.preventDefault()
      void onFileRef.current(new File([image], image.name || 'pasted.png', { type: image.type }))
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  async function onSample(s: Sample) {
    setLoadingSample(s.id)
    setEditing(undefined)
    try {
      choosePhoto(await loadPhotoFromUrl(s.url, s.label), { kind: 'sample', sample: s })
    } catch (err) {
      toast.error(friendlyError(err, 'sample').message)
    } finally {
      setLoadingSample(undefined)
    }
  }

  function onOpenSession(id: string) {
    setEditing(undefined)
    void session.open(id).then((ok) => !ok && toast("That drawing isn't saved any more."))
  }

  async function onDeleteSession(meta: SessionMeta) {
    const saved = await session.remove(meta.id)
    toast(`Deleted “${meta.title}”`, saved ? { action: { label: 'Undo', onClick: () => void session.undoRemove(saved) } } : undefined)
  }

  async function onReplay() {
    setEditing(undefined)
    if (!(await replayLastGood())) toast('No saved run yet. Build a board first.')
  }

  const canEdit = stage === 'understand' && Boolean(spec) && !thinking
  // After a "Change it", the timer shows the change's own time; it hides while a change is running.
  const totalMs = state.change ? undefined : (state.lastChange?.ms ?? (board && agentMs !== undefined ? agentMs + board.ms : undefined))

  const mood = thinking ? 'reading' : stage === 'board' && board ? 'done' : 'idle'

  return (
    <div className="flex min-h-svh flex-col md:h-svh">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void onFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />

      <header className="grid grid-cols-[1fr_auto] items-center gap-4 px-5 py-3.5 md:grid-cols-[1fr_auto_1fr] md:px-6">
        <div className="flex items-center gap-1.5">
          <Mascot size={36} mood={mood} />
          <img src="/brand/napkin-wordmark.svg" alt="Napkin" className="h-[21px] w-auto" />
        </div>
        <Steps stage={stage} />
        <div className="flex items-center justify-end gap-1.5">
          <History
            sessions={session.sessions}
            currentId={session.currentId}
            onOpen={onOpenSession}
            onDelete={(m) => void onDeleteSession(m)}
            onShow={() => void session.refresh()}
          />
          {lastGood && stage !== 'draw' && (
            <Button variant="ghost" onClick={() => void onReplay()} aria-label="Replay last good run">
              <Play /> <span className="hidden 2xl:inline">Replay last good run</span>
            </Button>
          )}
          {stage !== 'draw' && (
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setEditing(undefined)
                  reset()
                }}
              >
                <RotateCcw /> <span className="hidden sm:inline">New drawing</span>
              </Button>
              <Button variant="outline" onClick={upload}>
                <Upload /> <span className="hidden sm:inline">Upload photo</span>
              </Button>
            </>
          )}
        </div>
      </header>

      {/* Paper on the left (the drawing), and on the right the step's own material: studio, screen, studio. */}
      {/* While the saved drawing loads on first paint, the page stays blank paper instead of flashing the Draw step. */}
      <main
        aria-busy={session.restoring || undefined}
        className={cn(
          'grid min-h-0 flex-1 gap-5 px-5 pb-5 md:grid-cols-[minmax(0,1.04fr)_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)] md:px-6 md:pb-6',
          session.restoring && 'invisible',
        )}
      >
        <Sheet className="flex min-h-[420px] flex-col p-6 md:p-8">
          {stage === 'draw' || !photo ? (
            <DrawPanel
              onUpload={upload}
              onFile={(f) => void onFile(f)}
              onSample={(s) => void onSample(s)}
              loading={loadingSample}
              onReplay={lastGood ? () => void onReplay() : undefined}
            />
          ) : (
            <>
              <Engraved>Your drawing</Engraved>
              <PhotoFrame
                key={photo.id}
                src={photo.src}
                spec={spec ?? (stage === 'understand' ? overlayFromDraft(state.draft) : undefined)}
                live={!spec && Boolean(state.draft)}
                reveal={stage === 'understand'}
                selected={canEdit ? editing?.at : undefined}
                onLandmarkClick={canEdit ? (id) => setEditing({ at: id, from: 'photo' }) : undefined}
                isClickable={(id) => Boolean(spec && hasLight(spec, id))}
                menuFor={canEdit && editing?.from === 'photo' ? editing.at : undefined}
                menu={spec && editing ? <LightEditor spec={spec} at={editing.at} onEdit={editSpec} /> : undefined}
                onMenuOpenChange={(open) => !open && setEditing(undefined)}
              />
              {spec && <Engraved className="animate-in fade-in self-end duration-500">Blue marks show what Napkin read</Engraved>}
            </>
          )}
        </Sheet>

        {stage === 'draw' && <HintPanel />}
        {stage === 'understand' && (
          <UnderstandPanel
            state={state}
            onBuild={() => {
              setEditing(undefined)
              void buildIt()
            }}
            onRetry={retry}
            onUpload={upload}
            editingFromList={editing?.from === 'list' ? editing.at : undefined}
            onEditingChange={(at) => setEditing(at ? { at, from: 'list' } : undefined)}
            onEdit={editSpec}
          />
        )}
        {stage === 'board' && (
          <BoardPanel
            state={state}
            totalMs={totalMs}
            onRebuild={() => void buildIt()}
            onChange={(text) => void changeIt(text)}
            onLook={(change) => void setLook(change)}
          />
        )}
      </main>
    </div>
  )
}

/**
 * The finished part of a draft plan, shaped like a spec for the photo overlay, so each box appears on the drawing
 * as the model writes it. Only landmarks with a full box, and lights and groups whose fields are all there.
 */
function overlayFromDraft(draft?: DraftSpec): IntentSpec | undefined {
  if (!draft) return undefined
  const full = (b?: number[]) => Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === 'number')
  const landmarks = (draft.landmarks ?? []).filter((l) => l.id && l.label && full(l.box_2d)) as IntentSpec['landmarks']
  // The designed board streams before the landmarks: show it as soon as it has a part to draw.
  if (landmarks.length === 0 && !draft.design) return undefined
  const ids = new Set(landmarks.map((l) => l.id))
  return {
    theme: draft.theme ?? '',
    shape: full(draft.shape?.box_2d) && draft.shape?.kind ? (draft.shape as IntentSpec['shape']) : { kind: 'rounded_rect', box_2d: [0, 0, 0, 0] },
    landmarks,
    groups: (draft.groups ?? []).filter((g) => g.id && g.trigger) as IntentSpec['groups'],
    lights: (draft.lights ?? []).filter((l) => l.at && l.color && l.group && ids.has(l.at)) as IntentSpec['lights'],
    notes: [],
    unsupported: [],
    ...(draft.power_at && ids.has(draft.power_at) ? { power_at: draft.power_at } : {}),
    ...(draft.design ? { design: { ...draft.design, intent: draft.design.intent ?? '' } } : {}),
  }
}

const STEPS: [Stage, string][] = [
  ['draw', 'Draw'],
  ['understand', 'Read'],
  ['board', 'Build'],
]

/** Where you are: Draw, Read, Build. Words only, no connecting line (it would read as a progress bar). */
function Steps({ stage }: { stage: Stage }) {
  return (
    <ol className="hidden items-center gap-6 md:flex" aria-label="Steps">
      {STEPS.map(([id, label], i) => (
        <li
          key={id}
          aria-current={id === stage ? 'step' : undefined}
          className={cn('flex items-baseline gap-2 text-sm transition-colors', id === stage ? 'text-ink' : 'text-ink/40')}
        >
          <span className="font-dots text-base font-bold">{i + 1}</span>
          {label}
        </li>
      ))}
    </ol>
  )
}
