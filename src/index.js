import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import {
  ChannelType,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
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

const DATA_FILE = process.env.DATA_FILE ?? 'data.json'
const POLL_MS = 30 * 60 * 1000
// Enough to never re-post a giveaway that is still running, small enough to keep data.json short.
const MAX_POSTED = 50

// Keys are the store names in data.json; `what` is the plural used in command texts.
const STORES = {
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

// { [guildId]: { [store]: { channelId, posted: [giveawayKey], off? } } }
let guilds = {}
try {
  guilds = JSON.parse(readFileSync(DATA_FILE, 'utf8'))
} catch (err) {
  if (err.code !== 'ENOENT') throw err
}
// Older versions only knew GOG: { [guildId]: { channelId, lastGiveaway } }.
for (const [guildId, config] of Object.entries(guilds)) {
  if ('channelId' in config) {
    guilds[guildId] = { gog: { channelId: config.channelId, posted: config.lastGiveaway ? [config.lastGiveaway] : [] } }
  }
}

function save() {
  // Write-then-rename so a crash mid-write can't corrupt the config.
  writeFileSync(`${DATA_FILE}.tmp`, JSON.stringify(guilds, null, 2))
  renameSync(`${DATA_FILE}.tmp`, DATA_FILE)
}

const CALENDAR_COMMAND = 'steam-calendar'
const commands = Object.values(STORES).map(({ command, what }) =>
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
  save() // Persist the migration of an older data.json.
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

async function handleCommand(interaction) {
  if (!interaction.isChatInputCommand()) return
  if (interaction.commandName === CALENDAR_COMMAND) return showCalendar(interaction)
  const store = Object.keys(STORES).find((key) => STORES[key].command === interaction.commandName)
  if (!store) return
  const { what } = STORES[store]
  const reply = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral })

  if (interaction.options.getSubcommand() === 'off') {
    // Keep the config, so turning it back on in the same channel doesn't re-post what's already there.
    const config = guilds[interaction.guildId]?.[store]
    if (config) config.off = true
    save()
    return reply(`${what} announcements are off.`)
  }

  const channel = interaction.options.getChannel('channel', true)
  const perms = channel.permissionsFor(interaction.guild.members.me)
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    return reply(`I need View Channel, Send Messages and Embed Links in ${channel}.`)
  }

  const old = guilds[interaction.guildId]?.[store]
  guilds[interaction.guildId] ??= {}
  // A new channel gets the running giveaways; the same channel already has them.
  guilds[interaction.guildId][store] = { channelId: channel.id, posted: old?.channelId === channel.id ? old.posted : [] }
  save()
  await reply(`${what} will be posted in ${channel}.`)
  poll() // Announce a giveaway that's already running.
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

// Serialize polls so a /set during a running poll can't double-post.
let polling = Promise.resolve()
function poll() {
  polling = polling.then(async () => {
    for (const store of Object.keys(STORES)) {
      // Catch per store, so one failing store neither skips the others nor breaks the chain.
      await checkGiveaways(store).catch((err) => console.error(`${STORES[store].what} check failed:`, err))
    }
  })
}

async function checkGiveaways(store) {
  const { heading, color, fetch, claim } = STORES[store]
  for (const giveaway of await fetch()) {
    const embed = new EmbedBuilder()
      .setColor(color)
      .setTitle(`${heading}: ${giveaway.title}`.slice(0, 256))
      .setURL(giveaway.url)
      .setDescription(claim + (giveaway.endDate ? `\nEnds ${time(giveaway.endDate, 'R')}.` : ''))
      .setImage(giveaway.image)

    for (const [guildId, stores] of Object.entries(guilds)) {
      const config = stores[store]
      if (!config || config.off || config.posted?.includes(giveaway.key)) continue
      try {
        const channel = await client.channels.fetch(config.channelId)
        await channel.send({ embeds: [embed] })
        config.posted = [...(config.posted ?? []), giveaway.key].slice(-MAX_POSTED)
        save()
      } catch (err) {
        console.error(`Posting to guild ${guildId} failed:`, err.message)
      }
    }
  }
}

client.login(process.env.DISCORD_TOKEN)
