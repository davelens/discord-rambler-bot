import { test } from 'node:test'
import assert from 'node:assert/strict'
import { feedCommand } from '../src/feed-command.js'

// A `/<command> set channel:#c1` interaction; `clicks` are the answers to the
// question, an empty list times out.
const setInteraction = (clicks) => {
  const replies = []
  const message = {
    awaitMessageComponent: async () => {
      if (!clicks.length) throw new Error('time')
      return { ...clicks.shift(), deferUpdate: async () => {} }
    },
  }
  return {
    replies,
    guildId: 'g1',
    guild: { members: { me: {} } },
    options: {
      getSubcommand: () => 'set',
      getChannel: () => ({ id: 'c1', permissionsFor: () => ({ has: () => true }), toString: () => '#c1' }),
    },
    deferReply: async () => {},
    editReply: async (content) => { replies.push(content); return message },
  }
}

const fakeSubs = () => {
  const calls = []
  return { calls, subscribe: async (...args) => { calls.push(args) } }
}

test('set asks which kinds to post and subscribes with the last selection on Save', async () => {
  const interaction = setInteraction([
    { customId: 'kinds', values: ['dlc', 'software'] },
    { customId: 'kinds', values: ['dlc'] },
    { customId: 'save' },
  ])
  const subs = fakeSubs()
  let polled = false
  await feedCommand('steam').execute(interaction, { subs, poll: () => { polled = true } })
  assert.deepEqual(subs.calls, [['g1', 'steam', 'c1', ['dlc']]])
  assert.equal(interaction.replies.at(-1).content, 'Steam giveaways (with free DLC) will be posted in #c1.')
  assert.ok(polled)
})

test('set changes nothing when the question is not answered', async () => {
  const interaction = setInteraction([])
  const subs = fakeSubs()
  await feedCommand('steam').execute(interaction, { subs, poll: () => assert.fail('polled') })
  assert.deepEqual(subs.calls, [])
  assert.equal(interaction.replies.at(-1).content, 'No answer, so nothing changed.')
})

test('set does not ask for feeds without kinds', async () => {
  const interaction = setInteraction([])
  const subs = fakeSubs()
  await feedCommand('gog').execute(interaction, { subs, poll: () => {} })
  assert.deepEqual(subs.calls, [['g1', 'gog', 'c1', []]])
  assert.equal(interaction.replies.length, 1)
})
