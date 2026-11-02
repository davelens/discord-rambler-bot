import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchGiveaway } from '../src/gog.js'

const fakeFetch = (responses) => async (url) => {
  const body = responses.find(([match]) => url.includes(match))?.[1]
  return { ok: !!body, status: body ? 200 : 404, json: async () => body }
}

test('returns null without a giveaway section', async () => {
  const fetchFn = fakeFetch([['/pages/2f?', { sections: [{ sectionType: 'PRODUCTS_SECTION', sectionId: 'x' }] }]])
  assert.equal(await fetchGiveaway(fetchFn), null)
})

test('returns the giveaway product', async () => {
  const fetchFn = fakeFetch([
    ['/sections/abc', {
      properties: {
        endDate: '2026-11-05T13:00:00.000Z',
        product: { id: '42', title: 'Some Game', slug: 'some_game', coverHorizontal: 'https://img/x.png' },
      },
    }],
    ['/pages/2f?', { sections: [{ sectionType: 'GIVEAWAY_SECTION', sectionId: 'abc' }] }],
  ])

  assert.deepEqual(await fetchGiveaway(fetchFn), {
    key: '42:2026-11-05T13:00:00.000Z',
    title: 'Some Game',
    url: 'https://www.gog.com/en/game/some_game',
    image: 'https://img/x.png',
    endDate: new Date('2026-11-05T13:00:00.000Z'),
  })
})

test('throws on HTTP errors', async () => {
  await assert.rejects(fetchGiveaway(fakeFetch([])), /GOG request failed: 404/)
})
