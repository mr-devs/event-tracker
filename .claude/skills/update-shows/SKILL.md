---
name: update-shows
description: Refresh the Bay Area show listings in data/events.json and data/venues.json from each venue's own calendar, then validate, summarize the changes, commit and push. Use when the user runs /update-shows or asks to update, refresh or re-scrape the listings, shows, events or venues for this site.
argument-hint: "[window end date, YYYY-MM-DD]"
---

# Update the show listings

You are refreshing a static site (GitHub Pages) that lists upcoming events at Bay Area venues. The page is rendered in the browser by `assets/app.js` from two files, and those two files are the only things this skill changes, apart from a genre cache:

- `data/events.json`: `{ "meta": {...}, "events": [...] }`. `meta.schema` documents every event field; read it before you write a row.
- `data/venues.json`: a list of venues with `name`, `city`, `area`, `url` (the calendar), `events` (count), `coverage` and `fetch_notes`.
- `data/genres.json`: act name to genre cache (created on the first run, see Genre).

**Goal:** replace the listings with what each venue's own calendar shows today, validate, show the user a diff summary, commit and push. Pushing redeploys the site.

Do not touch `index.html`, `assets/` or `scripts/validate.py` as part of an update. If the data seems to need a schema change, stop and ask.

## Window

- Start: today's date in Pacific time. Get it with `TZ=America/Los_Angeles date +%F`.
- End: the last day of the month that contains the date eight weeks (56 days) from today. Example: run on 2026-12-05, 56 days later is 2027-01-30, so the window ends 2027-01-31.
- If the user passed an argument (`$ARGUMENTS`), it is the end date and overrides the computed one. Accept `YYYY-MM-DD`; if it is anything else or is before today, ask rather than guess.

```sh
python3 - <<'PY'
from datetime import datetime, timedelta, date
from zoneinfo import ZoneInfo
import calendar
today = datetime.now(ZoneInfo("America/Los_Angeles")).date()
t = today + timedelta(days=56)
print(today, date(t.year, t.month, calendar.monthrange(t.year, t.month)[1]))
PY
```

Set `meta.window_start` to the start, `meta.window_end` to the end and `meta.snapshot_date` to today. Every event you keep must fall inside the window, so drop rows dated before today.

## Before you start

1. `git pull --ff-only` so you are working on the published data, and check `git status` is clean. If it is not, tell the user what is uncommitted before changing anything.
2. Keep a copy of the current files for the diff summary at the end, outside the repo (a temp or scratch directory), or plan to compare against `git show HEAD:data/events.json`.
3. Note which browser tool this session has (Playwright MCP, Claude in Chrome, or none). Many calendars need one. If there is none, say so up front: those venues will end up partial or unread.
4. If `data/genres.json` does not exist, seed it now from the current `events.json` (see Genre).

## Procedure, for every venue in `venues.json`

Work through all of them, in order. There are about 50, so this takes a while; independent venues can be fetched in parallel (subagents are fine, but give each one this file's extraction and honesty rules, and merge their results yourself).

1. **Read `fetch_notes` first.** It records how that calendar behaved last time: which URL actually has the list, whether a plain fetch works, whether it paginates or needs a "load more" click, what to skip. Follow it before improvising.
2. **Fetch the calendar `url`.** Try a plain fetch (`curl -sL` with an ordinary browser User-Agent, or the fetch tool). If the page is rendered by JavaScript, paginated, or hides dates behind a "load more" control, use the browser tool: load the page, click or page through until the listing covers the whole window, then read it. If the venue needs a browser and the session has none, do not guess: keep what the plain fetch truly shows, mark the venue `partial`, and say why in `fetch_notes`.
3. **Extract every public event in the window:** date, title (headliner or event name), supporting acts, door and show times, price, status.
   - Skip private events, workshops, master classes, student matinees and livestream-only shows.
   - Early and late sets of the same act on the same night are one row with both times in `time` (for example `7:00 / 9:30`).
   - Two genuinely different shows at one venue on one date stay as two rows. They must differ in title or time, because the validator rejects two rows with the same date, venue, title and time.
   - Follow the existing conventions; look at the venue's current rows and match them:
     - `date`: `YYYY-MM-DD`, the local calendar date of the show.
     - `venue` and `area`: copied exactly from `venues.json`. Venue names never include the city (`Fox Theater`, not `Fox Theater (Oakland)`); the city lives in the venue's `city` field and the page looks it up from there. Events have no `city` field. If you ever add a venue, give it `name`, `city` and `area`.
     - `support`: comma-separated acts, or `""`. Leave out presenter and promoter names.
     - `time`: free text such as `Doors 7:00 / Show 8:00`, `Show 9:00` or `8:00`; PM is assumed, so mark AM explicitly. Separate parts with ` / ` (the page breaks lines there). `""` when the calendar gives no time.
     - `price`: free text as the venue shows it (`$25`, `$22–25`, `Free`), or `""`.
     - `status`: `""` when on sale; otherwise what the venue says (`Sold out`, `Cancelled`, `Postponed`, `Almost sold out`, `On sale Dec 16`, `Rescheduled from Oct 25`).
     - `unavailable`: `true` only when tickets cannot be bought (sold out, cancelled, postponed, off sale, sales ended), otherwise `false`. A note like `Almost sold out` is `false`.
4. **Replace that venue's events** in `events.json` with the fresh list. Do not merge old and new rows for a venue you read successfully: if a show is no longer on the calendar, it goes.
   - **If the venue could not be read at all** (blocked, timed out, error page): keep its existing rows that are still in the window, set `coverage` to `"not read"`, and start `fetch_notes` with `NOT READ on <today's date>: <what happened>`, keeping any still-useful advice after it.
5. **Update `fetch_notes`** whenever the calendar behaved differently from what the note says: new URL, new pagination, now needs a browser, now blocked, listings moved to a ticketing site. Update `url` too if the calendar has moved. Notes are instructions for the next run, so write what to do, not a diary.

### Coverage values

Set `coverage` for every venue each run:

| value | meaning |
|---|---|
| `ok` | The calendar was read and covers the window as far as the venue has posted. |
| `partial` | Read, but you know some of the window is missing (pagination you could not follow, a blocked sub-page, no browser available). Say what is missing in `fetch_notes`. |
| `none listed` | The calendar was read and shows no events in the window. The venue stays in `venues.json` with `events: 0`. |
| `not read` | The calendar could not be read this run. |

The page prints a note naming the `not read`, `none listed` and `partial` venues, so these values are user-visible.

### Venues to retry on the first run

The seed snapshot of 2026-12-05 had known gaps. Their `fetch_notes` say more; try these properly, with a browser:

- Meyhouse and Felton Music Hall could not be read.
- Cornerstone, The New Parish and Crybaby showed no upcoming events, possibly a ticketing-widget failure rather than an empty calendar. Check the ticketing pages named in their notes.
- Moe's Alley stopped at Jan 17, The Crepe Place at Jan 2, and Regency Ballroom had only its home-page shows.

Once a venue here reads cleanly, rewrite its `fetch_notes` to describe what worked.

## Type

`type` must be one of the values in `meta.types`. Pick the closest fit. Add a new type only when nothing fits, and when you do, add it to `meta.types` in the same change (the validator rejects unknown types) and mention it in the summary.

DJ sets and dance nights are `Music`; there is no separate DJ type, and the genre column carries the style. A film shown with live musicians (a band playing before a screening, an orchestra playing the score) is also `Music`. Do not add combined types such as `Music + film`: pick one, or use `Other` when neither fits.

## Genre

In this order:

1. **The venue's own label.** If the calendar or event page gives a genre, use it. Several venues do; their `fetch_notes` say so.
2. **The cache.** `data/genres.json` maps an act name to `{ "genre": ..., "source": ... }`. Look the headliner up there first (compare case-insensitively, ignoring anything in parentheses). Reuse a cached genre unless its source is weaker than what you now have.
   - First run, when the file does not exist: seed it from the current `events.json`. For each music row whose genre is real, store the title as the key with `"source": "seed events.json"`. Do not seed `Unknown`, `n/a`, or anything marked as assumed.
3. **Look the act up:** the venue's artist page, the act's own site or bio, Bandcamp, press. Add the result to the cache with the source (a URL or a short description).
4. **Otherwise write `Unknown`.** Never invent a genre, and never infer one from the venue, the bill or the act's name.

Non-music events (comedy, film, talks, sports and so on) get `n/a`.

The seed has 46 music rows marked `Unknown`, mostly small local acts, and the 924 Gilman bills are tagged `Punk / DIY (assumed from venue)`. Try to replace the Gilman tag with real genres from the bands themselves; where you find nothing, use `Unknown` rather than keeping the assumption.

Keep `genres.json` sorted by key, with the same formatting as the other data files.

## Honesty rules

- **Only the venue's own calendar is a source** for dates, times, prices and status. Not memory, not last run's rows, not aggregators. If a venue has no listing page of its own (Pier 48 / Club Darc only links to ticketing), say in `fetch_notes` exactly what was used instead.
- **A venue showing nothing is `none listed`, not removed.** Never delete a venue from `venues.json`.
- **Never carry a status forward.** Re-read sold-out, cancelled and postponed flags every run; a show that was sold out last time may have released tickets, and the reverse.
- **Do not fill gaps with guesses.** A missing time or price is `""`. A calendar you could only read partly is `partial`.
- If a number looks wrong (a venue drops from 30 events to 2, or doubles), re-check the fetch before accepting it, and mention it in the summary either way.

## Finish

1. **Recompute** `meta.event_count`, `meta.venue_count`, each venue's `events` count and `coverage`. Keep `events` sorted by date; within a date, keep venues in `venues.json` order. Write both files as JSON with a 1-space indent and `ensure_ascii=False`, matching the existing files, so diffs stay readable.
2. **Validate:** `python3 scripts/validate.py`. Fix every failure in the data (not by editing the validator) and rerun until it prints `OK`.
3. **Check the page:** `python3 -m http.server` in the repo root, open it, and confirm the table renders and the count in the summary matches `meta.event_count`. Stop the server afterwards.
4. **Show the user a short diff summary** against the previous data:
   - per venue: events added, removed and changed (match rows on date + venue + title; a change is any other field differing), listing only venues with a difference;
   - venues that are `partial` or `not read`, with the reason;
   - venues whose coverage changed since last run;
   - new `Unknown` genres (act and venue), and any new type.
5. **Commit and push:**
   ```sh
   git add data/
   git commit -m "Update listings through <window_end>"
   git push
   ```
   Follow the user's own rules for commit messages. The site redeploys a minute or two after the push; tell the user the live URL (`gh api repos/{owner}/{repo}/pages --jq .html_url`).

If validation cannot be made to pass, or most venues came back unread (a network problem rather than real change), do not commit. Report what happened instead.
