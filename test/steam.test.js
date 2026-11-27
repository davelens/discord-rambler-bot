import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchFreeWeekends, fetchGiveaways } from '../src/steam.js'

const fakeFetch = (body, status = 200) => async () => ({ ok: status === 200, status, json: async () => body })
const logo = (path) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/${path}/capsule_sm_120.jpg?t=1`

test('returns no giveaways for an empty search', async () => {
  assert.deepEqual(await fetchGiveaways(fakeFetch({ desc: '', items: [] })), [])
})

test('returns free games with their app ID', async () => {
  const items = [{ name: 'Some Game', logo: logo('apps/42/abc123') }]
  assert.deepEqual(await fetchGiveaways(fakeFetch({ items })), [{
    key: '42',
    title: 'Some Game',
    url: 'https://store.steampowered.com/app/42/',
    image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/42/header.jpg',
    endDate: null,
  }])
})

test('skips items that are not apps or have no name', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const items = [
    { name: 'Some Bundle', logo: logo('subs/94174') },
    { name: '', logo: logo('apps/1') },
    { logo: logo('apps/2') },
    null,
    { name: 'Kept', logo: logo('apps/3') },
  ]
  assert.deepEqual((await fetchGiveaways(fakeFetch({ items }))).map((g) => g.key), ['3'])
})

test('throws on HTTP errors', async () => {
  await assert.rejects(fetchGiveaways(fakeFetch(null, 503)), /Steam request failed: 503/)
})

test('throws when the search has no items list', async () => {
  await assert.rejects(fetchGiveaways(fakeFetch({})), /no items list/)
})

const freeWeekend = (fields) => ({
  gid: '1', title: 'Internal name', type: 14, association_type: 1,
  associated_id: 42, associated_name: 'Some Game', start_date: 1795456800, end_date: 1795716000, ...fields,
})

test('returns no free weekends when Steam leaves out the messages list', async () => {
  assert.deepEqual(await fetchFreeWeekends(fakeFetch({ response: {} })), [])
})

test('returns free weekends and ignores other marketing messages', async (t) => {
  t.mock.method(console, 'log', () => {})
  const messages = [freeWeekend(), freeWeekend({ gid: '2' }), freeWeekend({ gid: '3', type: 1, associated_id: 7 })]
  assert.deepEqual(await fetchFreeWeekends(fakeFetch({ response: { messages } })), [{
    key: '42:1795716000',
    title: 'Some Game',
    url: 'https://store.steampowered.com/app/42/',
    image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/42/header.jpg',
    endDate: new Date(1795716000 * 1000),
  }])
})

test('skips free weekends that are not for an app or have no name or end', async (t) => {
  t.mock.method(console, 'log', () => {})
  t.mock.method(console, 'warn', () => {})
  const messages = [
    freeWeekend({ association_type: 2 }),
    freeWeekend({ associated_id: 0 }),
    freeWeekend({ associated_name: '' }),
    freeWeekend({ end_date: undefined }),
    freeWeekend({ associated_id: 3 }),
  ]
  const result = await fetchFreeWeekends(fakeFetch({ response: { messages } }))
  assert.deepEqual(result.map((g) => g.key), ['3:1795716000'])
})

test('throws on an unexpected marketing messages response', async () => {
  await assert.rejects(fetchFreeWeekends(fakeFetch({})), /no response/)
  await assert.rejects(fetchFreeWeekends(fakeFetch({ response: { messages: {} } })), /not a list/)
  await assert.rejects(fetchFreeWeekends(fakeFetch(null, 500)), /Steam request failed: 500/)
})
