// Phase 0 shell: the plan's one-screen layout with placeholders, wired to /api/design.
// Build the real Draw / Understand / Board states from here (docs/PLAN.md "UI" and "Look and feel").
import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import type { IntentSpec } from '../core/schema.js'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { photoToDataUrl, streamDesign } from '@/lib/design-client'

export default function App() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [photo, setPhoto] = useState<string>()
  const [steps, setSteps] = useState<string[]>([])
  const [spec, setSpec] = useState<IntentSpec>()
  const [busy, setBusy] = useState(false)

  async function design(image?: string) {
    setBusy(true)
    setSteps([])
    setSpec(undefined)
    try {
      for await (const e of streamDesign({ image })) {
        if (e.type === 'step') setSteps((s) => [...s, e.label])
        if (e.type === 'done') {
          setSpec(e.spec)
          setSteps((s) => [...s, `Done in ${(e.ms / 1000).toFixed(1)} s`])
        }
        if (e.type === 'error') setSteps((s) => [...s, `Error: ${e.message}`])
      }
    } finally {
      setBusy(false)
    }
  }

  async function onFile(file?: File) {
    if (!file) return
    const url = await photoToDataUrl(file)
    setPhoto(url)
    await design(url)
  }

  return (
    <div className="mx-auto flex min-h-svh max-w-7xl flex-col gap-4 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-medium">Napkin</h1>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        <Button onClick={() => fileRef.current?.click()} disabled={busy}>
          <Upload /> Upload photo
        </Button>
      </header>

      <div className="grid flex-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Drawing</CardTitle>
          </CardHeader>
          <CardContent className="grid place-items-center">
            {photo ? (
              <img src={photo} alt="Your drawing" className="max-h-[60svh] rounded-md" />
            ) : (
              <p className="text-muted-foreground text-sm">Draw a shape. Write what should light up and how. Use thick marker.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Board</CardTitle>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="3d">
              <TabsList>
                <TabsTrigger value="3d">3D</TabsTrigger>
                <TabsTrigger value="pcb">PCB</TabsTrigger>
                <TabsTrigger value="schematic">Schematic</TabsTrigger>
              </TabsList>
              <TabsContent value="3d">
                <pre className="text-muted-foreground max-h-[55svh] overflow-auto font-mono text-xs">
                  {spec ? JSON.stringify(spec, null, 2) : 'No board yet.'}
                </pre>
              </TabsContent>
              <TabsContent value="pcb" />
              <TabsContent value="schematic" />
            </Tabs>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Agent</CardTitle>
          <Button variant="outline" size="sm" onClick={() => design()} disabled={busy}>
            Try a sample
          </Button>
        </CardHeader>
        <CardContent>
          <ScrollArea className="h-32">
            <ol className="font-mono text-sm">
              {steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </ScrollArea>
        </CardContent>
      </Card>
    </div>
  )
}
