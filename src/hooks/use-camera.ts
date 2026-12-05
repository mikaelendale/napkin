// Live camera for the Draw step: device list, stream lifecycle and plain errors. Crop maths: src/lib/camera-frame.ts.
import { useCallback, useEffect, useRef, useState } from 'react'
import { cameraErrorKind, type CameraError } from '@/lib/camera-frame'

export type CameraDevice = { id: string; label: string }

const STORE_KEY = 'napkin.camera'

export function savedCameraId(): string | undefined {
  try {
    return localStorage.getItem(STORE_KEY) ?? undefined
  } catch {
    return undefined
  }
}

function saveCameraId(id: string) {
  try {
    localStorage.setItem(STORE_KEY, id)
  } catch {
    // private mode: not remembering is fine
  }
}

type CameraState = {
  stream?: MediaStream
  devices: CameraDevice[]
  deviceId?: string // the device actually streaming
  error?: CameraError
  starting: boolean
}

/**
 * Start the camera when mounted and stop every track when unmounted or switched.
 * Starts on the last chosen device if it still exists, else the browser's default.
 */
export function useCamera() {
  const [state, setState] = useState<CameraState>({ devices: [], starting: true })
  const streamRef = useRef<MediaStream | undefined>(undefined)
  const runRef = useRef(0)

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = undefined
  }, [])

  const listDevices = useCallback(async (): Promise<CameraDevice[]> => {
    const all = await navigator.mediaDevices.enumerateDevices()
    return all
      .filter((d) => d.kind === 'videoinput')
      .map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` }))
  }, [])

  const start = useCallback(
    async (wanted?: string) => {
      const run = ++runRef.current
      stop()
      setState((s) => ({ ...s, stream: undefined, error: undefined, starting: true }))
      if (!navigator.mediaDevices?.getUserMedia) {
        setState((s) => ({ ...s, error: 'unsupported', starting: false }))
        return
      }
      const video: MediaTrackConstraints = { width: { ideal: 1920 }, height: { ideal: 1080 } }
      const tryOpen = (deviceId?: string) =>
        navigator.mediaDevices.getUserMedia({ audio: false, video: deviceId ? { ...video, deviceId: { exact: deviceId } } : video })
      try {
        let stream: MediaStream
        try {
          stream = await tryOpen(wanted)
        } catch (err) {
          // A remembered camera that's gone falls back to the default one.
          if (wanted && cameraErrorKind(err) === 'none') stream = await tryOpen(undefined)
          else throw err
        }
        if (run !== runRef.current) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        const deviceId = stream.getVideoTracks()[0]?.getSettings().deviceId
        const devices = await listDevices().catch(() => [])
        if (run !== runRef.current) return
        setState({ stream, devices, deviceId, starting: false })
      } catch (err) {
        if (run !== runRef.current) return
        const devices = await listDevices().catch(() => [])
        setState({ devices, error: devices.length === 0 && cameraErrorKind(err) !== 'denied' ? 'none' : cameraErrorKind(err), starting: false })
      }
    },
    [listDevices, stop],
  )

  useEffect(() => {
    void start(savedCameraId())
    const onChange = () => void listDevices().then((devices) => setState((s) => ({ ...s, devices })), () => undefined)
    navigator.mediaDevices?.addEventListener?.('devicechange', onChange)
    return () => {
      runRef.current++
      navigator.mediaDevices?.removeEventListener?.('devicechange', onChange)
      stop()
    }
  }, [start, stop, listDevices])

  const choose = useCallback(
    (id: string) => {
      saveCameraId(id)
      void start(id)
    },
    [start],
  )

  const retry = useCallback(() => void start(savedCameraId()), [start])

  return { ...state, choose, retry }
}
