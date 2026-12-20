import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { MessageFlags } from 'discord.js'
import { join } from 'node:path'
import review from '../src/commands/review.js'
import tierList from '../src/commands/tier-list.js'
import refresh from '../src/commands/refresh-review-cache.js'
import { openReviews } from '../src/reviews.js'
import { fakeFetch, archive } from './fake-substack.js'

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

test('!review links one result with a preview, without pings', async () => {
  const r = await say('Enshrouded 2')
  assert.equal(r.content, `**Enshrouded 2**\nReview: ${P}two`)
  assert.equal(r.flags, undefined)
  assert.deepEqual(r.allowedMentions, { parse: [], repliedUser: false })
  assert.equal((await say('clearing')).content, `**Clearing games tier list**\n${P}clearing`)
  assert.equal((await say('aviarium')).content, `**Aviarium**\nTier lists:\n* [Terrarium games tier list.](${P}terrarium-games)`)
})

test('!review links the latest review and the lists of one game, without previews', async () => {
  const r = await say('enshrouded')
  assert.equal(r.content, `**Enshrouded**\nReview: ${P}enshroudednext\nTier lists:\n* [Survival games tier list.](${P}survival)\n* ${P}coop-list`)
  assert.equal(r.flags, MessageFlags.SuppressEmbeds)
})

test('!review links each of more results, with typos, without previews', async () => {
  const r = await say('enshruded')
  assert.equal(r.content, `Results for "enshruded":\n* [Enshrouded](${P}enshroudednext)\n* [Enshrouded 2](${P}two)`)
  assert.equal(r.flags, MessageFlags.SuppressEmbeds)
  assert.equal((await say('terrarium aviarum')).content, 'Nothing matches "terrarium aviarum".')
  assert.match((await say('gardne')).content, /^\*\*Terrarium games tier list\*\*/)
})

test('!review tells which post or list each game links to, and shows at most 10 results', async () => {
  const reviews = openReviews(join(mkdtempSync(join(tmpdir(), 'reviews-')), 'reviews.json'), fakeFetch(`<div class="available-content">
<p><span>Core Keeper: </span><a href="${P}core">W1</a></p>
<p><span>Code Clearing: </span><a href="${P}clearing">L1</a></p>`, archive([
    { title: 'Clearing games tier list.', canonical_url: `${P}clearing` },
    ...Array.from({ length: 10 }, (_, i) => ({ title: `Core list ${i}`, canonical_url: `${P}l${i}` })),
  ], [{ title: 'Core time!', canonical_url: `${P}core` }])))
  await reviews.refresh()
  const replies = []
  await review.message({ reply: async (r) => { replies.push(r) } }, 'code', { reviews })
  assert.deepEqual(replies[0].content.split('\n').slice(0, 4), [
    'Results for "code":',
    `* [Code Clearing](${P}clearing) (list: Clearing games tier list.)`,
    `* [Core Keeper](${P}core) (post: Core time!)`,
    `* [Core list 0](${P}l0) (tier list)`,
  ])
  assert.match(replies[0].content, /\n\* \[Core list 7\]\S+ \(tier list\)\n…and 2 more\.$/)
})

test('!review links the heading of the game in a post of the archive', async () => {
  const reviews = openReviews(join(mkdtempSync(join(tmpdir(), 'reviews-')), 'reviews.json'), fakeFetch(HTML, archive([
    { id: 7, title: 'Survival games tier list.', canonical_url: `${P}survival` },
  ], [{ id: 8, title: 'Enshrouded next', canonical_url: `${P}enshroudednext` }])))
  await reviews.refresh()
  const replies = []
  await review.message({ reply: async (r) => { replies.push(r) } }, 'enshrouded', { reviews })
  assert.equal(replies[0].content, `**Enshrouded**\nReview: https://ramblingreviews.substack.com/i/8/enshrouded\nTier lists:\n`
    + `* [Survival games tier list.](https://ramblingreviews.substack.com/i/7/enshrouded)\n* ${P}coop-list`)
})

test('!review without text tells how to use it', async () => {
  assert.equal((await say('')).content, 'Use: `!review <game or tier list>`')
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
    assert.equal(r.content, `No tier list found for "${name}". Use \`!review ${name}\` to find it.`)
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
  const reviews = openReviews(join(mkdtempSync(join(tmpdir(), 'reviews-')), 'reviews.json'), fakeFetch(HTML, archive([
    { title: 'Goblin games tier list.', subtitle: 'Build things.', canonical_url: `${P}goblins` },
    { title: 'Survival games tier list.', subtitle: 'Build and fight.', canonical_url: `${P}survival` },
  ])))
  await reviews.refresh()
  const [r] = await run(tierList, { name: 'build' }, reviews)
  assert.equal(r.content, 'More than one tier list has the keyword "build":\n* Goblin games tier list\n* Survival games tier list')
  assert.ok(r.flags)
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
