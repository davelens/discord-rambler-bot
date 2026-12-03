import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openSubscriptions } from '../src/subscriptions.js'

const tempFile = () => join(mkdtempSync(join(tmpdir(), 'subscriptions-')), 'data.json')
const items = (...keys) => keys.map((key) => ({ key }))

// A send that records [channelId, key] for each call.
const recorder = () => {
  const sent = []
  const send = async (channelId, { key }) => { sent.push([channelId, key]) }
  return { sent, send }
}

test('a new subscription gets the running announcements once', async () => {
  const subs = openSubscriptions(tempFile())
  const { sent, send } = recorder()
  await subs.subscribe('g1', 'gog', 'c1')
  await subs.announce('gog', items('a', 'b'), send)
  await subs.announce('gog', items('a', 'b'), send)
  await subs.announce('steam', items('a'), send)
  assert.deepEqual(sent, [['c1', 'a'], ['c1', 'b']])
})

test('announcements with a kind go only to subscriptions that chose that kind', async () => {
  const subs = openSubscriptions(tempFile())
  const { sent, send } = recorder()
  const announcements = [{ key: 'game' }, { key: 'pack', kind: 'dlc' }, { key: 'tool', kind: 'software' }]
  await subs.subscribe('g1', 'steam', 'c1')
  await subs.subscribe('g2', 'steam', 'c2', ['dlc'])
  await subs.announce('steam', announcements, send)
  assert.deepEqual(sent, [['c1', 'game'], ['c2', 'game'], ['c2', 'pack']])
  // Opting in later still gets the running ones.
  await subs.subscribe('g1', 'steam', 'c1', ['software'])
  await subs.announce('steam', announcements, send)
  assert.deepEqual(sent.slice(3), [['c1', 'tool']])
})

test('subscribing the same channel again keeps what was posted, a new channel gets it again', async () => {
  const subs = openSubscriptions(tempFile())
  const { sent, send } = recorder()
  await subs.subscribe('g1', 'gog', 'c1')
  await subs.announce('gog', items('a'), send)
  await subs.subscribe('g1', 'gog', 'c1')
  await subs.announce('gog', items('a'), send)
  await subs.subscribe('g1', 'gog', 'c2')
  await subs.announce('gog', items('a'), send)
  assert.deepEqual(sent, [['c1', 'a'], ['c2', 'a']])
})

test('an off subscription gets nothing, and gets what is still running when it is on again', async () => {
  const subs = openSubscriptions(tempFile())
  const { sent, send } = recorder()
  await subs.subscribe('g1', 'gog', 'c1')
  await subs.announce('gog', items('a'), send)
  await subs.off('g1', 'gog')
  await subs.announce('gog', items('a', 'b'), send)
  assert.deepEqual(sent, [['c1', 'a']])
  await subs.subscribe('g1', 'gog', 'c1')
  await subs.announce('gog', items('a', 'b'), send)
  assert.deepEqual(sent, [['c1', 'a'], ['c1', 'b']])
})

test('a failed send is not recorded and does not stop the other guilds', async (t) => {
  t.mock.method(console, 'error', () => {})
  const subs = openSubscriptions(tempFile())
  const { sent, send } = recorder()
  await subs.subscribe('g1', 'gog', 'c1')
  await subs.subscribe('g2', 'gog', 'c2')
  await subs.announce('gog', items('a'), async (channelId, item) => {
    if (channelId === 'c1') throw new Error('Discord is down')
    return send(channelId, item)
  })
  await subs.announce('gog', items('a'), send)
  assert.deepEqual(sent, [['c2', 'a'], ['c1', 'a']])
})

test('a gone channel turns its subscription off', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const file = tempFile()
  const subs = openSubscriptions(file)
  const { sent, send } = recorder()
  await subs.subscribe('g1', 'gog', 'c1')
  await subs.announce('gog', items('a'), async () => 'gone')
  await subs.announce('gog', items('a', 'b'), send)
  assert.deepEqual(sent, [])
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).g1.gog.off, true)
})

test('a forgotten guild gets nothing and is removed from the file', async () => {
  const file = tempFile()
  const subs = openSubscriptions(file)
  const { sent, send } = recorder()
  await subs.subscribe('g1', 'gog', 'c1')
  await subs.subscribe('g2', 'gog', 'c2')
  await subs.forget('g1')
  await subs.announce('gog', items('a'), send)
  assert.deepEqual(sent, [['c2', 'a']])
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8'))), ['g2'])
})

test('only the last 50 posted announcements are remembered', async () => {
  const subs = openSubscriptions(tempFile())
  const { sent, send } = recorder()
  await subs.subscribe('g1', 'gog', 'c1')
  await subs.announce('gog', items(...Array.from({ length: 51 }, (_, i) => `k${i}`)), send)
  sent.length = 0
  await subs.announce('gog', items('k1', 'k50', 'k0'), send)
  assert.deepEqual(sent, [['c1', 'k0']])
})

test('reopening the file keeps the subscriptions and what was posted', async () => {
  const file = tempFile()
  const { sent, send } = recorder()
  const first = openSubscriptions(file)
  await first.subscribe('g1', 'gog', 'c1')
  await first.announce('gog', items('a'), send)
  await openSubscriptions(file).announce('gog', items('a', 'b'), send)
  assert.deepEqual(sent, [['c1', 'a'], ['c1', 'b']])
})

test('subscribing the same channel during a slow send keeps the record', async () => {
  const subs = openSubscriptions(tempFile())
  const { sent, send } = recorder()
  await subs.subscribe('g1', 'gog', 'c1')
  let started, finish
  const sending = new Promise((resolve) => { started = resolve })
  const announcing = subs.announce('gog', items('a'), async () => {
    started()
    await new Promise((resolve) => { finish = resolve })
  })
  await sending
  const subscribing = subs.subscribe('g1', 'gog', 'c1')
  finish()
  await Promise.all([announcing, subscribing])
  await subs.announce('gog', items('a'), send)
  assert.deepEqual(sent, [])
})
