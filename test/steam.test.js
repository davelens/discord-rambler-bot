import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchGiveaways } from '../src/steam.js'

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
