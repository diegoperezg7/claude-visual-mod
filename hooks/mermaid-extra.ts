// Mermaid diagram types the bundled renderer does not know, turned into the mod's own blocks.
// pie -> donut items, mindmap -> flow nodes and edges, timeline -> its own drawing.

export type PieData = { title?: string; items: { label: string; value: number }[] }
export type MindmapData = { nodes: { id: string; label: string }[]; edges: [string, string][] }
export type TimelineData = { title?: string; periods: { label: string; events: string[] }[] }

const body = (code: string) => code.replace(/\r/g, '').split('\n').slice(1)
const unquote = (s: string) => s.trim().replace(/^"(.*)"$/, '$1')

// First keyword of the code, ignoring blank lines and %% comments.
export function mermaidKind(code: string): string {
  const first = code.split('\n').map(l => l.trim()).find(l => l && !l.startsWith('%%')) ?? ''
  return first.split(/\s+/)[0]!.toLowerCase()
}

export function parsePie(code: string): PieData {
  const lines = code.replace(/\r/g, '').split('\n')
  let title = /\btitle\s+(.+)$/.exec(lines[0] ?? '')?.[1]?.trim()
  const items: PieData['items'] = []
  for (const raw of lines.slice(1)) {
    const l = raw.trim()
    if (!l || l.startsWith('%%') || l === 'showData') continue
    const t = /^title\s+(.+)$/.exec(l)
    if (t) { title = t[1]!.trim(); continue }
    const m = /^("[^"]*"|[^:]+)\s*:\s*(-?[\d.]+)\s*$/.exec(l)
    if (!m) throw new Error(`pie: cannot read "${l}"`)
    items.push({ label: unquote(m[1]!), value: Number(m[2]) })
  }
  if (!items.length) throw new Error('pie: no slices')
  return { title, items }
}

// Node text without Mermaid's shape brackets, icons or classes.
const nodeText = (s: string) => {
  const t = s.replace(/:::.*$/, '').trim()
  const m = /^[\w-]*\s*(\(\(|\)\)|\{\{|\[|\(|\))(.*?)(\)\)|\(\(|\}\}|\]|\)|\()$/.exec(t)
  return unquote(m ? m[2]! : t)
}

export function parseMindmap(code: string): MindmapData {
  const nodes: MindmapData['nodes'] = [], edges: MindmapData['edges'] = []
  const stack: { indent: number; id: string }[] = []
  for (const raw of body(code)) {
    if (!raw.trim() || raw.trim().startsWith('%%') || raw.trim().startsWith('::icon')) continue
    const indent = raw.replace(/\t/g, '    ').search(/\S/)
    const id = `m${nodes.length}`
    nodes.push({ id, label: nodeText(raw) })
    while (stack.length && stack.at(-1)!.indent >= indent) stack.pop()
    if (stack.length) edges.push([stack.at(-1)!.id, id])
    else if (nodes.length > 1) throw new Error('mindmap: only one root allowed')
    stack.push({ indent, id })
  }
  if (!nodes.length) throw new Error('mindmap: no nodes')
  return { nodes, edges }
}

export function parseTimeline(code: string): TimelineData {
  let title: string | undefined
  const periods: TimelineData['periods'] = []
  for (const raw of body(code)) {
    const l = raw.trim()
    if (!l || l.startsWith('%%') || l.startsWith('section ')) continue
    const t = /^title\s+(.+)$/.exec(l)
    if (t) { title = t[1]!.trim(); continue }
    const parts = l.split(/\s*:\s*/)
    if (l.startsWith(':')) {
      const last = periods.at(-1)
      if (!last) throw new Error('timeline: event before any period')
      last.events.push(...parts.slice(1).filter(Boolean))
    } else {
      periods.push({ label: parts[0]!, events: parts.slice(1).filter(Boolean) })
    }
  }
  if (!periods.length) throw new Error('timeline: no periods')
  return { title, periods }
}
