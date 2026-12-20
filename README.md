# Rambler, the Rambling Reviews bot

## Setup

1. Create an application at https://discord.com/developers/applications, add a bot, copy its token. Under Bot, turn on `Message Content Intent` (for `!review`); without it the bot cannot log in.
2. Invite it with the `bot` and `applications.commands` scopes and these permissions:
    - `View Channel`
    - `Send Messages`
    - `Embed Links`
    - `Read Message History` (to reply to `!review`)
3. `npm install`, `cp .env.example .env`, fill in `DISCORD_TOKEN`.
4. `npm start`

Or with Docker: `mkdir data && sudo chown 1000:1000 data`, then `docker compose up -d --build`. The container runs as uid 1000, and keeps its `data.json` and `reviews.json` in `./data`.

`data.json` can be edited by hand, but stop the bot first (`docker compose stop`): the bot keeps the file in memory and overwrites it on the next post or command.

## Usage

Members with `Manage Server`-permissions can run:

- `/gog-giveaways set channel:#free-games`: post GOG giveaways there
- `/gog-giveaways off`: stop posting GOG giveaways
- `/steam-giveaways set channel:#free-games`: post Steam giveaways there; the bot then asks if it should also post free DLC and/or software (pick in the menu, then Save)
- `/steam-giveaways off`: stop posting Steam giveaways
- `/steam-free-weekends set channel:#free-weekends`: post Steam free weekends there
- `/steam-free-weekends off`: stop posting Steam free weekends
- `/steam-events set channel:#steam-events`: post each official Steam event there when it starts; the bot then asks if it should also post third-party sales events (pick in the menu, then Save)
- `/steam-events off`: stop posting Steam events
- `/refresh-review-cache`: read the review index again now, instead of waiting for the daily refresh

Everyone can run:

- `/steam-calendar`: show the upcoming Steam sales, Fests and Next Fests
- `/review game:<title> [number:<n>]`: link the latest review of a game, or review `n` (1 is the oldest)
- `/tier-list name:<list or title>`: link a tier list by its full title or one full keyword (`clearing`, `aquarium`), or each list that mentions a game by its full title. Case does not matter; a part of a name does not match, so use `!review` for that
- `!review <text>`: find tier lists, reviewed games and games on tier lists, in a normal message so that everyone sees the trigger. A full title or a keyword of one list (`clearing`) gives that one; else typos, parts of words and any word order are OK (`code`, `simulator powrwash`). For one result, the reply links the list, or the latest review and the lists of the game. For more, it links at most 10 titles, best match first, each with the title of the post or list that it links to (`Core Keeper (list: Necesse-likes tier list.)`). A link of a game goes to its heading in the post (`/i/<post id>/<anchor>`, as the "Link" button of a heading gives); Substack opens the top of the post when the game is not a heading there, such as in most tier lists. Discord shows a link preview only when the reply has one link

Polling to GOG and Steam happens every 30 minutes.
Each giveaway is posted once per server.
Config lives in `data.json` (override with `DATA_FILE`).
The review index is cached in `reviews.json` (override with `REVIEWS_FILE`), and refreshed when it is older than 24 hours.

### How does it work?

#### GOG

So GOG has little in terms of API, but there's a way to *hopefully* determine when a giveway shows up.
[This URL](https://sections.gog.com/v1/pages/2f?countryCode=US&locale=en-US&currencyCode=USD) gives us a JSON object with all active page sections listed.
It has a section with `sectionType` `GIVEAWAY_SECTION` when a giveaway is active, which the bot reads out.
GOG can add that section before the giveaway goes live, so the bot also fetches the [homepage](https://www.gog.com/en) and posts only when it contains `id="giveaway"`.

#### Steam

Steam has no API for this either, but its store search can filter on items that are free (`maxprice=free`) because of a discount (`specials=1`).
[This URL](https://store.steampowered.com/search/results/?maxprice=free&specials=1&category1=998&json=1&cc=us&l=english) returns those as JSON with only a name and logo per item; the bot reads the app ID from the logo URL.
The bot does this search for games (`category1=998`), DLC (`category1=21`) and software (`category1=994`). A channel gets DLC and software only when they were picked in the question of its `set` command.

#### Steam free weekends

Steam has no search filter for free weekends either, and SteamDB does not allow scraping.
[This endpoint](https://api.steampowered.com/IMarketingMessagesService/GetActiveMarketingMessages/v1/?input_json=%7B%22country%22%3A%22US%22%2C%22anonymous_user%22%3Atrue%7D) returns the popups that the Steam client shows. Messages of type `14` (`k_EMarketingMessageFreeWeekend`) announce a free weekend for the app in `associated_id`.
This is as of yet untested: it is unknown if every free weekend gets such a message. The bot logs each free weekend message in full, so compare those logs with SteamDB's `#free-weekends` channel.

#### Steam events

The marketing messages above also announce sales events when they start. Such a message links to an app of type `advertising` (for example `Steam Black Friday 2026`); the bot gets its name and artwork from `https://store.steampowered.com/api/appdetails?appids=<id>`.
That app name can be an internal one (`VR Forever Advertising App`). When the message links to a `/sale/` page, the bot uses the event name from that page (`event_name` in its `data-partnereventstore` attribute) instead.
These messages announce Steam's own events, but also third-party sales events that a publisher or partner hosts on Steam (for example VR Forever, hosted by Creature and Future Friends Games).
An event is official when its app name contains the name of an event on the [Steam calendar](#steam-calendar): `Steam Black Friday 2026` contains `Black Friday 2026`. All other events are third-party sales events. A channel gets those only when they were picked in the question of its `set` command.
This is confirmed for Black Friday 2026 and VR Forever only. It is unknown if every Fest gets such a message, and if its app name contains its name on the calendar; compare the posts with `/steam-calendar`.

#### Review index

[The index post](https://ramblingreviews.substack.com/p/index) lists each reviewed game as `Title: W1, W2, L1`. Each `W` links to a post with a review of the game, each `L` to a list that mentions it; the numbers go from oldest to newest.
The bot reads each `<p><span>Title: </span><a>W1</a>...</p>` of the post into `reviews.json`. `/review` and `/tier-list` read only that file. When a refresh finds no games (for example because the format changed), it fails and the old file stays. The bot logs a warning when the number of games it read is not the number in the intro of the post.

The tier lists and the post titles come from the archive API (`/api/v1/archive?sort=new&limit=25`, then `&cursor=<nextCursor>` until no posts come back; a higher `limit` and `offset` are not accepted). Each post with the `lists` tag ("Tier lists") is a list: the bot keeps its title and link, and keywords from the words of its title and subtitle without filler words (`games`, `where`, ...). The bot also keeps the ID and title of each post, so that `!review` can tell which post or list a game links to, and link the heading of the game in it. The anchor of a heading is its text in lowercase without accents, apostrophes and emoji, with `&` as `and`, and a `-` between the words. The lists and posts are in `reviews.json` too, and refresh with the index; when no post has the tag, the refresh fails and the old file stays.

A list link in the index to a page that is not in the archive is fetched one time per refresh. When that page is gone (404 or 410, such as a list that was not published), the bot removes the link from its games and logs a warning. A failed request keeps the link.

#### Steam calendar

Valve lists its seasonal sales, Black Friday, themed Fests and Next Fests on [Upcoming Steam Events](https://partner.steamgames.com/doc/marketing/upcoming_events), a public Steamworks page.
The page has no API, so the bot reads the dates from its HTML. Each format (`Name | dates` headings, Fest tables, Black Friday's "From ... through ..." text) has its own parse rule. The bot logs a warning for each event with dates it cannot read; a new format on the page is not shown until the parser knows it.
`/steam-calendar` leaves out ended events and marks running events with `(now)`.
