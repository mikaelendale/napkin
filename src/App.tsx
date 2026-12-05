// One page, three states: Draw -> Understand -> Board (docs/PLAN.md "UI"). The drawing stays on the left.
import { useRef, useState } from 'react'
import { History, RotateCcw, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { AgentTrace } from '@/components/app/AgentTrace'
import { BoardPanel } from '@/components/app/BoardPanel'
import { DrawPanel } from '@/components/app/DrawPanel'
import { HintPanel } from '@/components/app/HintPanel'
import { LightEditor } from '@/components/app/LightEditor'
import { PhotoFrame } from '@/components/app/PhotoFrame'
import { SummaryBlock } from '@/components/app/SummaryBlock'
import { UnderstandPanel } from '@/components/app/UnderstandPanel'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useNapkin } from '@/hooks/use-napkin'
import { hasLight } from '@/lib/edit-spec'
import { friendlyError } from '@/lib/errors'
import { loadPhoto, loadPhotoFromUrl } from '@/lib/photo'
import type { Sample } from '@/lib/samples'

type Editing = { at: string; from: 'photo' | 'list' }

export default function App() {
  const { state, choosePhoto, retry, buildIt, editSpec, changeIt, setLook, replayLastGood, reset } = useNapkin()
  const { stage, photo, spec, board, agentMs, note, lastGood, thinking } = state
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

  async function onReplay() {
    setEditing(undefined)
    if (!(await replayLastGood())) toast('No saved run yet. Build a board first.')
  }

  const canEdit = stage === 'understand' && Boolean(spec) && !thinking
  // After a "Change it", the timer shows the change's own time; it hides while a change is running.
  const totalMs = state.change ? undefined : (state.lastChange?.ms ?? (board && agentMs !== undefined ? agentMs + board.ms : undefined))

  return (
    <div className="mx-auto flex min-h-svh max-w-[1600px] flex-col gap-4 p-4 md:h-svh md:p-6">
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

      <header className="flex items-center justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <h1 className="text-xl font-medium">Napkin</h1>
          <p className="text-muted-foreground hidden text-sm lg:block">Draw what you want. We'll figure out the electronics.</p>
        </div>
        <div className="flex items-center gap-2">
          {lastGood && stage !== 'draw' && (
            <Button variant="ghost" onClick={() => void onReplay()} aria-label="Replay last good run">
              <History /> <span className="hidden sm:inline">Replay last good run</span>
            </Button>
          )}
          {stage !== 'draw' && (
            <Button
              variant="ghost"
              onClick={() => {
                setEditing(undefined)
                reset()
              }}
            >
              <RotateCcw /> New drawing
            </Button>
          )}
          <Button variant={stage === 'draw' ? 'default' : 'outline'} onClick={upload}>
            <Upload /> Upload photo
          </Button>
        </div>
      </header>

      <main className="grid min-h-0 flex-1 gap-4 md:grid-cols-2 md:grid-rows-[minmax(0,1fr)]">
        <Card className="min-h-[420px] gap-4 py-5">
          <CardHeader className="px-5">
            <CardTitle className="font-medium">Drawing</CardTitle>
          </CardHeader>
          <CardContent className="flex min-h-0 flex-1 flex-col px-5">
            {stage === 'draw' || !photo ? (
              <DrawPanel
                onUpload={upload}
                onFile={(f) => void onFile(f)}
                onSample={(s) => void onSample(s)}
                loading={loadingSample}
                onReplay={lastGood ? () => void onReplay() : undefined}
              />
            ) : (
              <PhotoFrame
                key={photo.id}
                src={photo.src}
                spec={spec}
                reveal={stage === 'understand'}
                selected={canEdit ? editing?.at : undefined}
                onLandmarkClick={canEdit ? (id) => setEditing({ at: id, from: 'photo' }) : undefined}
                isClickable={(id) => Boolean(spec && hasLight(spec, id))}
                menuFor={canEdit && editing?.from === 'photo' ? editing.at : undefined}
                menu={spec && editing ? <LightEditor spec={spec} at={editing.at} onEdit={editSpec} /> : undefined}
                onMenuOpenChange={(open) => !open && setEditing(undefined)}
              />
            )}
          </CardContent>
        </Card>

        <Card className="min-h-[420px] gap-4 py-5">
          <CardHeader className="flex flex-row items-center justify-between gap-3 px-5">
            <div className="flex min-w-0 items-baseline gap-3">
              <CardTitle className="font-medium">
                {stage === 'draw' ? 'How to draw one' : stage === 'understand' ? 'Agent' : 'Board'}
              </CardTitle>
              {note && stage !== 'draw' && (
                <span className="text-muted-foreground animate-in fade-in truncate text-xs duration-300">{note}</span>
              )}
            </div>
            {stage === 'board' && totalMs !== undefined && (
              <span className="animate-in fade-in shrink-0 font-mono text-sm tabular-nums duration-500">
                {state.lastChange ? 'Changed in' : 'Doodle to board in'} {(totalMs / 1000).toFixed(1)} s
              </span>
            )}
          </CardHeader>
          <CardContent className="flex min-h-0 flex-1 flex-col px-5">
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
                onRebuild={() => void buildIt()}
                onChange={(text) => void changeIt(text)}
                onLook={(change) => void setLook(change)}
              />
            )}
          </CardContent>
        </Card>
      </main>

      {stage === 'board' && spec && (
        <Card className="animate-in fade-in shrink-0 py-4 duration-500">
          <CardContent className="grid gap-6 px-5 md:grid-cols-2">
            <SummaryBlock spec={spec} compact />
            <AgentTrace steps={state.steps} thinking={state.thinking} dense className="max-h-28" />
          </CardContent>
        </Card>
      )}
    </div>
  )
}
