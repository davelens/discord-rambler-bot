import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import review from '../src/commands/review.js'
import tierList from '../src/commands/tier-list.js'
import refresh from '../src/commands/refresh-review-cache.js'
import { openReviews } from '../src/reviews.js'
import { fakeFetch, listsPage } from './fake-substack.js'

const P = 'https://ramblingreviews.substack.com/p/'
const HTML = `<div class="available-content">
<p><span>Enshrouded: </span><a href="${P}coop">W1</a><span>, </span><a href="${P}enshroudednext">W2</a><span>, </span><a href="${P}survival">L1</a><span>, </span><a href="${P}coop-list">L2</a></p>
<p><span>Enshrouded 2: </span><a href="${P}two">W1</a></p>
<p><span>Aviarium: </span><a href="${P}terrarium-games">L1</a></p>`

const openFake = async () => {
  const reviews = openReviews(join(mkdtempSync(join(tmpdir(), 'reviews-')), 'reviews.json'), fakeFetch(HTML))
  await reviews.refresh()
  return reviews
}

const interaction = (options = {}) => {
  const replies = []
  const reply = async (r) => { replies.push(typeof r === 'string' ? { content: r } : r) }
  return {
    replies,
    options: {
      getString: (name) => options[name],
      getInteger: (name) => options[name] ?? null,
      getFocused: () => options.focused,
    },
    reply,
    deferReply: async () => {},
    editReply: reply,
    respond: async (choices) => { replies.push(choices) },
  }
}

const run = async (command, options, reviews) => {
  const i = interaction(options)
  await command.execute(i, { reviews: reviews ?? await openFake() })
  return i.replies
}

test('/review links the latest review by default, or the chosen one', async () => {
  assert.equal((await run(review, { game: 'enshrouded' }))[0].content, `**Enshrouded**\nMentioned in the following post:\n${P}enshroudednext`)
  assert.equal((await run(review, { game: 'Enshrouded', number: 1 }))[0].content, `**Enshrouded**\nMentioned in the following post:\n${P}coop`)
})

test('/review tells when the number is too high', async () => {
  const [r] = await run(review, { game: 'enshrouded', number: 3 })
  assert.match(r.content, /Enshrouded has 2 reviews/)
  assert.ok(r.flags)
})

test('/review shows the only review of a game, whatever the number', async () => {
  assert.equal((await run(review, { game: 'enshrouded 2', number: 3 }))[0].content, `**Enshrouded 2**\nMentioned in the following post:\n${P}two`)
})

test('/review leaves out games that are only in lists', async () => {
  assert.match((await run(review, { game: 'aviarium' }))[0].content, /No review found for "aviarium"/)
})

test('/review asks which game when more than one matches', async () => {
  assert.equal((await run(review, { game: 'enshr' }))[0].content, 'More than one game matches "enshr":\n* Enshrouded\n* Enshrouded 2')
})

// Runs `!review <text>`.
const say = async (text) => {
  const replies = []
  await review.message({ reply: async (r) => { replies.push(r) } }, text, { reviews: await openFake() })
  return replies[0]
}

test('!review replies like /review, without pings', async () => {
  const r = await say('Enshrouded')
  assert.equal(r.content, `**Enshrouded**\nMentioned in the following post:\n${P}enshroudednext`)
  assert.deepEqual(r.allowedMentions, { parse: [], repliedUser: false })
  assert.match((await say('aviarium')).content, /No review found/)
})

test('!review reads a number at the end as the review number, unless it is part of a title', async () => {
  assert.match((await say('enshrouded 1')).content, /\/p\/coop$/)
  assert.match((await say('Enshrouded 2')).content, /\/p\/two$/)
  assert.match((await say('enshrouded 0')).content, /No review found for "enshrouded 0"/)
})

test('!review without a game tells how to use it', async () => {
  assert.equal((await say('')).content, 'Use: `!review <game> [number]`')
})

test('/tier-list links each list of a game with a "* " prefix', async () => {
  assert.equal((await run(tierList, { name: 'enshrouded' }))[0].content, `**Enshrouded**\n* ${P}survival\n* ${P}coop-list`)
  assert.match((await run(tierList, { name: 'enshrouded 2' }))[0].content, /No tier list found/)
})

test('/tier-list links a list by its full title or one full keyword, without case', async () => {
  assert.equal((await run(tierList, { name: 'terrarium' }))[0].content, `**Terrarium games tier list**\n${P}terrarium-games`)
  assert.equal((await run(tierList, { name: 'clearing' }))[0].content, `**Clearing games tier list**\n${P}clearing`)
  assert.equal((await run(tierList, { name: 'Garden' }))[0].content, `**Terrarium games tier list**\n${P}terrarium-games`)
  assert.equal((await run(tierList, { name: ' Survival Games Tier List ' }))[0].content, `**Survival games tier list**\n${P}survival`)
})

test('/tier-list does not match parts of names, and tells to search', async () => {
  for (const name of ['clear', 'build fight', 'enshr', 'survival games']) {
    const [r] = await run(tierList, { name })
    assert.equal(r.content, `No tier list found for "${name}". Use \`!search-tier-lists ${name}\` to find it.`)
    assert.ok(r.flags)
  }
})

test('/tier-list prefers an exact game title over a keyword', async () => {
  const reviews = openReviews(join(mkdtempSync(join(tmpdir(), 'reviews-')), 'reviews.json'), fakeFetch(`<div class="available-content">
<p><span>Clearing Up: </span><a href="${P}clearing">L1</a></p>
<p><span>Clearing: </span><a href="${P}clearing">L1</a></p>`))
  await reviews.refresh()
  assert.equal((await run(tierList, { name: 'clearing' }, reviews))[0].content, `**Clearing**\n* ${P}clearing`)
})

test('/tier-list asks which one when more than one list has the keyword', async () => {
  const reviews = openReviews(join(mkdtempSync(join(tmpdir(), 'reviews-')), 'reviews.json'), fakeFetch(HTML, listsPage([
    { title: 'Goblin games tier list.', subtitle: 'Build things.', canonical_url: `${P}goblins` },
    { title: 'Survival games tier list.', subtitle: 'Build and fight.', canonical_url: `${P}survival` },
  ])))
  await reviews.refresh()
  const [r] = await run(tierList, { name: 'build' }, reviews)
  assert.equal(r.content, 'More than one tier list has the keyword "build":\n* Goblin games tier list\n* Survival games tier list')
  assert.ok(r.flags)
})

// Runs `!tier-list <text>`.
const sayTierList = async (text) => {
  const replies = []
  await tierList.message({ reply: async (r) => { replies.push(r) } }, text, { reviews: await openFake() })
  return replies[0]
}

test('!tier-list replies like /tier-list, without pings', async () => {
  const r = await sayTierList('clearing')
  assert.equal(r.content, `**Clearing games tier list**\n${P}clearing`)
  assert.deepEqual(r.allowedMentions, { parse: [], repliedUser: false })
  assert.equal((await sayTierList('aviarium')).content, `**Aviarium**\n* ${P}terrarium-games`)
  assert.equal((await sayTierList('')).content, 'Use: `!tier-list <list or game>`')
})

test('autocomplete suggests the games of the kind of the command', async () => {
  const reviews = await openFake()
  const suggest = async (command, focused) => {
    const i = interaction({ focused })
    await command.autocomplete(i, { reviews })
    return i.replies[0].map((c) => c.value)
  }
  assert.deepEqual(await suggest(review, ''), ['Enshrouded', 'Enshrouded 2'])
  assert.deepEqual(await suggest(tierList, ''), ['Survival games tier list', 'Terrarium games tier list', 'Clearing games tier list', 'Enshrouded', 'Aviarium'])
})

test('/refresh-review-cache refreshes, and tells when it fails', async () => {
  const reviews = await openFake()
  assert.equal((await run(refresh, {}, reviews))[0].content, 'Read 3 games and 3 tier lists from Rambling Reviews.')

  reviews.refresh = async () => { throw new Error('down') }
  assert.match((await run(refresh, {}, reviews))[0].content, /Could not read the review index/)
})
