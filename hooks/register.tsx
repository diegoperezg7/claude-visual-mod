import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Shown } from '../types'

import { ICONS, iconSvg } from './icons'
import { type Img, imagesOf, loadImages, openFile } from './image'
import { EXTRA, LOGOS, logoKeys, logoName, logoSvg } from './logos'
import { mermaidKind, parseMindmap, parsePie, parseTimeline } from './mermaid-extra'
import { renderMermaidASCII, renderMermaidSVG } from './vendor/mermaid'

// Blocks Claude can ask for. Compact format to keep token use low.
type Kpi = { label: string; value: string | number; delta?: string; icon?: string; trend?: number[]; tone?: Tone }
type Block =
  | { type: 'kpi'; items: Kpi[] }
  | { type: 'bars'; title?: string; items: { label: string; value: number; tone?: Tone }[] }
  | { type: 'line'; title?: string; labels: string[]; series: { name: string; values: number[] }[] }
  | { type: 'table'; title?: string; columns: string[]; rows: (string | number)[][] }
  | { type: 'progress'; title?: string; items: { label: string; value: number; max?: number }[] }
  | { type: 'flow'; title?: string; nodes: { id: string; label: string; icon?: string }[]; edges: [string, string, string?][] }
  | { type: 'text'; md: string }
  | { type: 'mermaid'; title?: string; code: string }
  | { type: 'donut'; title?: string; center?: string; items: { label: string; value: number; tone?: Tone }[] }
  | { type: 'gbars'; title?: string; stacked?: boolean; labels: string[]; series: { name: string; values: number[] }[] }
  | { type: 'gantt'; title?: string; items: { label: string; from: string | number; to: string | number; tone?: Tone }[] }
  | { type: 'heatmap'; title?: string; rows: string[]; cols: string[]; values: number[][] }
  | { type: 'compare'; title?: string; items: { title: string; points: string[]; tone?: Tone; icon?: string }[] }
  | { type: 'board'; title?: string; columns: { title: string; tone?: Tone; items: { title: string; note?: string; tone?: Tone }[] }[] }
  | { type: 'radar'; title?: string; axes: string[]; max?: number; series: { name: string; values: number[] }[] }
  | { type: 'funnel'; title?: string; items: { label: string; value: number }[] }
  | { type: 'waterfall'; title?: string; items: { label: string; value: number; total?: boolean }[] }
  | { type: 'gauge'; title?: string; items: { label: string; value: number; max?: number; unit?: string; lowerIsBetter?: boolean }[] }
  | { type: 'svg'; title?: string; alt?: string; code: string; ascii?: string }
  | { type: 'image'; title?: string; alt?: string; path: string }
type Visual = { title?: string; lang?: Lang; blocks: Block[] }
type Lang = 'es' | 'en'

// The few strings the mod writes itself; everything else comes from Claude, already in the user's language.
const TEXT = {
  en: { locale: 'en-US', bar: 'Bar chart', line: 'Line chart', flow: 'Flow diagram', donut: 'Donut chart', gbars: 'Grouped bar chart', gantt: 'Timeline', heat: 'Heatmap', diagram: 'Diagram', invalid: 'Invalid diagram', timeline: 'Timeline', radar: 'Radar chart', funnel: 'Funnel', waterfall: 'Waterfall chart', gauge: 'Gauge', picture: 'Picture', save: 'Save SVG', copy: 'Copy image', saved: 'Saved', noPng: '(no PNG: install rsvg-convert)', copied: 'SVG copied', copiedImg: 'Image copied', zoom: 'Zoom', noZoom: 'Could not open it (needs macOS and rsvg-convert)', noOpen: 'Could not open the file', failed: 'Export failed' },
  es: { locale: 'es-ES', bar: 'Grafico de barras', line: 'Grafico de lineas', flow: 'Diagrama de flujo', donut: 'Grafico de donut', gbars: 'Barras agrupadas', gantt: 'Cronograma', heat: 'Mapa de calor', diagram: 'Diagrama', invalid: 'Diagrama no valido', timeline: 'Linea de tiempo', radar: 'Grafico radar', funnel: 'Embudo', waterfall: 'Cascada', gauge: 'Indicador', picture: 'Imagen', save: 'Guardar SVG', copy: 'Copiar imagen', saved: 'Guardado', noPng: '(sin PNG: instala rsvg-convert)', copied: 'SVG copiado', copiedImg: 'Imagen copiada', zoom: 'Ampliar', noZoom: 'No se pudo abrir (requiere macOS y rsvg-convert)', noOpen: 'No se pudo abrir el archivo', failed: 'No se pudo exportar' },
}

// Traffic-light colors for status and progress; categorical colors for everything else.
export const TONE = { ok: '#10b981', warn: '#f59e0b', bad: '#ef4444' } as const
type Tone = keyof typeof TONE
const SERIES = ['#3b82f6', '#f97316', '#8b5cf6', '#ec4899', '#64748b', '#6366f1']
const FRAME = '#64748b'

// Progress as a percentage: green >= 75, amber >= 40, red below.
export const levelTone = (value: number, max = 100): Tone => {
  const pct = max > 0 ? (value / max) * 100 : 0
  return pct >= 75 ? 'ok' : pct >= 40 ? 'warn' : 'bad'
}
// Status written in a table cell: colored only when recognized (Spanish or English).
export function statusTone(text: string): Tone | undefined {
  if (/bloque|blocked|error|fall|fail|cancel|ca[ií]d|down\b|critic|rechaz|reject|vencid|overdue|ko\b/i.test(text)) return 'bad'
  if (/curso|pendiente|pending|revisi|review|espera|waiting|parcial|partial|riesgo|risk|progreso|progress|abiert|open\b|retras|delay/i.test(text)) return 'warn'
  if (/complet|hecho|listo|ready|cerrad|closed|resuelt|resolved|produc|activ|operativ|live\b|\bok\b|done|aprobad|approved/i.test(text)) return 'ok'
  return undefined
}

const INK = '#8a94a3' // gray that reads on both light and dark backgrounds
const esc = (s: unknown) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
// ponytail: set per render (rendering is synchronous); pass it down if renders ever interleave.
let locale = 'en-US'
const fmt = (n: number) => (Math.abs(n) >= 1000 ? n.toLocaleString(locale) : String(+n.toFixed(2)))

// ---------- SVG (VS Code and Desktop) ----------

// Desktop draws Svg with isInteractive in a sandboxed frame: <title> tooltips and :hover work there.
// VS Code draws an image, where this CSS and the titles do nothing.
const HOVER = '<style>.m{transition:opacity .15s}svg:hover .m{opacity:.45}svg:hover .m:hover{opacity:1}</style>'
const frame = (w: number, h: number, inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Inter,system-ui,sans-serif">${HOVER}${inner}</svg>`
const tip = (s: string) => `<title>${esc(s)}</title>`
const fit = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

// Exported copy: solid white background so it does not turn transparent when pasted.
export const withBackground = (svg: string) => svg.replace(/<svg\b[^>]*>/, m => `${m}<rect width="100%" height="100%" fill="#ffffff"/>`)
export const slug = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'chart'

export function barsSvg(items: { label: string; value: number; tone?: Tone }[]): string {
  const w = 560, row = 26, labelW = 140, h = items.length * row + 8
  const max = Math.max(...items.map(i => i.value), 0) || 1
  const rows = items.map((it, i) => {
    const y = 4 + i * row
    const bw = Math.max(2, ((w - labelW - 70) * Math.max(0, it.value)) / max)
    return `<text x="${labelW - 8}" y="${y + 17}" text-anchor="end" font-size="13" fill="${INK}">${esc(it.label)}</text>` +
      `<rect class="m" x="${labelW}" y="${y + 4}" width="${bw}" height="18" rx="4" fill="${it.tone && TONE[it.tone] ? TONE[it.tone] : SERIES[0]}">${tip(`${it.label}: ${fmt(it.value)}`)}</rect>` +
      `<text x="${labelW + bw + 6}" y="${y + 17}" font-size="12" fill="${INK}">${esc(fmt(it.value))}</text>`
  })
  return frame(w, h, rows.join(''))
}

export function lineSvg(labels: string[], series: { name: string; values: number[] }[]): string {
  const w = 560, h = 240, l = 44, r = 12, t = 28, b = 28
  const all = series.flatMap(s => s.values)
  const lo = Math.min(...all, 0), hi = Math.max(...all) || 1
  const n = Math.max(labels.length, ...series.map(s => s.values.length), 2)
  const x = (i: number) => l + (i * (w - l - r)) / (n - 1)
  const y = (v: number) => t + (h - t - b) * (1 - (v - lo) / (hi - lo || 1))
  const grid = [0, 0.5, 1].map(f => {
    const v = lo + (hi - lo) * f
    return `<line x1="${l}" x2="${w - r}" y1="${y(v)}" y2="${y(v)}" stroke="${INK}" stroke-opacity=".25"/>` +
      `<text x="${l - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="${INK}">${esc(fmt(v))}</text>`
  })
  const step = Math.ceil(labels.length / 8)
  const xs = labels.map((lb, i) => (i % step ? '' :
    `<text x="${x(i)}" y="${h - 8}" text-anchor="middle" font-size="11" fill="${INK}">${esc(lb)}</text>`))
  const lines = series.map((s, k) =>
    `<polyline fill="none" stroke="${SERIES[k % SERIES.length]}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/>`)
  const dots = series.map((s, k) => s.values.map((v, i) =>
    `<circle class="m" cx="${x(i)}" cy="${y(v)}" r="3.5" fill="${SERIES[k % SERIES.length]}">${tip(`${s.name} · ${labels[i] ?? i + 1}: ${fmt(v)}`)}</circle>`).join(''))
  const legend = series.map((s, k) =>
    `<rect x="${l + k * 120}" y="6" width="10" height="10" rx="2" fill="${SERIES[k % SERIES.length]}"/>` +
    `<text x="${l + k * 120 + 14}" y="15" font-size="12" fill="${INK}">${esc(s.name)}</text>`)
  return frame(w, h, `${grid.join('')}${xs.join('')}${lines.join('')}${dots.join('')}${legend.join('')}`)
}

// Layers by distance from the roots: a simple layout that is enough for flows.
export function layers(nodes: { id: string }[], edges: [string, string, string?][]): string[][] {
  const level = new Map<string, number>(nodes.map(n => [n.id, 0]))
  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false
    for (const [a, b2] of edges) {
      const next = (level.get(a) ?? 0) + 1
      if (level.has(b2) && next > (level.get(b2) ?? 0) && next < nodes.length) {
        level.set(b2, next)
        changed = true
      }
    }
    if (!changed) break
  }
  const out: string[][] = []
  for (const n of nodes) (out[level.get(n.id) ?? 0] ??= []).push(n.id)
  return out.filter(Boolean)
}

// Approximate width of one character at 12px Inter, used to size boxes to their text.
const CH = 6.8

// A label in at most two lines of `n` characters; what does not fit ends in an ellipsis.
export function wrap2(s: string, n: number): string[] {
  if (s.length <= n) return [s]
  const words = s.split(/\s+/)
  let first = ''
  while (words.length && (first ? first.length + 1 : 0) + words[0]!.length <= n) first = first ? `${first} ${words.shift()}` : words.shift()!
  if (!first) return [s.slice(0, n), fit(s.slice(n), n)]
  return [first, fit(words.join(' '), n)]
}

// A picture Claude draws itself. Two layers: it is always drawn as a plain image (never in Desktop's
// interactive frame, where it could run), and it is rebuilt, not filtered: a linear scan copies only
// allowlisted elements and attributes into new markup. No <style> and no style attribute (CSS is too
// rich to vet), url() only to a local #id, href only to a local #id, every & re-escaped so entities
// cannot spell anything. Unknown elements are dropped; script-like ones with their content.
const SVG_TAGS = new Set(`svg g path rect circle ellipse line polyline polygon text tspan textPath defs linearGradient
radialGradient stop title desc clipPath mask pattern marker symbol use filter feGaussianBlur feOffset feBlend feFlood
feComposite feMerge feMergeNode feDropShadow feColorMatrix logo`.split(/\s+/).map(t => t.toLowerCase()))
const SKIP_BODY = new Set(['script', 'style', 'foreignobject', 'iframe', 'object', 'embed', 'audio', 'video', 'noscript'])
const SVG_ATTRS = new Set(`id viewBox width height x y x1 y1 x2 y2 cx cy r rx ry fx fy d points fill fill-opacity fill-rule
stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset stroke-miterlimit
opacity transform font-family font-size font-weight font-style text-anchor dominant-baseline alignment-baseline
letter-spacing word-spacing text-decoration textLength lengthAdjust startOffset offset stop-color stop-opacity
gradientUnits gradientTransform spreadMethod patternUnits patternTransform preserveAspectRatio marker-start marker-mid
marker-end markerWidth markerHeight markerUnits refX refY orient clip-path clip-rule clipPathUnits mask maskUnits filter
filterUnits stdDeviation dx dy in in2 result mode operator values type flood-color flood-opacity rotate visibility display
paint-order vector-effect href xlink:href xmlns xmlns:xlink name size`.split(/\s+/).map(t => t.toLowerCase()))
const safeValue = (name: string, v: string) => {
  if (/^(xlink:)?href$/.test(name)) return /^#[\w.-]+$/.test(v)
  if (name === 'xmlns' || name === 'xmlns:xlink') return /^http:\/\/www\.w3\.org\/(2000\/svg|1999\/xlink)$/.test(v)
  return !/[<>\\&]|javascript:|expression|@import/i.test(v) && !/url\(\s*(?!#[\w.-]+\s*\))/i.test(v)
}
const attrEsc = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
// The picture needs an explicit size: with only a viewBox, VS Code draws it as a small thumbnail.
// Width from the viewBox, kept between 480 and 760 so it reads in a chat column; height in proportion.
function sizeRoot(attrs: string[]) {
  const vb = attrs.find(x => /^viewBox=/i.test(x))?.match(/"\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/)
  const num = (n: string) => Number(attrs.find(x => x.startsWith(`${n}="`))?.slice(n.length + 2, -1))
  let w = vb ? Number(vb[1]) : num('width'), h = vb ? Number(vb[2]) : num('height')
  if (!(w > 0 && h > 0)) { w = 760; h = 400 }
  const width = Math.round(Math.min(760, Math.max(480, w))), height = Math.round((width * h) / w)
  for (let k = attrs.length - 1; k >= 0; k--) if (/^(width|height)=/.test(attrs[k]!)) attrs.splice(k, 1)
  if (!vb) attrs.push(`viewBox="0 0 ${w} ${h}"`)
  attrs.push(`width="${width}"`, `height="${height}"`)
}
export function cleanSvg(code: string): string {
  if (code.length > 60_000) throw new Error('SVG too large')
  const src = code.trim(), lower = src.toLowerCase()
  const out: string[] = []
  const attrRe = /[\s/]*([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/y
  const open: string[] = []
  let i = 0, root = false
  while (i < src.length) {
    const lt = src.indexOf('<', i)
    if (lt < 0) { out.push(src.slice(i).replace(/</g, '&lt;')); break }
    if (lt > i && open.length) out.push(src.slice(i, lt))
    if (src.startsWith('<!--', lt)) { const e = src.indexOf('-->', lt); i = e < 0 ? src.length : e + 3; continue }
    if (src[lt + 1] === '!' || src[lt + 1] === '?') { const e = src.indexOf('>', lt); i = e < 0 ? src.length : e + 1; continue }
    const close = src[lt + 1] === '/'
    const nm = /^[a-zA-Z][\w:.-]*/.exec(src.slice(lt + (close ? 2 : 1), lt + 80))
    if (!nm) { if (open.length) out.push('&lt;'); i = lt + 1; continue }
    const tag = nm[0], low = tag.toLowerCase()
    // Attributes, read with a sticky regex (linear) until the tag ends.
    let j = lt + (close ? 2 : 1) + tag.length
    const attrs: string[] = []
    let selfClose = false
    for (;;) {
      while (j < src.length && /\s/.test(src[j]!)) j++
      if (j >= src.length) break
      if (src[j] === '>') { j++; break }
      if (src.startsWith('/>', j)) { selfClose = true; j += 2; break }
      attrRe.lastIndex = j
      const m = attrRe.exec(src)
      if (!m || attrRe.lastIndex === j) { j++; continue }
      j = attrRe.lastIndex
      const an = m[1]!.toLowerCase(), av = m[2] ?? m[3] ?? m[4] ?? ''
      if (SVG_ATTRS.has(an) && safeValue(an, av)) attrs.push(`${m[1]}="${attrEsc(av)}"`)
    }
    i = j
    if (!close && SKIP_BODY.has(low) && !selfClose) {
      const e = lower.indexOf(`</${low}`, i)
      i = e < 0 ? src.length : (src.indexOf('>', e) + 1 || src.length)
      continue
    }
    if (!SVG_TAGS.has(low)) continue
    if (!root) { if (close || low !== 'svg') throw new Error('code must be one <svg> element'); root = true }
    if (close) { if (open.at(-1) === tag) out.push(`</${open.pop()}>`); continue }
    if (low === 'svg' && !open.length) {
      if (!attrs.some(x => x.startsWith('xmlns='))) attrs.unshift('xmlns="http://www.w3.org/2000/svg"')
      sizeRoot(attrs)
    }
    out.push(`<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}${selfClose ? '/>' : '>'}`)
    if (!selfClose) open.push(tag)
  }
  if (!root) throw new Error('code must be one <svg> element')
  while (open.length) out.push(`</${open.pop()}>`)
  return out.join('')
}

// <logo name="docker" x y size/> becomes the official logo; an unknown name stays as its text.
export const withLogos = (svg: string) =>
  svg.replace(/<logo\b([^>]*?)\/?>(?:\s*<\/logo>)?/gi, (_, attrs: string) => {
    const a: Record<string, string> = {}
    for (const m of attrs.matchAll(/([\w-]+)\s*=\s*["']([^"']*)["']/g)) a[m[1]!] = m[2]!
    const size = Math.min(256, Math.max(8, Number(a.size) || 24)), x = Number(a.x) || 0, y = Number(a.y) || 0
    return logoSvg(a.name, size, x, y) ?? `<text x="${x}" y="${y + size / 2 + 4}" font-size="12" fill="${INK}">${esc(a.name ?? '')}</text>`
  })

export const customSvg = (code: string) => withLogos(cleanSvg(code))

// Boxes sized to their labels (two lines at most), gaps sized to the edge labels. Without an
// explicit `vertical`, a chain that would be wider than a chat column is drawn top to bottom.
export function flowSvg(nodes: { id: string; label: string; icon?: string }[], edges: [string, string, string?][], vertical?: boolean): string {
  const cols = layers(nodes, edges)
  const hasIcon = nodes.some(n => ICONS[n.icon ?? ''] || logoName(n.icon))
  const pad = 24 + (hasIcon ? 22 : 0)
  const longest = Math.max(1, ...nodes.map(n => n.label.length))
  const bw = Math.round(Math.min(210, Math.max(120, Math.min(longest, 28) * CH + pad)))
  const per = Math.max(8, Math.floor((bw - pad) / CH))
  const bh = nodes.some(n => n.label.length > per) ? 54 : 40
  const edgeChars = Math.max(0, ...edges.map(e => (e[2] ?? '').length))
  const deep = Math.max(...cols.map(c => c.length))
  const hGap = Math.round(Math.min(150, Math.max(56, edgeChars * 6 + 24)))
  const vert = vertical ?? (16 + cols.length * bw + (cols.length - 1) * hGap > 760 && cols.length > deep)
  const gx = vert ? 28 : hGap, gy = vert ? (edgeChars ? 46 : 36) : 22
  const side = vert && edgeChars ? Math.min(edgeChars, 26) * 6 + 12 : 0
  const pos = new Map<string, { x: number; y: number }>()
  cols.forEach((col, c) => col.forEach((id, r) => pos.set(id, vert
    ? { x: 8 + r * (bw + gx), y: 8 + c * (bh + gy) }
    : { x: 8 + c * (bw + gx), y: 8 + r * (bh + gy) })))
  const across = vert ? deep : cols.length, down = vert ? cols.length : deep
  const w = 16 + across * bw + (across - 1) * gx + side
  // Room under the boxes only for arrows that go back to an earlier column.
  const back = !vert && edges.some(([x, y]) => (cols.findIndex(c => c.includes(y)) <= cols.findIndex(c => c.includes(x))))
  const h = 16 + down * bh + (down - 1) * gy + (back ? 34 : 0)
  const label = new Map(nodes.map(n => [n.id, n.label]))
  const icon = new Map(nodes.map(n => [n.id, n.icon]))
  const arrows = edges.filter(([a, b]) => pos.has(a) && pos.has(b)).map(([a, b, lb]) => {
    const p = pos.get(a)!, q = pos.get(b)!
    let d: string, tx: number, ty: number, room: number, anchor = 'start'
    if (vert) {
      const x1 = p.x + bw / 2, y1 = p.y + bh, x2 = q.x + bw / 2, y2 = q.y
      d = y2 > y1
        ? `M${x1},${y1} C${x1},${y1 + gy / 2} ${x2},${y2 - gy / 2} ${x2},${y2 - 2}`
        : `M${p.x + bw},${p.y + bh / 2} C${p.x + bw + 30},${p.y + bh / 2} ${q.x + bw + 30},${q.y + bh / 2} ${q.x + bw},${q.y + bh / 2}`
      tx = (x1 + x2) / 2 + 8; ty = (y1 + y2) / 2 + 4; room = 26
    } else {
      const x1 = p.x + bw, y1 = p.y + bh / 2, x2 = q.x, y2 = q.y + bh / 2
      d = x2 > x1
        ? `M${x1},${y1} C${x1 + gx / 2},${y1} ${x2 - gx / 2},${y2} ${x2 - 2},${y2}`
        : `M${p.x + bw / 2},${p.y + bh} C${p.x + bw / 2},${p.y + bh + 30} ${q.x + bw / 2},${q.y + bh + 30} ${q.x + bw / 2},${q.y + bh}`
      // Beside the end with a single edge, so labels of edges that meet or split do not pile up.
      const split = edges.filter(e => e[0] === a).length > 1
      tx = split ? x2 - 6 : x1 + 6; ty = (split ? y2 : y1) - 6; room = Math.max(4, Math.floor((gx - 8) / 6))
      anchor = x2 > x1 ? (split ? 'end' : 'start') : 'middle'
      if (x2 <= x1) { tx = (x1 + x2) / 2; ty = Math.min(y1, y2) - 6 }
    }
    const t = lb ? `<text x="${tx}" y="${ty}" text-anchor="${anchor}" font-size="10" fill="${INK}">${esc(fit(lb, room))}${tip(lb)}</text>` : ''
    return `<path d="${d}" fill="none" stroke="${INK}" stroke-width="1.5" marker-end="url(#a)"/>${t}`
  })
  const boxes = [...pos].map(([id, p], i) => {
    const stroke = i % 2 ? SERIES[4] : SERIES[0]
    const full = label.get(id) ?? id
    const ico = ICONS[icon.get(id) ?? '']
    const logo = ico ? undefined : logoSvg(icon.get(id), 18, p.x + 9, p.y + bh / 2 - 9)
    const cx = p.x + bw / 2 + (ico || logo ? 11 : 0)
    const rows = wrap2(full, per)
    const y0 = p.y + bh / 2 + 4 - (rows.length - 1) * 7.5
    // One <text> per line: Desktop's frame loses tspan positions and runs the lines together.
    const text = rows.map((r, k) => `<text x="${cx}" y="${y0 + k * 15}" text-anchor="middle" font-size="12" fill="${INK}">${esc(r)}${k ? '' : tip(full)}</text>`).join('')
    return `<rect x="${p.x}" y="${p.y}" width="${bw}" height="${bh}" rx="10" fill="${SERIES[0]}" fill-opacity=".10" stroke="${stroke}" stroke-width="1.5"/>` +
      (ico ? `<svg x="${p.x + 10}" y="${p.y + bh / 2 - 8}" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ico}</svg>` : logo ?? '') + text
  })
  return frame(w, h, `<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="${INK}"/></marker></defs>${arrows.join('')}${boxes.join('')}`)
}

export function donutSvg(items: { label: string; value: number; tone?: Tone }[], center?: string): string {
  const r = 62, sw = 18, c = 2 * Math.PI * r, cx = 86, cy = 86
  const total = items.reduce((a, i) => a + Math.max(0, i.value), 0) || 1
  const gap = items.length > 1 ? sw + 4 : 0 // gap so the rounded caps stay visible
  let at = 0
  const color = (it: { tone?: Tone }, k: number) => (it.tone && TONE[it.tone]) || SERIES[k % SERIES.length]
  const arcs = items.map((it, k) => {
    const len = (Math.max(0, it.value) / total) * c
    const dash = Math.max(0.5, len - gap)
    const seg = `<circle class="m" cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color(it, k)}" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${dash} ${c - dash}" stroke-dashoffset="${-(at + gap / 2)}" transform="rotate(-90 ${cx} ${cy})">${tip(`${it.label}: ${fmt(it.value)} (${Math.round((Math.max(0, it.value) / total) * 100)}%)`)}</circle>`
    at += len
    return seg
  })
  const legend = items.map((it, k) =>
    `<rect x="190" y="${24 + k * 22}" width="10" height="10" rx="5" fill="${color(it, k)}"/>` +
    `<text x="206" y="${33 + k * 22}" font-size="12" fill="${INK}">${esc(it.label)} · ${esc(fmt(it.value))} (${Math.round((Math.max(0, it.value) / total) * 100)}%)</text>`)
  const h = Math.max(176, 32 + items.length * 22)
  const mid = center ? `<text x="${cx}" y="${cy + 6}" text-anchor="middle" font-size="18" font-weight="600" fill="${INK}">${esc(center)}</text>` : ''
  return frame(460, h, `${arcs.join('')}${mid}${legend.join('')}`)
}

export function gbarsSvg(labels: string[], series: { name: string; values: number[] }[], stacked = false): string {
  const w = 560, h = 260, l = 44, r = 12, t = 30, b = 30
  const sums = labels.map((_, i) => series.reduce((a, s) => a + Math.max(0, s.values[i] ?? 0), 0))
  const hi = (stacked ? Math.max(...sums) : Math.max(...series.flatMap(s => s.values))) || 1
  const slot = (w - l - r) / Math.max(1, labels.length)
  const y = (v: number) => (h - t - b) * (v / hi)
  const bars: string[] = []
  labels.forEach((lb, i) => {
    const x0 = l + i * slot + slot * 0.15, inner = slot * 0.7
    let base = h - b
    series.forEach((s, k) => {
      const v = Math.max(0, s.values[i] ?? 0), bh = y(v)
      if (stacked) {
        bars.push(`<rect class="m" x="${x0}" y="${base - bh}" width="${inner}" height="${bh}" fill="${SERIES[k % SERIES.length]}">${tip(`${lb} · ${s.name}: ${fmt(v)}`)}</rect>`)
        base -= bh
      } else {
        const bw = inner / series.length
        bars.push(`<rect class="m" x="${x0 + k * bw}" y="${h - b - bh}" width="${Math.max(1, bw - 2)}" height="${bh}" rx="3" fill="${SERIES[k % SERIES.length]}">${tip(`${lb} · ${s.name}: ${fmt(v)}`)}</rect>`)
      }
    })
    bars.push(`<text x="${l + i * slot + slot / 2}" y="${h - 10}" text-anchor="middle" font-size="11" fill="${INK}">${esc(lb)}</text>`)
  })
  const grid = [0, 0.5, 1].map(f => `<line x1="${l}" x2="${w - r}" y1="${h - b - y(hi * f)}" y2="${h - b - y(hi * f)}" stroke="${INK}" stroke-opacity=".25"/><text x="${l - 6}" y="${h - b - y(hi * f) + 4}" text-anchor="end" font-size="11" fill="${INK}">${esc(fmt(hi * f))}</text>`)
  const legend = series.map((s, k) => `<rect x="${l + k * 120}" y="6" width="10" height="10" rx="2" fill="${SERIES[k % SERIES.length]}"/><text x="${l + k * 120 + 14}" y="15" font-size="12" fill="${INK}">${esc(s.name)}</text>`)
  return frame(w, h, `${grid.join('')}${bars.join('')}${legend.join('')}`)
}

// ISO dates or numbers: everything becomes a number so it can be scaled.
const toNum = (v: string | number) => (typeof v === 'number' ? v : Date.parse(v))
const isDate = (v: string | number) => typeof v === 'string' && !Number.isNaN(Date.parse(v))
const short = (v: number, date: boolean) => (date ? new Date(v).toISOString().slice(5, 10).split('-').reverse().join('/') : fmt(v))

export function ganttSvg(items: { label: string; from: string | number; to: string | number; tone?: Tone }[]): string {
  const w = 560, row = 26, labelW = 130, top = 22, h = top + items.length * row + 6
  const date = isDate(items[0]?.from ?? 0)
  const lo = Math.min(...items.map(i => toNum(i.from))), hi = Math.max(...items.map(i => toNum(i.to)))
  const x = (v: number) => labelW + ((w - labelW - 10) * (v - lo)) / (hi - lo || 1)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => {
    const v = lo + (hi - lo) * f
    return `<line x1="${x(v)}" x2="${x(v)}" y1="${top - 4}" y2="${h}" stroke="${INK}" stroke-opacity=".2"/><text x="${x(v)}" y="12" text-anchor="${f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}" font-size="10" fill="${INK}">${esc(short(v, date))}</text>`
  })
  const bars = items.map((it, i) => {
    const y0 = top + i * row, a = x(toNum(it.from)), b = x(toNum(it.to))
    return `<text x="${labelW - 8}" y="${y0 + 16}" text-anchor="end" font-size="12" fill="${INK}">${esc(it.label)}</text>` +
      `<rect class="m" x="${a}" y="${y0 + 4}" width="${Math.max(4, b - a)}" height="16" rx="8" fill="${(it.tone && TONE[it.tone]) || SERIES[i % SERIES.length]}">${tip(`${it.label}: ${short(toNum(it.from), date)} → ${short(toNum(it.to), date)}`)}</rect>`
  })
  return frame(w, h, `${ticks.join('')}${bars.join('')}`)
}

export function heatSvg(rows: string[], cols: string[], values: number[][]): string {
  const labelW = 110, cw = Math.max(28, Math.min(60, 420 / Math.max(1, cols.length))), ch = 26, top = 22
  const w = labelW + cols.length * cw + 8, h = top + rows.length * ch + 6
  const all = values.flat(), lo = Math.min(...all), hi = Math.max(...all)
  const cells = rows.map((rl, i) =>
    `<text x="${labelW - 8}" y="${top + i * ch + 17}" text-anchor="end" font-size="12" fill="${INK}">${esc(rl)}</text>` +
    cols.map((cl, j) => {
      const v = values[i]?.[j] ?? 0, f = (v - lo) / (hi - lo || 1)
      return `<rect x="${labelW + j * cw + 1}" y="${top + i * ch + 1}" width="${cw - 2}" height="${ch - 2}" rx="4" fill="${SERIES[0]}" fill-opacity="${(0.08 + f * 0.92).toFixed(2)}" class="m">${tip(`${rl} · ${cl}: ${fmt(v)}`)}</rect>` +
        `<text x="${labelW + j * cw + cw / 2}" y="${top + i * ch + 17}" text-anchor="middle" font-size="10" fill="${f > 0.55 ? '#ffffff' : INK}">${esc(fmt(v))}</text>`
    }).join(''))
  const head = cols.map((c, j) => `<text x="${labelW + j * cw + cw / 2}" y="14" text-anchor="middle" font-size="11" fill="${INK}">${esc(c)}</text>`)
  return frame(w, h, `${head.join('')}${cells.join('')}`)
}

// Periods along an axis with their events underneath; one row per period when vertical.
export function timelineSvg(periods: { label: string; events: string[] }[], vertical = false): string {
  const color = (k: number) => SERIES[k % SERIES.length]
  const event = (x: number, y: number, w: number, text: string, k: number, n: number) =>
    `<rect class="m" x="${x}" y="${y}" width="${w}" height="22" rx="6" fill="${color(k)}" fill-opacity=".12" stroke="${color(k)}">${tip(text)}</rect>` +
    `<text x="${x + 8}" y="${y + 15}" font-size="11" fill="${INK}">${esc(fit(text, n))}</text>`
  if (vertical) {
    const labelW = 110, x0 = labelW + 14, ew = 300
    let y = 8
    const rows = periods.map((p, k) => {
      const top = y, n = Math.max(1, p.events.length)
      y += n * 26 + 10
      return `<circle cx="${x0}" cy="${top + 11}" r="5" fill="${color(k)}"/>` +
        `<text x="${labelW}" y="${top + 15}" text-anchor="end" font-size="12" font-weight="600" fill="${INK}">${esc(fit(p.label, 16))}${tip(p.label)}</text>` +
        p.events.map((ev, j) => event(x0 + 14, top + j * 26, ew, ev, k, 44)).join('')
    })
    return frame(x0 + 14 + ew + 8, y, `<line x1="${x0}" x2="${x0}" y1="8" y2="${y - 10}" stroke="${INK}" stroke-opacity=".35"/>${rows.join('')}`)
  }
  const cw = 160, axis = 40, w = 16 + periods.length * cw
  const most = Math.max(1, ...periods.map(p => p.events.length))
  const cols = periods.map((p, k) => {
    const cx = 8 + k * cw + cw / 2
    return `<text x="${cx}" y="22" text-anchor="middle" font-size="12" font-weight="600" fill="${INK}">${esc(fit(p.label, 20))}${tip(p.label)}</text>` +
      `<circle cx="${cx}" cy="${axis}" r="5" fill="${color(k)}"/>` +
      p.events.map((ev, j) => event(cx - cw / 2 + 8, axis + 16 + j * 28, cw - 16, ev, k, 20)).join('')
  })
  return frame(w, axis + 16 + most * 28 + 4, `<line x1="8" x2="${w - 8}" y1="${axis}" y2="${axis}" stroke="${INK}" stroke-opacity=".35"/>${cols.join('')}`)
}

// Small trend line for a KPI card, last point marked.
export function sparkSvg(values: number[], color: string): string {
  const w = 96, h = 28, lo = Math.min(...values), hi = Math.max(...values)
  const x = (i: number) => 2 + (i * (w - 6)) / Math.max(1, values.length - 1)
  const y = (v: number) => 3 + (h - 6) * (1 - (v - lo) / (hi - lo || 1))
  const pts = values.map((v, i) => `${x(i)},${y(v)}`).join(' ')
  const last = values.length - 1
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><polyline fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${pts}"/><circle cx="${x(last)}" cy="${y(values[last] ?? 0)}" r="2.8" fill="${color}"/></svg>`
}

// Options compared on several criteria: one polygon per series over shared axes.
export function radarSvg(axes: string[], series: { name: string; values: number[] }[], max?: number): string {
  const n = Math.max(3, axes.length), r = 105, cx = 220, cy = 150
  const top = max ?? (Math.max(...series.flatMap(s => s.values)) || 1)
  const pt = (i: number, f: number) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n
    return [cx + Math.cos(a) * r * f, cy + Math.sin(a) * r * f] as const
  }
  const rings = [0.25, 0.5, 0.75, 1].map(f =>
    `<polygon points="${axes.map((_, i) => pt(i, f).join(',')).join(' ')}" fill="none" stroke="${INK}" stroke-opacity=".22"/>`)
  const spokes = axes.map((a, i) => {
    const [x, y] = pt(i, 1), [lx, ly] = pt(i, 1.18)
    const anchor = Math.abs(lx - cx) < 8 ? 'middle' : lx > cx ? 'start' : 'end'
    return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="${INK}" stroke-opacity=".22"/>` +
      `<text x="${lx}" y="${ly + 4}" text-anchor="${anchor}" font-size="11" fill="${INK}">${esc(fit(a, anchor === 'middle' ? 24 : 15))}${tip(a)}</text>`
  })
  const shapes = series.map((s, k) => {
    const c = SERIES[k % SERIES.length]
    const ps = axes.map((_, i) => pt(i, Math.max(0, Math.min(1, (s.values[i] ?? 0) / top))))
    return `<polygon points="${ps.map(p => p.join(',')).join(' ')}" fill="${c}" fill-opacity=".14" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>` +
      ps.map(([x, y], i) => `<circle class="m" cx="${x}" cy="${y}" r="3.5" fill="${c}">${tip(`${s.name} · ${axes[i]}: ${fmt(s.values[i] ?? 0)}`)}</circle>`).join('')
  })
  const legend = series.map((s, k) =>
    `<rect x="${12 + k * 120}" y="${cy + r + 40}" width="10" height="10" rx="2" fill="${SERIES[k % SERIES.length]}"/>` +
    `<text x="${26 + k * 120}" y="${cy + r + 49}" font-size="12" fill="${INK}">${esc(fit(s.name, 14))}</text>`)
  return frame(440, cy + r + 58, `${rings.join('')}${spokes.join('')}${shapes.join('')}${legend.join('')}`)
}

// Stages that narrow down: width relative to the first stage, with the share kept from the previous one.
export function funnelSvg(items: { label: string; value: number }[]): string {
  const w = 560, row = 34, labelW = 150, room = w - labelW - 110, first = Math.max(...items.map(i => i.value), 0) || 1
  const rows = items.map((it, i) => {
    const bw = Math.max(6, (room * Math.max(0, it.value)) / first), x = labelW + (room - bw) / 2, y = 4 + i * row
    const prev = items[i - 1]?.value
    const step = prev ? ` · ${Math.round((it.value / prev) * 100)}%` : ''
    return `<text x="${labelW - 10}" y="${y + 20}" text-anchor="end" font-size="13" fill="${INK}">${esc(fit(it.label, 20))}${tip(it.label)}</text>` +
      `<rect class="m" x="${x}" y="${y + 3}" width="${bw}" height="${row - 6}" rx="6" fill="${SERIES[0]}" fill-opacity="${(1 - (i / Math.max(1, items.length)) * 0.6).toFixed(2)}">${tip(`${it.label}: ${fmt(it.value)}${step}`)}</rect>` +
      `<text x="${labelW + room + 10}" y="${y + 20}" font-size="12" fill="${INK}">${esc(fmt(it.value))}${esc(step)}</text>`
  })
  return frame(w, items.length * row + 8, rows.join(''))
}

// Running total: rises in green, falls in red, totals (from zero) in blue, joined by dotted steps.
export function waterfallSvg(items: { label: string; value: number; total?: boolean }[]): string {
  const w = 560, h = 260, l = 50, r = 12, t = 16, b = 34
  let run = 0
  const bars = items.map(it => {
    const from = it.total ? 0 : run
    const to = it.total ? run : run + it.value
    if (!it.total) run = to
    return { ...it, from, to }
  })
  const lo = Math.min(0, ...bars.flatMap(x => [x.from, x.to])), hi = Math.max(0, ...bars.flatMap(x => [x.from, x.to])) || 1
  const y = (v: number) => t + (h - t - b) * (1 - (v - lo) / (hi - lo || 1))
  const slot = (w - l - r) / Math.max(1, bars.length), bw = Math.min(56, slot * 0.6)
  const out = bars.map((x, i) => {
    const x0 = l + i * slot + (slot - bw) / 2
    const top = y(Math.max(x.from, x.to)), height = Math.max(1, Math.abs(y(x.from) - y(x.to)))
    const color = x.total ? SERIES[0] : x.to >= x.from ? TONE.ok : TONE.bad
    const sign = x.total || i === 0 ? '' : x.to >= x.from ? '+' : ''
    const link = i < bars.length - 1 ? `<line x1="${x0 + bw}" x2="${x0 + slot}" y1="${y(x.to)}" y2="${y(x.to)}" stroke="${INK}" stroke-dasharray="3 3" stroke-opacity=".6"/>` : ''
    return `<rect class="m" x="${x0}" y="${top}" width="${bw}" height="${height}" rx="3" fill="${color}">${tip(`${x.label}: ${sign}${fmt(x.total ? x.to : x.value)}`)}</rect>${link}` +
      `<text x="${x0 + bw / 2}" y="${top - 5}" text-anchor="middle" font-size="10" fill="${INK}">${esc(sign + fmt(x.total ? x.to : x.value))}</text>` +
      `<text x="${x0 + bw / 2}" y="${h - 12}" text-anchor="middle" font-size="11" fill="${INK}">${esc(fit(x.label, Math.max(4, Math.floor(slot / 6.5))))}${tip(x.label)}</text>`
  })
  const zero = `<line x1="${l}" x2="${w - r}" y1="${y(0)}" y2="${y(0)}" stroke="${INK}" stroke-opacity=".35"/>`
  return frame(w, h, zero + out.join(''))
}

// Half-circle dials, one per item, `perRow` to a row; color by level (or reversed when lower is better).
export function gaugeSvg(items: { label: string; value: number; max?: number; unit?: string; lowerIsBetter?: boolean }[], perRow = 3): string {
  const cw = 180, ch = 132, cols = Math.max(1, Math.min(perRow, items.length)), rows = Math.ceil(items.length / cols)
  const r = 62, sw = 14
  const arc = (cx: number, cy: number, f: number) => {
    const a = Math.PI * (1 - f), x = cx + r * Math.cos(a), y = cy - r * Math.sin(a)
    return `M${cx - r},${cy} A${r},${r} 0 0 1 ${x},${y}`
  }
  const dials = items.map((it, k) => {
    const max = it.max ?? 100, f = Math.max(0, Math.min(1, it.value / (max || 1)))
    const tone = levelTone(it.lowerIsBetter ? max - it.value : it.value, max)
    const cx = (k % cols) * cw + cw / 2, cy = Math.floor(k / cols) * ch + 84
    return `<path d="${arc(cx, cy, 1)}" fill="none" stroke="${INK}" stroke-opacity=".2" stroke-width="${sw}" stroke-linecap="round"/>` +
      `<path class="m" d="${arc(cx, cy, Math.max(0.01, f))}" fill="none" stroke="${TONE[tone]}" stroke-width="${sw}" stroke-linecap="round">${tip(`${it.label}: ${fmt(it.value)}${it.unit ?? ''} / ${fmt(max)}${it.unit ?? ''}`)}</path>` +
      `<text x="${cx}" y="${cy - 6}" text-anchor="middle" font-size="22" font-weight="600" fill="${TONE[tone]}">${esc(fmt(it.value))}${esc(it.unit ?? '')}</text>` +
      `<text x="${cx}" y="${cy + 24}" text-anchor="middle" font-size="12" fill="${INK}">${esc(fit(it.label, 24))}${tip(it.label)}</text>`
  })
  return frame(cols * cw, rows * ch, dials.join(''))
}

// ---------- Text (terminal) ----------

// ---------- Box blocks as pictures (terminals that draw images) ----------
// kpi, table, progress, compare and board are native boxes everywhere else; in a terminal that
// draws pictures they become one image each, so the whole visual reads as pictures.

// Lucide icon or official logo at (x, y), 16 px; nothing for an unknown name.
const glyph = (name: string | undefined, x: number, y: number, color: string) =>
  name && ICONS[name]
    ? `<svg x="${x}" y="${y}" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`
    : (logoSvg(name, 16, x, y) ?? '')
// Words in lines of at most n characters.
const wrapN = (s: string, n: number) => {
  const out: string[] = []
  for (const w of s.split(/\s+/)) {
    const last = out.at(-1)
    if (last !== undefined && last.length + 1 + w.length <= n) out[out.length - 1] = `${last} ${w}`
    else out.push(w.length > n ? fit(w, n) : w)
  }
  return out
}
const toneOr = (t: Tone | undefined, d: string) => (t && TONE[t]) || d

export function kpiSvg(items: Kpi[]): string {
  const per = Math.min(4, items.length), cw = 200, ch = 92, gap = 12
  const cards = items.map((k, i) => {
    const x = (i % per) * (cw + gap), y = Math.floor(i / per) * (ch + gap)
    const has = k.icon && (ICONS[k.icon] || logoName(k.icon))
    return `<rect x="${x + 1}" y="${y + 1}" width="${cw - 2}" height="${ch - 2}" rx="10" fill="${FRAME}" fill-opacity=".08" stroke="${FRAME}"/>` +
      glyph(k.icon, x + 12, y + 12, FRAME) +
      `<text x="${x + (has ? 34 : 12)}" y="${y + 25}" font-size="12" fill="${INK}">${esc(fit(k.label, has ? 20 : 23))}</text>` +
      `<text x="${x + 12}" y="${y + 58}" font-size="24" font-weight="700" fill="${toneOr(k.tone, INK)}">${esc(fit(String(k.value), k.trend && k.trend.length > 1 ? 6 : 12))}</text>` +
      (k.delta ? `<text x="${x + 12}" y="${y + 78}" font-size="12" fill="${k.delta.trim().startsWith('-') ? TONE.bad : TONE.ok}">${esc(fit(k.delta, 24))}</text>` : '') +
      (k.trend && k.trend.length > 1 ? sparkSvg(k.trend, toneOr(k.tone, SERIES[0]!)).replace('<svg ', `<svg x="${x + cw - 106}" y="${y + 34}" `) : '')
  })
  return frame(per * cw + (per - 1) * gap, Math.ceil(items.length / per) * (ch + gap) - gap, cards.join(''))
}

export function tableSvg(columns: string[], rows: (string | number)[][]): string {
  const cap = Math.max(10, Math.floor(96 / Math.max(1, columns.length)))
  const chars = columns.map((c, i) => Math.min(cap, Math.max(c.length, ...rows.map(r => String(r[i] ?? '').length))))
  const dots = columns.map((_, i) => rows.some(r => statusTone(String(r[i] ?? ''))))
  const ws = chars.map((n, i) => Math.round(n * 7.8 + 24 + (dots[i] ? 12 : 0)))
  const w = ws.reduce((a, b) => a + b, 0), rh = 28, h = (rows.length + 1) * rh + 2
  const xs = ws.map((_, i) => ws.slice(0, i).reduce((a, b) => a + b, 0))
  const cell = (v: unknown, i: number, y: number, bold = false) => {
    const t = String(v ?? ''), tone = bold ? undefined : statusTone(t)
    const dot = tone ? `<circle cx="${xs[i]! + 15}" cy="${y - 4}" r="4" fill="${TONE[tone]}"/>` : ''
    return dot + `<text x="${xs[i]! + (tone ? 24 : 12)}" y="${y}" font-size="13"${bold ? ' font-weight="700"' : ''} fill="${INK}">${esc(fit(t, chars[i]!))}${t.length > chars[i]! ? tip(t) : ''}</text>`
  }
  const body = rows.map((r, k) => {
    const y = (k + 1) * rh
    return `<line x1="0" x2="${w}" y1="${y + 1}" y2="${y + 1}" stroke="${INK}" stroke-opacity=".3"/>` + columns.map((_, i) => cell(r[i], i, y + 19)).join('')
  })
  return frame(w, h, `<rect x="0" y="1" width="${w}" height="${rh}" rx="6" fill="${FRAME}" fill-opacity=".15"/>` + columns.map((c, i) => cell(c, i, 20, true)).join('') + body.join(''))
}

export function progressSvg(items: { label: string; value: number; max?: number }[]): string {
  const w = 560, row = 30, labelW = 170, barW = w - labelW - 60
  return frame(w, items.length * row + 4, items.map((p, i) => {
    const y = 4 + i * row, max = p.max ?? 100, pct = Math.max(0, Math.min(1, p.value / (max || 1)))
    return `<text x="${labelW - 10}" y="${y + 17}" text-anchor="end" font-size="13" fill="${INK}">${esc(fit(p.label, 22))}</text>` +
      `<rect x="${labelW}" y="${y + 5}" width="${barW}" height="14" rx="7" fill="${INK}" fill-opacity=".2"/>` +
      `<rect x="${labelW}" y="${y + 5}" width="${Math.max(pct ? 7 : 0, pct * barW)}" height="14" rx="7" fill="${TONE[levelTone(p.value, max)]}"/>` +
      `<text x="${labelW + barW + 10}" y="${y + 17}" font-size="12" fill="${INK}">${Math.round(pct * 100)}%</text>`
  }).join(''))
}

const colW = (n: number) => Math.max(120, Math.min(260, Math.floor(760 / Math.max(1, n)) - 12))
// Cards in columns (compare and board): each column a title and a stack of wrapped text cards.
function columnsSvg(cols: { title: string; color: string; icon?: string; count?: number; cards: { lines: string[]; note?: string[]; color: string }[]; bullets?: boolean }[]): string {
  const per = cols.length, cw = colW(per), gap = 12
  let h = 0
  const out = cols.map((c, i) => {
    const x = i * (cw + gap)
    let y = 4
    const g = glyph(c.icon, x + 2, y + 2, c.color)
    const title = (g || `<circle cx="${x + 7}" cy="${y + 10}" r="4" fill="${c.color}"/>`) +
      `<text x="${x + (g ? 24 : 18)}" y="${y + 15}" font-size="13" font-weight="700" fill="${INK}">${esc(fit(c.title, 28))}${c.count !== undefined ? `<tspan dx="6" font-weight="400" fill-opacity=".7">${c.count}</tspan>` : ''}</text>`
    y += 26
    const cards = c.cards.map(k => {
      const lh = 16, n = k.lines.length + (k.note?.length ?? 0), ch = n * lh + 14
      const t = `<rect x="${x + 1}" y="${y}" width="${cw - 2}" height="${ch}" rx="8" fill="${k.color}" fill-opacity=".08" stroke="${k.color}"/>` +
        k.lines.map((l, j) => `<text x="${x + 10}" y="${y + 19 + j * lh}" font-size="12" fill="${INK}">${esc(l)}</text>`).join('') +
        (k.note ?? []).map((l, j) => `<text x="${x + 10}" y="${y + 19 + (k.lines.length + j) * lh}" font-size="11" fill="${INK}" fill-opacity=".75">${esc(l)}</text>`).join('')
      y += ch + 8
      return t
    })
    h = Math.max(h, y)
    return title + cards.join('')
  })
  return frame(per * cw + (per - 1) * gap, h, out.join(''))
}

export function compareSvg(items: { title: string; points: string[]; tone?: Tone; icon?: string }[]): string {
  const n = Math.floor((colW(items.length) - 20) / 6.6)
  return columnsSvg(items.map(c => {
    const color = toneOr(c.tone, FRAME)
    return { title: c.title, color, icon: c.icon, cards: [{ color, lines: c.points.flatMap(p => wrapN(`• ${p}`, n)) }] }
  }))
}

export function boardSvg(columns: { title: string; tone?: Tone; items: { title: string; note?: string; tone?: Tone }[] }[]): string {
  const n = Math.floor((colW(columns.length) - 20) / 6.6)
  return columnsSvg(columns.map(c => {
    const color = TONE[(c.tone ?? statusTone(c.title)) as Tone] ?? FRAME
    return { title: c.title, color, count: c.items.length, cards: c.items.map(it => ({ color: toneOr(it.tone, color), lines: wrapN(it.title, n), note: it.note ? wrapN(it.note, n + 2) : undefined })) }
  }))
}

export function barsText(items: { label: string; value: number }[], width = 32): string[] {
  const max = Math.max(...items.map(i => i.value), 0) || 1
  const lw = Math.max(...items.map(i => i.label.length))
  return items.map(it => `${it.label.padEnd(lw)} ${'█'.repeat(Math.round((width * Math.max(0, it.value)) / max)) || '▏'} ${fmt(it.value)}`)
}

export function spark(values: number[]): string {
  const marks = '▁▂▃▄▅▆▇█', lo = Math.min(...values), hi = Math.max(...values)
  return values.map(v => marks[Math.round(((v - lo) / (hi - lo || 1)) * 7)]).join('')
}

export function flowText(nodes: { id: string; label: string }[], edges: [string, string, string?][]): string[] {
  const label = new Map(nodes.map(n => [n.id, n.label]))
  return layers(nodes, edges).map((col, i) => `${i + 1}. ${col.map(id => `[${label.get(id) ?? id}]`).join('  ')}`)
    .concat(edges.map(([a, b, lb]) => `   ${label.get(a) ?? a} ─${lb ? ` ${lb} ` : ''}→ ${label.get(b) ?? b}`))
}

export function donutText(items: { label: string; value: number }[], width = 24): string[] {
  const total = items.reduce((a, i) => a + Math.max(0, i.value), 0) || 1
  const lw = Math.max(...items.map(i => i.label.length))
  return items.map(it => {
    const f = Math.max(0, it.value) / total
    return `${it.label.padEnd(lw)} ${'█'.repeat(Math.round(f * width)) || '▏'} ${Math.round(f * 100)}%`
  })
}

export function gbarsText(labels: string[], series: { name: string; values: number[] }[]): string[] {
  return labels.map((lb, i) => `${lb}: ${series.map(s => `${s.name} ${fmt(s.values[i] ?? 0)}`).join(' · ')}`)
}

export function ganttText(items: { label: string; from: string | number; to: string | number }[], width = 40): string[] {
  const lo = Math.min(...items.map(i => toNum(i.from))), hi = Math.max(...items.map(i => toNum(i.to)))
  const lw = Math.max(...items.map(i => i.label.length))
  const at = (v: number) => Math.round((width * (v - lo)) / (hi - lo || 1))
  const date = isDate(items[0]?.from ?? 0)
  return items.map(it => {
    const a = at(toNum(it.from)), b = Math.max(a + 1, at(toNum(it.to)))
    return `${it.label.padEnd(lw)} ${' '.repeat(a)}${'█'.repeat(b - a)}${' '.repeat(width - b)} ${short(toNum(it.from), date)}→${short(toNum(it.to), date)}`
  })
}

export function timelineText(periods: { label: string; events: string[] }[]): string[] {
  return periods.map(p => `${p.label}: ${p.events.join(' · ')}`)
}

export function radarText(axes: string[], series: { name: string; values: number[] }[], max?: number): string[] {
  const top = max ?? (Math.max(...series.flatMap(s => s.values)) || 1)
  const lw = Math.max(...axes.map(a => a.length))
  return axes.map((a, i) => `${a.padEnd(lw)} ${series.map(s => `${s.name} ${'█'.repeat(Math.round(((s.values[i] ?? 0) / top) * 8)) || '▏'} ${fmt(s.values[i] ?? 0)}`).join('  ')}`)
}

export function funnelText(items: { label: string; value: number }[], width = 32): string[] {
  const first = Math.max(...items.map(i => i.value), 0) || 1, lw = Math.max(...items.map(i => i.label.length))
  return items.map((it, i) => {
    const n = Math.max(1, Math.round((width * Math.max(0, it.value)) / first)), padL = Math.floor((width - n) / 2)
    const prev = items[i - 1]?.value
    return `${it.label.padEnd(lw)} ${' '.repeat(padL)}${'█'.repeat(n)}${' '.repeat(width - n - padL)} ${fmt(it.value)}${prev ? ` (${Math.round((it.value / prev) * 100)}%)` : ''}`
  })
}

export function waterfallText(items: { label: string; value: number; total?: boolean }[]): string[] {
  let run = 0
  const lw = Math.max(...items.map(i => i.label.length))
  return items.map(it => {
    if (it.total) return `${it.label.padEnd(lw)} = ${fmt(run)}`
    run += it.value
    return `${it.label.padEnd(lw)} ${it.value >= 0 ? '+' : ''}${fmt(it.value)} → ${fmt(run)}`
  })
}

// Terminal text that must not wrap: a wrapped line breaks every box drawn with it. Lines wider than
// the panel are cut with an ellipsis; blank lines at both ends go.
export const fitLines = (text: string, width: number) =>
  text.replace(/\s+$/gm, '').replace(/^\n+|\n+$/g, '').split('\n').map(l => ([...l].length > width ? [...l].slice(0, width - 1).join('') + '…' : l))

export function heatText(rows: string[], cols: string[], values: number[][]): string[] {
  const shades = ' ░▒▓█', all = values.flat(), lo = Math.min(...all), hi = Math.max(...all)
  const lw = Math.max(...rows.map(r => r.length))
  return [`${''.padEnd(lw)} ${cols.map(c => c.slice(0, 2).padEnd(2)).join(' ')}`].concat(rows.map((r, i) =>
    `${r.padEnd(lw)} ${cols.map((_, j) => shades[Math.round((((values[i]?.[j] ?? 0) - lo) / (hi - lo || 1)) * 4)]!.repeat(2)).join(' ')}`))
}

// ---------- Mod ----------

const DESCRIPTION = `Shows a visual under your reply (Desktop, VS Code, terminal). Use it when content reads better seen than read: figures, comparisons, trends, status, architectures, flows. Not for short answers; do not repeat in text what it shows.
By default design it yourself as an svg block, made for this content as a designer would make one card: the key figures large, the chart or diagram that fits, short annotations, the official logo next to every technology or brand.
svg{alt,code,ascii,title?}: code is one <svg> with a viewBox, 760 wide at most. Elements: svg g path rect circle ellipse line polyline polygon text tspan textPath defs linearGradient radialGradient stop clipPath mask pattern marker symbol use filter fe*, title, desc. One <text> per line (Desktop drops tspan x/y). Style only with attributes (fill, stroke, font-size, font-weight, opacity, transform): <style>, style=, scripts, events, links and external images are removed; url() and href only to a local #id. font-family Inter,system-ui,sans-serif. No background (light and dark themes): text #8a94a3; series #3b82f6 #f97316 #8b5cf6 #ec4899 #64748b; status #10b981 #f59e0b #ef4444; rx 8-12, fill-opacity .1-.15. Text 11 px or more, inside its box.
Logos: <logo name="docker" x="10" y="10" size="24"/>. About 3,800 official logos: every language, library, framework, database, cloud (aws, microsoftazure, googlecloud), DevOps and office tool (word, powerpoint, pdf), and every AI provider and model (openai, claude, gemini, deepseek, qwen, mistral, llama, grok, ollama, huggingface). name is the product in lowercase without spaces (nodedotjs or nodejs). Never draw a logo by hand; an unknown name is drawn as its text.
ascii (required): the same content for the terminal, 44 columns at most, boxes stacked vertically with ┌─┐│└┘ and arrows ↓ →.
The title goes once, in the visual's title: not as block title, inside the svg or in ascii.
image{path,alt,title?}: a real screenshot or photo, by absolute path. Use it to show a capture you took.
Fixed blocks, cheaper, when a plain chart or table is all it needs: kpi{items[{label,value,delta?,icon?,trend?,tone?}]}, bars{items[{label,value,tone?}]}, line{labels[],series[{name,values[]}]}, table{columns[],rows[][]}, progress{items[{label,value,max?}]}, flow{nodes[{id,label,icon?}],edges[[from,to,label?]]}, text{md}, donut{center?,items[{label,value,tone?}]}, gbars{stacked?,labels[],series[]}, gantt{items[{label,from,to,tone?}]}, heatmap{rows[],cols[],values[][]}, compare{items[{title,points[],tone?,icon?}]}, board{columns[{title,tone?,items[{title,note?,tone?}]}]}, radar{axes[],max?,series[]}, funnel{items[{label,value}]}, waterfall{items[{label,value,total?}]}, gauge{items[{label,value,max?,unit?,lowerIsBetter?}]}, mermaid{code}; all take title?. icon? is a logo name or a Lucide icon: ${Object.keys(ICONS).join(' ')}.
Blocks can be mixed; never show the same figures twice. Write in the user's language and set lang (es|en). tone = ok|warn|bad.`

const PANE = 'visual-history'
// Change the tag when Shown changes: it declines what an earlier version stored.
const history = atom({ plugin: 'visual', key: 'history' } as const, [], { shape: 'history-1' })

const isVisual = (tool: string) => /(^|__)show$/.test(tool) && tool.includes('visual')

// Draws one call's blocks; the tool row and the history pane both use it. `kp` keeps Button keys unique.
// Terminal pictures: an SVG already turned into PNG (base64) and the cell size to fit it in.
type Pics = { png: Map<string, string>; want?: { svg: string; px: number }[]; cell?: { width: number; height: number } }

// Cells for a picture of w x h: as wide as the panel while it stays within the window's height.
function fitBox(w: number, h: number, room: number, height?: number, cell?: Pics['cell']) {
  const cw = cell?.width || 9, ch = cell?.height || 18
  const maxRows = Math.max(8, Math.min(255, (height ?? 60) - 6))
  let cols = Math.max(10, Math.min(255, room))
  let rows = Math.round((cols * cw * h) / w / ch)
  if (rows > maxRows) { rows = maxRows; cols = Math.min(cols, Math.max(10, Math.round((rows * ch * w) / h / cw))) }
  return { cols, rows: Math.max(2, rows), cw }
}

function view($: any, e: any, v: Visual, kp: string, columns?: number, pics?: Pics, height?: number, imgs?: Map<string, Img>) {
  const L = TEXT[v.lang === 'es' ? 'es' : 'en']
  locale = L.locale
  const ui = $.ui.resolve(e) as any
  const { Box, Text } = ui
  const hasSvg = e.surface === 'vscode' || e.surface === 'desktop'
  // Available width in cells.
  const cols = columns ?? 100
  // ponytail: VS Code reports fewer columns than its proportional font fits; floor of 70
  // until the real panel width can be measured.
  const room = Math.max(hasSvg ? 70 : 24, cols - 8)
  const isNarrow = room < 72

  const ico = (name: string | undefined, color: string) => {
    const src = hasSvg && name ? iconSvg(name, color) ?? logoSvg(name) : undefined
    return src ? <ui.Svg source={src} alt={name!} width={18} height={18} /> : null
  }
  // A block title equal to the visual's own is not drawn twice.
  const same = (a?: string) => a?.trim().toLowerCase().replace(/\s+/g, ' ')
  const head = (t?: string) => (t && same(t) !== same(v.title) ? <Text bold>{t}</Text> : null)
  // No width: VS Code and Desktop draw it at its natural width and shrink it when the panel is narrower.
  // In a terminal that draws pictures (kitty protocol: kitty, Ghostty), the chart's PNG over a box
  // of cells, sized from the SVG and the cell size; elsewhere, or not converted yet, undefined.
  const picture = (source: string, alt: string) => {
    if (hasSvg || !pics) return undefined
    // As wide as the panel, as long as it stays within the window's height; drawn again on resize.
    const sw = Number(/<svg\b[^>]*?\swidth="([\d.]+)"/.exec(source)?.[1]) || 760
    const sh = Number(/<svg\b[^>]*?\sheight="([\d.]+)"/.exec(source)?.[1]) || 400
    const { cols, rows, cw } = fitBox(sw, sh, room, height, pics.cell)
    // Pixels for that box, in steps of 400 so a resize does not convert again for every column.
    const px = Math.min(4000, Math.max(1200, Math.ceil((cols * cw) / 400) * 400))
    const png = pics.png.get(`${px}:${source}`)
    if (!png) { pics.want?.push({ svg: source, px }); return undefined }
    return <ui.Image source={{ png }} columns={cols} rows={rows} alt={alt} />
  }
  const pictureOf = (source: string) => picture(source, L.diagram)
  const svg = (source: string, alt: string) =>
    e.surface === 'desktop' ? <ui.Svg source={source} alt={alt} isInteractive /> : <ui.Svg source={source} alt={alt} />

  // Export: the SVG is built on press, so the terminal can save charts it only shows as text.
  const save = async (name: string, make: () => string) => {
    try {
      const base = `visual-export/${slug(name)}-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`
      await $.fs.write(`${base}.svg`, withBackground(make()))
      let png = false
      try {
        png = (await $.process.run(['sh', '-c', `${SH}rsvg-convert -z 2 -o "$1.png" "$1.svg"`, 'visual', base])).exitCode === 0
      } catch {
        png = false
      }
      $.ui.toast(`${L.saved} ${base}.svg${png ? ' + .png' : ` ${L.noPng}`}`)
    } catch (err) {
      $.ui.toast(`${L.failed}: ${String((err as Error)?.message ?? err).slice(0, 80)}`)
    }
  }
  // The picture itself, so it pastes into a chat, an email or a document; the SVG code where it cannot.
  const copy = async (make: () => string, surface: typeof e.surface) => {
    try {
      const svg = withBackground(make())
      if (await copyImage($, svg)) return void $.ui.toast(L.copiedImg)
      await $.ui.copy({ text: svg, surface })
      $.ui.toast(L.copied)
    } catch (err) {
      $.ui.toast(`${L.failed}: ${String((err as Error)?.message ?? err).slice(0, 80)}`)
    }
  }
  // Opens the picture in the system viewer (Preview on macOS), where it can be zoomed.
  const zoom = async (make: () => string) => {
    if (!(await openImage($, withBackground(make())))) $.ui.toast(L.noZoom)
  }
  const actions = (i: number, name: string, make: () => string) => (
    <Box flexDirection="row" flexWrap="wrap" gap="md">
      <ui.Button key={`${kp}save-${i}`} plain dimColor onPress={() => save(name, make)}>{L.save}</ui.Button>
      <ui.Button key={`${kp}copy-${i}`} plain dimColor onPress={(p: { surface: typeof e.surface }) => copy(make, p.surface)}>{L.copy}</ui.Button>
      <ui.Button key={`${kp}zoom-${i}`} plain dimColor onPress={() => zoom(make)}>{L.zoom}</ui.Button>
    </Box>
  )
  // A chart block: SVG where the surface draws it, text otherwise, export buttons on every surface.
  const chart = (i: number, title: string | undefined, alt: string, make: () => string, text: () => unknown) => (
    <Box flexDirection="column">
      {head(title)}
      {hasSvg ? svg(make(), title ?? alt) : (pics && picture(make(), title ?? alt)) || text()}
      {actions(i, title ?? alt, make)}
    </Box>
  )
  const invalid = (err: unknown) => <Text color={TONE.bad}>{L.invalid}: {String((err as Error)?.message ?? err).slice(0, 120)}</Text>
  const cell = (v: unknown) => {
    const t = String(v ?? ''), tone = statusTone(t)
    return tone ? <Text><Text color={TONE[tone]}>●</Text> {t}</Text> : <Text>{t}</Text>
  }
  const lines = (ls: string[]) => <Box flexDirection="column">{ls.map(l => <Text mono>{l}</Text>)}</Box>

  const boxPic = (title: string | undefined, alt: string, make: () => string) => {
    const p = pics && !hasSvg ? picture(make(), title ?? alt) : undefined
    return p ? <Box flexDirection="column">{head(title)}{p}</Box> : undefined
  }
  const draw = (b: Block, i: number): any => {
    const asPic = b.type === 'kpi' ? boxPic(undefined, 'KPI', () => kpiSvg(b.items))
      : b.type === 'table' ? boxPic(b.title, b.title ?? 'Table', () => tableSvg(b.columns, b.rows))
      : b.type === 'progress' ? boxPic(b.title, b.title ?? 'Progress', () => progressSvg(b.items))
      : b.type === 'compare' ? boxPic(b.title, b.title ?? 'Compare', () => compareSvg(b.items))
      : b.type === 'board' ? boxPic(b.title, b.title ?? 'Board', () => boardSvg(b.columns))
      : undefined
    if (asPic) return asPic
    switch (b.type) {
      case 'kpi':
        return (
          <Box flexDirection="row" flexWrap="wrap" gap="md">
            {b.items.map(k => (
              <Box flexDirection="column" borderStyle="round" borderColor={FRAME} paddingX="md">
                <Box flexDirection="row" gap="sm" alignItems="center">{ico(k.icon, FRAME)}<Text dimColor size="caption">{k.label}</Text></Box>
                <Text bold size="heading" color={k.tone && TONE[k.tone] ? TONE[k.tone] : undefined}>{String(k.value)}</Text>
                {k.delta ? <Text color={k.delta.trim().startsWith('-') ? '#ef4444' : '#10b981'}>{k.delta}</Text> : null}
                {k.trend && k.trend.length > 1
                  ? hasSvg
                    ? <ui.Svg source={sparkSvg(k.trend, (k.tone && TONE[k.tone]) || SERIES[0]!)} alt={`${k.label}: ${k.trend.map(fmt).join(', ')}`} width={96} height={28} />
                    : <Text color={(k.tone && TONE[k.tone]) || SERIES[0]}>{spark(k.trend)}</Text>
                  : null}
              </Box>
            ))}
          </Box>
        )
      case 'bars': {
        const width = Math.max(8, Math.min(48, room - Math.max(...b.items.map(it => it.label.length)) - 10))
        const toneOf = (k: number) => { const t = b.items[k]?.tone; return t && TONE[t] ? TONE[t] : SERIES[0] }
        return chart(i, b.title, L.bar, () => barsSvg(b.items), () =>
          <Box flexDirection="column">{barsText(b.items, width).map((l, k) => <Text mono color={toneOf(k)}>{l}</Text>)}</Box>)
      }
      case 'line':
        return chart(i, b.title, L.line, () => lineSvg(b.labels, b.series), () =>
          lines(b.series.map(s => `${s.name}: ${spark(s.values)}  ${fmt(s.values[0] ?? 0)} → ${fmt(s.values.at(-1) ?? 0)}`)))
      case 'table': {
        const widths = b.columns.map((c, i) => Math.max(c.length, ...b.rows.map(r => String(r[i] ?? '').length)) + 2)
        const fits = hasSvg || widths.reduce((x, y) => x + y, 0) + 2 <= room
        return (
          <Box flexDirection="column">
            {head(b.title)}
            {fits ? (
              <Box flexDirection="row" borderStyle="round" borderColor={INK}>
                {b.columns.map((c, i) => (
                  <Box flexDirection="column" paddingX="sm">
                    <Text bold>{c}</Text>
                    {b.rows.map(r => cell(r[i]))}
                  </Box>
                ))}
              </Box>
            ) : (
              <Box flexDirection="column" gap="sm">
                {b.rows.map(r => (
                  <Box flexDirection="column" borderStyle="round" borderColor={INK} paddingX="sm">
                    {b.columns.map((c, i) => <Text><Text bold>{c}:</Text> {cell(r[i])}</Text>)}
                  </Box>
                ))}
              </Box>
            )}
          </Box>
        )
      }
      case 'progress':
        return (
          <Box flexDirection="column">
            {head(b.title)}
            {b.items.map(p => <ui.Progress label={p.label} value={p.value} max={p.max ?? 100} color={TONE[levelTone(p.value, p.max ?? 100)]} />)}
          </Box>
        )
      case 'flow':
        return chart(i, b.title, L.flow, () => flowSvg(b.nodes, b.edges, ((n: number) => (isNarrow && n > 3 ? true : n <= 5 ? false : undefined))(layers(b.nodes, b.edges).length)), () => lines(flowText(b.nodes, b.edges)))
      case 'donut':
        return chart(i, b.title, L.donut, () => donutSvg(b.items, b.center), () => lines(donutText(b.items, Math.max(8, Math.min(32, room - 20)))))
      case 'gbars':
        return chart(i, b.title, L.gbars, () => gbarsSvg(b.labels, b.series, b.stacked), () => lines(gbarsText(b.labels, b.series)))
      case 'gantt':
        return chart(i, b.title, L.gantt, () => ganttSvg(b.items), () => lines(ganttText(b.items, Math.max(10, Math.min(48, room - 32)))))
      case 'heatmap':
        return chart(i, b.title, L.heat, () => heatSvg(b.rows, b.cols, b.values), () => lines(heatText(b.rows, b.cols, b.values)))
      case 'board':
        // Native boxes, not SVG: same look in every chat, cards wrap with the panel.
        return (
          <Box flexDirection="column">
            {head(b.title)}
            <Box flexDirection={isNarrow ? 'column' : 'row'} flexWrap="wrap" gap="md">
              {b.columns.map(c => {
                const tc = TONE[(c.tone ?? statusTone(c.title)) as Tone] ?? FRAME
                return (
                  <Box flexDirection="column" gap="sm" flexGrow={1} minWidth={isNarrow ? undefined : 18}>
                    <Text bold><Text color={tc}>●</Text> {c.title} <Text dimColor>{c.items.length}</Text></Text>
                    {c.items.map(it => (
                      <Box flexDirection="column" borderStyle="round" borderColor={(it.tone && TONE[it.tone]) || tc} paddingX="sm">
                        <Text>{it.title}</Text>
                        {it.note ? <Text dimColor size="caption">{it.note}</Text> : null}
                      </Box>
                    ))}
                  </Box>
                )
              })}
            </Box>
          </Box>
        )
      case 'radar':
        return chart(i, b.title, L.radar, () => radarSvg(b.axes, b.series, b.max), () => lines(radarText(b.axes, b.series, b.max)))
      case 'funnel':
        return chart(i, b.title, L.funnel, () => funnelSvg(b.items), () => lines(funnelText(b.items, Math.max(10, Math.min(40, room - 30)))))
      case 'waterfall':
        return chart(i, b.title, L.waterfall, () => waterfallSvg(b.items), () => lines(waterfallText(b.items)))
      case 'gauge':
        return chart(i, b.title, L.gauge, () => gaugeSvg(b.items, isNarrow ? 2 : 4), () => (
          <Box flexDirection="column">
            {b.items.map(g => {
              const max = g.max ?? 100
              const tone = levelTone(g.lowerIsBetter ? max - g.value : g.value, max)
              return <ui.Progress label={`${g.label} ${fmt(g.value)}${g.unit ?? ''}`} value={g.value} max={max} color={TONE[tone]} />
            })}
          </Box>
        ))
      case 'compare':
        return (
          <Box flexDirection="column">
            {head(b.title)}
            <Box flexDirection={isNarrow ? 'column' : 'row'} flexWrap="wrap" gap="md">
              {b.items.map(c => (
                <Box flexDirection="column" borderStyle="round" borderColor={(c.tone && TONE[c.tone]) || FRAME} paddingX="md" flexGrow={1}
                  width={hasSvg && !isNarrow && b.items.length > 1 ? `${Math.floor(96 / Math.min(3, b.items.length))}%` : undefined}>
                  <Box flexDirection="row" gap="sm" alignItems="center">{ico(c.icon, (c.tone && TONE[c.tone]) || FRAME)}<Text bold>{c.title}</Text></Box>
                  {c.points.map(pt => <Text>• {pt}</Text>)}
                </Box>
              ))}
            </Box>
          </Box>
        )
      case 'mermaid': {
        // Types the bundled renderer does not know become the mod's own blocks.
        const kind = mermaidKind(b.code)
        try {
          if (kind === 'pie') {
            const p = parsePie(b.code)
            return draw({ type: 'donut', title: b.title ?? p.title, items: p.items }, i)
          }
          if (kind === 'mindmap') {
            const m = parseMindmap(b.code)
            return draw({ type: 'flow', title: b.title, nodes: m.nodes, edges: m.edges }, i)
          }
          if (kind === 'timeline') {
            const t = parseTimeline(b.code)
            return chart(i, b.title ?? t.title, L.timeline, () => timelineSvg(t.periods, isNarrow || t.periods.length > 6), () => lines(timelineText(t.periods)))
          }
        } catch (err) {
          return invalid(err)
        }
        // A malformed diagram must not break the rest of the block.
        // SVG laid out with dagre (see vendor-src); on failure, the terminal text version.
        const make = () => renderMermaidSVG(b.code, { fg: INK, accent: SERIES[0], transparent: true })
        let picture: string | undefined // mermaid's own SVG
        if (hasSvg || pics) {
          try {
            picture = make()
          } catch {
            picture = undefined
          }
        }
        if (picture && hasSvg) return chart(i, b.title, L.diagram, () => picture!, () => null)
        const img = picture ? pictureOf(picture) : undefined
        if (img) return <Box flexDirection="column">{head(b.title)}{img}{actions(i, b.title ?? L.diagram, make)}</Box>
        let ascii: string
        try {
          ascii = renderMermaidASCII(b.code, { colorMode: 'none' })
        } catch (err) {
          return invalid(err)
        }
        return (
          <Box flexDirection="column">
            {head(b.title)}
            {lines(ascii.replace(/\s+$/gm, '').split('\n'))}
            {actions(i, b.title ?? L.diagram, make)}
          </Box>
        )
      }
      case 'svg': {
        const alt = b.alt ?? b.title ?? L.picture
        let pic: string
        try {
          pic = customSvg(b.code)
        } catch (err) {
          return invalid(err)
        }
        // Plain image on every surface, even Desktop: a drawn picture never gets the interactive frame.
        return (
          <Box flexDirection="column">
            {head(b.title)}
            {hasSvg ? <ui.Svg source={pic} alt={alt} /> : picture(pic, alt) ?? (b.ascii ? lines(fitLines(b.ascii, room)) : <Text dimColor>{alt}</Text>)}
            {actions(i, b.title ?? alt, () => pic)}
          </Box>
        )
      }
      case 'image': {
        const path = String(b.path ?? ''), alt = b.alt ?? b.title ?? L.picture
        const img = imgs?.get(path)
        const ok = img && 'png' in img ? img : undefined
        const box = ok && fitBox(ok.width, ok.height, room, height, pics?.cell)
        // VS Code, the history pane and a session opened again have no picture: words and a button.
        return (
          <Box flexDirection="column">
            {head(b.title)}
            {ok && box ? <ui.Image source={{ png: ok.png }} columns={box.cols} rows={box.rows} alt={alt} /> : <Text dimColor>{alt}: {path}</Text>}
            {img && 'error' in img ? <Text dimColor size="caption">({img.error})</Text> : null}
            <ui.Button key={`${kp}zoom-${i}`} plain dimColor onPress={async () => { if (!(await openFile($, path))) $.ui.toast(L.noOpen) }}>{L.zoom}</ui.Button>
          </Box>
        )
      }
      case 'text':
        return <ui.Markdown text={b.md} />
      default:
        return null
    }
  }

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={FRAME} paddingX="md" paddingY="sm" gap="sm">
      {v.title ? <Text bold size="title">{v.title}</Text> : null}
      {v.blocks.map((b, i) => draw(b, i))}
    </Box>
  )
}

// SVG to PNG with rsvg-convert (librsvg), at the pixel width of the cells it fills so it stays sharp.
// One conversion per SVG and width: a redraw while it runs waits on the same one. The 40 most recent
// are kept. Without rsvg-convert the terminal keeps its text.
// The catalog (logos/<first character>.json, some 3,800 brands and AI models) is read the first
// time a visual names a logo that is not bundled; what it finds joins EXTRA for every later drawing.
const shards = new Map<string, Promise<Record<string, [string, string] | string>>>()
const shard = ($: any, c: string) => {
  let p = shards.get(c)
  if (!p) {
    p = $.fs.read(`${$.plugin.root}/logos/${c}.json`).then((t: string) => JSON.parse(t)).catch(() => ({}))
    shards.set(c, p!)
  }
  return p!
}
export async function loadLogos($: any, v: Visual): Promise<void> {
  const names = new Set<string>()
  for (const b of v.blocks ?? []) {
    for (const it of ((b as any).items ?? []) as { icon?: string }[]) if (typeof it?.icon === 'string') names.add(it.icon)
    for (const n of ((b as any).nodes ?? []) as { icon?: string }[]) if (typeof n?.icon === 'string') names.add(n.icon)
    if (b.type === 'svg') for (const m of String(b.code ?? '').matchAll(/<logo\b[^>]*?\bname\s*=\s*["']([^"']{1,60})/gi)) names.add(m[1]!)
  }
  for (const n of names) {
    if (ICONS[n] || logoName(n)) continue
    for (const k of logoKeys(n)) {
      let hit = (await shard($, k[0]!))[k]
      if (typeof hit === 'string') { const t = hit.slice(1); hit = LOGOS[t] ?? (await shard($, t[0]!))[t] }
      if (Array.isArray(hit)) { EXTRA.set(k, hit); break }
    }
  }
}

// One tree carries 2 MiB of pictures: the files of a call share most of it, charts get what is left.
const IMAGE_BYTES = 1.4 * 1024 * 1024
const PNG_KEEP = 40
// Homebrew's folders on PATH (a session started from an app may lack them), and a folder that always
// exists as the working directory: a session whose folder was removed cannot start a process in it.
const SH = 'PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"; '
const RUN = { cwd: '/', timeoutMs: 15_000 }
// Why the last conversion failed, shown under a chart that stays text.
let pngError: string | undefined
const pngCache = new Map<string, Promise<string | undefined>>()
let hasRsvg: boolean | undefined
function toPng($: any, svg: string, px: number): Promise<string | undefined> {
  const key = `${px}:${svg}`
  const hit = pngCache.get(key)
  if (hit) {
    pngCache.delete(key)
    pngCache.set(key, hit) // most recent last
    return hit
  }
  if (hasRsvg === false) return Promise.resolve(undefined)
  const job = (async () => {
    try {
      const r = await $.process.run(['sh', '-c', `${SH}set -o pipefail; rsvg-convert -w "$1" | base64`, 'visual', String(px)], { ...RUN, stdin: svg })
      if (r.exitCode === 127) hasRsvg = false
      const png = r.exitCode === 0 && r.stdout && !r.isStdoutTruncated ? String(r.stdout).replace(/\s+/g, '') : ''
      if (png.startsWith('iVBORw0KGgo')) return png
      pngError = `rsvg-convert ${r.exitCode}: ${String(r.stderr ?? '').trim().slice(0, 100) || (r.isStdoutTruncated ? 'too large' : 'no PNG')}`
      return undefined
    } catch (err) {
      pngError = String((err as Error)?.message ?? err).slice(0, 100)
      // Timed out or did not start (the first run can be slow building the font cache): not kept,
      // so the next redraw tries again; a conversion that ran and failed stays failed.
      pngCache.delete(key)
      return undefined
    }
  })()
  pngCache.set(key, job)
  while (pngCache.size > PNG_KEEP) pngCache.delete(pngCache.keys().next().value!)
  return job
}

// PNG on the clipboard (macOS: rsvg-convert, then osascript). False where either is missing.
// The clipboard is this machine's, the same one Desktop, VS Code and the terminal paste from.
const COPY_PNG = 'set -e; f=$(mktemp -t visual); trap \'rm -f "$f"\' EXIT; rsvg-convert -z 2 -o "$f"; ' +
  'osascript -e "set the clipboard to (read (POSIX file \\"$f\\") as «class PNGf»)" >/dev/null'
// A 3x PNG in the temporary folder, opened in the default viewer. The file stays for the viewer to read.
const OPEN_PNG = 'set -e; b=$(mktemp -t visual); f="$b.png"; mv "$b" "$f"; rsvg-convert -z 3 -o "$f"; open "$f"'
async function openImage($: any, svg: string): Promise<boolean> {
  try {
    return (await $.process.run(['sh', '-c', SH + OPEN_PNG, 'visual'], { ...RUN, stdin: svg })).exitCode === 0
  } catch {
    return false
  }
}
async function copyImage($: any, svg: string): Promise<boolean> {
  try {
    return (await $.process.run(['sh', '-c', SH + COPY_PNG, 'visual'], { ...RUN, stdin: svg })).exitCode === 0
  } catch {
    return false
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'show',
      description: DESCRIPTION,
      isDeferred: false,
      isReadOnly: true,
      title: 'Visual',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          lang: { enum: ['es', 'en'] },
          blocks: {
            type: 'array',
            items: {
              type: 'object',
              properties: { type: { enum: ['kpi', 'bars', 'line', 'table', 'progress', 'flow', 'text', 'donut', 'gbars', 'gantt', 'heatmap', 'compare', 'mermaid', 'board', 'radar', 'funnel', 'waterfall', 'gauge', 'svg', 'image'] } },
              required: ['type'],
            },
          },
        },
        required: ['blocks'],
      },
    })
    await $.command.register({ name: 'visual', description: 'Show the charts of this session in a side pane' })
    return next(e)
  })

  on('command.run', { command: 'visual' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Visual' })
    return { text: '' }
  })

  // The model only gets one word back, or which files could not be shown: it already wrote the content.
  // A tool registered as MCP must return text, not an object.
  on('tool.run', { tool: 'mcp__visual__show' }, async ($, e) => {
    const input = e as unknown as Visual
    if (Array.isArray(input.blocks)) {
      const at = new Date().toTimeString().slice(0, 5)
      await update($, history, list => [...list, { at, input: { title: input.title, lang: input.lang, blocks: input.blocks } }].slice(-20))
      const paths = [...new Set(input.blocks.flatMap(b => (b?.type === 'image' ? [String(b.path ?? '')] : [])))]
      if (paths.length) {
        const imgs = await loadImages($, String((e as any).tool_use_id), paths, IMAGE_BYTES)
        const failed = [...imgs].flatMap(([p, img]) => ('error' in img ? [`${p} (${img.error})`] : []))
        if (failed.length) return { result: `Shown, without these images: ${failed.join(', ')}` }
      }
    }
    return { result: 'Shown.' }
  })

  // History pane: newest first, each entry drawn as in the chat.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e) as any
    const list = (await read($, history)) as Shown[]
    const columns = (e.props as { bodyColumns?: number }).bodyColumns ?? e.viewport?.columns
    if (!list.length) return <Text dimColor>No charts yet / Sin graficos todavia</Text>
    for (const it of list) await loadLogos($, it.input as Visual)
    return (
      <Box flexDirection="column" gap="md">
        {list.slice().reverse().map((it, k) => (
          <Box flexDirection="column">
            <Text dimColor size="caption">{it.at}</Text>
            {view($, e, it.input as Visual, `h${k}-`, columns)}
          </Box>
        ))}
      </Box>
    )
  })

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    if (!isVisual(e.props.tool) || e.props.isErrored) return next(e)
    const v = e.props.input as Visual
    if (!v || !Array.isArray(v.blocks)) return next(e)
    await loadLogos($, v)
    const imgs = imagesOf(String(e.props.tool_use_id))
    if (e.surface !== 'terminal') return view($, e, v, '', e.viewport?.columns, undefined, e.viewport?.rows, imgs)
    // Terminal: a first pass lists the SVGs, they are turned into PNG (cached), the second draws them.
    const cell = (await $.state.get({ plugin: 'engine', key: 'cellPixels' }))?.value as Pics['cell']
    const want: { svg: string; px: number }[] = []
    view($, e, v, '', e.viewport?.columns, { png: new Map(), want, cell }, e.viewport?.rows)
    const png = new Map<string, string>()
    // The engine refuses a whole tree whose pictures pass 2 MiB: keep under it, the rest as text.
    let budget = 1.9 * 1024 * 1024
    for (const img of imgs?.values() ?? []) if ('png' in img) budget -= (img.png.length * 3) / 4
    for (const w of want) {
      const out = await toPng($, w.svg, w.px)
      const bytes = out ? (out.length * 3) / 4 : 0
      if (out && bytes <= budget) { png.set(`${w.px}:${w.svg}`, out); budget -= bytes }
    }
    const tree = view($, e, v, '', e.viewport?.columns, png.size || imgs?.size ? { png, cell } : undefined, e.viewport?.rows, imgs)
    // A chart left as text says why, so a missing picture can be told from a missing rsvg-convert.
    if (png.size >= want.length || hasRsvg === false || !pngError) return tree
    const { Box, Text } = $.ui.resolve(e) as any
    return <Box flexDirection="column">{tree}<Text dimColor size="caption">({pngError})</Text></Box>
  }).catch(($, e, next) => next(e))
}
