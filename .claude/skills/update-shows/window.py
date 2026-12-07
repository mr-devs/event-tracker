"""Work out what an update-shows run should read.

Usage (from the repo root):
  python3 .claude/skills/update-shows/window.py --options
      Suggest the next three months to search, as JSON for the month question.
  python3 .claude/skills/update-shows/window.py MONTHS...
      Month mode. MONTHS is free text: "2027-03", "March", "mar 2027", "Feb, Mar",
      "March through May", "2027-02 2027-03". Add "refresh" before months to re-read them
      whole (by default a month that is partly listed has only its unlisted days read).
  python3 .claude/skills/update-shows/window.py full | all | everything
      Full refresh: today to the end of the month that holds the date 56 days out.
  python3 .claude/skills/update-shows/window.py YYYY-MM-DD
      Full refresh: today to that date.
  --today YYYY-MM-DD as the first two arguments pretends today is that date (for testing).

Output is key=value lines:
  mode=month, ranges=START..END[ START..END ...], window_end=, label=, and one gap=FIRST..LAST
  line per stretch of days that would sit inside the window with no listings;
  or mode=full, start=, end=; or ASK: <reason> when the text cannot be used.
"""

import calendar
import json
import re
import sys
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

args = sys.argv[1:]
today = datetime.now(ZoneInfo("America/Los_Angeles")).date()
if len(args) >= 2 and args[0] == "--today":
    today = date.fromisoformat(args[1])
    args = args[2:]
text = " ".join(args).strip().lower()

MONTHS = {n.lower(): i for i, n in enumerate(calendar.month_name) if n}
MONTHS.update({n.lower(): i for i, n in enumerate(calendar.month_abbr) if n})
MONTHS["sept"] = 9
FULL = {"full", "all", "everything"}
RANGE = {"through", "thru", "to", "until", "-", "–", "—"}
FILLER = {
    "of",
    "the",
    "and",
    "rest",
    "month",
    "months",
    "only",
    "just",
    "also",
    "plus",
    "please",
    "in",
    "for",
    "listings",
    "shows",
    "update",
    "search",
    "check",
    "add",
    "&",
    "remainder",
    "remaining",
}
DAY = timedelta(days=1)


def ask(why):
    print(f"ASK: {why}")
    sys.exit(0)


def month_end(y, m):
    return date(y, m, calendar.monthrange(y, m)[1])


def next_month(y, m):
    return (y + 1, 1) if m == 12 else (y, m + 1)


def short(d):
    return f"{calendar.month_abbr[d.month]} {d.day}"


def label(ranges):
    """March 2027 / March–May 2027 / Feb 16–28, 2027 / Feb 16 – Mar 31, 2027"""
    parts = []
    for a, b in ranges:
        whole = a.day == 1 and b == month_end(b.year, b.month)
        if whole and (a.year, a.month) == (b.year, b.month):
            parts.append(f"{calendar.month_name[a.month]} {a.year}")
        elif whole and a.year == b.year:
            parts.append(f"{calendar.month_name[a.month]}–{calendar.month_name[b.month]} {b.year}")
        elif whole:
            parts.append(f"{calendar.month_name[a.month]} {a.year} – {calendar.month_name[b.month]} {b.year}")
        elif (a.year, a.month) == (b.year, b.month):
            parts.append(f"{short(a)}–{b.day}, {b.year}")
        else:
            parts.append(
                f"{short(a)}{', ' + str(a.year) if a.year != b.year else ''} – {short(b)}, {b.year}"
            )
    return "; ".join(parts)


try:
    with open("data/events.json", encoding="utf-8") as fh:
        old_end = date.fromisoformat(json.load(fh)["meta"]["window_end"])
except Exception:
    old_end = None
listed = bool(old_end and old_end >= today)  # False when the data is missing or stale
listed_to = old_end if listed else today - DAY  # last day already listed


def full_end():
    """End of a full refresh: the month that holds the date 56 days out, but never earlier
    than what is already listed, so a full refresh cannot drop months that month mode added."""
    t = today + timedelta(days=56)
    end = month_end(t.year, t.month)
    return max(end, old_end) if old_end else end


# ---- suggestions for the month question ----
if text == "--options":
    first = listed_to + DAY
    y, m = first.year, first.month
    options = []
    for i in range(3):
        name = f"{calendar.month_name[m]} {y}"
        value = f"{y}-{m:02d}"
        if i == 0 and first.day > 1 and listed:
            desc = f"{short(first)}–{month_end(y, m).day} only; earlier days are already listed."
            options.append({"label": f"Rest of {name}", "description": desc, "value": value})
        elif i == 0 and first.day > 1:
            desc = f"{short(first)}–{month_end(y, m).day}; not listed yet."
            options.append({"label": name, "description": desc, "value": value})
        else:
            options.append({"label": name, "description": "Not listed yet.", "value": value})
        y, m = next_month(y, m)
    through = (
        f"Listings currently run through {short(listed_to)}, {listed_to.year}. " if listed else ""
    )
    print(
        json.dumps(
            {
                "question": f"Which months should this update search for shows? {through}"
                "Pick any, or choose Other to name different months, say 'refresh <month>' "
                "to re-read one that is already listed, or ask for a full refresh.",
                "options": options,
            },
            indent=1,
        )
    )
    sys.exit(0)

if not text:
    ask("no months given: run with --options and ask the user which months to search")

# ---- full refresh ----
if text in FULL or text in {"full refresh", "refresh all", "refresh everything"}:
    print(f"mode=full\nstart={today}\nend={full_end()}")
    sys.exit(0)
if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
    try:
        end = date.fromisoformat(text)
    except ValueError:
        ask(f"{text!r} is not a real date")
    if end < today:
        ask(f"end date {end} is before today ({today})")
    print(f"mode=full\nstart={today}\nend={end}")
    sys.exit(0)

# ---- month mode: read the months out of the text ----
# "Sept-2027" is a month and its year, not a range.
text = re.sub(r"\b([a-z]+)\.?\s*[-/]\s*(\d{4})\b", r"\1 \2", text)
TOKEN = r"\d{4}-\d{1,2}(?!\d|-\d)|\d{4}(?![\d-])|[a-z]+|[–—&-]"
leftover = re.sub(r"[\s,.;/]+", "", re.sub(TOKEN, "", text))
if leftover:
    ask(f"cannot read {text!r}: name whole months, such as 'March' or '2027-03', not days")
tokens = re.findall(TOKEN, text)
refresh, picked, pending_range, wants_full = False, [], False, False


def resolve(m, y=None, after=None):
    """The year for a month named without one: its next occurrence, counting the current
    month, or, for the end of a range, the first one after the range's start."""
    if y is not None:
        return (y, m)
    if after:
        return (after[0], m) if m > after[1] else (after[0] + 1, m)
    return (today.year if m >= today.month else today.year + 1, m)


i = 0
while i < len(tokens):
    tok = tokens[i]
    item = None
    if re.fullmatch(r"\d{4}-\d{1,2}", tok):
        y, m = map(int, tok.split("-"))
        if not 1 <= m <= 12:
            ask(f"{tok!r} has no month {m}")
        item = (y, m)
    elif tok in MONTHS:
        y = None
        if i + 1 < len(tokens) and re.fullmatch(r"\d{4}", tokens[i + 1]):
            y = int(tokens[i + 1])
            i += 1
        item = resolve(MONTHS[tok], y, picked[-1][0] if pending_range else None)
    elif tok == "refresh":
        refresh = True  # applies to the months named after it
    elif tok in RANGE:
        if not picked:
            ask(f"cannot read {text!r}: a range needs a month before {tok!r}")
        pending_range = True
    elif tok in FULL:
        wants_full = True  # "refresh all of February" names a month: only a bare "all" means full
    elif tok in FILLER:
        pass
    else:
        ask(f"cannot read {tok!r} in {text!r} as a month")
    if item:
        if pending_range:
            (y, m), again = picked[-1]
            if item <= (y, m):
                ask(f"the range in {text!r} runs backwards")
            while (y, m) < item:
                y, m = next_month(y, m)
                picked.append(((y, m), again or refresh))
            pending_range = False
        else:
            picked.append((item, refresh))
    i += 1
if pending_range:
    ask(f"the range in {text!r} has no end month")
if not picked and wants_full:
    print(f"mode=full\nstart={today}\nend={full_end()}")
    sys.exit(0)
if not picked:
    ask(f"no month found in {text!r}")

again_for = {}
for ym, again in picked:
    again_for[ym] = again_for.get(ym, False) or again

ranges = []
for y, m in sorted(again_for):
    start, end = max(date(y, m, 1), today), month_end(y, m)
    if end < today:
        ask(f"{calendar.month_name[m]} {y} is already over")
    # A month that runs past what is listed only needs its new days, unless the user asked
    # to refresh it. A month that is wholly listed was picked on purpose, so it is re-read.
    if not again_for[(y, m)] and start <= listed_to < end:
        start = listed_to + DAY
    if ranges and start <= ranges[-1][1] + DAY:
        ranges[-1] = (ranges[-1][0], max(end, ranges[-1][1]))
    else:
        ranges.append((start, end))

window_end = max([r[1] for r in ranges] + ([old_end] if old_end else []))
print("mode=month")
print("ranges=" + " ".join(f"{a}..{b}" for a, b in ranges))
print(f"window_end={window_end}")
print(f"label={label(ranges)}")
cursor = listed_to + DAY
for a, b in ranges:
    if b < cursor:
        continue
    if a > cursor:
        print(f"gap={cursor}..{a - DAY}")
    cursor = max(cursor, b + DAY)
