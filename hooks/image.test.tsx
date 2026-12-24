import { expect, test } from 'claude-code/testing'

// A PNG header is all the block reads: 1000 x 500.
const png = btoa('\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x03\xe8\0\0\x01\xf4' + '\0'.repeat(20))
const done = (exitCode: number, stdout = '') => ({ value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }) as any
const row = (surface: string, blocks: unknown[], id: string) => ({
  plugin: 'visual', surface, component: 'ToolUse', viewport: { columns: 100, rows: 60 },
  props: { tool_use_id: id, tool: 'mcp__visual__show', input: { lang: 'en', blocks }, isRunning: false, isErrored: false, isInterrupted: false },
}) as any
// Runs the tool, and answers with the id its row is drawn under.
async function show($: any, on: any, blocks: unknown[]) {
  const id = 'i1'
  on('state.get', { plugin: 'engine' }, () => ({ value: { value: { width: 10, height: 20 }, version: 1 } }))
  on('tool.register', () => ({ value: { tool: 'mcp__visual__show' } }))
  on('command.register', () => ({ value: { command: 'visual' } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const { result } = await $.tool.call({ tool: 'mcp__visual__show', tool_use_id: id, blocks })
  return { id, result }
}

test('image: read when the tool runs, drawn in proportion in the terminal and Desktop', async ($, on) => {
  const runs: string[][] = []
  on('process.run', (_, e) => { runs.push([...e.argv]); return done(0, png) })
  const block = { type: 'image', path: '/tmp/it\'s $(x).png', alt: 'Login' }
  const { id, result } = await show($, on, [block])
  expect(result).toBe('Shown.')
  for (const surface of ['terminal', 'desktop']) {
    const ui = await $.ui.mount(row(surface, [block], id))
    const img = (await ui.find({ type: 'Image' } as any)) as any
    expect(img.props.source.png).toBe(png)
    expect(img.props.columns).toBe(92)
    expect(img.props.rows).toBe(23)
    await ui.unmount()
  }
  expect(runs.length).toBe(1) // drawing starts no process
  expect(runs[0]![4]).toBe(block.path) // an argument, never part of the script
})

test('image: without a picture, the description and a button that opens the file', async ($, on) => {
  const runs: string[][] = []
  on('process.run', (_, e) => { runs.push([...e.argv]); return done(0) })
  const ui = await $.ui.mount(row('vscode', [{ type: 'image', path: '/tmp/b.png', alt: 'Login' }], 'reopened'))
  expect(await ui.find({ type: 'Image' } as any)).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /Login: \/tmp\/b\.png/ })).toBeTruthy()
  expect(runs.length).toBe(0)
  await ui.press({ key: 'zoom-0' })
  expect(runs[0]![2]).toContain('open "$f"')
  expect(runs[0]![4]).toBe('/tmp/b.png')
  await ui.unmount()
})

test('image: a missing file, a file that is no picture and a relative path are told to Claude and shown', async ($, on) => {
  on('process.run', (_, e) => (e.argv[4] === '/no.png' ? done(3) : done(0, btoa('plain text'))))
  const blocks = [{ type: 'image', path: '/no.png' }, { type: 'image', path: '/a.txt' }, { type: 'image', path: 'a.png' }]
  const { id, result } = await show($, on, blocks)
  const ui = await $.ui.mount(row('terminal', blocks, id))
  expect(await ui.find({ type: 'Image' } as any)).toBeFalsy()
  for (const text of [/file not found/, /not a picture/, /absolute path needed/]) {
    expect(await ui.find({ type: 'Text', text })).toBeTruthy()
    expect(String(result)).toMatch(text)
  }
  await ui.unmount()
})
