/**
 * Sustituto de ELK con dagre, para que el bundle quepa en el limite de 1 MiB
 * por fichero de los mods de Claude Code.
 *
 * Recibe el grafo en el formato JSON de ELK que construye beautiful-mermaid y
 * lo devuelve con las mismas propiedades que lee el renderer: x/y de cada nodo
 * relativos a su padre, width/height de los contenedores, y en cada arista
 * sections[0] (startPoint, bendPoints, endPoint) y la posicion de la etiqueta,
 * relativas al contenedor donde se declaro la arista.
 *
 * ponytail: dagre dibuja curvas y no rutas ortogonales, y las cabeceras de los
 * subgrafos pueden quedar justas; para paridad total haria falta ELK.
 */
import dagre from '@dagrejs/dagre'

type ElkLabel = { text?: string; width?: number; height?: number; x?: number; y?: number }
type Point = { x: number; y: number }
type ElkEdge = {
  id: string
  sources: string[]
  targets: string[]
  labels?: ElkLabel[]
  sections?: { id?: string; startPoint: Point; endPoint: Point; bendPoints?: Point[] }[]
}
type ElkNode = {
  id: string
  x?: number
  y?: number
  width?: number
  height?: number
  children?: ElkNode[]
  edges?: ElkEdge[]
  ports?: { id: string; width?: number; height?: number; x?: number; y?: number }[]
  layoutOptions?: Record<string, string>
  labels?: ElkLabel[]
}

const DIRECTION: Record<string, string> = { DOWN: 'TB', UP: 'BT', RIGHT: 'LR', LEFT: 'RL' }

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

// "[top=12,left=12,bottom=12,right=12]" -> 12 (el mayor de los cuatro)
const padding = (v: string | undefined, fallback: number) => {
  const all = [...(v ?? '').matchAll(/=(\d+(?:\.\d+)?)/g)].map(m => Number(m[1]))
  return all.length ? Math.max(...all) : fallback
}

// dagre da tramos en diagonal; el renderer los desvia por los margenes cuando
// hay subgrafos. Se entregan ya en angulo recto, con el codo a mitad de tramo.
export function orthogonal(points: Point[], horizontalFirst: boolean): Point[] {
  const out: Point[] = [points[0]!]
  for (const p of points.slice(1)) {
    const q = out[out.length - 1]!
    if (Math.abs(p.x - q.x) > 1 && Math.abs(p.y - q.y) > 1) {
      if (horizontalFirst) {
        const mx = (q.x + p.x) / 2
        out.push({ x: mx, y: q.y }, { x: mx, y: p.y })
      } else {
        const my = (q.y + p.y) / 2
        out.push({ x: q.x, y: my }, { x: p.x, y: my })
      }
    }
    out.push(p)
  }
  return out
}

export function elkLayoutSync(graph: ElkNode): ElkNode {
  const lo = graph.layoutOptions ?? {}
  const g = new dagre.graphlib.Graph({ compound: true, multigraph: true })
  const margin = padding(lo['elk.padding'], 20)
  g.setGraph({
    rankdir: DIRECTION[lo['elk.direction'] ?? ''] ?? 'TB',
    nodesep: num(lo['elk.spacing.nodeNode'], 40),
    ranksep: num(lo['elk.layered.spacing.nodeNodeBetweenLayers'], 50),
    edgesep: num(lo['elk.spacing.edgeEdge'], 12),
    marginx: margin,
    marginy: margin,
  })

  const nodes = new Map<string, ElkNode>()
  const parentOf = new Map<string, string | undefined>()
  const owners: { edge: ElkEdge; owner: string | undefined }[] = []
  // Los puertos de ELK pasan a ser nodos minimos dentro de su subgrafo.
  const portOwner = new Map<string, string>()

  const walk = (node: ElkNode, parent: string | undefined) => {
    for (const child of node.children ?? []) {
      nodes.set(child.id, child)
      parentOf.set(child.id, parent)
      g.setNode(child.id, { width: child.width ?? 0, height: child.height ?? 0 })
      if (parent) g.setParent(child.id, parent)
      for (const port of child.ports ?? []) {
        portOwner.set(port.id, child.id)
        g.setNode(port.id, { width: 1, height: 1 })
        g.setParent(port.id, child.id)
      }
      walk(child, child.id)
    }
    for (const edge of node.edges ?? []) owners.push({ edge, owner: node === graph ? undefined : node.id })
  }
  walk(graph, undefined)

  // dagre no admite aristas a un contenedor: se llevan a su primer nodo hoja.
  const leaf = (id: string): string => {
    const n = nodes.get(id)
    const first = n?.children?.[0]
    return first ? leaf(first.id) : id
  }

  for (const { edge } of owners) {
    const from = edge.sources?.[0], to = edge.targets?.[0]
    if (!from || !to || !g.hasNode(from) || !g.hasNode(to)) continue
    const label = edge.labels?.[0]
    g.setEdge(leaf(from), leaf(to), { width: label?.width ?? 0, height: label?.height ?? 0, labelpos: 'c' }, edge.id)
  }

  dagre.layout(g)

  // Esquina superior izquierda absoluta de cada nodo.
  const abs = new Map<string, Point>()
  for (const id of nodes.keys()) {
    const d = g.node(id) as { x: number; y: number; width: number; height: number } | undefined
    if (!d) continue
    abs.set(id, { x: d.x - d.width / 2, y: d.y - d.height / 2 })
    const n = nodes.get(id)!
    if (n.children?.length) {
      n.width = d.width
      n.height = d.height
    }
  }
  for (const [id, n] of nodes) {
    const me = abs.get(id) ?? { x: 0, y: 0 }
    const parent = parentOf.get(id)
    const base = parent ? abs.get(parent) ?? { x: 0, y: 0 } : { x: 0, y: 0 }
    n.x = me.x - base.x
    n.y = me.y - base.y
  }

  for (const { edge, owner } of owners) {
    const d = g.edge({ v: leaf(edge.sources[0]!), w: leaf(edge.targets[0]!), name: edge.id }) as
      | { points?: Point[]; x?: number; y?: number }
      | undefined
    if (!d?.points?.length) continue
    const base = owner ? abs.get(owner) ?? { x: 0, y: 0 } : { x: 0, y: 0 }
    const pts = orthogonal(d.points.map(p => ({ x: p.x - base.x, y: p.y - base.y })), /^(LR|RL)$/.test(String(g.graph().rankdir)))
    edge.sections = [{ id: `${edge.id}_s0`, startPoint: pts[0]!, endPoint: pts[pts.length - 1]!, bendPoints: pts.slice(1, -1) }]
    const label = edge.labels?.[0]
    if (label && d.x != null && d.y != null) {
      label.x = d.x - base.x - (label.width ?? 0) / 2
      label.y = d.y - base.y - (label.height ?? 0) / 2
    }
  }

  const size = g.graph() as { width?: number; height?: number }
  graph.x = 0
  graph.y = 0
  graph.width = size.width ?? 0
  graph.height = size.height ?? 0
  return graph
}
