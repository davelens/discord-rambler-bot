// The /tier-list command, and !tier-list: links tier lists to everyone.
//
// - Find a list or a game in the review index by its full title, or a list by
//   one full keyword (such as "clearing"); without case. Games without lists
//   do not count. Other text tells to use !search-tier-lists, which also
//   finds parts of names and typos.
// - For a list, reply with its name and link. For a game, reply with the
//   title and one "* " line per list that mentions it.
// - `!tier-list <list or game>` does the same in a normal message, so that the
//   trigger is visible.
import { MessageFlags, SlashCommandBuilder, escapeMarkdown } from 'discord.js'

// Discord's limits for autocomplete choices.
const MAX_CHOICES = 25
const MAX_CHOICE_LENGTH = 100

// Returns { content } or { error }.
const tierListReply = (reviews, query) => {
  const q = query.trim().toLowerCase()
  const lists = reviews.searchLists(q)
  const tagged = lists.filter((l) => l.keywords.includes(q))
  const match = [...lists, ...reviews.search(q, 'lists')].find((f) => f.title.toLowerCase() === q)
    || (tagged.length === 1 && tagged[0])

  if (!match) {
    return {
      error: tagged.length
        ? `More than one tier list has the keyword "${query}":\n${tagged.map((l) => `* ${l.title}`).join('\n')}`
        : `No tier list found for "${query}". Use \`!search-tier-lists ${query}\` to find it.`,
    }
  }

  const links = match.url ?? match.lists.map((url) => `* ${url}`).join('\n')
  return { content: `**${escapeMarkdown(match.title)}**\n${links}` }
}

export default {
  data: new SlashCommandBuilder()
    .setName('tier-list')
    .setDescription('Link to a Rambling Reviews tier list, or the lists that mention a game')
    .addStringOption((opt) =>
      opt
        .setName('name')
        .setDescription('Name of the list or title of the game, or part of it')
        .setRequired(true)
        .setAutocomplete(true),
    ),

  autocomplete: (interaction, { reviews }) => {
    const query = interaction.options.getFocused()

    return interaction.respond(
      [...reviews.searchLists(query), ...reviews.search(query, 'lists')]
        .slice(0, MAX_CHOICES)
        .map(({ title }) => ({ name: title.slice(0, MAX_CHOICE_LENGTH), value: title.slice(0, MAX_CHOICE_LENGTH) })),
    )
  },

  execute: async (interaction, { reviews }) => {
    const { content, error } = tierListReply(reviews, interaction.options.getString('name', true))

    if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral })
    await interaction.reply({ content, allowedMentions: { parse: [] } })
  },

  // `!tier-list <text>`; text is everything after "!tier-list".
  message: async (message, text, { reviews }) => {
    const query = text.trim()
    const { content, error } = query ? tierListReply(reviews, query) : { error: 'Use: `!tier-list <list or game>`' }

    await message.reply({ content: content ?? error, allowedMentions: { parse: [], repliedUser: false } })
  },
}
