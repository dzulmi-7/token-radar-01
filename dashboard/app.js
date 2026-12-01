// Token Radar dashboard. Reads window.RADAR (written beside dashboard/ by main.ts).
// No network: every number and farm step shown is in data.js.
(function () {
  'use strict';
  var DATA = window.RADAR;
  var app = document.getElementById('app');
  if (!DATA || !app) return;

  var state = {
    view: 'board',
    q: '',
    category: 'all',
    watchOnly: false,
    sort: 'implied_value_usd',
    dir: -1,
    open: null,
  };

  var usd = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

  function money(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + usd.format(Math.round(n));
  }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function age(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function mult(n) { return n.toFixed(3) + '×'; }

  var rows = DATA.rows;
  var maxImplied = rows.reduce(function (m, r) { return Math.max(m, r.implied_value_usd); }, 1);
  var categories = Array.from(new Set(rows.map(function (r) { return r.category; }))).sort();

  function visible() {
    var q = state.q.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.watchOnly && !r.watchlist) return false;
      if (!q) return true;
      return r.name.toLowerCase().indexOf(q) !== -1 || r.slug.indexOf(q) !== -1 || r.chains.join(' ').toLowerCase().indexOf(q) !== -1;
    });
    var key = state.sort;
    list = list.slice().sort(function (a, b) {
      var x = a[key], y = b[key];
      if (x === null || x === undefined) x = -Infinity;
      if (y === null || y === undefined) y = -Infinity;
      if (typeof x === 'string') return x.localeCompare(y) * state.dir;
      return (x - y) * state.dir || a.rank - b.rank;
    });
    return list;
  }

  function sortBtn(key, label, cls) {
    var on = state.sort === key;
    var arrow = on ? (state.dir < 0 ? ' ▼' : ' ▲') : '';
    return '<th class="' + (cls || '') + '" scope="col" aria-sort="' + (on ? (state.dir < 0 ? 'descending' : 'ascending') : 'none') + '"><button type="button" data-sort="' + key + '">' + label + arrow + '</button></th>';
  }

  function boardView() {
    var list = visible();
    var chips = '<div class="chips" role="group" aria-label="Category">' +
      ['all'].concat(categories).map(function (c) {
        var on = state.category === c;
        return '<button type="button" class="chip" data-cat="' + esc(c) + '" aria-pressed="' + on + '">' + (c === 'all' ? 'All categories' : esc(c)) + '</button>';
      }).join('') + '</div>';
    var controls = '<div class="controls">' +
      '<input class="search" type="search" id="q" placeholder="Filter by name, slug or chain" value="' + esc(state.q) + '" aria-label="Filter protocols">' +
      '<button type="button" class="chip" id="watch" aria-pressed="' + state.watchOnly + '">Watchlist only</button>' +
      '</div>';
    var body = list.map(function (r) {
      var w = (r.implied_value_usd / maxImplied) * 100;
      var tag = r.watchlist ? '<span class="badge">watchlist</span>' : '<span class="badge warn">below floor</span>';
      var sel = state.open === r.slug ? ' aria-selected="true"' : '';
      return '<tr tabindex="0" data-slug="' + esc(r.slug) + '"' + sel + '>' +
        '<td class="num">' + r.rank + '</td>' +
        '<td><div class="name">' + esc(r.name) + tag + '</div><div class="muted">' + esc(r.category) + ' · ' + esc(r.chains.slice(0, 3).join(', ')) + '</div></td>' +
        '<td class="num">' + money(r.implied_value_usd) + '<div class="muted">' + money(r.implied_low_usd) + ' to ' + money(r.implied_high_usd) + '</div><div class="bar"><span style="width:' + w.toFixed(2) + '%"></span></div></td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg') + '">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + age(r.age_days) + '</td>' +
        '<td class="num">' + mult(r.model.fdv_multiple) + '<div class="muted">' + (r.model.multiple_source === 'category' ? r.model.category_live_n + ' live in category' : 'all-live median') + '</div></td>' +
        '</tr>';
    }).join('');
    var table = '<div class="table-wrap"><table><thead><tr>' +
      sortBtn('rank', '#', 'num') +
      '<th scope="col">Protocol</th>' +
      sortBtn('implied_value_usd', 'Implied value', 'num') +
      sortBtn('tvl_usd', 'TVL', 'num') +
      sortBtn('change_7d', '7d TVL', 'num') +
      sortBtn('age_days', 'Age', 'num') +
      '<th scope="col" class="num">Multiple</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>';
    return '<p class="lede">Pre-token protocols ranked by the value a token would carry if the protocol kept its record: TVL × a multiple taken from live tokens in the same category, adjusted for 7-day growth and age. Implied values are this entry\'s own claim, not a forecast of any launch.</p>' +
      controls + chips +
      '<div class="count">' + list.length + ' of ' + rows.length + ' protocols · snapshot ' + esc(DATA.as_of) + '</div>' +
      table + detailView();
  }

  function detailView() {
    if (!state.open) return '';
    var r = rows.find(function (x) { return x.slug === state.open; });
    if (!r) return '';
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    return '<section class="detail" aria-label="Protocol detail">' +
      '<button type="button" class="close" id="close">Close</button>' +
      '<h2>#' + r.rank + ' ' + esc(r.name) + '</h2>' +
      '<div class="muted">' + esc(r.category) + ' · ' + esc(r.chains.join(', ')) + (r.versioned ? ' · versioned name' : '') + '</div>' +
      '<div class="grid">' +
      kv('Implied value (mid)', money(r.implied_value_usd)) +
      kv('Range low', money(r.implied_low_usd)) +
      kv('Range high', money(r.implied_high_usd)) +
      kv('TVL', money(r.tvl_usd)) +
      kv('7d TVL change', pct(r.change_7d)) +
      kv('Age since listing', age(r.age_days)) +
      kv('Multiple', mult(r.model.fdv_multiple)) +
      kv('Growth factor', mult(r.model.growth_multiplier)) +
      kv('Maturity factor', mult(r.model.maturity_multiplier)) +
      '</div>' +
      '<div class="formula">implied = TVL × multiple × growth × maturity\n = ' + money(r.tvl_usd) + ' × ' + mult(r.model.fdv_multiple) + ' × ' + mult(r.model.growth_multiplier) + ' × ' + mult(r.model.maturity_multiplier) + '\n = ' + money(r.implied_value_usd) + '</div>' +
      '<h3>Farm plan</h3><ol class="plan">' + steps + '</ol></section>';
  }

  function kv(label, value) {
    return '<div class="kv"><span>' + esc(label) + '</span><b>' + esc(value) + '</b></div>';
  }

  function liveView() {
    var list = DATA.live.map(function (l) {
      return '<tr><td>' + esc(l.name) + '<div class="muted">' + esc(l.category) + '</div></td>' +
        '<td class="num">' + money(l.mcap_usd) + '</td><td class="num">' + money(l.tvl_usd) + '</td>' +
        '<td class="num">' + mult(l.mcap_to_tvl) + '</td><td class="num">' + pct(l.change_7d) + '</td></tr>';
    }).join('');
    return '<p class="lede">Protocols that already record a token. Their market value is the market\'s own figure, shown here as the comparables that set the multiple. They are not on the board.</p>' +
      '<div class="table-wrap"><table><thead><tr><th>Protocol</th><th class="num">Market cap</th><th class="num">TVL</th><th class="num">Mcap / TVL</th><th class="num">7d TVL</th></tr></thead><tbody>' + list + '</tbody></table></div>';
  }

  function methodView() {
    var cats = DATA.categories.slice().sort(function (a, b) { return b.live_n - a.live_n; }).map(function (c) {
      return '<tr><td>' + esc(c.category) + '</td><td class="num">' + c.live_n + '</td><td class="num">' + (c.raw_median === null ? 'n/a' : mult(c.raw_median)) + '</td><td class="num">' + mult(c.multiple) + '</td></tr>';
    }).join('');
    var m = DATA.model;
    return '<p class="lede">Model ' + esc(DATA.model_version) + '. Every constant below is in the entry\'s model.ts. Snapshot ' + esc(DATA.source) + '.</p>' +
      '<div class="grid">' +
      kv('Global multiple', mult(DATA.global_multiple)) +
      kv('Growth weight', String(m.growth_weight)) +
      kv('Growth clamp', m.growth_floor + '% to +' + m.growth_cap + '%') +
      kv('Maturity', m.maturity_floor + ' + ' + m.maturity_range + ' × age / ' + m.maturity_days + 'd') +
      kv('Shrink to global (k)', String(m.shrink_k)) +
      kv('Watchlist', String(DATA.watchlist_size) + ' protocols') +
      '</div>' +
      '<h3>Category multiples (median market cap / TVL of live tokens, shrunk toward global)</h3>' +
      '<div class="table-wrap"><table><thead><tr><th>Category</th><th class="num">Live tokens</th><th class="num">Raw median</th><th class="num">Used</th></tr></thead><tbody>' + cats + '</tbody></table></div>' +
      '<h3>Excluded from the board</h3><ul>' + DATA.excluded.map(function (x) { return '<li>' + esc(x.reason) + ': ' + x.count + '</li>'; }).join('') + '</ul>' +
      '<p class="muted">Reading this board: a high implied value means a large TVL, a multiple the category\'s live tokens support, and recent growth. It says nothing about whether or when a token is issued.</p>';
  }

  // Deep links: #view=board|live|method, #cat=<category>, #watch=1, #q=<text>, #open=<slug>.
  function readHash() {
    var h = (location.hash || '').replace(/^#/, '');
    if (!h) return;
    h.split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i < 0) return;
      var k = decodeURIComponent(kv.slice(0, i)), v = decodeURIComponent(kv.slice(i + 1));
      if (k === 'view') state.view = v;
      else if (k === 'cat') state.category = v;
      else if (k === 'watch') state.watchOnly = v === '1';
      else if (k === 'q') state.q = v;
      else if (k === 'open') state.open = v;
    });
  }

  function render() {
    var main = '';
    if (state.view === 'board') main = boardView();
    else if (state.view === 'live') main = liveView();
    else main = methodView();
    app.innerHTML = main;
    app.setAttribute('aria-busy', 'false');
    document.querySelectorAll('[data-view]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-view') === state.view));
    });
    bind();
  }

  function bind() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function (e) {
      state.q = e.target.value;
      var caret = e.target.selectionStart;
      render();
      var again = document.getElementById('q');
      if (again) { again.focus(); again.setSelectionRange(caret, caret); }
    });
    var w = document.getElementById('watch');
    if (w) w.addEventListener('click', function () { state.watchOnly = !state.watchOnly; render(); });
    document.querySelectorAll('[data-cat]').forEach(function (b) {
      b.addEventListener('click', function () { state.category = b.getAttribute('data-cat'); render(); });
    });
    document.querySelectorAll('[data-sort]').forEach(function (b) {
      b.addEventListener('click', function () {
        var key = b.getAttribute('data-sort');
        if (state.sort === key) state.dir = -state.dir;
        else { state.sort = key; state.dir = key === 'rank' ? 1 : -1; }
        render();
      });
    });
    document.querySelectorAll('tbody tr[data-slug]').forEach(function (tr) {
      var open = function () { state.open = tr.getAttribute('data-slug'); render(); var d = document.querySelector('.detail'); if (d) d.scrollIntoView({ block: 'nearest' }); };
      tr.addEventListener('click', open);
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    });
    var c = document.getElementById('close');
    if (c) c.addEventListener('click', function () { state.open = null; render(); });
  }

  document.querySelectorAll('[data-view]').forEach(function (b) {
    b.addEventListener('click', function () { state.view = b.getAttribute('data-view'); render(); });
  });

  readHash();
  render();
})();
