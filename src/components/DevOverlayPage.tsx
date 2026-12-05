// Dev page at /?dev=overlay: real Mastra boxes on the sample doodles, the reveal, click-to-select, and the summary.
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { summarize } from '../../core/summary.js'
import type { IntentSpec } from '../../core/schema.js'
import catPhoto from '../../samples/test-cat.png'
import robotPhoto from '../../samples/test-robot.png'
import catSpec from './dev-cat-spec.json'
import robotSpec from './dev-robot-spec.json'
import { PhotoOverlay } from './PhotoOverlay'

const SAMPLES = [
  { name: 'Cat', src: catPhoto, spec: catSpec as IntentSpec },
  { name: 'Robot', src: robotPhoto, spec: robotSpec as IntentSpec },
]

export default function DevOverlayPage() {
  const [run, setRun] = useState(0)
  const [selected, setSelected] = useState<string>()

  return (
    <div className="mx-auto flex min-h-svh max-w-7xl flex-col gap-4 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-medium">Photo overlay (dev)</h1>
        <Button variant="outline" onClick={() => setRun((r) => r + 1)}>
          Replay
        </Button>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        {SAMPLES.map(({ name, src, spec }) => {
          const summary = summarize(spec)
          return (
            <Card key={name}>
              <CardHeader>
                <CardTitle>{name}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col items-center gap-4">
                <PhotoOverlay
                  key={`${name}-${run}`}
                  src={src}
                  spec={spec}
                  reveal
                  selected={selected}
                  onLandmarkClick={(id) => setSelected((s) => (s === id ? undefined : id))}
                  className="max-h-[60svh] rounded-md"
                />
                <div className="w-full space-y-1 text-sm">
                  <p className="font-medium">{summary.headline}</p>
                  {summary.lines.map((l) => (
                    <p key={l} className="text-muted-foreground">
                      {l}
                    </p>
                  ))}
                  {[...summary.notes, ...summary.unsupported].map((n) => (
                    <p key={n} className="text-muted-foreground">
                      {n}
                    </p>
                  ))}
                  <p className="font-mono text-xs text-muted-foreground">selected: {selected ?? 'none'}</p>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
