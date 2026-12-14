import type { Register } from 'claude-code'

import { ICONS, iconSvg } from './icons'
import { renderMermaidASCII, renderMermaidSVG } from './vendor/mermaid'

// Blocks Claude can ask for. Compact format to keep token use low.
type Kpi = { label: string; value: string | number; delta?: string; icon?: string }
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
type Visual = { title?: string; lang?: Lang; blocks: Block[] }
type Lang = 'es' | 'en'

// The few strings the mod writes itself; everything else comes from Claude, already in the user's language.
const TEXT = {
  en: { locale: 'en-US', bar: 'Bar chart', line: 'Line chart', flow: 'Flow diagram', donut: 'Donut chart', gbars: 'Grouped bar chart', gantt: 'Timeline', heat: 'Heatmap', diagram: 'Diagram', invalid: 'Invalid diagram' },
  es: { locale: 'es-ES', bar: 'Grafico de barras', line: 'Grafico de lineas', flow: 'Diagrama de flujo', donut: 'Grafico de donut', gbars: 'Barras agrupadas', gantt: 'Cronograma', heat: 'Mapa de calor', diagram: 'Diagrama', invalid: 'Diagrama no valido' },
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

export function barsSvg(items: { label: string; value: number; tone?: Tone }[]): string {
  const w = 560, row = 26, labelW = 140, h = items.length * row + 8
  const max = Math.max(...items.map(i => i.value), 0) || 1
  const rows = items.map((it, i) => {
    const y = 4 + i * row
    const bw = Math.max(2, ((w - labelW - 70) * Math.max(0, it.value)) / max)
    return `<text x="${labelW - 8}" y="${y + 17}" text-anchor="end" font-size="13" fill="${INK}">${esc(it.label)}</text>` +
      `<rect x="${labelW}" y="${y + 4}" width="${bw}" height="18" rx="4" fill="${it.tone && TONE[it.tone] ? TONE[it.tone] : SERIES[0]}"/>` +
      `<text x="${labelW + bw + 6}" y="${y + 17}" font-size="12" fill="${INK}">${esc(fmt(it.value))}</text>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Inter,system-ui,sans-serif">${rows.join('')}</svg>`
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
  const legend = series.map((s, k) =>
    `<rect x="${l + k * 120}" y="6" width="10" height="10" rx="2" fill="${SERIES[k % SERIES.length]}"/>` +
    `<text x="${l + k * 120 + 14}" y="15" font-size="12" fill="${INK}">${esc(s.name)}</text>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Inter,system-ui,sans-serif">${grid.join('')}${xs.join('')}${lines.join('')}${legend.join('')}</svg>`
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

export function flowSvg(nodes: { id: string; label: string; icon?: string }[], edges: [string, string, string?][], vertical = false): string {
  const cols = layers(nodes, edges)
  const bw = 150, bh = 40, gx = vertical ? 24 : 60, gy = vertical ? 44 : 18
  const deep = Math.max(...cols.map(c => c.length))
  const pos = new Map<string, { x: number; y: number }>()
  cols.forEach((col, c) => col.forEach((id, r) => pos.set(id, vertical
    ? { x: 8 + r * (bw + gx), y: 8 + c * (bh + gy) }
    : { x: 8 + c * (bw + gx), y: 8 + r * (bh + gy) })))
  const across = vertical ? deep : cols.length, down = vertical ? cols.length : deep
  const w = 16 + across * bw + (across - 1) * gx
  const h = 16 + down * bh + (down - 1) * gy + (vertical ? 0 : 30)
  const label = new Map(nodes.map(n => [n.id, n.label]))
  const icon = new Map(nodes.map(n => [n.id, n.icon]))
  const arrows = edges.filter(([a, b]) => pos.has(a) && pos.has(b)).map(([a, b, lb]) => {
    const p = pos.get(a)!, q = pos.get(b)!
    let d: string, tx: number, ty: number
    if (vertical) {
      const x1 = p.x + bw / 2, y1 = p.y + bh, x2 = q.x + bw / 2, y2 = q.y
      d = y2 > y1
        ? `M${x1},${y1} C${x1},${y1 + gy / 2} ${x2},${y2 - gy / 2} ${x2},${y2 - 2}`
        : `M${p.x + bw},${p.y + bh / 2} C${p.x + bw + 30},${p.y + bh / 2} ${q.x + bw + 30},${q.y + bh / 2} ${q.x + bw},${q.y + bh / 2}`
      tx = (x1 + x2) / 2 + 6; ty = (y1 + y2) / 2 + 4
    } else {
      const x1 = p.x + bw, y1 = p.y + bh / 2, x2 = q.x, y2 = q.y + bh / 2
      d = x2 > x1
        ? `M${x1},${y1} C${x1 + gx / 2},${y1} ${x2 - gx / 2},${y2} ${x2 - 2},${y2}`
        : `M${p.x + bw / 2},${p.y + bh} C${p.x + bw / 2},${p.y + bh + 30} ${q.x + bw / 2},${q.y + bh + 30} ${q.x + bw / 2},${q.y + bh}`
      tx = (x1 + x2) / 2; ty = (y1 + y2) / 2 - 5
    }
    const t = lb ? `<text x="${tx}" y="${ty}" text-anchor="${vertical ? 'start' : 'middle'}" font-size="10" fill="${INK}">${esc(lb)}</text>` : ''
    return `<path d="${d}" fill="none" stroke="${INK}" stroke-width="1.5" marker-end="url(#a)"/>${t}`
  })
  const boxes = [...pos].map(([id, p], i) =>
    `<rect x="${p.x}" y="${p.y}" width="${bw}" height="${bh}" rx="10" fill="${SERIES[0]}" fill-opacity=".10" stroke="${i % 2 ? SERIES[4] : SERIES[0]}" stroke-width="1.5"/>` +
    (ICONS[icon.get(id) ?? '']
      ? `<svg x="${p.x + 10}" y="${p.y + bh / 2 - 8}" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${i % 2 ? SERIES[4] : SERIES[0]}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[icon.get(id)!]}</svg>` +
        `<text x="${p.x + bw / 2 + 10}" y="${p.y + bh / 2 + 4}" text-anchor="middle" font-size="12" fill="${INK}">${esc(label.get(id) ?? id)}</text>`
      : `<text x="${p.x + bw / 2}" y="${p.y + bh / 2 + 4}" text-anchor="middle" font-size="12" fill="${INK}">${esc(label.get(id) ?? id)}</text>`))
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Inter,system-ui,sans-serif"><defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="${INK}"/></marker></defs>${arrows.join('')}${boxes.join('')}</svg>`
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
    const seg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color(it, k)}" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${dash} ${c - dash}" stroke-dashoffset="${-(at + gap / 2)}" transform="rotate(-90 ${cx} ${cy})"/>`
    at += len
    return seg
  })
  const legend = items.map((it, k) =>
    `<rect x="190" y="${24 + k * 22}" width="10" height="10" rx="5" fill="${color(it, k)}"/>` +
    `<text x="206" y="${33 + k * 22}" font-size="12" fill="${INK}">${esc(it.label)} · ${esc(fmt(it.value))} (${Math.round((Math.max(0, it.value) / total) * 100)}%)</text>`)
  const h = Math.max(176, 32 + items.length * 22)
  const mid = center ? `<text x="${cx}" y="${cy + 6}" text-anchor="middle" font-size="18" font-weight="600" fill="${INK}">${esc(center)}</text>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 460 ${h}" width="460" height="${h}" font-family="Inter,system-ui,sans-serif">${arcs.join('')}${mid}${legend.join('')}</svg>`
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
        bars.push(`<rect x="${x0}" y="${base - bh}" width="${inner}" height="${bh}" fill="${SERIES[k % SERIES.length]}"/>`)
        base -= bh
      } else {
        const bw = inner / series.length
        bars.push(`<rect x="${x0 + k * bw}" y="${h - b - bh}" width="${Math.max(1, bw - 2)}" height="${bh}" rx="3" fill="${SERIES[k % SERIES.length]}"/>`)
      }
    })
    bars.push(`<text x="${l + i * slot + slot / 2}" y="${h - 10}" text-anchor="middle" font-size="11" fill="${INK}">${esc(lb)}</text>`)
  })
  const grid = [0, 0.5, 1].map(f => `<line x1="${l}" x2="${w - r}" y1="${h - b - y(hi * f)}" y2="${h - b - y(hi * f)}" stroke="${INK}" stroke-opacity=".25"/><text x="${l - 6}" y="${h - b - y(hi * f) + 4}" text-anchor="end" font-size="11" fill="${INK}">${esc(fmt(hi * f))}</text>`)
  const legend = series.map((s, k) => `<rect x="${l + k * 120}" y="6" width="10" height="10" rx="2" fill="${SERIES[k % SERIES.length]}"/><text x="${l + k * 120 + 14}" y="15" font-size="12" fill="${INK}">${esc(s.name)}</text>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Inter,system-ui,sans-serif">${grid.join('')}${bars.join('')}${legend.join('')}</svg>`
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
      `<rect x="${a}" y="${y0 + 4}" width="${Math.max(4, b - a)}" height="16" rx="8" fill="${(it.tone && TONE[it.tone]) || SERIES[i % SERIES.length]}"/>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Inter,system-ui,sans-serif">${ticks.join('')}${bars.join('')}</svg>`
}

export function heatSvg(rows: string[], cols: string[], values: number[][]): string {
  const labelW = 110, cw = Math.max(28, Math.min(60, 420 / Math.max(1, cols.length))), ch = 26, top = 22
  const w = labelW + cols.length * cw + 8, h = top + rows.length * ch + 6
  const all = values.flat(), lo = Math.min(...all), hi = Math.max(...all)
  const cells = rows.map((rl, i) =>
    `<text x="${labelW - 8}" y="${top + i * ch + 17}" text-anchor="end" font-size="12" fill="${INK}">${esc(rl)}</text>` +
    cols.map((_, j) => {
      const v = values[i]?.[j] ?? 0, f = (v - lo) / (hi - lo || 1)
      return `<rect x="${labelW + j * cw + 1}" y="${top + i * ch + 1}" width="${cw - 2}" height="${ch - 2}" rx="4" fill="${SERIES[0]}" fill-opacity="${(0.08 + f * 0.92).toFixed(2)}"><title>${esc(fmt(v))}</title></rect>` +
        `<text x="${labelW + j * cw + cw / 2}" y="${top + i * ch + 17}" text-anchor="middle" font-size="10" fill="${f > 0.55 ? '#ffffff' : INK}">${esc(fmt(v))}</text>`
    }).join(''))
  const head = cols.map((c, j) => `<text x="${labelW + j * cw + cw / 2}" y="14" text-anchor="middle" font-size="11" fill="${INK}">${esc(c)}</text>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Inter,system-ui,sans-serif">${head.join('')}${cells.join('')}</svg>`
}

// ---------- Text (terminal) ----------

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

export function heatText(rows: string[], cols: string[], values: number[][]): string[] {
  const shades = ' ░▒▓█', all = values.flat(), lo = Math.min(...all), hi = Math.max(...all)
  const lw = Math.max(...rows.map(r => r.length))
  return [`${''.padEnd(lw)} ${cols.map(c => c.slice(0, 2).padEnd(2)).join(' ')}`].concat(rows.map((r, i) =>
    `${r.padEnd(lw)} ${cols.map((_, j) => shades[Math.round((((values[i]?.[j] ?? 0) - lo) / (hi - lo || 1)) * 4)]!.repeat(2)).join(' ')}`))
}

// ---------- Mod ----------

const DESCRIPTION = `Shows the user a visual block (KPIs, charts, tables, progress, diagrams) under your reply, in the terminal and VS Code.
Use it when data reads better seen than read: comparisons, trends, task status, architectures or flows. Do not use it for short answers, and do not repeat in text what it already shows.
Blocks: kpi{items[{label,value,delta?,icon?}]}, bars{title?,items[{label,value,tone?}]}, line{title?,labels[],series[{name,values[]}]}, table{title?,columns[],rows[][]}, progress{title?,items[{label,value,max?}]}, flow{title?,nodes[{id,label}],edges[[from,to,label?]]}, text{md}, donut{title?,center?,items[{label,value,tone?}]}, gbars{title?,stacked?,labels[],series[{name,values[]}]}, gantt{title?,items[{label,from,to,tone?}]} (from/to ISO date or number), heatmap{title?,rows[],cols[],values[][]}, compare{title?,items[{title,points[],tone?}]}.
optional icon? on kpi, compare and flow nodes, one of: ${Object.keys(ICONS).join(' ')}.
mermaid{title?,code}: sequence, state, class, entity-relationship, flowchart or xychart-beta diagrams in Mermaid syntax.
Write every title, label and text in the language the user writes in, and set lang to it (es or en). Do not repeat the overall title inside a block. tone = ok|warn|bad (traffic light). progress and table status cells are colored automatically.`

const isVisual = (tool: string) => /(^|__)show$/.test(tool) && tool.includes('visual')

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
              properties: { type: { enum: ['kpi', 'bars', 'line', 'table', 'progress', 'flow', 'text', 'donut', 'gbars', 'gantt', 'heatmap', 'compare', 'mermaid'] } },
              required: ['type'],
            },
          },
        },
        required: ['blocks'],
      },
    })
    return next(e)
  })

  // The model only gets one word back: it already wrote the content.
  // A tool registered as MCP must return text, not an object.
  on('tool.run', { tool: 'mcp__visual__show' }, () => ({ result: 'Shown.' }))

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    if (!isVisual(e.props.tool) || e.props.isErrored) return next(e)
    const v = e.props.input as Visual
    if (!v || !Array.isArray(v.blocks)) return next(e)
    const L = TEXT[v.lang === 'es' ? 'es' : 'en']
    locale = L.locale
    const ui = $.ui.resolve(e) as any
    const { Box, Text } = ui
    const hasSvg = e.surface === 'vscode' || e.surface === 'desktop'
    // Available width in cells.
    const cols = e.viewport?.columns ?? 100
    // ponytail: VS Code reports fewer columns than its proportional font fits; floor of 70
    // until the real panel width can be measured.
    const room = Math.max(hasSvg ? 70 : 24, cols - 8)
    const isNarrow = room < 72

    const ico = (name: string | undefined, color: string) => {
      const src = hasSvg && name ? iconSvg(name, color) : undefined
      return src ? <ui.Svg source={src} alt={name!} width={18} height={18} /> : null
    }
    const head = (t?: string) => (t ? <Text bold>{t}</Text> : null)
    const svg = (source: string, alt: string) => {
      // No width: VS Code and Desktop draw it at its natural width and shrink it when the panel is narrower.
      return <ui.Svg source={source} alt={alt} />
    }
    const cell = (v: unknown) => {
      const t = String(v ?? ''), tone = statusTone(t)
      return tone ? <Text><Text color={TONE[tone]}>●</Text> {t}</Text> : <Text>{t}</Text>
    }
    const lines = (ls: string[]) => <Box flexDirection="column">{ls.map(l => <Text mono>{l}</Text>)}</Box>

    const draw = (b: Block) => {
      switch (b.type) {
        case 'kpi':
          return (
            <Box flexDirection="row" flexWrap="wrap" gap="md">
              {b.items.map(k => (
                <Box flexDirection="column" borderStyle="round" borderColor={FRAME} paddingX="md">
                  <Box flexDirection="row" gap="sm" alignItems="center">{ico(k.icon, FRAME)}<Text dimColor size="caption">{k.label}</Text></Box>
                  <Text bold size="heading">{String(k.value)}</Text>
                  {k.delta ? <Text color={k.delta.trim().startsWith('-') ? '#ef4444' : '#10b981'}>{k.delta}</Text> : null}
                </Box>
              ))}
            </Box>
          )
        case 'bars':
          if (hasSvg) return <Box flexDirection="column">{head(b.title)}{svg(barsSvg(b.items), b.title ?? L.bar)}</Box>
          {
            const width = Math.max(8, Math.min(48, room - Math.max(...b.items.map(it => it.label.length)) - 10))
            const toneOf = (k: number) => { const t = b.items[k]?.tone; return t && TONE[t] ? TONE[t] : SERIES[0] }
            return (
              <Box flexDirection="column">
                {head(b.title)}
                {barsText(b.items, width).map((l, k) => <Text mono color={toneOf(k)}>{l}</Text>)}
              </Box>
            )
          }
        case 'line':
          return (
            <Box flexDirection="column">
              {head(b.title)}
              {hasSvg
                ? svg(lineSvg(b.labels, b.series), b.title ?? L.line)
                : lines(b.series.map(s => `${s.name}: ${spark(s.values)}  ${fmt(s.values[0] ?? 0)} → ${fmt(s.values.at(-1) ?? 0)}`))}
            </Box>
          )
        case 'table': {
          const widths = b.columns.map((c, i) => Math.max(c.length, ...b.rows.map(r => String(r[i] ?? '').length)) + 2)
          const fits = widths.reduce((x, y) => x + y, 0) + 2 <= room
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
          return <Box flexDirection="column">{head(b.title)}{hasSvg ? svg(flowSvg(b.nodes, b.edges, isNarrow && layers(b.nodes, b.edges).length > 3), b.title ?? L.flow) : lines(flowText(b.nodes, b.edges))}</Box>
        case 'donut':
          return <Box flexDirection="column">{head(b.title)}{hasSvg ? svg(donutSvg(b.items, b.center), b.title ?? L.donut) : lines(donutText(b.items, Math.max(8, Math.min(32, room - 20))))}</Box>
        case 'gbars':
          return <Box flexDirection="column">{head(b.title)}{hasSvg ? svg(gbarsSvg(b.labels, b.series, b.stacked), b.title ?? L.gbars) : lines(gbarsText(b.labels, b.series))}</Box>
        case 'gantt':
          return <Box flexDirection="column">{head(b.title)}{hasSvg ? svg(ganttSvg(b.items), b.title ?? L.gantt) : lines(ganttText(b.items, Math.max(10, Math.min(48, room - 32))))}</Box>
        case 'heatmap':
          return <Box flexDirection="column">{head(b.title)}{hasSvg ? svg(heatSvg(b.rows, b.cols, b.values), b.title ?? L.heat) : lines(heatText(b.rows, b.cols, b.values))}</Box>
        case 'compare':
          return (
            <Box flexDirection="column">
              {head(b.title)}
              <Box flexDirection={isNarrow ? 'column' : 'row'} flexWrap="wrap" gap="md">
                {b.items.map(c => (
                  <Box flexDirection="column" borderStyle="round" borderColor={(c.tone && TONE[c.tone]) || FRAME} paddingX="md" flexGrow={1}>
                    <Box flexDirection="row" gap="sm" alignItems="center">{ico(c.icon, (c.tone && TONE[c.tone]) || FRAME)}<Text bold>{c.title}</Text></Box>
                    {c.points.map(pt => <Text>• {pt}</Text>)}
                  </Box>
                ))}
              </Box>
            </Box>
          )
        case 'mermaid': {
          // A malformed diagram must not break the rest of the block.
          // SVG laid out with dagre (see vendor-src); on failure, the terminal text version.
          let picture: string | undefined
          if (hasSvg) {
            try {
              picture = renderMermaidSVG(b.code, { fg: INK, accent: SERIES[0], transparent: true })
            } catch {
              picture = undefined
            }
          }
          if (picture) return <Box flexDirection="column">{head(b.title)}{svg(picture, b.title ?? L.diagram)}</Box>
          let ascii: string
          try {
            ascii = renderMermaidASCII(b.code, { colorMode: 'none' })
          } catch (err) {
            return <Text color={TONE.bad}>{L.invalid}: {String((err as Error)?.message ?? err).slice(0, 120)}</Text>
          }
          return <Box flexDirection="column">{head(b.title)}{lines(ascii.replace(/\s+$/gm, '').split('\n'))}</Box>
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
        {v.blocks.map(draw)}
      </Box>
    )
  }).catch(($, e, next) => next(e))
}
