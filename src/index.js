// The entry point: starts the bot and connects the other modules.
//
// - Log in to Discord, and register the commands from commands/ when ready.
// - Send each slash command and autocomplete to its command module, with
//   { subs, poll, reviews } as context. Errors are logged so that one command
//   cannot stop the bot.
// - Send each message `!<command> <text>` to the `message` handler of that
//   command, when it has one (such as !review).
// - Refresh the review index (reviews.js) when it is older than 24 hours.
// - Poll every feed in feeds.js each 30 minutes, and post each new
//   announcement as an embed in the subscribed channels.
// - Forget the subscriptions of a guild when the bot leaves it.
//
// Which channel got which announcement is kept in subscriptions.js. The
// commands themselves are in commands/.
import { Client, EmbedBuilder, Events, GatewayIntentBits, RESTJSONErrorCodes, time } from 'discord.js'
import { loadCommands } from './commands.js'
import { FEEDS } from './feeds.js'
import { openReviews } from './reviews.js'
import { openSubscriptions } from './subscriptions.js'

const POLL_MS = 30 * 60 * 1000
const REVIEWS_MAX_AGE_MS = 24 * 60 * 60 * 1000

const subs = openSubscriptions(process.env.DATA_FILE ?? 'data.json')
const reviews = openReviews(process.env.REVIEWS_FILE ?? 'reviews.json')
const commands = await loadCommands()

// Last-resort net: log instead of letting a stray rejection kill the bot.
process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err))

// MessageContent is privileged: turn it on in the Developer Portal, or login
// fails.
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
})

// Without a listener, an emitted 'error' event throws and crashes the process.
client.on(Events.Error, (err) => console.error('Discord client error:', err))

client.once(Events.ClientReady, async (c) => {
  console.log(`Logged in as ${c.user.tag}`)

  poll()
  setInterval(poll, POLL_MS)
  refreshStaleReviews()
  // Checked each poll, so a failed refresh is tried again in 30 minutes.
  setInterval(refreshStaleReviews, POLL_MS)

  try {
    await c.application.commands.set([...commands.values()].filter(({ data }) => data).map(({ data }) => data))
  } catch (err) {
    console.error('Registering slash commands failed:', err)
  }
})

client.on(Events.InteractionCreate, async (interaction) => {
  const command = commands.get(interaction.commandName)
  const handle = interaction.isChatInputCommand() ? command?.execute
    : interaction.isAutocomplete() ? command?.autocomplete
    : null

  try {
    await handle?.(interaction, { subs, poll, reviews })
  } catch (err) {
    console.error(`Handling /${interaction.commandName} failed:`, err)
  }
})

client.on(Events.MessageCreate, async (message) => {
  const [, name, text] = message.content.match(/^!(\S+)\s*(.*)$/s) ?? []
  const handle = commands.get(name?.toLowerCase())?.message

  if (message.author.bot || !handle) return

  try {
    await handle(message, text, { subs, poll, reviews })
  } catch (err) {
    console.error(`Handling !${name} failed:`, err)
  }
})

// Emitted when the bot is kicked or the guild is deleted; outages emit
// GuildUnavailable instead.
client.on(Events.GuildDelete, (guild) => {
  subs.forget(guild.id).catch((err) => console.error(`Forgetting guild ${guild.id} failed:`, err))
})

const poll = async () => {
  for (const [feed, { what, fetch }] of Object.entries(FEEDS)) {
    // Catch per feed, so one failing feed doesn't skip the others.
    try {
      await subs.announce(feed, await fetch(), (channelId, announcement) => send(feed, channelId, announcement))
    } catch (err) {
      console.error(`${what} check failed:`, err)
    }
  }
}

const refreshStaleReviews = async () => {
  if (Date.now() - reviews.fetchedAt < REVIEWS_MAX_AGE_MS) return

  try {
    const { games, lists } = await reviews.refresh()
    console.log(`Review index refreshed: ${games} games, ${lists} tier lists`)
  } catch (err) {
    console.error('Review index refresh failed:', err)
  }
}

const send = async (feed, channelId, announcement) => {
  const { heading, color, claim } = FEEDS[feed]
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`${heading}: ${announcement.title}`.slice(0, 256))
    .setURL(announcement.url)
    .setDescription(claim + (announcement.endDate ? `\nEnds ${time(announcement.endDate, 'R')}.` : ''))
    .setImage(announcement.image)

  try {
    const channel = await client.channels.fetch(channelId)
    await channel.send({ embeds: [embed] })
  } catch (err) {
    if (err.code === RESTJSONErrorCodes.UnknownChannel) return 'gone'
    throw err
  }
}

client.login(process.env.DISCORD_TOKEN)
