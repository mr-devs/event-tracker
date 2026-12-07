# event-tracker

Upcoming shows at about 50 Bay Area venues, on one filterable page.

**Live site:** https://www.matthewdeverna.com/event-tracker/ (`https://mr-devs.github.io/event-tracker/` redirects there, because the account's Pages site uses a custom domain)

The listings are a snapshot gathered from each venue's own calendar. They are not live: the page shows when it was last updated, and hides days that have already passed. Listings change, so check the venue before buying.

## How it works

A static site with no build step, served by GitHub Pages from the root of `main`.

```
index.html              page shell
assets/style.css        styles (light and dark, narrow-screen card layout)
assets/app.js           fetches the JSON and builds the table and filters
data/events.json        the events, plus a meta block
data/venues.json        the venues and how to read each calendar
scripts/validate.py     consistency checks for the two data files
docs/reference-page.html  the original single-file page this site replicates
.claude/skills/update-shows/SKILL.md   the /update-shows skill
.nojekyll               tells Pages to serve the files as they are
```

All paths are relative, because the site lives under `/event-tracker/`.

## Run it locally

```sh
python3 -m http.server
# then open http://localhost:8000/
```

Opening `index.html` straight from disk does not work, because browsers block `fetch` on `file://`.

Each row's **Tickets** link is a Google search of the form "Buy tickets for <show> at <venue> <city> <date>"; the site does not pick a seller. Dates can be filtered by month or by picking any set of individual days in a calendar dropdown (shift-click or the "Select range" button adds a run of days). The Genre filter groups the free-text `genre` labels into broad families (Jazz, Rock, Folk / country / Americana, ...) using the keyword patterns in `GENRE_FAMILIES` at the top of `assets/app.js`; a label like "Jazz / pop" counts in both, and anything unmatched lands in Other.

Each row also has a **Share** button and a **calendar** button. Share opens the system share sheet where the browser has one (most phones, Safari, Edge) and otherwise copies the text with the show's details and a link like `#show=2026-12-06/the-independent/fireworks`. The link is built from the date, venue and title, because rows have no stable ID; opening it scrolls to that show and marks it, or says the show has passed or left the listings. The calendar button offers a Google Calendar link or an `.ics` download, reading the start time from the free-text `time` (show time over doors, PM unless marked); shows get three hours unless the listing gives an end, and an unreadable time makes an all-day event.

To see the page as it will look on a later day, add `?today=YYYY-MM-DD` to the URL.

## The data files

### `data/events.json`

```json
{ "meta": { ... }, "events": [ ... ] }
```

`meta` holds:

| field | meaning |
|---|---|
| `snapshot_date` | the day the calendars were read; shown as "Last updated" |
| `window_start`, `window_end` | the date range covered; shown in the summary line |
| `timezone` | `America/Los_Angeles`; "today" is worked out in this zone |
| `event_count`, `venue_count` | must match the data |
| `types` | the allowed values of an event's `type` |
| `areas` | the allowed values of `area` |
| `schema` | one line of documentation per event field |

Each event has exactly these fields:

| field | meaning |
|---|---|
| `date` | `YYYY-MM-DD`, local date |
| `venue` | must match a `name` in `venues.json` (the city is looked up from there) |
| `area` | the venue's area |
| `title` | headliner or event title |
| `support` | comma-separated supporting acts, or empty |
| `type` | one of `meta.types` |
| `genre` | a music genre, `Unknown`, or `n/a` for non-music |
| `time` | free text, PM unless marked AM; ` / ` separates door and show times |
| `price` | free text, or empty |
| `status` | empty when on sale, otherwise `Sold out`, `Cancelled`, `Postponed` or another note |
| `unavailable` | `true` when sold out, cancelled, postponed or off sale |

### `data/venues.json`

A list. Each venue has:

| field | meaning |
|---|---|
| `name` | as used in the events; never includes the city |
| `city` | the venue's city, shown in the City column and used in ticket searches |
| `area` | the wider region (East Bay, Santa Cruz, ...); sets the shape of the venue's dot |
| `url` | the venue's calendar; venue names on the page link here |
| `events` | number of events for this venue in `events.json` |
| `coverage` | `ok`, `partial`, `none listed` (read, nothing in the window) or `not read` (could not be read) |
| `fetch_notes` | what it took to read the calendar: static or JS-rendered, pagination, what to skip, what failed |

### `data/genres.json`

Created by the first `/update-shows` run: a cache of act name to genre and source, so the same act gets the same genre every time.

## Updating the listings

In [Claude Code](https://claude.com/claude-code), from the repo root:

```
/update-shows
```

This asks which months to search, suggesting the next three that are not fully listed yet (for example the rest of February, then March and April), and reads only those dates from each venue's calendar. It then updates `data/events.json` and `data/venues.json`, validates, shows a summary of what changed, and commits and pushes. Pages redeploys on push. Dates already listed are not re-read unless you ask. You can also name the months up front, re-read a month that is already listed, or refresh everything:

```
/update-shows March
/update-shows feb, mar
/update-shows refresh January
/update-shows full
```

Many calendars are rendered with JavaScript or paginate, so the session needs a browser tool (the Playwright or Chrome integration) to read them fully. Without one, those venues are recorded as `partial` or `not read` rather than guessed. The full procedure is in `.claude/skills/update-shows/SKILL.md`.

## Validating

```sh
python3 scripts/validate.py
```

Standard library only. It exits non-zero with one line per problem if:

- either JSON file does not parse;
- an event is missing a schema field, has a `date` that is not `YYYY-MM-DD`, or falls outside the `meta` window;
- an event's `venue` is not in `venues.json`, or its `area` disagrees with the venue's;
- an event's `type` is not in `meta.types`;
- `meta.event_count` or a venue's `events` count does not match the data;
- two events share the same date, venue, title and time;
- a venue has no `city`, or still carries its city in its name.

Run it after any hand edit to the data.

## Known gaps in the first snapshot (Dec 5, 2026)

- Meyhouse and Felton Music Hall could not be read.
- Cornerstone, The New Parish and Crybaby showed no upcoming events, possibly a ticketing-widget failure.
- Moe's Alley stops at Jan 17, The Crepe Place at Jan 2, and Regency Ballroom has only its home-page shows.
- 46 music rows have the genre `Unknown`, and 924 Gilman bills are tagged `Punk / DIY (assumed from venue)`.
