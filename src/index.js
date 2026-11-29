import {
  ChannelType,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
  SlashCommandBuilder,
  time,
} from 'discord.js'
import { fetchGiveaway as fetchGogGiveaway } from './gog.js'
import {
  CALENDAR_URL as STEAM_CALENDAR_URL,
  fetchCalendar as fetchSteamCalendar,
  fetchEvents as fetchSteamEvents,
  fetchFreeWeekends as fetchSteamFreeWeekends,
  fetchGiveaways as fetchSteamGiveaways,
} from './steam.js'
import { openSubscriptions } from './subscriptions.js'

const POLL_MS = 30 * 60 * 1000

// Keys are the feed names in data.json; `what` is the plural used in command texts.
const FEEDS = {
  gog: {
    command: 'gog-giveaways',
    what: 'GOG giveaways',
    heading: 'Free on GOG',
    color: 0x86328a,
    fetch: async () => [await fetchGogGiveaway()].filter(Boolean),
    claim: 'Claim it from the [GOG homepage](https://www.gog.com/).',
  },
  steam: {
    command: 'steam-giveaways',
    what: 'Steam giveaways',
    heading: 'Free on Steam',
    color: 0x1b2838,
    fetch: fetchSteamGiveaways,
    claim: 'Add it to your account from its store page.',
  },
  'steam-free-weekends': {
    command: 'steam-free-weekends',
    what: 'Steam free weekends',
    heading: 'Free weekend on Steam',
    color: 0x1b2838,
    fetch: fetchSteamFreeWeekends,
    claim: 'Play it for free from its store page. You do not keep it afterwards.',
  },
  'steam-events': {
    command: 'steam-events',
    what: 'Steam events',
    heading: 'Now on Steam',
    color: 0x1b2838,
    fetch: fetchSteamEvents,
    claim: 'See the deals on the Steam store.',
  },
}

const subs = openSubscriptions(process.env.DATA_FILE ?? 'data.json')

const CALENDAR_COMMAND = 'steam-calendar'
const commands = Object.values(FEEDS).map(({ command, what }) =>
  new SlashCommandBuilder()
    .setName(command)
    .setDescription(`Configure ${what} announcements`)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((sub) =>
      sub
        .setName('set')
        .setDescription(`Post ${what} in a channel`)
        .addChannelOption((opt) =>
          opt
            .setName('channel')
            .setDescription('Channel to post in')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) => sub.setName('off').setDescription(`Stop posting ${what}`)),
)
commands.push(
  new SlashCommandBuilder().setName(CALENDAR_COMMAND).setDescription('Show the upcoming Steam sales, Fests and Next Fests'),
)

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
    await c.application.commands.set(commands)
  } catch (err) {
    console.error('Registering slash commands failed:', err)
  }
})

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    await handleCommand(interaction)
  } catch (err) {
    console.error('Handling interaction failed:', err)
  }
})

// Emitted when the bot is kicked or the guild is deleted; outages emit GuildUnavailable instead.
client.on(Events.GuildDelete, (guild) => {
  subs.forget(guild.id).catch((err) => console.error(`Forgetting guild ${guild.id} failed:`, err))
})

async function handleCommand(interaction) {
  if (!interaction.isChatInputCommand()) return
  if (interaction.commandName === CALENDAR_COMMAND) return showCalendar(interaction)
  const feed = Object.keys(FEEDS).find((key) => FEEDS[key].command === interaction.commandName)
  if (!feed) return
  const { what } = FEEDS[feed]
  // Subscription changes wait for a running announce, which can take longer than the 3 seconds Discord waits.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral })
  const reply = (content) => interaction.editReply(content)

  if (interaction.options.getSubcommand() === 'off') {
    await subs.off(interaction.guildId, feed)
    return reply(`${what} announcements are off.`)
  }

  const channel = interaction.options.getChannel('channel', true)
  const perms = channel.permissionsFor(interaction.guild.members.me)
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    return reply(`I need View Channel, Send Messages and Embed Links in ${channel}.`)
  }

  await subs.subscribe(interaction.guildId, feed, channel.id)
  await reply(`${what} will be posted in ${channel}.`)
  poll() // Announce what's already running.
}

const day = (date) => date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })

async function showCalendar(interaction) {
  // Fetching can take longer than the 3 seconds Discord waits for a reply.
  await interaction.deferReply()
  let events
  try {
    events = await fetchSteamCalendar()
  } catch (err) {
    console.error('Steam calendar fetch failed:', err)
    return interaction.editReply('Could not read the Steam calendar. Try again later.')
  }

  const now = new Date()
  const description = events
    .map(({ name, start, end }) => {
      if (!start) return `**${name}**: TBD`
      const dates = end > start ? `${day(start)} – ${day(end)}` : day(start)
      return `**${name}**: ${dates}${start <= now ? ' (now)' : ''}`
    })
    .join('\n')
    .slice(0, 4096)
  const embed = new EmbedBuilder()
    .setColor(0x1b2838)
    .setTitle('Steam event calendar')
    .setURL(STEAM_CALENDAR_URL)
    .setDescription(description || 'Nothing announced.')
    .setFooter({ text: 'Events usually start and end at 10AM Pacific.' })
  await interaction.editReply({ embeds: [embed] })
}

async function poll() {
  for (const [feed, { what, fetch }] of Object.entries(FEEDS)) {
    // Catch per feed, so one failing feed doesn't skip the others.
    try {
      await subs.announce(feed, await fetch(), (channelId, announcement) => send(feed, channelId, announcement))
    } catch (err) {
      console.error(`${what} check failed:`, err)
    }
  }
}

async function send(feed, channelId, announcement) {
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
