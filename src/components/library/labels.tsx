'use client'
import { useState } from 'react'
export type Label = { id: number; code: string; name: string; center: string }
export function Labels({ items }: { items: Label[] }) {
  const [error, set] = useState('')
  async function preview() {
    const win = window.open('', '_blank')
    if (!win) {
      set('Zezwól na otwieranie okna podglądu.')
      return
    }
    set('')
    const d = win.document
    const meta = d.createElement('meta')
    meta.name = 'viewport'
    meta.content = 'width=device-width, initial-scale=1'
    d.head.append(meta)
    d.title = 'WallDecor · etykiety QR'
    d.documentElement.lang = 'pl'
    d.body.textContent = 'Przygotowuję etykiety…'
    try {
      const qr = await import('qrcode')
      const style = d.createElement('style')
      d.head.append(style)
      d.body.replaceChildren()
      const bar = d.createElement('header')
      bar.innerHTML =
        '<strong>WallDecor · Etykiety QR</strong> <select aria-label="Papier"><option value="a4">A4 · 27 etykiet 63 × 30 mm</option><option value="50x30">50 × 30 mm</option><option value="40x30">40 × 30 mm</option><option value="40x25">40 × 25 mm</option><option value="50x25">50 × 25 mm</option><option value="30x40">30 × 40 mm</option><option value="30x30">30 × 30 mm</option><option value="50x50">50 × 50 mm</option><option value="89x28">89 × 28 mm</option><option value="roll">Rolka · własny rozmiar</option></select> <span><label>Szerokość <input type="number" min="25" max="110" step="0.1" value="89"> mm</label> <label>Wysokość <input type="number" min="25" max="110" step="0.1" value="28"> mm</label></span> <button>Drukuj / PDF</button><p>Wybierz taki sam papier w sterowniku. Ustaw skalę 100%, marginesy na zero, wyłącz nagłówki i stopki. Najpierw wydrukuj jedną stronę. PNG zapisuje etykietę w wybranym formacie do aplikacji drukarki. Wymiary to szerokość × wysokość.</p>'
      bar.querySelector('strong')!.textContent += ' · ' + items.length
      d.body.append(bar)
      const format = bar.querySelector('select')!,
        button = bar.querySelector('button')!,
        [width, height] = Array.from(bar.querySelectorAll('input'))
      const saved = localStorage.getItem('wd-label-format')?.split(',')
      if (saved?.length === 3 && Array.from(format.options).some((o) => o.value === saved[0])) {
        format.value = saved[0]
        width.value = saved[1]
        height.value = saved[2]
      }
      function render(item: Label, w: number, h: number) {
        const card = d.createElement('article')
        const image = d.createElement('img')
        image.alt = item.code
        const canvas = d.createElement('canvas')
        qr.toCanvas(canvas, new URL('/biblioteka?scan=' + item.id, window.location.origin).href, {
          scale: 10,
          margin: 4,
          errorCorrectionLevel: 'M',
        })
        const out = d.createElement('canvas')
        const W = (out.width = Math.round(w * 16)),
          H = (out.height = Math.round(h * 16))
        const ctx = out.getContext('2d')!
        ctx.fillStyle = 'white'
        ctx.fillRect(0, 0, W, H)
        const vertical = w <= h
        const modules = canvas.width / 10
        const side =
          Math.floor(Math.min(vertical ? W - 32 : W * 0.45, vertical ? H * 0.59 : H - 40) / modules) * modules
        ctx.imageSmoothingEnabled = false
        ctx.drawImage(
          canvas,
          Math.round(vertical ? (W - side) / 2 : 20),
          Math.round(vertical ? 12 : (H - side) / 2),
          side,
          side,
        )
        const x = vertical ? W / 2 : side + 36,
          y = vertical ? side + 14 : 24
        const space = vertical ? W - 44 : W - x - 32,
          available = H - y - 22
        const size = Math.min(48, available / 5.5, space / 8)
        ctx.textAlign = vertical ? 'center' : 'left'
        ctx.textBaseline = 'middle'
        ctx.fillStyle = '#000'
        const top = y + available / 2 - size * 2
        ctx.font = Math.round(size * 0.76) + 'px sans-serif'
        ctx.fillText('WallDecor · ' + item.center, x, top, space)
        ctx.font = 'bold ' + Math.round(size) + 'px Georgia, serif'
        let rest = item.name
        const lines: string[] = []
        while (rest && lines.length < 3) {
          let n = rest.length
          while (n > 1 && ctx.measureText(rest.slice(0, n)).width > space) n--
          if (n < rest.length && rest.lastIndexOf(' ', n) > n / 2) n = rest.lastIndexOf(' ', n)
          lines.push(rest.slice(0, n))
          rest = rest.slice(n).trimStart()
        }
        if (rest) lines[2] += '…'
        lines.forEach((line, i) =>
          ctx.fillText(line, x, top + size * (2 + (i - (lines.length - 1) / 2) * 1.1), space),
        )
        ctx.font = 'bold ' + Math.round(size * 0.89) + 'px monospace'
        ctx.fillText(item.code, x, top + size * 4, space)
        image.src = out.toDataURL()
        // Release the backing stores before rendering the next label on mobile.
        canvas.width = out.width = 0
        const png = d.createElement('a')
        png.textContent = 'Pobierz PNG'
        png.href = image.src
        png.download = item.code + '-' + w + 'x' + h + '.png'
        card.append(image, png)
        return card
      }
      function layout() {
        const custom = format.value === 'roll',
          roll = format.value !== 'a4'
        const [w, h] = custom
          ? [Number(width.value), Number(height.value)]
          : roll
            ? format.value.split('x').map(Number)
            : [63, 30]
        bar.querySelector('span')!.hidden = !custom
        button.disabled = !w || !h || (custom && (!width.checkValidity() || !height.checkValidity()))
        if (button.disabled) {
          d.querySelectorAll('main').forEach((el) => el.remove())
          return
        }
        const cards = items.map((item) => render(item, w, h))
        localStorage.setItem('wd-label-format', [format.value, width.value, height.value].join(','))

        style.textContent = `@page{size:${roll ? w + 'mm ' + h + 'mm' : 'A4'};margin:0}
 *{box-sizing:border-box}body{margin:0;background:#eeeae0;color:black;font:14px sans-serif}
 header{padding:18px;background:white}input,select,button{padding:9px;margin:4px}button{background:#213c34;color:white}
 main{background:white;margin:6mm auto;display:grid;align-content:start;grid-template-columns:repeat(${roll ? 1 : 3},${w}mm);width:${roll ? w : 210}mm;padding:${roll ? 0 : '13mm 10.5mm'};break-after:page}
 main:last-child{break-after:auto}article{outline:1px dashed #bbb;width:${w}mm;break-inside:avoid;text-align:center;padding-bottom:8px}
 img{width:100%;height:auto;display:block}main{max-width:100%;overflow:auto}header{line-height:1.55}a{color:#213c34}
 @media print{header,article a{display:none}body{background:white}main{margin:0;overflow:visible;max-width:none}article{outline:none;padding:0;height:${h - 0.15}mm;overflow:hidden}img{height:100%}}`
        d.querySelectorAll('main').forEach((el) => el.remove())
        const size = roll ? 1 : 27
        for (let i = 0; i < cards.length; i += size) {
          const page = d.createElement('main')
          page.append(...cards.slice(i, i + size))
          d.body.append(page)
        }
      }
      bar.oninput = layout
      layout()
      button.onclick = async () => {
        await Promise.all(Array.from(d.images, (img) => img.decode()))
        win.print()
      }
    } catch {
      d.body.textContent = 'Nie udało się przygotować etykiet. Odśwież Bibliotekę i spróbuj ponownie.'
    }
  }
  return (
    <>
      <button type="button" disabled={!items.length} onClick={preview}>
        Etykiety QR · {items.length}
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  )
}
