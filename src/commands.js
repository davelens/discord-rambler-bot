// The command handler: finds the slash commands of the bot.
//
// - Import each .js file in commands/. Each file default-exports
//   { data, execute(interaction, ctx) }, where data is a SlashCommandBuilder.
//   Optionally also autocomplete(interaction, ctx), and message(message, text,
//   ctx) for the `!<name> <text>` form. A command with only the ! form has
//   { name, message } and no data.
// - Return them in a Map with the command name as key, so that index.js can
//   register them and send each interaction to its command.
// - Stop with an error when two files use the same command name.
//
// To add a command, add a file to commands/. No change is necessary here or
// in index.js.
import { readdirSync } from 'node:fs'

const DIR = new URL('./commands/', import.meta.url)

export const loadCommands = async () => {
  const commands = new Map()

  for (const file of readdirSync(DIR).filter((f) => f.endsWith('.js'))) {
    const { default: command } = await import(new URL(file, DIR))
    const name = command.data?.name ?? command.name

    if (commands.has(name)) throw new Error(`Command /${name} is defined twice (${file})`)
    commands.set(name, command)
  }

  return commands
}
