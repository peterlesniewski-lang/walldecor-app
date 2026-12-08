'use client'

import { useRef, useState, type PointerEvent } from 'react'
import { Eraser } from 'lucide-react'
import css from './display.module.css'

export function SignaturePad({
  disabled,
  onChange,
}: {
  disabled: boolean
  onChange: (canvas: HTMLCanvasElement | null) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef<{ pointer: number; x: number; y: number } | null>(null)
  const [ink, setInk] = useState(false)

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    return [
      ((event.clientX - rect.left) * event.currentTarget.width) / rect.width,
      ((event.clientY - rect.top) * event.currentTarget.height) / rect.height,
    ]
  }

  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (disabled || drawing.current || (event.pointerType === 'mouse' && event.button !== 0)) return
    event.preventDefault()
    const [x, y] = point(event)
    event.currentTarget.setPointerCapture?.(event.pointerId)
    drawing.current = { pointer: event.pointerId, x, y }
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (disabled || drawing.current?.pointer !== event.pointerId) return
    const stroke = drawing.current
    const ctx = event.currentTarget.getContext('2d')
    if (!ctx) return
    const [x, y] = point(event)
    if (Math.hypot(x - stroke.x, y - stroke.y) < 0.6) return
    ctx.strokeStyle = '#173c33'
    ctx.lineWidth = 3.5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(stroke.x, stroke.y)
    ctx.lineTo(x, y)
    ctx.stroke()
    drawing.current = { ...stroke, x, y }
    setInk(true)
    onChange(event.currentTarget)
  }

  function stop(event: PointerEvent<HTMLCanvasElement>) {
    if (drawing.current?.pointer === event.pointerId) drawing.current = null
  }

  function erase() {
    const target = canvas.current
    if (target) target.getContext('2d')?.clearRect(0, 0, target.width, target.height)
    drawing.current = null
    setInk(false)
    onChange(null)
  }

  return (
    <div>
      <canvas
        ref={canvas}
        width={900}
        height={280}
        className={css.canvas}
        aria-label="Pole podpisu klienta"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
      />
      <button className={css.quiet} type="button" onClick={erase} disabled={disabled || !ink}>
        <Eraser size={17} /> Wyczyść podpis
      </button>
    </div>
  )
}
