import { expect, test } from 'claude-code/testing'

const input = {
  title: 'Estado UCs',
  blocks: [
    { type: 'kpi', items: [{ label: 'En prod', value: 4, delta: '+1' }] },
    { type: 'bars', items: [{ label: 'UC.18', value: 90 }, { label: 'UC.38', value: 60 }] },
    { type: 'line', labels: ['L', 'M', 'X'], series: [{ name: 'tokens', values: [3, 5, 4] }] },
    { type: 'table', columns: ['UC', 'Estado'], rows: [['UC.49', 'Completado']] },
    { type: 'progress', items: [{ label: 'Fase 2', value: 40 }] },
    { type: 'flow', nodes: [{ id: 'a', label: 'Origen' }, { id: 'b', label: 'API' }], edges: [['a', 'b', 'HTTP']] },
  ],
}

const row = (surface: 'terminal' | 'vscode') => ({
  plugin: 'visual',
  surface,
  component: 'ToolUse',
  props: { tool_use_id: 't1', tool: 'mcp__visual__show', input, isRunning: false, isErrored: false, isInterrupted: false },
} as const)

test('pinta el bloque visual en terminal y VS Code', async $ => {
  for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount(row(surface) as any)
    expect((await ui.find({ type: 'Text', text: /Estado UCs/ }))?.text).toBe('Estado UCs')
    expect((await ui.find({ type: 'Text', text: /Completado/ }))?.text).toBe('● Completado')
    if (surface === 'terminal') expect((await ui.find({ type: 'Text', text: /UC\.18/ }))?.text).toBe('UC.18 ' + '█'.repeat(48) + ' 90')
    else expect(await ui.find({ type: 'Svg' } as any)).toBeTruthy()
    await ui.unmount()
  }
})

test('la herramienta devuelve texto, como exige su forma MCP', async ($, on) => {
  on('tool.register', () => ({ value: { tool: 'mcp__visual__show' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ran = await $.tool.call({ tool: 'mcp__visual__show', ...input } as any)
  expect(ran.deny).toBeUndefined()
  expect(ran.result).toBe('Mostrado.')
})

const wideTable = {
  blocks: [
    { type: 'table', columns: ['Modulo', 'Responsable', 'Estado'], rows: [['Informes', 'Responsable de ejemplo', 'En curso de revision']] },
    { type: 'bars', items: [{ label: 'Login', value: 100 }] },
  ],
}
const at = (columns: number) => ({
  plugin: 'visual',
  surface: 'terminal',
  component: 'ToolUse',
  viewport: { columns, rows: 40 },
  props: { tool_use_id: 't2', tool: 'mcp__visual__show', input: wideTable, isRunning: false, isErrored: false, isInterrupted: false },
} as const)

test('se adapta al ancho: tabla en lista y barras mas cortas en estrecho', async $ => {
  const narrow = await $.ui.mount(at(50) as any)
  expect(await narrow.find({ type: 'Text', text: /^Responsable:/ })).toBeTruthy()
  const shortBar = (await narrow.find({ type: 'Text', text: /^Login/ }))?.text ?? ''
  await narrow.unmount()

  const wide = await $.ui.mount(at(160) as any)
  expect(await wide.find({ type: 'Text', text: /^Responsable:/ })).toBeUndefined()
  const longBar = (await wide.find({ type: 'Text', text: /^Login/ }))?.text ?? ''
  await wide.unmount()

  expect(shortBar.length).toBeGreaterThan(10)
  expect(longBar.length).toBeGreaterThan(shortBar.length)
})

const extra = {
  blocks: [
    { type: 'donut', center: '42', items: [{ label: 'Cerradas', value: 30, tone: 'ok' }, { label: 'Abiertas', value: 12, tone: 'warn' }] },
    { type: 'gbars', stacked: true, labels: ['Q1', 'Q2'], series: [{ name: 'API', values: [3, 5] }, { name: 'Web', values: [2, 4] }] },
    { type: 'gantt', items: [{ label: 'Diseno', from: '2026-12-01', to: '2026-12-10' }, { label: 'Desarrollo', from: '2026-12-08', to: '2026-12-31', tone: 'warn' }] },
    { type: 'heatmap', rows: ['Lun', 'Mar'], cols: ['9h', '12h'], values: [[1, 5], [3, 9]] },
    { type: 'compare', items: [{ title: 'Opcion A', points: ['Barata'] }, { title: 'Opcion B', points: ['Rapida'], tone: 'ok' }] },
  ],
}

test('los bloques nuevos se dibujan en terminal y VS Code', async $ => {
  for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...row(surface), props: { ...row(surface).props, input: extra } } as any)
    expect((await ui.find({ type: 'Text', text: /Opcion B/ }))?.text).toBe('Opcion B')
    if (surface === 'terminal') {
      expect(await ui.find({ type: 'Text', text: /^Cerradas .*71%$/ })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: /^Desarrollo .*08\/12→31\/12$/ })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: /^Q2: API 5 · Web 4$/ })).toBeTruthy()
    }
    await ui.unmount()
  }
})

test('los iconos salen en VS Code y no en la terminal', async $ => {
  const withIcons = { blocks: [{ type: 'kpi', items: [{ label: 'Usuarios', value: 12, icon: 'users' }] }] }
  for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...row(surface), props: { ...row(surface).props, input: withIcons } } as any)
    const svg = await ui.find({ type: 'Svg' } as any)
    if (surface === 'vscode') expect(svg).toBeTruthy()
    else expect(svg).toBeUndefined()
    await ui.unmount()
  }
})

test('mermaid: SVG en VS Code, texto en terminal y aviso si esta mal', async $ => {
  const seq = { blocks: [{ type: 'mermaid', code: 'sequenceDiagram\n  Front->>API: POST /login\n  API-->>Front: JWT' }] }
  for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...row(surface), props: { ...row(surface).props, input: seq } } as any)
    if (surface === 'vscode') expect(await ui.find({ type: 'Svg' } as any)).toBeTruthy()
    else expect(await ui.find({ type: 'Text', text: /POST \/login/ })).toBeTruthy()
    await ui.unmount()
  }
  const bad = { blocks: [{ type: 'mermaid', code: 'esto no es mermaid' }] }
  const ui = await $.ui.mount({ ...row('terminal'), props: { ...row('terminal').props, input: bad } } as any)
  expect(await ui.find({ type: 'Text', text: /Diagrama no valido/ })).toBeTruthy()
  await ui.unmount()
})

test('mermaid con dagre: estados, clases, ER y flujo con subgrafo salen en SVG en VS Code', async $ => {
  const codes = [
    'stateDiagram-v2\n  [*] --> Borrador\n  Borrador --> Revision: enviar\n  Revision --> Borrador: cambios',
    'classDiagram\n  Animal <|-- Perro',
    'erDiagram\n  CLIENTE ||--o{ PEDIDO : hace',
    'flowchart LR\n  subgraph Backend\n    A[API] --> D[(DB)]\n  end\n  U[Usuario] --> A',
  ]
  for (const code of codes) {
    const input = { blocks: [{ type: 'mermaid', code }] }
    const ui = await $.ui.mount({ ...row('vscode'), props: { ...row('vscode').props, input } } as any)
    expect(await ui.find({ type: 'Svg' } as any)).toBeTruthy()
    await ui.unmount()
  }
})
