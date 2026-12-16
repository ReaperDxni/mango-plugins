import test from 'node:test'
import assert from 'node:assert/strict'
import { buildHandoff, chatPictures, collectTurns, filterTurns, linkedPictures } from './main.js'

test('keeps prompt, reply and tool pictures with the correct turn and out of Markdown exports', () => {
  const attachment = { path: '/store/private.png', mime: 'image/png', thumb: 'data:image/png;base64,abc' }
  const gif = { path: '/store/demo.GIF', kind: 'image' }
  const turns = collectTurns([{ id: 'one', messages: [
    { role: 'user', attachments: [attachment], parts: [] },
    { role: 'agent', createdAt: 1, attachments: [gif], parts: [
      { type: 'tool', images: [gif, { path: '/store/tool.jpeg' }] },
    ] },
    { role: 'agent', createdAt: 2, parts: [] },
  ] }])
  const [next, first] = turns
  assert.deepEqual(next.requestPictures, [])
  assert.deepEqual(next.answerPictures, [])
  assert.equal(first.requestPictures[0].thumb, attachment.thumb)
  assert.deepEqual(first.answerPictures.map(pic => pic.mime), ['image/gif', 'image/jpeg'])
  assert.deepEqual(filterTurns(turns, { query: 'demo.gif tool.jpeg' }), [first])
  assert.doesNotMatch(buildHandoff(turns), /store|private\.png|tool\.jpeg|base64|demo\.GIF/)
})

test('accepts only raster previews and ignores remote and invalid thumbnails', () => {
  assert.deepEqual(chatPictures([null, {}, { name: 'file.txt', path: 'file.txt' },
    { thumb: 'https://example.com/image.jpg' }, { thumb: 'data:image/svg+xml;base64,YQ==' }]), [])
  assert.equal(chatPictures([{ thumb: 'data:image/webp;base64,AAAA' }]).length, 1)
})

test('local picture references skip Markdown images, code, duplicates and remote addresses', () => {
  const text = [
    'preview one.png', 'preview one.png', '[Artifact](output/test.gif)', 'C:\\work\\demo.jpg',
    '![native](demo.png)', 'https://example.com/not.png', '//example.org/x.gif', 'data:image/png;base64,abc',
    '    sample.png', '~~~', 'code.gif', '~~~', 'attached.png',
  ].join('\n')
  assert.deepEqual(linkedPictures(text, [{ name: 'attached.png' }]).map(pic => pic.name),
    ['preview one.png', 'test.gif', 'demo.jpg'])
})
