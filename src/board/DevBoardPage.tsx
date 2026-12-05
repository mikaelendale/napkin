// Dev only: /?dev=board builds fixtures/sample-board.tsx in the worker and shows it.
import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import sampleCode from '../../fixtures/sample-board.tsx?raw'
import { BoardView } from './BoardView'
import { buildBoard, isSuperseded, type BuildResult } from './build'

export default function DevBoardPage() {
  const [result, setResult] = useState<BuildResult>()
  const [building, setBuilding] = useState(false)
  const [runs, setRuns] = useState(0)

  const build = useCallback(async () => {
    setBuilding(true)
    try {
      const r = await buildBoard(sampleCode)
      setResult(r)
      setRuns((n) => n + 1)
    } catch (err) {
      if (!isSuperseded(err)) throw err
    } finally {
      setBuilding(false)
    }
  }, [])

  useEffect(() => {
    void build()
  }, [build])

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-medium">Board viewer (dev)</h1>
        <Button variant="outline" size="sm" onClick={build} disabled={building}>
          Build again
        </Button>
      </header>
      <p className="font-mono text-sm" data-testid="build-status">
        {building
          ? 'building'
          : result
            ? `built in ${(result.ms / 1000).toFixed(1)} s · ${result.errors.length} errors · ${result.warnings} warnings · ${result.circuitJson.length} elements · run ${runs}`
            : 'idle'}
      </p>
      {result && result.errors.length > 0 && (
        <ul className="text-destructive font-mono text-xs" data-testid="build-errors">
          {result.errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}
      <BoardView circuitJson={result?.circuitJson} building={building} height={560} />
    </div>
  )
}
