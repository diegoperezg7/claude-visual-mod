import { expect, test } from 'claude-code/testing'

// A PNG header is all the block reads: 1000 x 500.
const png = btoa('\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x03\xe8\0\0\x01\xf4' + '\0'.repeat(20))
const done = (exitCode: number, stdout = '') => ({ value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }) as any
const row = (surface: string, blocks: unknown[], id = 'i1') => ({
  plugin: 'visual', surface, component: 'ToolUse', viewport: { columns: 100, rows: 60 },
  props: { tool_use_id: id, tool: 'mcp__visual__show', input: { lang: 'en', blocks }, isRunning: false, isErrored: false, isInterrupted: false },
}) as any
const cell = (on: any) => on('state.get', { plugin: 'engine' }, () => ({ value: { value: { width: 10, height: 20 }, version: 1 } }))

test('image: drawn in the terminal and Desktop in proportion, read once per call', async ($, on) => {
  const runs: string[][] = []
  cell(on)
  on('process.run', (_, e) => { runs.push([...e.argv]); return done(0, png) })
  const block = { type: 'image', path: '/tmp/it\'s $(x).png', alt: 'Login' }
  for (const surface of ['terminal', 'desktop']) {
    const ui = await $.ui.mount(row(surface, [block]))
    const img = (await ui.find({ type: 'Image' } as any)) as any
    expect(img.props.source.png).toBe(png)
    expect(img.props.columns).toBe(92)
    expect(img.props.rows).toBe(23)
    await ui.unmount()
  }
  expect(runs.length).toBe(1)
  expect(runs[0]![4]).toBe(block.path) // an argument, never part of the script
})

test('image: VS Code shows the description, and the button opens the file', async ($, on) => {
  const runs: string[][] = []
  on('process.run', (_, e) => { runs.push([...e.argv]); return done(0) })
  const ui = await $.ui.mount(row('vscode', [{ type: 'image', path: '/tmp/b.png', alt: 'Login' }], 'i2'))
  expect(await ui.find({ type: 'Image' } as any)).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /Login: \/tmp\/b\.png/ })).toBeTruthy()
  expect(runs.length).toBe(0)
  await ui.press({ key: 'zoom-0' })
  expect(runs[0]![2]).toContain('open "$f"')
  expect(runs[0]![4]).toBe('/tmp/b.png')
  await ui.unmount()
})

test('image: a missing file, a file that is no picture and a relative path say so', async ($, on) => {
  cell(on)
  on('process.run', (_, e) => (e.argv[4] === '/no.png' ? done(3) : done(0, btoa('plain text'))))
  const ui = await $.ui.mount(row('terminal', [{ type: 'image', path: '/no.png' }, { type: 'image', path: '/a.txt' }, { type: 'image', path: 'a.png' }], 'i3'))
  expect(await ui.find({ type: 'Image' } as any)).toBeFalsy()
  for (const text of [/file not found/, /not a picture/, /absolute path needed/]) expect(await ui.find({ type: 'Text', text })).toBeTruthy()
  await ui.unmount()
})
