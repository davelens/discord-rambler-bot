# discord-rambler-bot

For now, all this does is post GOG giveaways to a Discord channel picked by server admins.

## Setup

1. Create an application at https://discord.com/developers/applications, add a bot, copy its token.
2. Invite it with the `bot` and `applications.commands` scopes and these permissions:
    - `View Channel`
    - `Send Messages`
    - `Embed Links`
3. `npm install`, `cp .env.example .env`, fill in `DISCORD_TOKEN`.
4. `npm start`

## Usage

Members with `Manage Server`-permissions can run:

- `/gog-giveaways set channel:#free-games`: post giveaways there
- `/gog-giveaways off`: stop posting

Polling to GOG happens every 30 minutes.
Each giveaway is posted once per server.
Config lives in `data.json` (override with `DATA_FILE`).

### How does it work?
So GOG has little in terms of API, but there's a way to *hopefully* determine when a giveway shows up:

```
https://sections.gog.com/v1/pages/2f?countryCode=US&locale=en-US&currencyCode=USD
```

This URL gives us a JSON object with all active page sections listed.

There is *supposedly* a `sectionType` value of `GIVEAWAY_SECTION` when one is active, which the bot attempts to read out. This is as of yet untested.
