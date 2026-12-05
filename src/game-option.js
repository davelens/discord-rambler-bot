// The `game:` option of /review and /tier-list, which finds a game in the
// review index (reviews.js).
//
// - gameOption: the option, with autocomplete.
// - autocompleteGames(kind): suggests the games with links of that kind.
// - findGame(): returns the one game that matches the option, or tells the
//   member that none or more than one matched.
import { MessageFlags } from 'discord.js'

// Discord's limits for autocomplete choices.
const MAX_CHOICES = 25
const MAX_CHOICE_LENGTH = 100

export const gameOption = (opt) =>
  opt
    .setName('game')
    .setDescription('Title of the game, or part of it')
    .setRequired(true)
    .setAutocomplete(true)

export const autocompleteGames = (kind) => (interaction, { reviews }) =>
  interaction.respond(
    reviews
      .search(interaction.options.getFocused(), kind)
      .slice(0, MAX_CHOICES)
      .map(({ title }) => ({ name: title.slice(0, MAX_CHOICE_LENGTH), value: title.slice(0, MAX_CHOICE_LENGTH) })),
  )

// Returns null when the member got a reply instead. `what` names the links of
// `kind` in that reply.
export const findGame = async (interaction, reviews, kind, what) => {
  const query = interaction.options.getString('game', true)
  const games = reviews.search(query, kind)

  if (games.length === 1) return games[0]

  const content = games.length
    ? `More than one game matches "${query}":\n${games.slice(0, 10).map((g) => `* ${g.title}`).join('\n')}`
    : `No ${what} found for "${query}".`
  await interaction.reply({ content, flags: MessageFlags.Ephemeral })
  return null
}
