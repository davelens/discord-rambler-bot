// The /steam-events command: turns Steam event announcements on in a channel,
// or off. All the logic is in feed-command.js, and the texts are in feeds.js
// under 'steam-events'.
import { feedCommand } from '../feed-command.js'

export default feedCommand('steam-events')
