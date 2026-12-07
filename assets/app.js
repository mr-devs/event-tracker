/* Bay Area shows: renders the listings table from data/events.json and data/venues.json.
   No dependencies. Paths are relative because the site is served from /event-tracker/. */
(function () {
  'use strict';

  var EVENTS_URL = './data/events.json';
  var VENUES_URL = './data/venues.json';
  var DEFAULT_TZ = 'America/Los_Angeles';

  var $ = function (id) { return document.getElementById(id); };

  /* Small DOM helper: el('a', {href: '…'}, 'text', childNode, …) */
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null) continue;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }

  function extLink(href, text) {
    return el('a', { href: href, target: '_blank', rel: 'noopener' }, text);
  }

  /* ---------- dates ---------- */

  /* Today's date as YYYY-MM-DD in the given time zone. `?today=YYYY-MM-DD` overrides it for testing. */
  function todayIn(tz) {
    var override = new URLSearchParams(location.search).get('today');
    if (override && /^\d{4}-\d{2}-\d{2}$/.test(override)) return override;
    try {
      var parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
      var p = {};
      parts.forEach(function (x) { p[x.type] = x.value; });
      return p.year + '-' + p.month + '-' + p.day;
    } catch (e) {
      var d = new Date();
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
  }

  /* Calendar dates are formatted in UTC so the viewer's own time zone never shifts the day. */
  function fmt(iso, opts) {
    var a = iso.split('-').map(Number);
    opts.timeZone = 'UTC';
    return new Intl.DateTimeFormat('en-US', opts).format(new Date(Date.UTC(a[0], a[1] - 1, a[2])));
  }
  var fullDate = function (iso) { return fmt(iso, { month: 'short', day: 'numeric', year: 'numeric' }); };

  /* ---------- small utilities ---------- */

  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  function joinAnd(list) {
    if (list.length < 2) return list.join('');
    if (list.length === 2) return list[0] + ' and ' + list[1];
    return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
  }

  function count(items, key) {
    var m = new Map();
    items.forEach(function (x) { m.set(x[key], (m.get(x[key]) || 0) + 1); });
    return m;
  }

  /* Venue dots: the colour identifies the venue (hues spread by the golden angle in
     venues.json order, name hash as the fallback) and the shape identifies its area. */
  var SHAPES = ['dot', 'ring', 'dwn', 'dia', 'tri', 'sq', 'plus'];
  var hues = new Map(), shapes = new Map(), venueOf = new Map();
  function hue(name) {
    if (hues.has(name)) return hues.get(name);
    var h = 2166136261;
    for (var i = 0; i < name.length; i++) { h ^= name.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0) % 360;
  }
  function shapeDot(area, colour) {
    return el('i', { class: shapes.get(area) || 'dot', style: '--c:' + colour, title: area || '', 'aria-hidden': 'true' });
  }
  function dot(name, area) { return shapeDot(area, 'hsl(' + hue(name) + ' 55% 52%)'); }

  function clean(name) {
    return name.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').replace(/\s+([:,;])/g, '$1').trim();
  }
  function google(q) { return 'https://www.google.com/search?q=' + encodeURIComponent(q).replace(/%20/g, '+'); }

  /* Google search that starts the ticket hunt: "Buy tickets for <show> at <venue> <city> <date>". */
  function ticketUrl(e, city) {
    return google('Buy tickets for ' + clean(e.title) + ' at ' + clean(e.venue) + (city ? ' ' + city : '') + ' ' +
      fmt(e.date, { month: 'long', day: 'numeric', year: 'numeric' }));
  }

  /* Google search for an act: parentheticals dropped, " music" added for music events. */
  function searchUrl(name, type) {
    var q = clean(name);
    if (type === 'Music') q += ' music';
    return google(q);
  }

  /* Split "A, B (x, y), C" on commas that are not inside parentheses. */
  function splitActs(s) {
    var out = [], depth = 0, cur = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out.filter(Boolean);
  }

  var TYPE_CLASS = {
    'Music': 'm', 'Comedy': 'c', 'Drag / burlesque': 'c',
    'Film': 'f', 'Theater / dance': 'f', 'Talk / podcast': 'k'
  };

  /* Genre families for the Genre filter. The data has hundreds of free-text genre labels, so each
     one is matched against these patterns; a label such as "Jazz / pop" belongs to both families. */
  var GENRE_FAMILIES = [
    ['Jazz', /jazz|big band|swing|bossa|bebop|brass/],
    ['Blues', /blues/],
    ['Rock', /rock|grunge|surf|psychedel/],
    ['Metal', /metal|doom|sludge|thrash/],
    ['Punk / hardcore', /punk|hardcore|emo\b|\bska\b|diy/],
    ['Indie / alternative', /indie|alternative|shoegaze|dream pop|post-|garage|noise|lo-fi|math|goth/],
    ['Pop', /pop(?! punk)/],
    ['Folk / country / Americana', /folk|americana|country|grass|roots|singer-songwriter|celtic|acoustic|honky|western|old-time|string band|fingerstyle/],
    ['Soul / funk / R&B', /soul|funk|r&b|gospel|motown|disco/],
    ['Hip-hop', /hip-hop|hip hop|\brap\b/],
    ['Electronic / DJ', /electro|edm|house|techno|\bdj\b|dance|dubstep|drum and bass|ambient|synth/],
    ['Classical / choral', /classical|choral|chamber|orchestra|opera|a cappella|symphon|baroque/],
    ['Latin / world / reggae', /latin|salsa|cumbia|reggae|world|afro|hawaiian|ukulele|brazil|flamenco|mariachi|mexican|ranchera|taiko|caribbean|klezmer|balkan|indian/],
    ['Jam / Grateful Dead', /jam|grateful dead/],
    ['Tribute', /tribute|cover/]
  ];
  function genreFamilies(genre) {
    var g = (genre || '').toLowerCase();
    if (!g || g === 'n/a') return [];
    if (g === 'unknown') return ['Unknown'];
    var hit = GENRE_FAMILIES.filter(function (f) { return f[1].test(g); }).map(function (f) { return f[0]; });
    return hit.length ? hit : ['Other'];
  }

  /* ---------- show links ---------- */

  /* A show has no ID in the data, and each update replaces the rows, so a link names it by
     date, venue and title: #show=2026-12-06/the-independent/fireworks. When two rows share all
     three (early and late shows), every one of them also gets its time. */
  function slug(s) {
    return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
  }
  function assignKeys(events) {
    var base = events.map(function (e) { return e.date + '/' + slug(e.venue) + '/' + (slug(e.title) || 'show'); });
    var n = new Map(), used = new Set();
    base.forEach(function (b) { n.set(b, (n.get(b) || 0) + 1); });
    events.forEach(function (e, i) {
      var k = base[i] + (n.get(base[i]) > 1 ? '/' + (slug(e.time) || 'x') : ''), j = 2, out = k;
      while (used.has(out)) out = k + '-' + j++;
      used.add(out);
      e._key = out;
    });
  }
  function showUrl(e) { return location.origin + location.pathname + '#show=' + e._key; }
  /* Some share targets glue the share text onto the link ("#show=…/romare-live-dj Romare (Live +
     DJ) The Independent…"). A key is only lowercase letters, digits, "-" and "/", so read that
     much and drop the rest, tidying the address bar to the clean link. */
  function hashKey() {
    var m = /^#show=(.+)$/.exec(location.hash);
    if (!m) return null;
    var raw = m[1];
    try { raw = decodeURIComponent(raw); } catch (err) { /* keep it as it came */ }
    var key = (/^[a-z0-9\/-]+/.exec(raw.toLowerCase()) || [''])[0].replace(/[\/-]+$/, '');
    if (!key) return raw;
    if (key !== raw && history.replaceState) history.replaceState(null, '', '#show=' + key);
    return key;
  }

  /* ---------- share ---------- */

  function shareText(e, v) {
    var when = fmt(e.date, { weekday: 'short', month: 'short', day: 'numeric' });
    return [
      e.title + (e.support ? ' with ' + e.support : ''),
      e.venue + (v.city ? ', ' + v.city : ''),
      [when, e.time, e.price].filter(Boolean).join(' \u00b7 '),
      e.status
    ].filter(Boolean).join('\n');
  }

  var toastTimer;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('on'); }, 2400);
  }

  function copyText(s) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(s);
    return new Promise(function (resolve, reject) {
      var ta = el('textarea', { readonly: '', style: 'position:fixed;top:0;left:0;opacity:0' });
      ta.value = s;
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (err) { /* fall through */ }
      document.body.removeChild(ta);
      if (ok) resolve(); else reject(new Error('copy failed'));
    });
  }

  /* The phone's share sheet where there is one; otherwise copy the text and link. */
  function share(e) {
    var v = venueOf.get(e.venue) || {}, text = shareText(e, v), url = showUrl(e);
    var data = { title: e.title, text: text, url: url };
    function copy() {
      copyText(text + '\n' + url).then(function () { toast('Copied the show details and link'); },
        function () { toast('Could not copy. The link is ' + url); });
    }
    if (navigator.share && (!navigator.canShare || navigator.canShare(data))) {
      navigator.share(data).catch(function (err) { if (!err || err.name !== 'AbortError') copy(); });
    } else copy();
  }

  /* ---------- calendar ---------- */

  /* Read a start (and maybe an end) from the free-text time. PM is assumed unless AM is marked.
     The show or music time wins over doors; doors alone is used when nothing else is given.
     An end without AM/PM is read as the soonest time after the start ("10 AM–2" ends at 2 PM).
     Numbers followed by "+" are age limits, not times. Returns null when no time can be read,
     which makes an all-day event. */
  function parseTime(text) {
    var AP = '(a\\.?m\\.?|p\\.?m\\.?)';
    var re = new RegExp('(?:\\b(doors|show|music)\\b[\\s:@]*(?:at\\s+)?)?(\\d{1,2})(?::(\\d{2}))?(?![\\d+])\\s*' + AP + '?' +
      '(?:\\s*(?:[–-]|to)\\s*(\\d{1,2})(?::(\\d{2}))?(?![\\d+])\\s*' + AP + '?)?', 'gi');
    var m, toks = [];
    function hm(h, mi, ap) {
      h = +h; mi = +(mi || 0);
      if (h > 23 || mi > 59) return null;
      if (ap && /^a/i.test(ap)) { if (h === 12) h = 0; } else if (h < 12) h += 12;
      return [h, mi];
    }
    function endAfter(start, h, mi, ap) {
      if (ap || +h > 12) return hm(h, mi, ap);
      if (+(mi || 0) > 59) return null;
      var from = start[0] * 60 + start[1], best = null, bestGap = Infinity;
      [+h % 12, +h % 12 + 12].forEach(function (hh) {
        var gap = (hh * 60 + +(mi || 0) - from + 1440) % 1440 || 1440;
        if (gap < bestGap) { bestGap = gap; best = [hh, +(mi || 0)]; }
      });
      return best;
    }
    while ((m = re.exec(text || ''))) {
      var start = hm(m[2], m[3], m[4]);
      if (!start) continue;
      toks.push({ label: (m[1] || '').toLowerCase(), start: start, end: m[5] ? endAfter(start, m[5], m[6], m[7]) : null });
    }
    if (!toks.length) return null;
    var pick = toks.filter(function (t) { return t.label === 'show' || t.label === 'music'; })[0] ||
      toks.filter(function (t) { return t.label !== 'doors'; })[0] || toks[0];
    return pick;
  }

  /* The UTC instant of a wall-clock time in a time zone. */
  function zoned(iso, h, mi, tz) {
    var a = iso.split('-').map(Number), guess = Date.UTC(a[0], a[1] - 1, a[2], h, mi);
    function offset(ts) {
      try {
        var p = {};
        new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
          .formatToParts(new Date(ts)).forEach(function (x) { p[x.type] = +x.value; });
        return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute) - Math.floor(ts / 60000) * 60000;
      } catch (err) { return 0; }
    }
    var off = offset(guess), t = guess - off, off2 = offset(t);
    return new Date(off2 === off ? t : guess - off2);
  }
  function utcStamp(d) { return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
  function nextDay(iso) {
    var a = iso.split('-').map(Number);
    return new Date(Date.UTC(a[0], a[1] - 1, a[2] + 1)).toISOString().slice(0, 10);
  }

  var THREE_HOURS = 3 * 3600 * 1000;
  /* Everything both calendar formats need. Without an end time the event lasts three hours. */
  function calEvent(e, tz) {
    var v = venueOf.get(e.venue) || {}, t = parseTime(e.time), start = null, end = null;
    if (t) {
      start = zoned(e.date, t.start[0], t.start[1], tz);
      if (t.end) {
        end = zoned(e.date, t.end[0], t.end[1], tz);
        if (end <= start) end = new Date(end.getTime() + 24 * 3600 * 1000);
      } else end = new Date(start.getTime() + THREE_HOURS);
    }
    return {
      title: e.title + ' at ' + e.venue,
      location: e.venue + (v.city ? ', ' + v.city + ', CA' : ''),
      details: [
        e.support ? 'With ' + e.support : '',
        e.time ? 'Time: ' + e.time + (t ? '' : ' (could not be read, so this is an all-day event)') : 'No time listed.',
        e.price ? 'Price: ' + e.price : '',
        e.status ? 'Status: ' + e.status : '',
        v.url ? 'Venue calendar: ' + v.url : '',
        'Listing: ' + showUrl(e),
        'Listings change, so check the venue before you go.'
      ].filter(Boolean).join('\n'),
      allDay: !start,
      start: start, end: end,
      date: e.date,
      uid: e._key.replace(/\//g, '-') + '@event-tracker'
    };
  }

  function googleCalUrl(c) {
    var dates = c.allDay ? c.date.replace(/-/g, '') + '/' + nextDay(c.date).replace(/-/g, '')
      : utcStamp(c.start) + '/' + utcStamp(c.end);
    return 'https://calendar.google.com/calendar/render?' + new URLSearchParams({
      action: 'TEMPLATE', text: c.title, dates: dates, details: c.details, location: c.location
    }).toString();
  }

  function icsEscape(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
  /* Lines longer than 75 bytes are folded onto continuation lines that start with a space. */
  function icsFold(line) {
    var enc = new TextEncoder(), out = '', bytes = 0, limit = 75;
    Array.from(line).forEach(function (ch) {
      var n = enc.encode(ch).length;
      if (bytes + n > limit) { out += '\r\n '; bytes = 1; limit = 75; }
      out += ch;
      bytes += n;
    });
    return out;
  }
  function icsFile(c) {
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//event-tracker//Bay Area shows//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT', 'UID:' + c.uid, 'DTSTAMP:' + utcStamp(new Date())];
    if (c.allDay) lines.push('DTSTART;VALUE=DATE:' + c.date.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + nextDay(c.date).replace(/-/g, ''));
    else lines.push('DTSTART:' + utcStamp(c.start), 'DTEND:' + utcStamp(c.end));
    lines.push('SUMMARY:' + icsEscape(c.title), 'LOCATION:' + icsEscape(c.location), 'DESCRIPTION:' + icsEscape(c.details),
      'END:VEVENT', 'END:VCALENDAR');
    return lines.map(icsFold).join('\r\n') + '\r\n';
  }
  function downloadIcs(e, tz) {
    var blob = new Blob([icsFile(calEvent(e, tz))], { type: 'text/calendar;charset=utf-8' });
    var a = el('a', { href: URL.createObjectURL(blob), download: (slug(e.title) || 'show') + '-' + e.date + '.ics' });
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
  }

  var ICON_SHARE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
  var ICON_CAL = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/></svg>';
  function iconButton(cls, svg, labelText) {
    var b = el('button', { type: 'button', class: 'act ' + cls, 'aria-label': labelText, title: labelText });
    b.innerHTML = svg;
    return b;
  }

  /* ---------- rendering ---------- */

  function eventRow(e) {
    var v = venueOf.get(e.venue) || {};
    var head = el('td', { class: 'h' }, el('strong', null, extLink(searchUrl(e.title, e.type), e.title)));
    var acts = splitActs(e.support || '');
    if (acts.length) {
      var sup = el('span', null, 'with ');
      acts.forEach(function (a, i) {
        if (i) sup.appendChild(document.createTextNode(', '));
        sup.appendChild(extLink(searchUrl(a, e.type), a));
      });
      head.appendChild(sup);
    }

    var venue = el('td', { class: 'v' }, dot(e.venue, e.area), v.url ? extLink(v.url, e.venue) : e.venue);
    var city = el('td', { class: 'ci' }, v.city || '');
    var type = el('td', { class: 'ty' }, el('em', { class: TYPE_CLASS[e.type] || 'o' }, e.type));
    var genre = el('td', { class: 'g' + (e.genre === 'Unknown' || e.genre === 'n/a' ? ' na' : '') }, e.genre);

    var time = el('td', { class: 't' });
    if (e.time) {
      e.time.split(' / ').forEach(function (part, i) {
        if (i) { time.appendChild(el('span', { class: 'sep' }, ' / ')); time.appendChild(el('br')); }
        time.appendChild(document.createTextNode(part));
      });
    } else time.textContent = '—';

    var price = el('td', { class: 'p' }, e.price || '—');
    var status = el('td', { class: 's' });
    if (e.status) status.appendChild(el('span', { class: 'st ' + (e.unavailable ? 'x' : 'n') }, e.status));

    var cancelled = /cancel/i.test(e.status || ''), tools = el('span', { class: 'acts' });
    if (!cancelled) {
      var buy = extLink(ticketUrl(e, v.city), 'Tickets');
      buy.className = 'tix';
      buy.setAttribute('aria-label', 'Search Google for tickets to ' + e.title);
      tools.appendChild(buy);
    }
    tools.appendChild(iconButton('share', ICON_SHARE, 'Share ' + e.title));
    if (!cancelled) {
      var cal = iconButton('calb', ICON_CAL, 'Add ' + e.title + ' to your calendar');
      cal.setAttribute('aria-haspopup', 'true');
      cal.setAttribute('aria-expanded', 'false');
      cal.setAttribute('aria-controls', 'calmenu');
      tools.appendChild(cal);
    }
    status.appendChild(tools);

    var tr = el('tr', { class: 'ev' + (e.unavailable ? ' off' : '') }, head, venue, city, type, genre, time, price, status);
    tr._e = e;
    tr._fam = genreFamilies(e.genre);
    tr._text = [e.title, e.support, e.venue, v.city, e.area, e.type, e.genre, e.time, e.price, e.status].join(' ').toLowerCase();
    return tr;
  }

  /* Sort [name, …] pairs alphabetically, ignoring a leading "The", with Other and Unknown last. */
  var LAST = { Other: 1, Unknown: 2 };
  function sortName(n) { return String(n).replace(/^the\s+/i, ''); }
  function byName(a, b) {
    return (LAST[a[0]] || 0) - (LAST[b[0]] || 0) ||
      sortName(a[0]).localeCompare(sortName(b[0]), 'en', { sensitivity: 'base', numeric: true });
  }

  function fillSelect(id, entries) {
    var sel = $(id);
    entries.forEach(function (x) { sel.appendChild(el('option', { value: x[0] }, x[1])); });
  }

  function render(data, venues) {
    var meta = data.meta || {};
    var tz = meta.timezone || DEFAULT_TZ, today = todayIn(tz);
    assignKeys(data.events || []);
    var shown = (data.events || [])
      .filter(function (e) { return e.date >= today; })
      .map(function (e, i) { return [e, i]; })
      .sort(function (a, b) { return a[0].date < b[0].date ? -1 : a[0].date > b[0].date ? 1 : a[1] - b[1]; })
      .map(function (x) { return x[0]; });

    venues.forEach(function (v, i) { hues.set(v.name, Math.round(265 + i * 137.508) % 360); });
    venues.forEach(function (v) { venueOf.set(v.name, v); });
    var areas = (meta.areas || []).slice();
    venues.forEach(function (v) { if (areas.indexOf(v.area) < 0) areas.push(v.area); });
    areas.forEach(function (a, i) { shapes.set(a, SHAPES[i % SHAPES.length]); });
    var byVenue = count(shown, 'venue'), byArea = count(shown, 'area'), byType = count(shown, 'type');

    /* Summary */
    var sub = $('sub');
    sub.textContent = '';
    sub.appendChild(el('b', null, plural(shown.length, 'event')));
    sub.appendChild(document.createTextNode(' at ' + plural(byVenue.size, 'venue') +
      (meta.snapshot_date ? ' \u00b7 Updated ' + fullDate(meta.snapshot_date) : '')));

    var aboutBtn = $('about-btn'), about = $('about');
    aboutBtn.addEventListener('click', function () {
      about.hidden = !about.hidden;
      aboutBtn.setAttribute('aria-expanded', String(!about.hidden));
    });

    /* Venues and notes: venues grouped by area, busiest area first, each with a bar for its
       upcoming shows in the venue's own colour; then two short lists of notes. */
    var maxCount = Math.max.apply(null, venues.map(function (v) { return byVenue.get(v.name) || 0; }).concat([1]));
    var areaBox = $('areas');
    var areaGroups = areas.map(function (a) {
      var list = venues.filter(function (v) { return v.area === a; });
      return { area: a || 'Other', venues: list, total: list.reduce(function (n, v) { return n + (byVenue.get(v.name) || 0); }, 0) };
    }).filter(function (g) { return g.venues.length; })
      .sort(function (x, y) { return y.total - x.total || String(x.area).localeCompare(String(y.area)); });
    var ZERO = { 'not read': 'not read', 'partial': 'partly read', 'none listed': 'none listed' };
    var maxArea = Math.max.apply(null, areaGroups.map(function (g) { return g.total; }).concat([1]));
    /* Each area folds away behind its summary row (all closed at first); the row keeps a bar for
       the area's total so the overview still reads at a glance. */
    areaGroups.forEach(function (g) {
        var ol = el('ol', { class: 'vbars' });
        g.venues.slice().sort(function (x, y) {
          return (byVenue.get(y.name) || 0) - (byVenue.get(x.name) || 0) || byName([x.name], [y.name]);
        }).forEach(function (v) {
          var n = byVenue.get(v.name) || 0;
          var bar = el('span', { class: 'vbar', 'aria-hidden': 'true' },
            el('b', { style: 'width:' + (100 * n / maxCount).toFixed(1) + '%;--c:hsl(' + hue(v.name) + ' 55% 52%)' }));
          ol.appendChild(el('li', n ? null : { class: 'zero' },
            el('span', { class: 'vn', title: v.name + (v.city ? ', ' + v.city : '') }, extLink(v.url, v.name), v.city && v.city !== g.area ? el('small', null, ' ' + v.city) : null),
            bar,
            el('span', { class: 'vc' }, n ? String(n) : (ZERO[v.coverage] || '0'))));
        });
        var playing = g.venues.filter(function (v) { return byVenue.get(v.name); }).length;
        areaBox.appendChild(el('details', { class: 'area' },
          el('summary', null,
            el('span', { class: 'an' }, shapeDot(g.area, 'var(--ink)'), g.area),
            el('span', { class: 'vbar', 'aria-hidden': 'true' }, el('b', { style: 'width:' + (100 * g.total / maxArea).toFixed(1) + '%' })),
            el('small', null, plural(g.total, 'show') + ' \u00b7 ' + plural(playing, 'venue'))),
          ol));
      });
    var leadShows = areaGroups.reduce(function (n, g) { return n + g.total; }, 0);
    var leadVenues = venues.filter(function (v) { return byVenue.get(v.name); }).length;
    $('about-lead').textContent = plural(leadShows, 'upcoming show') + ' at ' + plural(leadVenues, 'venue') + ', grouped by area. The shape by each area\u2019s name is the one its venues get in the table.';

    function note(list, label, text) { $(list).appendChild(el('li', null, label ? el('b', null, label) : null, text)); }
    function named(cov) { return venues.filter(function (v) { return v.coverage === cov; }).map(function (v) { return v.name; }); }
    note('notes-use', 'Tickets', ' searches Google for that show. Buy from the venue or its official seller where you can.');
    note('notes-use', 'Share', ' sends the show\u2019s details and a link back to it.');
    note('notes-use', 'Calendar', ' adds the show to Google Calendar or downloads an .ics file. Shows get three hours unless the listing gives an end; with no time listed, it is an all-day event.');
    note('notes-use', 'Links:', ' an act\u2019s name searches Google for it; a venue\u2019s name opens its calendar.');
    note('notes-use', 'Dots:', ' the colour marks the venue and the shape marks its area.');

    note('notes-data', null, 'Gathered from each venue\u2019s own calendar' + (meta.snapshot_date ? ', last updated ' + fullDate(meta.snapshot_date) : '') + '. Listings change, so check the venue before buying.');
    note('notes-data', null, 'Times are PM unless marked.');
    note('notes-data', 'Genre', ' is the venue\u2019s own label where it gives one, otherwise a best guess. Unknown means nothing reliable turned up; n/a means not music. The Genre filter groups labels into families, and a show can sit in more than one.');
    var unread = named('not read'), empty = named('none listed'), partial = named('partial');
    if (empty.length) note('notes-data', 'None listed:', ' ' + joinAnd(empty) + ' had nothing upcoming on ' + (empty.length === 1 ? 'its' : 'their') + ' own calendar (out of season, or not posted yet).');
    if (unread.length) note('notes-data', 'Not read:', ' ' + joinAnd(unread) + ' could not be read at the last update, so ' + (unread.length === 1 ? 'its' : 'their') + ' listings may be missing or out of date.');
    if (partial.length) note('notes-data', 'Partly read:', ' ' + joinAnd(partial) + ' could only be read in part, so some dates may be missing.');

    /* Filters: options in alphabetical order (venues ignoring a leading "The"), with the
       catch-all Other and Unknown at the end. */
    function counted(m) { return Array.from(m.entries()).sort(byName).map(function (x) { return [x[0], x[0] + ' (' + x[1] + ')']; }); }
    fillSelect('fv', venues.filter(function (v) { return byVenue.has(v.name); })
      .sort(function (a, b) { return byName([a.name], [b.name]); })
      .map(function (v) { return [v.name, v.name + (v.city ? ', ' + v.city : '') + ' (' + byVenue.get(v.name) + ')']; }));
    fillSelect('fa', counted(byArea));
    fillSelect('ft', counted(byType));
    var byFam = new Map();
    shown.forEach(function (e) { genreFamilies(e.genre).forEach(function (f) { byFam.set(f, (byFam.get(f) || 0) + 1); }); });
    fillSelect('fg', counted(byFam));

    var months = Array.from(new Set(shown.map(function (e) { return e.date.slice(0, 7); }))).sort();
    var multiYear = new Set(months.map(function (m) { return m.slice(0, 4); })).size > 1 && months.length > 12;
    /* Month filter: a dropdown of checkboxes, so several months can be picked at once. None ticked means all. */
    var monthBox = $('fm'), monthLabel = $('fm-label'), monthBoxes = [];
    months.forEach(function (m) {
      var cb = el('input', { type: 'checkbox', value: m });
      monthBoxes.push(cb);
      $('fm-list').appendChild(el('label', null, cb, ' ' + fmt(m + '-01', multiYear ? { month: 'long', year: 'numeric' } : { month: 'long' })));
    });
    function pickedMonths() {
      return monthBoxes.filter(function (cb) { return cb.checked; }).map(function (cb) { return cb.value; });
    }
    function labelMonths() {
      var p = pickedMonths();
      monthLabel.textContent = !p.length || p.length === monthBoxes.length ? 'All months'
        : p.length <= 2 ? p.map(function (m) { return fmt(m + '-01', { month: 'short' }); }).join(', ')
          : p.length + ' months';
    }
    function clearMonths() { monthBoxes.forEach(function (cb) { cb.checked = false; }); labelMonths(); }

    /* Date filter: a small calendar per month. Click days to toggle them. For a run of days,
       shift-click, or press "Select range" and pick the first and last day (the only way on a
       touch screen). Only days that have listings can be picked. None picked means all. */
    var dateBox = $('fd'), dateLabel = $('fd-label'), pickedDays = new Set(), dayBtns = new Map(), lastDay = null;
    var rangeBtn = $('fd-range'), dateHint = $('fd-hint'), rangeStep = 0; /* 0 off, 1 wants first day, 2 wants last day */
    var HINT = dateHint.textContent;
    function setRange(step) {
      rangeStep = step;
      rangeBtn.setAttribute('aria-pressed', String(step > 0));
      dateHint.textContent = step === 1 ? 'Pick the first day.' : step === 2 ? 'Now pick the last day.' : HINT;
    }
    if (!months.length) dateBox.hidden = true;
    var haveDays = new Set(shown.map(function (e) { return e.date; }));
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    months.forEach(function (m) {
      var y = +m.slice(0, 4), mo = +m.slice(5, 7);
      var lead = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay(), days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      var grid = el('div', { class: 'cal-grid' });
      ['S', 'M', 'T', 'W', 'T', 'F', 'S'].forEach(function (d) { grid.appendChild(el('span', { 'aria-hidden': 'true' }, d)); });
      for (var i = 0; i < lead; i++) grid.appendChild(el('span'));
      for (var d = 1; d <= days; d++) {
        var iso = m + '-' + pad(d);
        var b = el('button', { type: 'button', 'aria-pressed': 'false', 'aria-label': fmt(iso, { weekday: 'long', month: 'long', day: 'numeric' }) }, String(d));
        b._iso = iso;
        if (haveDays.has(iso)) dayBtns.set(iso, b); else b.disabled = true;
        grid.appendChild(b);
      }
      $('fd-list').appendChild(el('div', { class: 'cal-m' }, el('h3', null, fmt(m + '-01', { month: 'long', year: 'numeric' })), grid));
    });
    function syncDays() {
      dayBtns.forEach(function (b, iso) { b.setAttribute('aria-pressed', String(pickedDays.has(iso))); });
      var p = Array.from(pickedDays).sort();
      dateLabel.textContent = !p.length ? 'Any dates'
        : p.length <= 2 ? p.map(function (d) { return fmt(d, { month: 'short', day: 'numeric' }); }).join(', ')
          : p.length + ' dates';
    }
    function clearDays() { pickedDays.clear(); lastDay = null; setRange(0); syncDays(); }

    /* While the bar is stuck to the top the page cannot scroll the calendar into view, so keep
       it inside the window and let it scroll on its own. */
    var dateList = dateBox.querySelector('.ms-list');
    function fitDates() {
      dateList.style.maxHeight = '';
      if (!dateBox.open || getComputedStyle(document.querySelector('.bar')).position !== 'sticky') return;
      dateList.style.maxHeight = Math.max(200, window.innerHeight - dateList.getBoundingClientRect().top - 12) + 'px';
    }
    dateBox.addEventListener('toggle', function () { if (!dateBox.open) setRange(0); fitDates(); });
    window.addEventListener('resize', fitDates);

    /* pointerdown, not click: iOS Safari does not send click for taps on plain content. */
    [monthBox, dateBox].forEach(function (box) {
      document.addEventListener('pointerdown', function (ev) { if (box.open && !box.contains(ev.target)) box.open = false; });
      box.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape' && box.open) { box.open = false; box.querySelector('summary').focus(); }
      });
    });

    /* Table: one sticky band per day, then that day's events */
    var tb = $('tb'), frag = document.createDocumentFragment(), groups = [], cur = null, rowByKey = new Map();
    shown.forEach(function (e) {
      if (!cur || cur.date !== e.date) {
        var small = el('small');
        var band = el('tr', { class: 'day' }, el('th', { colspan: '8', scope: 'colgroup' },
          el('span', null, fmt(e.date, { weekday: 'long' })), ' ' + fmt(e.date, { month: 'long', day: 'numeric' }), small));
        cur = { date: e.date, band: band, small: small, rows: [] };
        groups.push(cur);
        frag.appendChild(band);
      }
      var tr = eventRow(e);
      rowByKey.set(e._key, tr);
      cur.rows.push(tr);
      frag.appendChild(tr);
    });
    tb.appendChild(frag);

    var noneText = shown.length ? 'No shows match these filters.' : 'No upcoming shows in this snapshot. The listings need a refresh.';

    function apply() {
      var v = $('fv').value, a = $('fa').value, t = $('ft').value, fam = $('fg').value, m = pickedMonths(),
        q = $('fq').value.trim().toLowerCase(), hide = $('fs').checked, n = 0, days = pickedDays.size;
      groups.forEach(function (g) {
        var k = 0;
        g.rows.forEach(function (r) {
          var e = r._e;
          var ok = (!v || e.venue === v) && (!a || e.area === a) && (!t || e.type === t) && (!fam || r._fam.indexOf(fam) >= 0) &&
            (!m.length || m.indexOf(e.date.slice(0, 7)) >= 0) && (!days || pickedDays.has(e.date)) && (!hide || !e.unavailable) && (!q || r._text.indexOf(q) >= 0);
          r.style.display = ok ? '' : 'none';
          if (ok) k++;
        });
        g.band.style.display = k ? '' : 'none';
        g.small.textContent = plural(k, 'event');
        n += k;
      });
      $('n').textContent = plural(n, 'event');
      var active = [v, a, t, fam, m.length, days, hide].filter(Boolean).length;
      $('fcount').textContent = active ? ' \u00b7 ' + active : '';
      $('none').textContent = noneText;
      $('none').style.display = n ? 'none' : 'block';
    }

    ['fv', 'fa', 'ft', 'fg', 'fs'].forEach(function (id) { $(id).addEventListener('change', apply); });
    $('fq').addEventListener('input', apply);
    /* Month and exact dates are two ways to say the same thing, so choosing one clears the other. */
    monthBox.addEventListener('change', function () {
      if (pickedMonths().length) clearDays();
      labelMonths();
      apply();
    });
    $('fd-list').addEventListener('click', function (ev) {
      var iso = ev.target._iso;
      if (!iso || ev.target.disabled) return;
      if (rangeStep === 1) {
        pickedDays.add(iso);
        lastDay = iso;
        setRange(2);
      } else if ((ev.shiftKey || rangeStep === 2) && lastDay) {
        var lo = lastDay < iso ? lastDay : iso, hi = lastDay < iso ? iso : lastDay;
        dayBtns.forEach(function (b, d) { if (d >= lo && d <= hi) pickedDays.add(d); });
        lastDay = iso;
        setRange(0);
      } else if (pickedDays.has(iso)) {
        pickedDays.delete(iso);
        lastDay = null; /* a day just removed must not anchor the next shift-click */
      } else {
        pickedDays.add(iso);
        lastDay = iso;
      }
      if (pickedDays.size) clearMonths();
      syncDays();
      apply();
    });
    rangeBtn.addEventListener('click', function () { setRange(rangeStep ? 0 : 1); });
    $('fd-clear').addEventListener('click', function () { clearDays(); apply(); });
    function clearAll() {
      ['fv', 'fa', 'ft', 'fg', 'fq'].forEach(function (id) { $(id).value = ''; });
      clearMonths();
      clearDays();
      $('fs').checked = false;
      apply();
    }
    $('fx').addEventListener('click', clearAll);

    /* Share and calendar buttons, one listener for the whole table. */
    var calMenu = $('calmenu'), calFor = null, calBtn = null;
    function closeCal(refocus) {
      if (calMenu.hidden) return;
      calMenu.hidden = true;
      calBtn.setAttribute('aria-expanded', 'false');
      if (refocus) calBtn.focus();
      calFor = calBtn = null;
    }
    function openCal(btn, e) {
      closeCal(false);
      calFor = e;
      calBtn = btn;
      $('cal-g').href = googleCalUrl(calEvent(e, tz));
      calMenu.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      var r = btn.getBoundingClientRect(), w = calMenu.offsetWidth;
      calMenu.style.top = (r.bottom + window.scrollY + 4) + 'px';
      calMenu.style.left = Math.max(8, Math.min(r.right - w, document.documentElement.clientWidth - w - 8) + window.scrollX) + 'px';
      $('cal-g').focus();
    }
    tb.addEventListener('click', function (ev) {
      var btn = ev.target.closest && ev.target.closest('button.act');
      if (!btn) return;
      var e = btn.closest('tr')._e;
      if (btn.classList.contains('share')) share(e);
      else if (calBtn === btn) closeCal(false);
      else openCal(btn, e);
    });
    $('cal-g').addEventListener('click', function () { closeCal(false); });
    $('cal-ics').addEventListener('click', function () { downloadIcs(calFor, tz); closeCal(true); });
    document.addEventListener('pointerdown', function (ev) {
      if (!calMenu.hidden && !calMenu.contains(ev.target) && !calBtn.contains(ev.target)) closeCal(false);
    });
    calMenu.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') closeCal(true);
      /* Tabbing out of the menu closes it and carries on from the button, so the row order holds. */
      else if (ev.key === 'Tab' && document.activeElement === (ev.shiftKey ? $('cal-g') : $('cal-ics'))) closeCal(true);
    });
    var lastWidth = window.innerWidth;
    window.addEventListener('resize', function () {
      if (window.innerWidth !== lastWidth) { lastWidth = window.innerWidth; closeCal(false); }
    });

    /* A shared link (#show=…) brings that show into view and marks it. If it has gone, say so
       and offer the venue's or the day's other shows. */
    var notice = $('notice'), marked = [];
    function say(text, action, label) {
      notice.textContent = '';
      notice.appendChild(el('span', null, text));
      if (action) {
        var go = el('button', { type: 'button', class: 'link' }, label);
        go.addEventListener('click', function () { action(); notice.hidden = true; });
        notice.appendChild(go);
      }
      var x = el('button', { type: 'button', class: 'link x', 'aria-label': 'Dismiss' }, '×');
      x.addEventListener('click', function () { notice.hidden = true; });
      notice.appendChild(x);
      notice.hidden = false;
    }
    /* Keys gain or lose a time part when a same-day twin appears or goes, so: a link with a time
       still finds a lone row with that same time; a link without one finds every performance. */
    function findShared(key) {
      if (rowByKey.has(key)) return [rowByKey.get(key)];
      var parts = key.split('/'), base = parts.slice(0, 3).join('/');
      if (parts.length > 3) {
        var lone = rowByKey.get(base);
        return lone && slug(lone._e.time) === parts[3] ? [lone] : [];
      }
      var hits = [];
      rowByKey.forEach(function (tr, k) { if (k.indexOf(base + '/') === 0) hits.push(tr); });
      return hits;
    }
    function openShared() {
      marked.forEach(function (tr) { tr.classList.remove('hl'); });
      notice.hidden = true;
      var key = hashKey();
      if (!key) return;
      marked = findShared(key);
      if (marked.length) {
        if (marked.some(function (tr) { return tr.style.display === 'none'; })) clearAll();
        marked.forEach(function (tr) { tr.classList.add('hl'); });
        requestAnimationFrame(function () { marked[0].scrollIntoView({ block: 'center' }); });
        return;
      }
      var parts = key.split('/'), d = parse(parts[0]);
      var venue = venues.filter(function (v) { return slug(v.name) === parts[1]; })[0];
      if (!d) { say('That show link is not one this page recognises.'); return; }
      var day = fmt(d, { weekday: 'long', month: 'long', day: 'numeric' });
      if (d < today) { say('That show was on ' + day + ', which has passed.'); return; }
      var lost = 'That show is no longer in the listings. It may have been cancelled, moved or renamed. ';
      function pickDay() { clearAll(); pickedDays.add(d); clearMonths(); syncDays(); }
      if (venue && shown.some(function (e) { return e.date === d && e.venue === venue.name; })) {
        say(lost, function () { pickDay(); $('fv').value = venue.name; apply(); }, 'See ' + venue.name + ' on ' + fmt(d, { month: 'short', day: 'numeric' }));
      } else if (haveDays.has(d)) {
        say(lost, function () { pickDay(); apply(); }, 'See all shows on ' + fmt(d, { month: 'short', day: 'numeric' }));
      } else say(lost);
    }
    function parse(iso) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return null;
      var a = iso.split('-').map(Number);
      return new Date(Date.UTC(a[0], a[1] - 1, a[2])).toISOString().slice(0, 10) === iso ? iso : null;
    }
    window.addEventListener('hashchange', openShared);

    /* On narrow screens the filters fold away behind the Filters button. */
    $('ftog').addEventListener('click', function () {
      var open = bar.classList.toggle('open');
      $('ftog').setAttribute('aria-expanded', String(open));
    });

    /* Day bands stick just below the filter bar, whatever height it wraps to. */
    var bar = document.querySelector('.bar');
    function measure() { document.documentElement.style.setProperty('--bar-h', bar.offsetHeight + 'px'); }
    if (window.ResizeObserver) new ResizeObserver(measure).observe(bar);
    window.addEventListener('resize', measure);
    measure();

    apply();
    openShared();
  }

  function fail(err) {
    $('sub').textContent = 'The listings could not be loaded.';
    var none = $('none');
    none.className = 'err';
    none.textContent = 'Could not load the event data (' + err.message + '). If you opened this file directly, serve the folder over HTTP instead, for example with: python3 -m http.server';
    none.style.display = 'block';
    if (window.console) console.error(err);
  }

  function getJson(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' returned ' + r.status);
      return r.json();
    });
  }

  Promise.all([getJson(EVENTS_URL), getJson(VENUES_URL)])
    .then(function (res) { render(res[0], res[1]); })
    .catch(fail);
})();
