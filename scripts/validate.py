#!/usr/bin/env python3
"""Validate data/events.json and data/venues.json.

Usage: python3 scripts/validate.py [data-dir]

Exits 0 when the data is consistent, 1 with one line per problem otherwise.
Standard library only.
"""

import json
import re
import sys
from collections import Counter
from datetime import date
from pathlib import Path

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
VENUE_FIELDS = ("name", "city", "area", "url", "events", "coverage", "fetch_notes")
COVERAGE = ("ok", "partial", "none listed", "not read")
META_FIELDS = (
    "snapshot_date",
    "window_start",
    "window_end",
    "event_count",
    "types",
    "schema",
)
MAX_ERRORS = 50


def load(path, errors):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        errors.append(f"{path}: file not found")
    except json.JSONDecodeError as exc:
        errors.append(f"{path}: does not parse as JSON ({exc})")
    return None


def parse_date(value):
    """Return a date for a real YYYY-MM-DD string, else None."""
    if not isinstance(value, str) or not DATE_RE.match(value):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def label(i, ev):
    """Human-readable pointer to an event for error messages."""
    if isinstance(ev, dict):
        return f"event #{i} ({ev.get('date', '?')} | {ev.get('venue', '?')} | {ev.get('title', '?')})"
    return f"event #{i}"


def validate(data_dir):
    errors = []
    events_path = data_dir / "events.json"
    venues_path = data_dir / "venues.json"
    data = load(events_path, errors)
    venues = load(venues_path, errors)
    if data is None or venues is None:
        return errors, 0, 0

    # ---- shape ----
    if (
        not isinstance(data, dict)
        or not isinstance(data.get("meta"), dict)
        or not isinstance(data.get("events"), list)
    ):
        errors.append(
            f"{events_path}: expected an object with a 'meta' object and an 'events' list"
        )
        return errors, 0, 0
    if not isinstance(venues, list):
        errors.append(f"{venues_path}: expected a list of venues")
        return errors, 0, 0
    meta, events = data["meta"], data["events"]

    # ---- meta ----
    for key in META_FIELDS:
        if key not in meta:
            errors.append(f"meta: missing '{key}'")
    start, end = (
        parse_date(meta.get("window_start")),
        parse_date(meta.get("window_end")),
    )
    if start is None:
        errors.append(
            f"meta.window_start is not a YYYY-MM-DD date: {meta.get('window_start')!r}"
        )
    if end is None:
        errors.append(
            f"meta.window_end is not a YYYY-MM-DD date: {meta.get('window_end')!r}"
        )
    if start and end and start > end:
        errors.append(f"meta.window_start {start} is after meta.window_end {end}")
    if "snapshot_date" in meta and parse_date(meta["snapshot_date"]) is None:
        errors.append(
            f"meta.snapshot_date is not a YYYY-MM-DD date: {meta['snapshot_date']!r}"
        )
    types = meta.get("types") if isinstance(meta.get("types"), list) else []
    schema = meta.get("schema") if isinstance(meta.get("schema"), dict) else {}
    fields = list(schema)
    if not fields:
        errors.append(
            "meta.schema is missing or empty, so event fields cannot be checked"
        )

    # ---- venues ----
    venue_area = {}
    for i, v in enumerate(venues):
        if not isinstance(v, dict):
            errors.append(f"venue #{i}: not an object")
            continue
        name = v.get("name", f"#{i}")
        for key in VENUE_FIELDS:
            if key not in v:
                errors.append(f"venue '{name}': missing field '{key}'")
        if name in venue_area:
            errors.append(f"venue '{name}': listed more than once in venues.json")
        venue_area[name] = v.get("area")
        city = v.get("city")
        if "city" in v and not (isinstance(city, str) and city.strip()):
            errors.append(f"venue '{name}': city is empty")
        elif isinstance(city, str) and str(name).endswith(f"({city})"):
            errors.append(
                f"venue '{name}': the city belongs in 'city', not in the name"
            )
        if "coverage" in v and v["coverage"] not in COVERAGE:
            errors.append(
                f"venue '{name}': coverage {v['coverage']!r} is not one of {', '.join(COVERAGE)}"
            )
        if isinstance(meta.get("areas"), list) and v.get("area") not in meta["areas"]:
            errors.append(
                f"venue '{name}': area {v.get('area')!r} is not in meta.areas"
            )

    # ---- events ----
    per_venue = Counter()
    seen = {}
    for i, ev in enumerate(events):
        if not isinstance(ev, dict):
            errors.append(f"{label(i, ev)}: not an object")
            continue
        where = label(i, ev)
        missing = [f for f in fields if f not in ev]
        if missing:
            errors.append(f"{where}: missing schema field(s): {', '.join(missing)}")
        extra = [f for f in ev if fields and f not in fields]
        if extra:
            errors.append(f"{where}: field(s) not in meta.schema: {', '.join(extra)}")

        if "date" in ev:
            d = parse_date(ev["date"])
            if d is None:
                errors.append(
                    f"{where}: date {ev['date']!r} is not a valid YYYY-MM-DD date"
                )
            elif start and end and not (start <= d <= end):
                errors.append(
                    f"{where}: date is outside the meta window {start} to {end}"
                )

        venue = ev.get("venue")
        if "venue" in ev:
            if venue not in venue_area:
                errors.append(f"{where}: venue is not in venues.json")
            else:
                per_venue[venue] += 1
                if "area" in ev and ev["area"] != venue_area[venue]:
                    errors.append(
                        f"{where}: area {ev['area']!r} disagrees with the venue's area {venue_area[venue]!r}"
                    )

        if "type" in ev and ev["type"] not in types:
            errors.append(f"{where}: type {ev['type']!r} is not in meta.types")
        if "unavailable" in ev and not isinstance(ev["unavailable"], bool):
            errors.append(f"{where}: 'unavailable' must be true or false")
        if not str(ev.get("title", "x")).strip():
            errors.append(f"{where}: title is empty")

        key = (ev.get("date"), venue, ev.get("title"), ev.get("time"))
        if key in seen:
            errors.append(
                f"{where}: duplicate of event #{seen[key]} (same date, venue, title and time {ev.get('time')!r})"
            )
        else:
            seen[key] = i

    # ---- counts ----
    if meta.get("event_count") != len(events):
        errors.append(
            f"meta.event_count is {meta.get('event_count')!r} but events.json has {len(events)} events"
        )
    if "venue_count" in meta and meta["venue_count"] != len(venues):
        errors.append(
            f"meta.venue_count is {meta['venue_count']!r} but venues.json has {len(venues)} venues"
        )
    for v in venues:
        if (
            isinstance(v, dict)
            and "name" in v
            and v.get("events") != per_venue[v["name"]]
        ):
            errors.append(
                f"venue '{v['name']}': 'events' is {v.get('events')!r} but events.json has {per_venue[v['name']]}"
            )

    return errors, len(events), len(venues)


def main():
    default_dir = Path(__file__).resolve().parent.parent / "data"
    data_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else default_dir
    errors, n_events, n_venues = validate(data_dir)
    if errors:
        print(f"FAILED: {len(errors)} problem(s) in {data_dir}", file=sys.stderr)
        for line in errors[:MAX_ERRORS]:
            print(f"  - {line}", file=sys.stderr)
        if len(errors) > MAX_ERRORS:
            print(f"  ... and {len(errors) - MAX_ERRORS} more", file=sys.stderr)
        return 1
    print(f"OK: {n_events} events at {n_venues} venues; all checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
