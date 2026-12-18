import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { activate, activityBins, buildHandoff, collectTurns, filterTurns, recordedDiff } from './main.js'

test('time mark includes work that was still underway, ordinary ranges use start times', () => {
  const turns = collectTurns([
    { id: 'one', status: 'running', messages: [
      { role: 'agent', createdAt: 2, elapsedMs: 6, outcome: 'done' },
      { role: 'user', createdAt: 4 },
      { role: 'agent', createdAt: 8, elapsedMs: 6, outcome: 'error' },
      { role: 'agent', createdAt: 9 },
    ] },
    { id: 'two', status: 'waiting', messages: [{ role: 'agent', createdAt: 3 }] },
    { id: 'three', messages: [{ role: 'agent', createdAt: 10, outcome: 'stopped' }] },
  ])
  const starts = options => filterTurns(turns, options).map(t => t.time)
  assert.deepEqual(starts({ sinceMark: 10 }), [10, 9, 8, 3])
  assert.deepEqual(starts({ sinceMark: 11 }), [9, 3])
  assert.deepEqual(starts({ after: 10 }), [10])
  assert.deepEqual(starts({ sinceMark: 10, status: 'error' }), [8])
})

test('chart buckets match their clickable time intervals including endpoints', () => {
  const start = 1734100723220
  for (const width of [25, 100, 60000, 3600000, 86400000]) {
    const times = [-1, 0, 1, 2, 20, 21, Math.floor(width / 2), width - 1, width, width + 1]
    const turns = times.map((n, i) => ({ time: start + n, status: i % 2 ? 'error' : 'done' }))
    const bins = activityBins(turns, start, start + width, 15)
    assert.equal(bins.length, 15)
    assert.equal(bins.reduce((sum, bin) => sum + bin.count, 0), 8)
    for (const bin of bins) {
      const shown = turns.filter(t => t.time >= bin.from && t.time < bin.until)
      assert.equal(bin.count, shown.length)
      assert.equal(bin.errors, shown.filter(t => t.status === 'error').length)
    }
  }
})

test('file history follows exact successful targets, keeps repeated patches and excludes diffs from handoffs', () => {
  const edit = (target, kind, status = 'ok') => ({
    type: 'tool', target, tool: 'edit', status, diff: [{ kind, text: '<img src=x>' }],
  })
  const turns = collectTurns([{ id: 'a', projectPath: '/shop', messages: [
    { role: 'agent', parts: [edit('src/main.js', 'add'), edit('/shop/src/main.js', 'del'), edit('src/main.js', 'add', 'error')] },
    { role: 'agent', parts: [edit('src/main.jsx', 'add')] },
  ] }])
  const matches = filterTurns(turns, { file: 'src/main.js' })
  assert.equal(matches.length, 1)
  const patches = matches[0].patches.get('src/main.js')
  assert.deepEqual(recordedDiff(patches).map(l => l.kind), ['add', 'del'])
  assert.doesNotMatch(buildHandoff(matches), /img/)
  assert.equal(recordedDiff(patches, 1)[1].kind, 'hunk')
  assert.deepEqual(recordedDiff([{}, null, [null, { kind: 'bad' }]]), [])
  assert.equal(recordedDiff([[{ kind: 'ctx', text: 'a'.repeat(10000) }]])[0].text.length, 501)
})

test('manifest and activation expose one restorable tab, two commands and a tool strip entry', () => {
  const manifest = JSON.parse(readFileSync(new URL('./mango-plugin.json', import.meta.url)))
  assert.equal(manifest.id, 'flight-recorder')
  assert.equal(manifest.main, 'main.js')
  let project = null
  const views = [], commands = [], nav = [], open = [], notices = []
  const settings = new Map()
  const registry = array => ({ register: entry => array.push(entry) })
  activate({
    vue: { ref: value => ({ value }), defineComponent: component => component },
    ui: {
      tabs: { ...registry(views), open: (...args) => open.push(args), active: () => ({ viewId: 'timeline' }) },
      toast: options => notices.push(options), navItems: registry(nav),
    },
    commands: registry(commands), workspace: { activeProject: () => project },
    theme: { addStyles: css => assert.match(css, /\.fr-root/) },
    storage: settings,
    onDispose() {},
  })
  assert.equal(views.length, 1)
  assert.equal(views[0].restore, true)
  assert.equal(nav.length, 1)
  assert.equal(nav[0].active(), true)
  nav[0].run()
  assert.equal(notices[0].kind, 'warning')
  assert.equal(open.length, 0)
  project = '/shop'
  nav[0].run()
  assert.equal(commands.length, 2)
  for (const entry of [views[0], nav[0], commands.find(c => c.id === 'open')]) {
    assert.equal(entry.icon, manifest.icon)
  }
  commands.find(c => c.id === 'open').run()
  assert.deepEqual(open[0], [views[0].id, { key: 'main', title: 'Flight Recorder' }])
  assert.deepEqual(open[0], open[1])
  commands.find(c => c.id === 'mark').run()
  assert.deepEqual([...settings.keys()], ['mark'])
  assert.ok(Number.isFinite(settings.get('mark')))
})
