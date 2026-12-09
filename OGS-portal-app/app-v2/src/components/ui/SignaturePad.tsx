/** Finger/stylus signature on a canvas. Emits a PNG (base64, no data: prefix) after each stroke, or null when cleared. */
import { useEffect, useRef, useState } from 'react'

export function SignaturePad({ onChange }: { onChange: (pngBase64: string | null) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const [hasInk, setHasInk] = useState(false)

  // Match the backing store to the displayed size so strokes are crisp and land under the finger.
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const { width, height } = c.getBoundingClientRect()
    c.width = Math.round(width * ratio)
    c.height = Math.round(height * ratio)
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.scale(ratio, ratio)
    ctx.lineWidth = 2.5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#000'
  }, [])

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = e.currentTarget.getContext('2d')
    if (!ctx) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drawing.current = true
    const p = point(e)
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    ctx.lineTo(p.x + 0.1, p.y + 0.1)
    ctx.stroke()
  }
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    const ctx = e.currentTarget.getContext('2d')
    const p = point(e)
    ctx?.lineTo(p.x, p.y)
    ctx?.stroke()
  }
  const end = () => {
    if (!drawing.current) return
    drawing.current = false
    setHasInk(true)
    const url = canvas.current?.toDataURL('image/png') ?? ''
    onChange(url.split(',')[1] ?? null)
  }
  const clear = () => {
    const c = canvas.current
    c?.getContext('2d')?.clearRect(0, 0, c.width, c.height)
    setHasInk(false)
    onChange(null)
  }

  return (
    <div className="signature">
      <canvas
        ref={canvas}
        className="signature__canvas"
        aria-label="Signature pad: sign with your finger"
        role="img"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onPointerLeave={end}
      />
      <div className="row row--between">
        <span className="small muted">{hasInk ? 'Signed' : 'Sign above'}</span>
        <button type="button" className="btn btn--secondary btn--sm" onClick={clear} disabled={!hasInk}>
          Clear
        </button>
      </div>
    </div>
  )
}
