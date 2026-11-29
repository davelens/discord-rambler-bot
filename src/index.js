import { Client, EmbedBuilder, Events, GatewayIntentBits, RESTJSONErrorCodes, time } from 'discord.js'
import { loadCommands } from './commands.js'
import { FEEDS } from './feeds.js'
import { openSubscriptions } from './subscriptions.js'

const POLL_MS = 30 * 60 * 1000

const subs = openSubscriptions(process.env.DATA_FILE ?? 'data.json')
const commands = await loadCommands()

// Last-resort net: log instead of letting a stray rejection kill the bot.
process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err))

const client = new Client({ intents: [GatewayIntentBits.Guilds] })

// Without a listener, an emitted 'error' event throws and crashes the process.
client.on(Events.Error, (err) => console.error('Discord client error:', err))

client.once(Events.ClientReady, async (c) => {
  console.log(`Logged in as ${c.user.tag}`)

  poll()
  setInterval(poll, POLL_MS)

  try {
    await c.application.commands.set([...commands.values()].map(({ data }) => data))
  } catch (err) {
    console.error('Registering slash commands failed:', err)
  }
})

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return

  try {
    await commands.get(interaction.commandName)?.execute(interaction, { subs, poll })
  } catch (err) {
    console.error(`Handling /${interaction.commandName} failed:`, err)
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
