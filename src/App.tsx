// One page, three states: Draw -> Understand -> Board (docs/PLAN.md "UI"). The drawing stays on the left.
import { useRef, useState } from 'react'
import { RotateCcw, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { AgentTrace } from '@/components/app/AgentTrace'
import { BoardPanel } from '@/components/app/BoardPanel'
import { DrawPanel } from '@/components/app/DrawPanel'
import { HintPanel } from '@/components/app/HintPanel'
import { PhotoFrame } from '@/components/app/PhotoFrame'
import { SummaryBlock } from '@/components/app/SummaryBlock'
import { UnderstandPanel } from '@/components/app/UnderstandPanel'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useNapkin } from '@/hooks/use-napkin'
import { loadPhoto, loadPhotoFromUrl } from '@/lib/photo'
import type { Sample } from '@/lib/samples'

export default function App() {
  const { state, choosePhoto, retry, buildIt, reset } = useNapkin()
  const { stage, photo, spec, board, agentMs } = state
  const fileRef = useRef<HTMLInputElement>(null)
  const [loadingSample, setLoadingSample] = useState<string>()

  async function onFile(file?: File) {
    if (!file) return
    try {
      choosePhoto(await loadPhoto(file, file.name))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't read that photo.")
    }
  }

  async function onSample(s: Sample) {
    setLoadingSample(s.id)
    try {
      choosePhoto(await loadPhotoFromUrl(s.url, s.label))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't load the sample.")
    } finally {
      setLoadingSample(undefined)
    }
  }

  const totalMs = board && agentMs !== undefined ? agentMs + board.ms : undefined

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
          <p className="text-muted-foreground hidden text-sm sm:block">Draw what you want. We'll figure out the electronics.</p>
        </div>
        <div className="flex items-center gap-2">
          {stage !== 'draw' && (
            <Button variant="ghost" onClick={reset}>
              <RotateCcw /> New drawing
            </Button>
          )}
          <Button variant={stage === 'draw' ? 'default' : 'outline'} onClick={() => fileRef.current?.click()}>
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
                onUpload={() => fileRef.current?.click()}
                onFile={(f) => void onFile(f)}
                onSample={(s) => void onSample(s)}
                loading={loadingSample}
              />
            ) : (
              <PhotoFrame key={photo.id} src={photo.src} spec={spec} reveal={stage === 'understand'} />
            )}
          </CardContent>
        </Card>

        <Card className="min-h-[420px] gap-4 py-5">
          <CardHeader className="flex flex-row items-center justify-between px-5">
            <CardTitle className="font-medium">
              {stage === 'draw' ? 'How to draw one' : stage === 'understand' ? 'Agent' : 'Board'}
            </CardTitle>
            {stage === 'board' && totalMs !== undefined && (
              <span className="animate-in fade-in font-mono text-sm tabular-nums duration-500">
                Doodle to board in {(totalMs / 1000).toFixed(1)} s
              </span>
            )}
          </CardHeader>
          <CardContent className="flex min-h-0 flex-1 flex-col px-5">
            {stage === 'draw' && <HintPanel />}
            {stage === 'understand' && <UnderstandPanel state={state} onBuild={() => void buildIt()} onRetry={retry} />}
            {stage === 'board' && <BoardPanel state={state} onRebuild={() => void buildIt()} />}
          </CardContent>
        </Card>
      </main>

      {stage === 'board' && spec && (
        <Card className="animate-in fade-in shrink-0 py-4 duration-500">
          <CardContent className="grid gap-6 px-5 md:grid-cols-2">
            <SummaryBlock spec={spec} compact />
            <AgentTrace steps={state.steps} thinking={false} dense className="max-h-28" />
          </CardContent>
        </Card>
      )}
    </div>
  )
}
