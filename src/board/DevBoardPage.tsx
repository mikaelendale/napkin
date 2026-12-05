// Dev only: /?dev=board[&fixture=cat|robot|heart|flower|pumpkin|sample|circuit] compiles a fixture (or the hand-written
// sample board, or a drawn circuit's own code), builds it in the worker and shows it.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { compile } from '../../core/compile.js'
import { IntentSpec } from '../../core/schema.js'
import cat from '../../fixtures/cat.json'
import circuitLed from '../../fixtures/circuit-led.json'
import flower from '../../fixtures/flower.json'
import heart from '../../fixtures/heart.json'
import pumpkin from '../../fixtures/pumpkin.json'
import robot from '../../fixtures/robot.json'
import sampleCode from '../../fixtures/sample-board.tsx?raw'
import { BoardView } from './BoardView'
import { buildBoard, isSuperseded, type BuildResult } from './build'

const FIXTURES: Record<string, unknown> = { cat, robot, heart, flower, pumpkin }

export default function DevBoardPage() {
  const fixture = new URLSearchParams(location.search).get('fixture') ?? 'cat'
  const code = useMemo(
    () => (fixture === 'sample' ? sampleCode : fixture === 'circuit' ? circuitLed.circuit.code : compile(IntentSpec.parse(FIXTURES[fixture] ?? cat)).code),
    [fixture],
  )
  const [result, setResult] = useState<BuildResult>()
  const [building, setBuilding] = useState(false)
  const [runs, setRuns] = useState(0)

  const build = useCallback(async () => {
    setBuilding(true)
    try {
      const r = await buildBoard(code)
      setResult(r)
      setRuns((n) => n + 1)
    } catch (err) {
      if (!isSuperseded(err)) throw err
    } finally {
      setBuilding(false)
    }
  }, [code])

  useEffect(() => {
    void build()
  }, [build])

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-medium">Board viewer (dev): {fixture}</h1>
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
