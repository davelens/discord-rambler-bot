import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadCommands } from '../src/commands.js'
import { FEEDS } from '../src/feeds.js'

test('loads every command file, with a command for each feed', async () => {
  const commands = await loadCommands()
  const feedCommands = Object.values(FEEDS).map(({ command }) => command)
  assert.deepEqual([...commands.keys()].sort(), [...feedCommands, 'steam-calendar', 'review', 'tier-list', 'refresh-review-cache', 'search-reviews', 'search-tier-lists'].sort())

  for (const command of commands.values()) {
    assert.equal(typeof (command.data ? command.execute : command.message), 'function')
  }
})
