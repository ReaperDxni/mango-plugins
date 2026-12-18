import { test } from 'node:test'
import assert from 'node:assert/strict'
import { detectTopic, chatTags, historyStats, boardStats, standardRates, deepMatch, previewOf, buildBoard, approvalType, toggleTag } from './main.js'

test('Game Dev presets toggle independently and preserve typed tags', () => {
  const tags = toggleTag('Custom, Game Dev, ', 'Level Design')
  assert.equal(tags, 'Custom, Game Dev, Level Design')
  assert.equal(toggleTag(tags, 'Game Dev'), 'Custom, Level Design')
  assert.equal(toggleTag('game dev, gameplay', 'Game Dev'), 'gameplay')
  assert.equal(toggleTag('Unity', 'Unity'), '')
  assert.equal(toggleTag('Godot', 'Unity'), 'Godot, Unity')
})

const now = new Date(2026, 11, 18, 12).getTime()
const message = (createdAt, usage, extras) => ({ role: 'agent', createdAt, usage, parts: [], outcome: 'done', ...extras })
const chat = (id, messages, extras) => ({id, projectPath: '/work', agent: 'codex', model: 'gpt-6.3-astra', status: 'working', messages, ...extras})

test('dashboard estimates only unpriced known Codex tokens, and separates reported zero', () => {
  const thread = chat('a', [
    message(now, { input: 1000000, output: 10000 }),
    message(now, { input: 90000, costUsd: 0 }),
    message(now, { input: 700, costUsd: 1.75 }),
  ])
  const other = chat('b', [message(now, { output: 250 })], { model:'default' })
  const stats = t => historyStats(t,now)
  const total = boardStats([thread,other], stats, 'today', standardRates)
  assert.equal(total.estimated, 8.4)
  assert.equal(total.costUsd, 1.75)
  assert.equal(total.pricedByRate, 1010000)
  assert.equal(total.unpriced - total.pricedByRate, 250)
  assert.equal(total.agents.get('Codex').turns,4)
  assert.equal(boardStats([thread],stats,'all',{}).estimated,0)
  assert.equal(boardStats([other],stats,'all',{ default: {input:0,output:4} }).estimated,0.001)
})

test('calendar periods use local midnight and separate outcomes, edits and measured runtime', () => {
  const start = new Date(2026,11,18).getTime()
  const tool = {type:'tool',tool:'edit',status:'ok',target:'a.js'}
  const stats = historyStats(chat('1',[
    message(start,{input:2},{elapsedMs:2500,parts:[tool,tool]}),
    message(start-1,{input:3},{outcome:'error'}),
    message(new Date(2026,11,12).getTime(),{input:4}),
    message(new Date(2026,11,11).getTime(),{input:8}),
    message(new Date(2026,9,1).getTime(),{input:10}),
  ]),now)
  assert.equal(stats.today.tokens,2)
  assert.equal(stats.today.files,1)
  assert.equal(stats.yesterday.tokens,3)
  assert.equal(stats.week.tokens,9)
  assert.equal(stats.month.tokens,17)
  assert.equal(stats.all.tokens,27)
  assert.equal(stats.all.ok,4)
  assert.equal(stats.all.timed,1)
  assert.equal(stats.all.ms,2500)
})

test('window summaries contribute to totals without exposing reply text or file paths', () => {
  const local = chat('local',[message(now,{output:10,costUsd:1})])
  const remote = chat('remote',[message(now,{output:23,costUsd:3.14159},{parts:[{type:'text',text:'not shared'}]})])
  const stats = historyStats(remote,now)
  assert.ok(!JSON.stringify(stats).includes('not shared'))
  const mirror = {...remote,remoteWindow:'w-1',stats,messages:[]}
  const total = boardStats([local,mirror,{...local,archived:true}],t=>t.stats || historyStats(t,now),'all')
  assert.equal(total.tokens,33)
  assert.equal(total.costUsd,4.14159)
  assert.equal(total.chats.get('remote').costUsd,3.14159)
})

test('search includes notes and tags, but only searches message text and filenames on request', () => {
  const thread = chat('a',[message(now,null,{parts:[{type:'text',text:'Release candidate'},{type:'tool',target:'auth.ts'},{type:'thinking',text:'secret'}]})])
  assert.equal(deepMatch(thread,'SECRET'),false)
  const base = {threads:[thread], organizer:{a:{tags:['backend']}}}
  assert.equal(buildBoard({...base,query:'backend'}).length,1)
  assert.equal(buildBoard({...base,query:'auth.ts'}).length,0)
  assert.equal(buildBoard({...base,deep:true,query:'AUTH.ts'}).length,1)
  assert.equal(previewOf(thread).recent[0].text,'Release candidate')
})

test('waiting sorts oldest first, priorities keep active runs in start order', () => {
  const make = (id,status,time)=>chat(id,[],{ status,updatedAt:time,createdAt:time })
  const cols=buildBoard({threads:[make('x','running',1),make('y','running',2),make('a','waiting',11),make('b','waiting',7)],
    organizer:{ y:{priority:'Critical'},a:{priority:'High'} }})
  assert.deepEqual(cols.flatMap(c=>c.cards.map(card=>card.thread.id)),['x','y','b','a'])
  assert.equal(approvalType({title:'Run command'}),'Terminal')
  assert.equal(approvalType({title:'Edit file'}),'File')
  assert.equal(approvalType({title:'Network access'}),'Network')
  assert.equal(approvalType({title:'Permission request'}),'Approval')
})

test('auto-detect follows recent user topics and skips agent text, tool arguments and short follow-ups', () => {
  const request = text => ({ role:'user', parts:[{ type:'text', text }] })
  const t = {title:'Unity', messages:[request('Überarbeite die Physik in Unity'), request('Weiter bitte')]}
  assert.equal(detectTopic(t), 'Physics')
  t.messages.push(request('Fix the CSS layout'), {...request('Shader'),fromAgent:true},
    {role:'agent',parts:[{type:'text',text:'Multiplayer'}]})
  assert.equal(detectTopic(t), 'Frontend')
  t.messages.push({role:'user',parts:[{type:'tool',target:'shader.glsl'}]})
  assert.equal(detectTopic(t), 'Frontend')
  t.messages.push(request('ok'),request('ja'),request('weiter'))
  assert.equal(detectTopic(t), 'Unity')
  t.title = 'Community update'
  assert.equal(detectTopic(t), undefined)
})

test('manual tags come first, are never mutated and cannot be duplicated by auto-detection', () => {
  const tags = Object.freeze(['Review','unity'])
  assert.deepEqual(chatTags(tags,'Unity'),['Review','unity'])
  assert.deepEqual(chatTags(tags,'Physics'),['Review','unity','Physics'])
  assert.deepEqual(chatTags(tags),['Review','unity'])
})

test('active topic checks prefer recent user text, then the title, then older requests', () => {
  const request = text => ({ role:'user', parts:[{type:'text',text}] })
  const t = {title:'Next steps',messages:[request('UnityEngine'), request('ja'), request('ok'), request('weiter'),
    {...request('Physics'),fromAgent:true},{...request('Gameplay'),role:'agent'}]}
  for (const status of ['running','waiting','queued']) assert.equal(detectTopic({...t,status}),'Unity')
  t.status='running'
  t.title='GitHub'
  assert.equal(detectTopic(t),'Git')
  t.messages.push({role:'user',parts:[{type:'text',text:'Bitte'},{type:'text',text:'x'.repeat(4000)+' Kopfzeile'}]})
  assert.equal(detectTopic(t),'Frontend')
  t.title='Next steps'
  t.messages.push(...Array(30).fill(request('weiter')))
  assert.equal(detectTopic(t),undefined)
})
