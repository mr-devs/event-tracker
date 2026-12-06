"""Work out the date range for an update-shows run.

Usage (from the repo root): python3 .claude/skills/update-shows/window.py [ARG]
  ARG empty         full refresh, today to the end of the month 8 weeks out
  ARG YYYY-MM-DD    full refresh, today to that end date
  ARG month         focus on one month: YYYY-MM, "March", "Mar 2027", "Sept-2027"
  --today YYYY-MM-DD ARG   pretend today is that date (for testing)

Prints one line: mode=full start= end=, or mode=month start= end= window_end=
[gap=FIRST..LAST], or ASK: <reason> when the argument cannot be used.
"""
import calendar, json, re, sys
from datetime import datetime, timedelta, date
from zoneinfo import ZoneInfo

arg = " ".join(sys.argv[1:]).strip()
today = datetime.now(ZoneInfo("America/Los_Angeles")).date()
if len(sys.argv) > 2 and sys.argv[1] == "--today":  # test hook
    today = date.fromisoformat(sys.argv[2]); arg = " ".join(sys.argv[3:]).strip()

def month_end(y, m):
    return date(y, m, calendar.monthrange(y, m)[1])

def ask(why):
    print(f"ASK: {why}"); sys.exit(0)

months = {n.lower(): i for i, n in enumerate(calendar.month_name) if n}
months.update({n.lower(): i for i, n in enumerate(calendar.month_abbr) if n})
months["sept"] = 9

try:
    meta = json.load(open("data/events.json"))["meta"]
    old_end = date.fromisoformat(meta["window_end"])
except Exception:
    old_end = None

if not arg:
    t = today + timedelta(days=56)
    print(f"mode=full start={today} end={month_end(t.year, t.month)}"); sys.exit(0)

if re.fullmatch(r"\d{4}-\d{2}-\d{2}", arg):
    try:
        end = date.fromisoformat(arg)
    except ValueError:
        ask(f"{arg!r} is not a real date")
    if end < today:
        ask(f"end date {end} is before today ({today})")
    print(f"mode=full start={today} end={end}"); sys.exit(0)

m = re.fullmatch(r"(\d{4})-(\d{1,2})", arg)
if m:
    y, mo = int(m[1]), int(m[2])
else:
    m = re.fullmatch(r"([A-Za-z]+)\.?(?:[ ,/-]+(\d{4}))?", arg)
    if not m or m[1].lower() not in months:
        ask(f"cannot read {arg!r} as a month or an end date")
    mo = months[m[1].lower()]
    y = int(m[2]) if m[2] else (today.year if mo >= today.month else today.year + 1)
if not 1 <= mo <= 12:
    ask(f"{arg!r} has no month {mo}")
end = month_end(y, mo)
if end < today:
    ask(f"{calendar.month_name[mo]} {y} is already over")
start = max(date(y, mo, 1), today)
window_end = max(end, old_end) if old_end else end
out = f"mode=month start={start} end={end} window_end={window_end}"
if old_end and start > old_end + timedelta(days=1):
    out += f" gap={old_end + timedelta(days=1)}..{start - timedelta(days=1)}"
print(out)
