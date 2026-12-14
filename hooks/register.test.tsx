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
  expect(ran[0]?.[0]).toBe('rsvg-convert')
  expect(written[0]!.path.endsWith(String(ran[0]?.at(-1)))).toBe(true)
})

test('export: Copy SVG puts the SVG on the clipboard', async ($, on) => {
  const copied: string[] = []
  on('ui.copy', (_, e) => { copied.push(e.text); return { value: { isCopied: true } } as any })
  const ui = await $.ui.mount(chartRow('vscode', sales) as any)
  await ui.press({ key: 'copy-0' })
  await ui.unmount()
  expect(copied.length).toBe(1)
  expect(copied[0]).toContain('<svg')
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
