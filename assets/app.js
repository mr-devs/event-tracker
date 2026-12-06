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

    if (!/cancel/i.test(e.status || '')) {
      var buy = extLink(ticketUrl(e, v.city), 'Tickets');
      buy.className = 'tix';
      buy.setAttribute('aria-label', 'Search Google for tickets to ' + e.title);
      status.appendChild(buy);
    }

    var tr = el('tr', { class: 'ev' + (e.unavailable ? ' off' : '') }, head, venue, city, type, genre, time, price, status);
    tr._e = e;
    tr._fam = genreFamilies(e.genre);
    tr._text = [e.title, e.support, e.venue, v.city, e.area, e.type, e.genre, e.time, e.price, e.status].join(' ').toLowerCase();
    return tr;
  }

  function fillSelect(id, entries) {
    var sel = $(id);
    entries.forEach(function (x) { sel.appendChild(el('option', { value: x[0] }, x[1])); });
  }

  function render(data, venues) {
    var meta = data.meta || {};
    var today = todayIn(meta.timezone || DEFAULT_TZ);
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

    /* Venues and notes */
    var vlist = $('venues');
    venues.forEach(function (v) {
      var n = byVenue.get(v.name) || 0;
      var label = n ? String(n) : (v.coverage === 'not read' ? 'not read' : 'none');
      vlist.appendChild(el('li', null, dot(v.name, v.area), el('div', null, extLink(v.url, v.name), v.city ? el('small', null, ' ' + v.city) : null), el('span', null, label)));
    });

    var legend = $('legend');
    areas.forEach(function (a) { legend.appendChild(el('li', null, shapeDot(a, 'var(--mut)'), a)); });

    var notes = $('notes');
    function note(label, text) { notes.appendChild(el('li', null, label ? el('b', null, label) : null, text)); }
    function named(cov) { return venues.filter(function (v) { return v.coverage === cov; }).map(function (v) { return v.name; }); }
    var unread = named('not read'), empty = named('none listed'), partial = named('partial');
    if (unread.length) note('Not read:', ' ' + joinAnd(unread) + ' could not be read at the last update, so ' + (unread.length === 1 ? 'its' : 'their') + ' listings may be missing or out of date.');
    if (empty.length) note('None listed:', ' ' + joinAnd(empty) + ' showed no upcoming events on ' + (empty.length === 1 ? 'its' : 'their') + ' own ' + (empty.length === 1 ? 'calendar' : 'calendars') + ' (out of season, or nothing posted yet).');
    if (partial.length) note('Partial:', ' ' + joinAnd(partial) + ' could only be read in part, so some dates may be missing.');
    note('Genre', ' comes from the venue’s own label where it gives one and is otherwise a best-effort classification. Unknown means nothing reliable turned up; non-music events show n/a. The Genre filter groups these labels into broad families, and a show can sit in more than one.');
    note(null, 'Venue names link to the venue’s calendar. Headliners and supporting acts link to a Google search for that name. Dot colour marks the venue and dot shape marks its area.');
    note('Tickets', ' opens a Google search for tickets to that show; it does not pick a seller. Buy from the venue or its official ticketing partner where you can.');
    note(null, 'Times are PM unless marked. Listings change, so check the venue before buying.');

    /* Filters */
    fillSelect('fv', venues.filter(function (v) { return byVenue.has(v.name); })
      .map(function (v) { return [v.name, v.name + (v.city ? ', ' + v.city : '') + ' (' + byVenue.get(v.name) + ')']; }));
    var areaOrder = (meta.areas || []).filter(function (a) { return byArea.has(a); });
    byArea.forEach(function (_, a) { if (areaOrder.indexOf(a) < 0) areaOrder.push(a); });
    fillSelect('fa', areaOrder.sort(function (a, b) { return byArea.get(b) - byArea.get(a); })
      .map(function (a) { return [a, a + ' (' + byArea.get(a) + ')']; }));
    fillSelect('ft', Array.from(byType.entries()).sort(function (a, b) { return b[1] - a[1]; })
      .map(function (x) { return [x[0], x[0] + ' (' + x[1] + ')']; }));

    var byFam = new Map();
    shown.forEach(function (e) { genreFamilies(e.genre).forEach(function (f) { byFam.set(f, (byFam.get(f) || 0) + 1); }); });
    var last = { Other: 1, Unknown: 2 };
    fillSelect('fg', Array.from(byFam.entries())
      .sort(function (a, b) { return (last[a[0]] || 0) - (last[b[0]] || 0) || b[1] - a[1]; })
      .map(function (x) { return [x[0], x[0] + ' (' + x[1] + ')']; }));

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
    var tb = $('tb'), frag = document.createDocumentFragment(), groups = [], cur = null;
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
    $('fx').addEventListener('click', function () {
      ['fv', 'fa', 'ft', 'fg', 'fq'].forEach(function (id) { $(id).value = ''; });
      clearMonths();
      clearDays();
      $('fs').checked = false;
      apply();
    });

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
