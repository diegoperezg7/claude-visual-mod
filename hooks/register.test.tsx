import { expect, test } from 'claude-code/testing'

const input = {
  title: 'Project status',
  blocks: [
    { type: 'kpi', items: [{ label: 'Live', value: 4, delta: '+1' }] },
    { type: 'bars', items: [{ label: 'UC.18', value: 90 }, { label: 'UC.38', value: 60 }] },
    { type: 'line', labels: ['L', 'M', 'X'], series: [{ name: 'tokens', values: [3, 5, 4] }] },
    { type: 'table', columns: ['Project', 'Status'], rows: [['UC.49', 'Completed']] },
    { type: 'progress', items: [{ label: 'Phase 2', value: 40 }] },
    { type: 'flow', nodes: [{ id: 'a', label: 'Source' }, { id: 'b', label: 'API' }], edges: [['a', 'b', 'HTTP']] },
  ],
}

const row = (surface: 'terminal' | 'vscode') => ({
  plugin: 'visual',
  surface,
  component: 'ToolUse',
  props: { tool_use_id: 't1', tool: 'mcp__visual__show', input, isRunning: false, isErrored: false, isInterrupted: false },
} as const)

test('draws the visual block in terminal and VS Code', async $ => {
  for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount(row(surface) as any)
    expect((await ui.find({ type: 'Text', text: /Project status/ }))?.text).toBe('Project status')
    expect((await ui.find({ type: 'Text', text: /Completed/ }))?.text).toBe('● Completed')
    if (surface === 'terminal') expect((await ui.find({ type: 'Text', text: /UC\.18/ }))?.text).toBe('UC.18 ' + '█'.repeat(48) + ' 90')
    else expect(await ui.find({ type: 'Svg' } as any)).toBeTruthy()
    await ui.unmount()
  }
})

test('the tool returns text, as its MCP shape requires', async ($, on) => {
  on('tool.register', () => ({ value: { tool: 'mcp__visual__show' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ran = await $.tool.call({ tool: 'mcp__visual__show', ...input } as any)
  expect(ran.deny).toBeUndefined()
  expect(ran.result).toBe('Shown.')
})

const wideTable = {
  blocks: [
    { type: 'table', columns: ['Module', 'Owner', 'Status'], rows: [['Reports', 'Example owner name', 'Pending review this week']] },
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

test('adapts to width: table becomes a list and bars shrink when narrow', async $ => {
  const narrow = await $.ui.mount(at(50) as any)
  expect(await narrow.find({ type: 'Text', text: /^Owner:/ })).toBeTruthy()
  const shortBar = (await narrow.find({ type: 'Text', text: /^Login/ }))?.text ?? ''
  await narrow.unmount()

  const wide = await $.ui.mount(at(160) as any)
  expect(await wide.find({ type: 'Text', text: /^Owner:/ })).toBeUndefined()
  const longBar = (await wide.find({ type: 'Text', text: /^Login/ }))?.text ?? ''
  await wide.unmount()

  expect(shortBar.length).toBeGreaterThan(10)
  expect(longBar.length).toBeGreaterThan(shortBar.length)
})

const extra = {
  blocks: [
    { type: 'donut', center: '42', items: [{ label: 'Closed', value: 30, tone: 'ok' }, { label: 'Open', value: 12, tone: 'warn' }] },
    { type: 'gbars', stacked: true, labels: ['Q1', 'Q2'], series: [{ name: 'API', values: [3, 5] }, { name: 'Web', values: [2, 4] }] },
    { type: 'gantt', items: [{ label: 'Design', from: '2026-12-01', to: '2026-12-10' }, { label: 'Build', from: '2026-12-08', to: '2026-12-31', tone: 'warn' }] },
    { type: 'heatmap', rows: ['Mon', 'Tue'], cols: ['9h', '12h'], values: [[1, 5], [3, 9]] },
    { type: 'compare', items: [{ title: 'Option A', points: ['Cheap'] }, { title: 'Option B', points: ['Fast'], tone: 'ok' }] },
  ],
}

test('the extra blocks draw in terminal and VS Code', async $ => {
  for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...row(surface), props: { ...row(surface).props, input: extra } } as any)
    expect((await ui.find({ type: 'Text', text: /Option B/ }))?.text).toBe('Option B')
    if (surface === 'terminal') {
      expect(await ui.find({ type: 'Text', text: /^Closed .*71%$/ })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: /^Build .*08\/12→31\/12$/ })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: /^Q2: API 5 · Web 4$/ })).toBeTruthy()
    }
    await ui.unmount()
  }
})

test('icons show in VS Code and not in the terminal', async $ => {
  const withIcons = { blocks: [{ type: 'kpi', items: [{ label: 'Users', value: 12, icon: 'users' }] }] }
  for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...row(surface), props: { ...row(surface).props, input: withIcons } } as any)
    const svg = await ui.find({ type: 'Svg' } as any)
    if (surface === 'vscode') expect(svg).toBeTruthy()
    else expect(svg).toBeUndefined()
    await ui.unmount()
  }
})

test('mermaid: SVG in VS Code, text in terminal, warning when invalid', async $ => {
  const seq = { blocks: [{ type: 'mermaid', code: 'sequenceDiagram\n  Front->>API: POST /login\n  API-->>Front: JWT' }] }
  for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...row(surface), props: { ...row(surface).props, input: seq } } as any)
    if (surface === 'vscode') expect(await ui.find({ type: 'Svg' } as any)).toBeTruthy()
    else expect(await ui.find({ type: 'Text', text: /POST \/login/ })).toBeTruthy()
    await ui.unmount()
  }
  const bad = { blocks: [{ type: 'mermaid', code: 'this is not mermaid' }] }
  const ui = await $.ui.mount({ ...row('terminal'), props: { ...row('terminal').props, input: bad } } as any)
  expect(await ui.find({ type: 'Text', text: /Invalid diagram/ })).toBeTruthy()
  await ui.unmount()
})

test('mermaid with dagre: state, class, ER and subgraph flowchart render as SVG in VS Code', async $ => {
  const codes = [
    'stateDiagram-v2\n  [*] --> Draft\n  Draft --> Review: submit\n  Review --> Draft: changes',
    'classDiagram\n  Animal <|-- Dog',
    'erDiagram\n  CUSTOMER ||--o{ ORDER : places',
    'flowchart LR\n  subgraph Backend\n    A[API] --> D[(DB)]\n  end\n  U[User] --> A',
  ]
  for (const code of codes) {
    const input = { blocks: [{ type: 'mermaid', code }] }
    const ui = await $.ui.mount({ ...row('vscode'), props: { ...row('vscode').props, input } } as any)
    expect(await ui.find({ type: 'Svg' } as any)).toBeTruthy()
    await ui.unmount()
  }
})

test('lang switches the mod strings and number format', async $ => {
  const make = (lang: 'es' | 'en') => ({ lang, blocks: [{ type: 'mermaid', code: 'not mermaid' }, { type: 'bars', items: [{ label: 'Total', value: 15000 }] }] })
  for (const [lang, err, num] of [['es', /Diagrama no valido/, /15\.000$/], ['en', /Invalid diagram/, /15,000$/]] as const) {
    const ui = await $.ui.mount({ ...row('terminal'), props: { ...row('terminal').props, input: make(lang) } } as any)
    expect(await ui.find({ type: 'Text', text: err })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: num })).toBeTruthy()
    await ui.unmount()
  }
})

const chartRow = (surface: 'terminal' | 'vscode' | 'desktop', input: unknown, columns = 120) => ({
  plugin: 'visual',
  surface,
  component: 'ToolUse',
  viewport: { columns, rows: 40 },
  props: { tool_use_id: 't9', tool: 'mcp__visual__show', input, isRunning: false, isErrored: false, isInterrupted: false },
} as const)
const sales = { lang: 'en', blocks: [{ type: 'bars', title: 'Sales Q4', items: [{ label: 'Login', value: 15000 }, { label: 'Pay', value: 40 }] }] }

test('export: Save SVG writes a file with a solid background, on every surface', async ($, on) => {
  const written: { path: string; text: string }[] = []
  const ran: string[][] = []
  on('fs.write', (_, e) => { written.push({ path: e.path, text: e.text }); return { value: { version: 1 } } as any })
  on('process.run', (_, e) => { ran.push([...e.argv]); return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } as any })
  for (const surface of ['terminal', 'vscode', 'desktop'] as const) {
    const ui = await $.ui.mount(chartRow(surface, sales) as any)
    expect(await ui.find({ type: 'Button', key: 'save-0' })).toBeTruthy()
    await ui.press({ key: 'save-0' })
    await ui.unmount()
  }
  expect(written.length).toBe(3)
  for (const w of written) {
    expect(w.path).toMatch(/(^|\/)visual-export\/sales-q4-\d{6}\.svg$/)
    expect(w.text.startsWith('<svg')).toBe(true)
    expect(w.text).toContain('fill="#ffffff"')
  }
  const exported = ran.filter(r => r.join(' ').includes('rsvg-convert -z 2 -o "$1.png" "$1.svg"'))
  expect(exported.length).toBe(3)
  expect(written[0]!.path.endsWith(`${exported[0]?.at(-1)}.svg`)).toBe(true)
})

test('export: Copy image puts a PNG on the clipboard, or the SVG code where it cannot', async ($, on) => {
  const copied: string[] = [], toasts: string[] = []
  let exitCode = 0, ran = ''
  on('ui.copy', (_, e) => { copied.push(e.text); return { value: { isCopied: true } } as any })
  on('ui.toast', (_, e: any) => { toasts.push(String(e.text ?? e)); return { value: {} } as any })
  on('process.run', (_, e) => { ran = e.argv.join(' '); return { value: { exitCode, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } as any })
  const ui = await $.ui.mount(chartRow('vscode', sales) as any)
  await ui.press({ key: 'copy-0' })
  expect(ran).toContain('osascript')
  expect(copied.length).toBe(0)
  exitCode = 1
  await ui.press({ key: 'copy-0' })
  await ui.unmount()
  expect(copied.length).toBe(1)
  expect(copied[0]).toContain('<svg')
  expect(toasts[0]).toContain('Image copied')
  expect(toasts[1]).toContain('SVG copied')
})

test('hover: interactive with tooltips on Desktop, plain image in VS Code', async $ => {
  const desk = await $.ui.mount(chartRow('desktop', sales) as any)
  const d = await desk.find({ type: 'Svg' })
  expect(d?.props.isInteractive).toBe(true)
  expect(String(d?.props.source)).toContain('<title>Login: 15,000</title>')
  await desk.unmount()
  const code = await $.ui.mount(chartRow('vscode', { ...sales, lang: 'es' }) as any)
  const c = await code.find({ type: 'Svg' })
  expect(c?.props.isInteractive).toBeUndefined()
  expect(String(c?.props.source)).toContain('<title>Login: 15.000</title>')
  await code.unmount()
})

const extraMermaid = {
  pie: 'pie title Hours\n  "Build" : 60\n  "Tests" : 25\n  "Docs" : 15',
  mindmap: 'mindmap\n  root((Project))\n    Front\n      React\n    Back\n      API\n      DB',
  timeline: 'timeline\n  title Q1\n  Jan : Kickoff : Design\n  Feb : Build\n      : Review\n  Mar : Launch',
}

test('mermaid pie, mindmap and timeline: SVG on Desktop and VS Code, text in the terminal', async $ => {
  for (const code of Object.values(extraMermaid)) {
    const input = { blocks: [{ type: 'mermaid', code }] }
    for (const surface of ['desktop', 'vscode'] as const) {
      const ui = await $.ui.mount(chartRow(surface, input) as any)
      expect(await ui.find({ type: 'Svg' })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: /Invalid diagram/ })).toBeUndefined()
      await ui.unmount()
    }
    const term = await $.ui.mount(chartRow('terminal', input) as any)
    expect(await term.find({ type: 'Svg' })).toBeUndefined()
    expect(await term.find({ type: 'Text', text: /Invalid diagram/ })).toBeUndefined()
    await term.unmount()
  }
  const t = await $.ui.mount(chartRow('terminal', { blocks: [{ type: 'mermaid', code: extraMermaid.timeline }] }) as any)
  expect(await t.find({ type: 'Text', text: /^Feb: Build · Review$/ })).toBeTruthy()
  await t.unmount()
  const p = await $.ui.mount(chartRow('terminal', { blocks: [{ type: 'mermaid', code: extraMermaid.pie }] }) as any)
  expect(await p.find({ type: 'Text', text: /^Build .*60%$/ })).toBeTruthy()
  await p.unmount()
})

test('responsive: new blocks fit narrow and wide panels', async $ => {
  const long = 'timeline\n' + Array.from({ length: 8 }, (_, k) => `  P${k} : Event ${k}`).join('\n')
  for (const [columns, vertical] of [[50, true], [160, false]] as const) {
    const ui = await $.ui.mount(chartRow('vscode', { blocks: [{ type: 'mermaid', code: extraMermaid.timeline }] }, columns) as any)
    const src = String((await ui.find({ type: 'Svg' }))?.props.source)
    const w = Number(/width="(\d+)"/.exec(src)?.[1])
    expect(vertical ? w <= 480 : w > 480).toBe(true)
    await ui.unmount()
  }
  const many = await $.ui.mount(chartRow('vscode', { blocks: [{ type: 'mermaid', code: long }] }, 160) as any)
  expect(Number(/width="(\d+)"/.exec(String((await many.find({ type: 'Svg' }))?.props.source))?.[1])).toBeLessThanOrEqual(480)
  await many.unmount()
  for (const columns of [40, 160]) {
    const ui = await $.ui.mount(chartRow('terminal', sales, columns) as any)
    const line = (await ui.find({ type: 'Text', text: /^Login/ }))?.text ?? ''
    expect(line.length).toBeLessThanOrEqual(Math.max(columns, 30))
    expect(await ui.find({ type: 'Button', key: 'save-0' })).toBeTruthy()
    await ui.unmount()
  }
})

const more = {
  lang: 'es',
  blocks: [
    { type: 'kpi', items: [{ label: 'Ventas', value: '12k', trend: [3, 5, 4, 8], tone: 'ok' }] },
    { type: 'board', columns: [{ title: 'Pendiente', items: [{ title: 'UC.18 alertas', note: 'espera datos' }] }, { title: 'Bloqueado', items: [{ title: 'UC.31' }] }, { title: 'Completado', items: [] }] },
    { type: 'radar', axes: ['Coste', 'Plazo', 'Riesgo'], max: 10, series: [{ name: 'A', values: [8, 6, 4] }, { name: 'B', values: [5, 9, 7] }] },
    { type: 'funnel', items: [{ label: 'Visitas', value: 1000 }, { label: 'Registro', value: 250 }] },
    { type: 'waterfall', items: [{ label: 'Inicio', value: 100 }, { label: 'Gasto', value: -30 }, { label: 'Final', value: 0, total: true }] },
    { type: 'gauge', items: [{ label: 'SLA', value: 64, unit: '%' }, { label: 'Errores', value: 5, lowerIsBetter: true }] },
  ],
}

test('new blocks draw on every surface, narrow and wide, with export buttons on charts', async $ => {
  for (const surface of ['terminal', 'vscode', 'desktop'] as const) {
    for (const columns of [50, 160]) {
      const ui = await $.ui.mount(chartRow(surface, more, columns) as any)
      expect(await ui.find({ type: 'Text', text: /UC\.18 alertas/ })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: /Bloqueado/ })).toBeTruthy()
      for (const k of [2, 3, 4, 5]) expect(await ui.find({ type: 'Button', key: `save-${k}` })).toBeTruthy()
      if (surface === 'terminal') {
        expect(await ui.find({ type: 'Svg' })).toBeUndefined()
        expect(await ui.find({ type: 'Text', text: /^Coste .*A .*8/ })).toBeTruthy()
        expect(await ui.find({ type: 'Text', text: /^Registro .*250 \(25%\)$/ })).toBeTruthy()
        expect(await ui.find({ type: 'Text', text: /^Final += 70$/ })).toBeTruthy()
        expect(await ui.find({ type: 'Text', text: /▁/ })).toBeTruthy()
      } else {
        expect(await ui.find({ type: 'Svg' })).toBeTruthy()
      }
      await ui.unmount()
    }
  }
})

test('flow: long labels wrap inside their box; up to 5 steps go across, longer chains turn vertical', async $ => {
  const chain = {
    blocks: [{
      type: 'flow',
      nodes: ['6 señales del Historian', 'Timestral: detecta lo raro (sin etiquetas)', 'Episodio en alertas', 'Etiqueta real/falsa en la app (hoy 0 averías)', 'ConceptTime: dice qué tipo de fallo es'].map((label, k) => ({ id: `n${k}`, label })),
      edges: [['n0', 'n1'], ['n1', 'n2'], ['n2', 'n3'], ['n3', 'n4', 'con episodios etiquetados']],
    }],
  }
  const ui = await $.ui.mount(chartRow('desktop', chain, 160) as any)
  const src = String((await ui.find({ type: 'Svg' }))?.props.source)
  const w = Number(/width="(\d+)"/.exec(src)?.[1]), h = Number(/height="(\d+)"/.exec(src)?.[1])
  expect(w).toBeGreaterThan(h) // Desktop shrinks a tall picture until it is hard to read
  expect(src).not.toContain('<tspan') // Desktop's frame loses tspan positions
  expect(src).toContain('>de fallo es</text>') // the second line is its own <text>
  for (const t of src.matchAll(/font-size="12"[^>]*>([^<]*)</g)) expect(t[1]!.length).toBeLessThanOrEqual(30)
  await ui.unmount()
  const seven = { blocks: [{ type: 'flow', nodes: [...'abcdefg'].map(id => ({ id, label: `Paso ${id}` })), edges: [...'abcdef'].map((id, k) => [id, 'abcdefg'[k + 1]]) }] }
  const long = await $.ui.mount(chartRow('desktop', seven, 160) as any)
  const s7 = String((await long.find({ type: 'Svg' }))?.props.source)
  expect(Number(/height="(\d+)"/.exec(s7)?.[1])).toBeGreaterThan(Number(/width="(\d+)"/.exec(s7)?.[1]))
  await long.unmount()
})

test('history pane: each chart call is kept and drawn in the pane, on every surface', async ($, on) => {
  on('command.register', () => ({ value: { command: 'visual' } }))
  on('tool.register', () => ({ value: { tool: 'mcp__visual__show' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__visual__show', ...sales } as any)
  await $.tool.call({ tool: 'mcp__visual__show', ...more } as any)
  for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
    const ui = await $.ui.mount({
      plugin: 'visual', surface, component: 'Pane', requestId: 'visual-history',
      props: { title: 'Visual', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
    } as any)
    expect(await ui.find({ type: 'Text', text: /UC\.18 alertas/ })).toBeTruthy()
    expect(await ui.find({ type: 'Button', key: 'h1-save-0' })).toBeTruthy()
    await ui.unmount()
  }
})

test('svg block: active content removed, <logo> drawn as the official logo, ascii in the terminal', async $ => {
  const input = {
    blocks: [{
      type: 'svg', title: 'Arquitectura', alt: 'Front a API',
      code: '<svg viewBox="0 0 300 60" onload="alert(1)"><script>alert(2)</script><a href="https://x.io"><rect width="10" height="10" fill="url(https://x.io/a)"/></a><image href="https://x.io/p.png"/><logo name="Docker" x="10" y="10" size="32"/><logo name="nope" x="60" y="10"/><scr<a>ipt>alert(3)</scr<a>ipt><animate attributeName="href" to="javascript:alert(4)"/><style>@import "https://x.io/a.css";</style><rect/onload="alert(6)"/><rect style="background:url(https://x.io)"/><rect fill="u&#114;l(https://x.io)"/><style>@\\69mport "https://x.io";</style><foreignObject><div onclick="alert(5)">x</div></foreignObject></svg>',
      ascii: '[Docker] -> [API]',
    }],
  }
  const ui = await $.ui.mount(chartRow('desktop', input) as any)
  const src = String((await ui.find({ type: 'Svg' }))?.props.source)
  for (const bad of ['onload', 'onclick', '<script', '<animate', '<style', 'foreignObject', 'javascript:', 'https://', '<a ']) expect(src).not.toContain(bad)
  expect((await ui.find({ type: 'Svg' }))?.props.isInteractive).toBeFalsy()
  expect(src).not.toContain('style=')
  expect(src).not.toContain('&#')
  expect(src).toContain('xmlns="http://www.w3.org/2000/svg"')
  expect(src).toContain('fill="#6172FF"')
  expect(src).toContain('>nope</text>')
  await ui.unmount()
  const term = await $.ui.mount(chartRow('terminal', input) as any)
  expect((await term.find({ type: 'Text', text: /Docker/ }))?.text).toBe('[Docker] -> [API]')
  await term.unmount()
})

test('office and file logos: word, powerpoint, markdown, pdf by name or extension', async $ => {
  const input = { blocks: [{ type: 'flow', nodes: ['pptx', 'docx', 'md', 'pdf', 'onedrive', 'vscode'].map(id => ({ id, label: id, icon: id })), edges: [] }] }
  const ui = await $.ui.mount(chartRow('desktop', input, 160) as any)
  const src = String((await ui.find({ type: 'Svg' }))?.props.source)
  for (const id of ['microsoftpowerpoint-', 'microsoftword-', 'microsoftonedrive-']) expect(src).toContain(id) // prefixed gradient ids
  expect((src.match(/<svg x=/g) ?? []).length).toBe(6)
  await ui.unmount()
})

test('the catalog: any brand or AI model is read from logos/ when a visual names it', async ($, on) => {
  const mark: [string, string] = ['0 0 24 24', '<path d="M0 0h24v24z"/>']
  const shard: Record<string, Record<string, unknown>> = {
    d: { deepseek: mark }, q: { qwen: mark }, s: { sonnet: '=claude' }, f: { fastly: mark }, p: { perplexity: mark }, h: { hono: mark },
  }
  const paths: string[] = []
  on('fs.read', (_, e) => {
    const path = String((e as any).path); paths.push(path)
    const c = /\/logos\/(.)\.json$/.exec(path)?.[1]
    return { value: JSON.stringify((c && shard[c]) || {}) } as any
  })
  const input = { blocks: [
    { type: 'flow', nodes: ['deepseek', 'qwen', 'Node.js', 'sonnet', 'fastly', 'not-a-brand-xyz'].map(id => ({ id, label: id, icon: id })), edges: [] },
    { type: 'svg', alt: 'x', code: '<svg viewBox="0 0 100 40"><logo name="perplexity" x="0" y="0" size="20"/><logo name="Hono" x="40" y="0" size="20"/></svg>' },
  ] }
  const ui = await $.ui.mount(chartRow('desktop', input, 160) as any)
  const [flow, pic] = (await ui.findAll({ type: 'Svg' } as any)).map((n: any) => String(n.props.source))
  expect((flow!.match(/<svg x=/g) ?? []).length).toBe(5) // all but the unknown name
  expect((pic!.match(/<svg x=/g) ?? []).length).toBe(2)
  await ui.unmount()
  expect(paths.every(p => /\/logos\/[a-z0-9]\.json$/.test(p))).toBe(true)
})

test('a flow node or KPI that names a brand gets its official logo', async $ => {
  const input = {
    blocks: [
      { type: 'kpi', items: [{ label: 'Contenedores', value: 12, icon: 'docker' }] },
      { type: 'flow', nodes: [{ id: 'a', label: 'Front', icon: 'react' }, { id: 'b', label: 'DB', icon: 'Postgres' }], edges: [['a', 'b']] },
    ],
  }
  const ui = await $.ui.mount(chartRow('vscode', input) as any)
  const svgs = (await ui.findAll({ type: 'Svg' } as any)).map((n: any) => String(n.props.source))
  expect(svgs.some(s => s.includes('#6172FF'))).toBe(true)
  const flow = svgs.find(s => s.includes('<rect'))!
  expect(flow).toContain('#61DAFB')
  expect(flow).toContain('#4169E1')
  await ui.unmount()
})

test('svg block: hostile input at the size limit is cleaned in linear time', async $ => {
  for (const junk of ['<a'.repeat(29_000), '<style>'.repeat(8_000), '<rect x="'.repeat(6_000), '<script></script>'.repeat(3_500)]) {
    const t = Date.now()
    const ui = await $.ui.mount(chartRow('vscode', { blocks: [{ type: 'svg', code: `<svg viewBox="0 0 10 10">${junk}</svg>` }] }) as any)
    expect(Date.now() - t).toBeLessThan(1500)
    await ui.unmount()
  }
})

test('svg block: a picture with only a viewBox gets a readable size', async $ => {
  const ui = await $.ui.mount(chartRow('vscode', { blocks: [{ type: 'svg', code: '<svg viewBox="0 0 1200 800"><rect width="10" height="10"/></svg>' }] }) as any)
  const src = String((await ui.find({ type: 'Svg' }))?.props.source)
  expect(src).toContain('width="760"')
  expect(src).toContain('height="507"')
  await ui.unmount()
  const ui2 = await $.ui.mount(chartRow('vscode', { blocks: [{ type: 'svg', code: '<svg width="100%" viewBox="0 0 600 300"><rect width="10" height="10"/></svg>' }] }) as any)
  const src2 = String((await ui2.find({ type: 'Svg' }))?.props.source)
  expect(src2).toContain('width="600"')
  expect(src2).not.toContain('100%')
  await ui2.unmount()
})

test('svg block in a narrow terminal: wide ascii lines are cut, never wrapped', async $ => {
  const wide = '┌' + '─'.repeat(70) + '┐\n│ Azure Blob' + ' '.repeat(60) + '│\n└' + '─'.repeat(70) + '┘'
  const ui = await $.ui.mount(chartRow('terminal', { blocks: [{ type: 'svg', code: '<svg viewBox="0 0 10 10"/>', ascii: wide }] }, 40) as any)
  const t = await ui.find({ type: 'Text', text: /Azure Blob/ })
  expect([...String(t?.text)].length).toBeLessThanOrEqual(32)
  expect(String(t?.text).endsWith('…')).toBe(true)
  await ui.unmount()
})

test('terminal with pictures: each chart becomes a PNG Image sized from the cell size', async ($, on) => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAABmJLR0QA/wD/AP+gvaeTAAAAFklEQVQImWO0bvrGwMDAxMDAwMDAAAAT0wG366UPPQAAAABJRU5ErkJggg=='
  let calls = 0
  on('state.get', { plugin: 'engine' } as any, () => ({ value: { value: { width: 10, height: 20 }, version: 1 } }) as any)
  on('process.run', (_, e) => { calls++; return { value: { exitCode: 0, stdout: e.argv.join(' ').includes('rsvg-convert') ? png : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } as any })
  const input = { blocks: [
    { type: 'bars', title: 'Ventas', items: [{ label: 'A', value: 3 }, { label: 'B', value: 5 }] },
    { type: 'svg', alt: 'Arquitectura', code: '<svg viewBox="0 0 600 300"><rect width="10" height="10"/></svg>', ascii: '[A] -> [B]' },
  ] }
  const ui = await $.ui.mount(chartRow('terminal', input, 100) as any)
  const imgs = await ui.findAll({ type: 'Image' } as any)
  expect(imgs.length).toBe(2)
  const svgImg = imgs.find((n: any) => n.props.alt === 'Arquitectura') as any
  expect(svgImg.props.source.png).toBe(png)
  expect(svgImg.props.columns).toBe(92) // the panel's width
  expect(svgImg.props.rows).toBe(23)
  expect(await ui.find({ type: 'Text', text: /\[A\] -> \[B\]/ })).toBeFalsy()
  await ui.unmount()
  expect(calls).toBe(2)
  // A tall picture stays within the window's height (40 rows), narrower in proportion.
  const tall = await $.ui.mount(chartRow('terminal', { blocks: [{ type: 'svg', alt: 'Alto', code: '<svg viewBox="0 0 600 1200"><rect width="10" height="10"/></svg>' }] }, 100) as any)
  const t = (await tall.find({ type: 'Image' } as any)) as any
  expect(t.props.rows).toBe(34)
  expect(t.props.columns).toBe(34)
  await tall.unmount()
})

test('terminal with pictures: kpi, table, progress, compare and board are pictures too', async ($, on) => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAABmJLR0QA/wD/AP+gvaeTAAAAFklEQVQImWO0bvrGwMDAxMDAwMDAAAAT0wG366UPPQAAAABJRU5ErkJggg=='
  const svgs: string[] = []
  on('state.get', { plugin: 'engine' } as any, () => ({ value: { value: { width: 10, height: 20 }, version: 1 } }) as any)
  on('process.run', (_, e) => { svgs.push((e as any).init?.stdin ?? ''); return { value: { exitCode: 0, stdout: png, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } as any })
  const input = { blocks: [
    { type: 'kpi', items: [{ label: 'Live', value: 4, delta: '+1', icon: 'docker', trend: [1, 3, 4] }] },
    { type: 'table', title: 'Cases', columns: ['Case', 'Status'], rows: [['UC.18', 'Completed'], ['UC.38 <b>', 'Blocked']] },
    { type: 'progress', items: [{ label: 'Phase 2', value: 40 }] },
    { type: 'compare', items: [{ title: 'A', icon: 'postgresql', points: ['fast'] }, { title: 'B', points: ['cheap'] }] },
    { type: 'board', columns: [{ title: 'Doing', items: [{ title: 'Logos', note: 'official' }] }] },
  ] }
  const ui = await $.ui.mount(chartRow('terminal', input, 100) as any)
  expect((await ui.findAll({ type: 'Image' } as any)).length).toBe(5)
  expect(await ui.find({ type: 'Text', text: /Completed/ })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: 'Cases' })).toBeTruthy() // the title stays text
  await ui.unmount()
  expect(svgs.some(x => x.includes('UC.38 &lt;b&gt;') && !x.includes('<b>'))).toBe(true) // escaped
})

test('a conversion that timed out is tried again on the next redraw', async ($, on) => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAABmJLR0QA/wD/AP+gvaeTAAAAFklEQVQImWO0bvrGwMDAxMDAwMDAAAAT0wG366UPPQAAAABJRU5ErkJggg=='
  let calls = 0
  on('state.get', { plugin: 'engine' } as any, () => ({ value: { value: { width: 10, height: 20 }, version: 1 } }) as any)
  on('process.run', () => { if (calls++ === 0) throw new Error('timed out'); return { value: { exitCode: 0, stdout: png, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } as any })
  const input = { blocks: [{ type: 'donut', items: [{ label: 'A', value: 3 }, { label: 'B', value: 5 }] }] }
  const first = await $.ui.mount(chartRow('terminal', input, 100) as any)
  expect(await first.find({ type: 'Image' } as any)).toBeFalsy()
  await first.unmount()
  const again = await $.ui.mount(chartRow('terminal', input, 100) as any)
  expect(await again.find({ type: 'Image' } as any)).toBeTruthy()
  await again.unmount()
})

test('a chart left as text says why its picture failed, run from a folder that exists', async ($, on) => {
  const runs: any[] = []
  on('state.get', { plugin: 'engine' } as any, () => ({ value: { value: { width: 10, height: 20 }, version: 1 } }) as any)
  on('process.run', (_, e) => { runs.push(e); return { value: { exitCode: 1, stdout: '', stderr: 'bad svg\n', isStdoutTruncated: false, isStderrTruncated: false } } as any })
  const ui = await $.ui.mount(chartRow('terminal', { blocks: [{ type: 'bars', items: [{ label: 'A', value: 3 }] }] }, 100) as any)
  expect(await ui.find({ type: 'Text', text: '(rsvg-convert 1: bad svg)' })).toBeTruthy()
  expect(runs[0].init.cwd).toBe('/')
  expect(runs[0].argv[2]).toContain('/opt/homebrew/bin')
  await ui.unmount()
})

test('pictures stay under the 2 MiB a tree may carry: the rest keep their text', async ($, on) => {
  const tiny = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAABmJLR0QA/wD/AP+gvaeTAAAAFklEQVQImWO0bvrGwMDAxMDAwMDAAAAT0wG366UPPQAAAABJRU5ErkJggg=='
  const big = btoa(atob(tiny) + '\0'.repeat(1_200_000)) // about 1.2 MB each
  on('state.get', { plugin: 'engine' } as any, () => ({ value: { value: { width: 10, height: 20 }, version: 1 } }) as any)
  on('process.run', (_, e) => ({ value: { exitCode: 0, stdout: e.argv.join(' ').includes('rsvg-convert') ? big : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }) as any)
  const input = { blocks: [
    { type: 'svg', alt: 'Uno', code: '<svg viewBox="0 0 600 300"><rect width="10" height="10"/></svg>', ascii: '[uno]' },
    { type: 'svg', alt: 'Dos', code: '<svg viewBox="0 0 600 301"><rect width="10" height="10"/></svg>', ascii: '[dos]' },
  ] }
  const ui = await $.ui.mount(chartRow('terminal', input, 100) as any)
  expect((await ui.findAll({ type: 'Image' } as any)).length).toBe(1)
  expect(await ui.find({ type: 'Text', text: /\[dos\]/ })).toBeTruthy()
  await ui.unmount()
})

test('a block title equal to the visual title is drawn once, and every chart can be opened to zoom', async ($, on) => {
  let opened = ''
  on('process.run', (_, e) => { opened = e.argv.join(' '); return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } as any })
  const ui = await $.ui.mount(chartRow('vscode', { title: 'AudioML · Arquitectura', blocks: [{ type: 'svg', title: 'AudioML  · arquitectura', code: '<svg viewBox="0 0 10 10"/>' }] }) as any)
  expect((await ui.findAll({ type: 'Text', text: /AudioML/ } as any)).length).toBe(1)
  await ui.press({ key: 'zoom-0' })
  expect(opened).toContain('open "$f"')
  await ui.unmount()
})

test('the tool description fits in the 4096 characters the model reads', async ($, on) => {
  let description = ''
  on('tool.register', (_, e: any) => { description = e.description; return { value: { tool: 'mcp__visual__show' } } as any })
  on('command.register', () => ({ value: { command: 'visual' } }) as any)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(description.length).toBeLessThanOrEqual(4096)
  expect(description).toContain('microsoftazure')
  expect(description).toContain('ascii (required)')
})
