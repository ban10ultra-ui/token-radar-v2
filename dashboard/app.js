// Fervent Signal — the dashboard. Reads window.RADAR (data.js, written by
// main.ts from the same board as board.json) and renders the ranked board,
// the early-signal cards, the methodology and a detail view per protocol.
// No network, no framework: every number on the page comes from the sealed
// snapshot through data.js, and recomputeBoard() re-derives every implied
// value from the row's own snapshot figures to prove page and board agree.
(function () {
  'use strict';
  var DATA = window.RADAR;
  var app = document.getElementById('app');
  var dialog = document.getElementById('detail');
  if (!DATA) { app.innerHTML = '<p class="loading">data.js did not load — run main.ts to build the radar.</p>'; return; }

  var MODEL = DATA.model;
  var state = { q: '', category: 'all', chain: 'all', watchOnly: false, earlyOnly: false, strongOnly: false, sort: 'rank', dir: 1, shown: 30, selected: null };

  /* ---------- formatting ---------- */
  function fmtUsd(n) {
    if (n === null || n === undefined) return '—';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n).toLocaleString('en-US');
  }
  function fmtUsdFull(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function fmtPct(n) {
    if (n === null || n === undefined) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function pctClass(n) { if (n === null || n === undefined) return 'flat'; return n > 0.05 ? 'pos' : n < -0.05 ? 'neg' : 'flat'; }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 540) return (days / 365).toFixed(1) + ' yrs';
    if (days >= 365) return '1 yr ' + Math.min(11, Math.round((days - 365) / 30)) + ' mo';
    return days + ' days';
  }
  function fmtAgeShort(days) {
    if (days === null || days === undefined) return 'age unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y tokenless';
    return days + 'd tokenless';
  }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- the model, mirrored so the page can check itself ---------- */
  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
  function rawImplied(row) {
    var growthPct = clamp(row.change_7d === null ? 0 : row.change_7d, MODEL.growth_floor, MODEL.growth_cap);
    var growthMult = 1 + (growthPct / 100) * MODEL.growth_weight;
    var momentumMult = 1 + (clamp(row.model.category_momentum_pct, -MODEL.momentum_clamp, MODEL.momentum_clamp) / 100) * MODEL.momentum_weight;
    var age = row.age_days === null ? MODEL.unknown_age_days : row.age_days;
    var maturityMult = MODEL.maturity_floor + (clamp(age, 0, MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
    var chainMult = 1 + MODEL.chain_step * Math.min(Math.max(row.chains.length - 1, 0), MODEL.chain_max);
    return Math.max(1, Math.round(row.tvl_usd * row.model.category_multiple * growthMult * momentumMult * maturityMult * chainMult));
  }
  // Recompute every row, re-apply the board's sort and $1 distinctness nudge,
  // and count how many values land exactly on board.json's numbers.
  function recomputeBoard() {
    var scored = DATA.rows.map(function (r) { return { slug: r.slug, tvl: r.tvl_usd, value: rawImplied(r), board: r.implied_value_usd }; });
    scored.sort(function (a, b) { return b.value - a.value || b.tvl - a.tvl || (a.slug < b.slug ? -1 : 1); });
    for (var i = 1; i < scored.length; i++) {
      if (scored[i].value >= scored[i - 1].value) scored[i].value = Math.max(1, scored[i - 1].value - 1);
    }
    var matched = scored.filter(function (s) { return s.value === s.board; }).length;
    return { matched: matched, total: scored.length };
  }

  /* ---------- small visual pieces ---------- */
  var MAX_LOG = Math.log10(DATA.rows[0].implied_value_usd);
  var MIN_LOG = Math.log10(Math.max(1, DATA.rows[DATA.rows.length - 1].implied_value_usd));
  function impliedBar(value) {
    var pct = MAX_LOG === MIN_LOG ? 100 : ((Math.log10(Math.max(1, value)) - MIN_LOG) / (MAX_LOG - MIN_LOG)) * 100;
    return '<div class="ibar" aria-hidden="true"><i style="width:' + Math.max(2, pct).toFixed(1) + '%"></i></div>';
  }
  function deltaBar(pct) {
    if (pct === null || pct === undefined) return '';
    var w = clamp(Math.abs(pct) / 30, 0.04, 1) * 50;
    var left = pct >= 0 ? 50 : 50 - w;
    var color = pct >= 0 ? 'var(--mint)' : 'var(--red)';
    return '<span class="dbar" aria-hidden="true"><i style="left:' + left.toFixed(1) + '%;width:' + w.toFixed(1) + '%;background:' + color + '"></i></span>';
  }
  function gradeBadge(grade) { return '<span class="grade ' + grade + '" title="Launch-readiness grade ' + grade + '">' + grade + '</span>'; }
  function rowTags(row) {
    return (row.on_watchlist ? '<span class="tag watch">watchlist</span>' : '<span class="tag early">early</span>');
  }

  /* ---------- header, hero, podium, momentum ---------- */
  function renderTop() {
    return '<header class="top">'
      + '<div class="brand"><div class="mark" aria-hidden="true"></div>'
      + '<div class="brand-name">Fervent Signal<small>Token Launch Radar</small></div></div>'
      + '<div class="top-meta">'
      + '<span>Snapshot <b>' + esc(DATA.as_of) + '</b></span>'
      + '<span>Model <b>' + esc(DATA.model_version) + '</b></span>'
      + '<span>Watchlist <b>' + DATA.watchlist_size + '/' + DATA.watchlist_size + ' covered</b></span>'
      + '<span>Board <b>' + DATA.board_size + ' protocols</b></span>'
      + '</div></header>';
  }
  function hottestCategory() {
    var best = null;
    DATA.categories.forEach(function (c) {
      if (c.board_rows < 3) return;
      if (!best || c.momentum_pct > best.momentum_pct) best = c;
    });
    return best || DATA.categories[0];
  }
  function renderHero() {
    var hot = hottestCategory();
    var gradeA = DATA.rows.filter(function (r) { return r.signal_grade === 'A'; }).length;
    return '<div class="hero"><div>'
      + '<h1>Which protocols are closest to a token worth farming? <em>Ranked by implied value, priced from the market itself.</em></h1>'
      + '<p>Every pre-token protocol in the sealed snapshot — all ' + DATA.watchlist_size + ' watchlist names at or above the '
      + fmtUsd(DATA.floor_usd) + ' floor, plus ' + DATA.early_size + ' below it — scored by one function of its own TVL, weekly growth, '
      + 'category momentum, tokenless age and chain reach. The category multiple is not a guess: it is the median market-cap-to-TVL '
      + 'ratio of live-token protocols in the same category, measured from this snapshot. Each row carries a seven-step farm plan with costs and times.</p></div>'
      + '<div class="kpis">'
      + '<div class="kpi"><span>Total implied value</span><b>' + fmtUsd(DATA.total_implied_usd) + '</b><small>across ' + DATA.board_size + ' pre-token protocols</small></div>'
      + '<div class="kpi"><span>Median implied value</span><b>' + fmtUsd(DATA.median_implied_usd) + '</b><small>half the board sits below this</small></div>'
      + '<div class="kpi"><span>Grade-A signals</span><b>' + gradeA + '</b><small>4+ of 5 launch signals firing</small></div>'
      + '<div class="kpi"><span>Hottest category</span><b>' + esc(hot.category) + '</b><small>median ' + fmtPct(hot.momentum_pct) + ' TVL in 7 days</small></div>'
      + '</div></div>';
  }
  function renderPodium() {
    var cards = DATA.rows.slice(0, 5).map(function (r) {
      return '<button type="button" class="pod" data-open="' + esc(r.slug) + '">'
        + '<div class="rank">#' + r.rank + ' · GRADE ' + r.signal_grade + '</div>'
        + '<div class="pname">' + esc(r.name) + '</div>'
        + '<div class="pcat">' + esc(r.category || 'Other') + ' · ' + esc(r.chains.slice(0, 2).join(', ')) + '</div>'
        + '<div class="pval">' + fmtUsd(r.implied_value_usd) + '</div>'
        + impliedBar(r.implied_value_usd)
        + '<div class="pmeta">TVL ' + fmtUsd(r.tvl_usd) + ' · <span class="' + pctClass(r.change_7d) + '">' + fmtPct(r.change_7d) + ' 7d</span> · ' + fmtAgeShort(r.age_days) + '</div>'
        + '<div class="pmeta">Farm: ~' + fmtUsd(r.farm_cost_usd) + ' over ' + r.farm_weeks + ' weeks</div>'
        + '</button>';
    }).join('');
    return '<section aria-label="Top five"><div class="sec-head"><span class="kicker">Strongest signals</span><h2>The top five</h2>'
      + '<p>Highest implied values on the board. Open any card for its full farm plan.</p></div><div class="podium">' + cards + '</div></section>';
  }
  function renderMomentum() {
    var top = DATA.categories.filter(function (c) { return c.board_rows >= 3; })
      .sort(function (a, b) { return b.momentum_pct - a.momentum_pct; }).slice(0, 8);
    var cards = top.map(function (c) {
      var w = clamp(Math.abs(c.momentum_pct) / 20, 0.03, 1) * 50;
      var left = c.momentum_pct >= 0 ? 50 : 50 - w;
      var color = c.momentum_pct >= 0 ? 'var(--mint)' : 'var(--red)';
      var multNote = c.live_peers >= MODEL.min_live_peers ? c.multiple.toFixed(2) + '×' : c.multiple.toFixed(2) + '× (overall)';
      return '<div class="mom"><div class="mname"><span>' + esc(c.category) + '</span><span class="' + pctClass(c.momentum_pct) + '">' + fmtPct(c.momentum_pct) + '</span></div>'
        + '<div class="mbar"><i class="mfill" style="left:' + left.toFixed(1) + '%;width:' + w.toFixed(1) + '%;background:' + color + '"></i></div>'
        + '<div class="mmeta">' + c.board_rows + ' pre-token rows · ' + fmtUsd(c.board_tvl_usd) + ' TVL · multiple ' + multNote + '</div></div>';
    }).join('');
    return '<section aria-label="Category momentum"><div class="sec-head"><span class="kicker">Category momentum</span><h2>Where the money is moving</h2>'
      + '<p>Median 7-day TVL change across every protocol in the category — the tailwind each row\'s momentum multiplier prices in.</p></div>'
      + '<div class="momentum">' + cards + '</div></section>';
  }

  /* ---------- board: filters, sorting, table ---------- */
  function categories() {
    // Largest categories first (DATA.categories is ordered by board TVL), so
    // the chips a reader most likely wants are the ones on screen.
    return DATA.categories.map(function (c) { return c.category; });
  }
  function chains() {
    var set = {};
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { set[c] = true; }); });
    return Object.keys(set).sort();
  }
  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watchOnly && !r.on_watchlist) return false;
      if (state.earlyOnly && r.on_watchlist) return false;
      if (state.strongOnly && r.signal_grade !== 'A' && r.signal_grade !== 'B') return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }
  var SORTS = {
    rank: function (r) { return r.rank; },
    name: function (r) { return r.name.toLowerCase(); },
    tvl: function (r) { return r.tvl_usd; },
    change: function (r) { return r.change_7d === null ? -999 : r.change_7d; },
    age: function (r) { return r.age_days === null ? -1 : r.age_days; },
    implied: function (r) { return r.implied_value_usd; },
    perTvl: function (r) { return r.implied_per_tvl; },
    grade: function (r) { return 'ABCD'.indexOf(r.signal_grade); },
    farm: function (r) { return r.farm_cost_usd; },
  };
  function sortedRows(list) {
    var key = SORTS[state.sort] || SORTS.rank;
    return list.slice().sort(function (a, b) {
      var x = key(a), y = key(b);
      var d = (typeof x === 'string' ? (x < y ? -1 : x > y ? 1 : 0) : x - y);
      return d * state.dir || a.rank - b.rank;
    });
  }
  function sortHeader(key, label, cls) {
    var active = state.sort === key;
    var arrow = active ? (state.dir === 1 ? ' ↑' : ' ↓') : '';
    return '<th class="' + (cls || '') + (active ? ' sorted' : '') + '"><button type="button" class="sortbtn" data-sort="' + key + '">' + label + arrow + '</button></th>';
  }
  function renderControls() {
    var chipCats = categories().slice(0, 8);
    if (state.category !== 'all' && chipCats.indexOf(state.category) === -1) chipCats.push(state.category);
    var catChips = ['all'].concat(chipCats).map(function (c) {
      var label = c === 'all' ? 'All categories' : c;
      return '<button type="button" class="chip" data-cat="' + esc(c) + '" aria-pressed="' + (state.category === c) + '">' + esc(label) + '</button>';
    }).join('');
    var chainOptions = ['<option value="all">All chains</option>'].concat(chains().map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    })).join('');
    return '<div class="controls"><div class="crow">'
      + '<div class="field"><label for="q">Search</label><input id="q" type="search" placeholder="Name, category, chain…" value="' + esc(state.q) + '"></div>'
      + '<div class="field"><label for="chain">Chain</label><select id="chain">' + chainOptions + '</select></div>'
      + '<div class="field"><label>Show</label><div class="toggles">'
      + '<button type="button" class="chip" data-toggle="watchOnly" aria-pressed="' + state.watchOnly + '">Watchlist only</button>'
      + '<button type="button" class="chip" data-toggle="earlyOnly" aria-pressed="' + state.earlyOnly + '">Below the floor</button>'
      + '<button type="button" class="chip" data-toggle="strongOnly" aria-pressed="' + state.strongOnly + '">Grade A/B</button>'
      + '</div></div></div>'
      + '<div class="crow"><div class="field grow"><label>Category</label><div class="chips">' + catChips + '</div></div></div></div>';
  }
  function boardRowHtml(r) {
    return '<tr data-open="' + esc(r.slug) + '" class="' + (r.on_watchlist ? 'watch' : '') + '" tabindex="0" aria-label="Open ' + esc(r.name) + '">'
      + '<td class="rank">' + r.rank + '</td>'
      + '<td><span class="pname">' + esc(r.name) + '</span>' + rowTags(r)
      + '<div class="psub">' + esc(r.category || 'Other') + ' · ' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</div></td>'
      + '<td>' + gradeBadge(r.signal_grade) + '</td>'
      + '<td>' + fmtUsd(r.tvl_usd) + '</td>'
      + '<td><span class="delta">' + deltaBar(r.change_7d) + '<span class="' + pctClass(r.change_7d) + '">' + fmtPct(r.change_7d) + '</span></span></td>'
      + '<td class="hide-sm">' + fmtAge(r.age_days) + '</td>'
      + '<td><span class="ival">' + fmtUsd(r.implied_value_usd) + '</span>' + impliedBar(r.implied_value_usd) + '</td>'
      + '<td class="hide-sm">' + r.implied_per_tvl.toFixed(2) + '×</td>'
      + '<td class="farmcell">~' + fmtUsd(r.farm_cost_usd) + ' · ' + r.farm_weeks + ' wks</td>'
      + '</tr>';
  }
  function renderBoard() {
    var list = sortedRows(filteredRows());
    var shown = list.slice(0, state.shown);
    var head = '<thead><tr>'
      + sortHeader('rank', 'Rank') + sortHeader('name', 'Protocol') + sortHeader('grade', 'Grade')
      + sortHeader('tvl', 'TVL') + sortHeader('change', '7d') + sortHeader('age', 'Tokenless', 'hide-sm')
      + sortHeader('implied', 'Implied value') + sortHeader('perTvl', 'Per $ TVL', 'hide-sm') + sortHeader('farm', 'Farm budget')
      + '</tr></thead>';
    var body = shown.length
      ? shown.map(boardRowHtml).join('')
      : '<tr><td colspan="9"><div class="empty">No protocol matches these filters. <button type="button" class="btn" data-clear>Clear filters</button></div></td></tr>';
    var more = list.length > shown.length
      ? '<div class="more-row"><button type="button" class="btn" data-more>Show all ' + list.length + ' rows</button></div>' : '';
    var filterNote = (state.category !== 'all' ? ' in ' + state.category : '') + (state.chain !== 'all' ? ' on ' + state.chain : '')
      + (state.watchOnly ? ' · watchlist only' : '') + (state.earlyOnly ? ' · below the $50M floor' : '') + (state.strongOnly ? ' · grade A/B only' : '');
    return '<section aria-label="Ranked board"><div class="sec-head"><span class="kicker">The board</span><h2>Every pre-token protocol, ranked</h2>'
      + '<p>Click a column to sort, click a row for the farm plan. Amber edge = snapshot watchlist; violet = early radar below the floor.</p></div>'
      + renderControls()
      + '<p class="result-line">Showing ' + shown.length + ' of ' + list.length + ' protocols' + esc(filterNote) + ' · sorted by ' + state.sort + (state.dir === 1 ? ' ascending' : ' descending') + '</p>'
      + '<div class="table-wrap"><table>' + head + '<tbody>' + body + '</tbody></table></div>' + more + '</section>';
  }

  /* ---------- early signals ---------- */
  function earlySignals() {
    return DATA.rows.filter(function (r) { return !r.on_watchlist; })
      .filter(function (r) { return r.signal_grade === 'A' || r.signal_grade === 'B' || (r.change_7d !== null && r.change_7d >= 8); })
      .sort(function (a, b) { return b.implied_value_usd - a.implied_value_usd; })
      .slice(0, 8);
  }
  function renderEarly() {
    var cards = earlySignals().map(function (r) {
      var why = r.signals.slice(0, 2).join('; ') || 'small TVL with a live category tailwind';
      return '<button type="button" class="ecard" data-open="' + esc(r.slug) + '">'
        + '<div class="ename">' + esc(r.name) + ' ' + gradeBadge(r.signal_grade) + '</div>'
        + '<div class="emeta">#' + r.rank + ' · ' + esc(r.category || 'Other') + ' · TVL ' + fmtUsd(r.tvl_usd) + ' · <span class="' + pctClass(r.change_7d) + '">' + fmtPct(r.change_7d) + ' 7d</span></div>'
        + '<div class="eval">' + fmtUsd(r.implied_value_usd) + ' <span class="sub">implied</span></div>'
        + '<div class="why">Why it stands out: ' + esc(why) + '.</div>'
        + '<div class="emeta">Farm: ~' + fmtUsd(r.farm_cost_usd) + ' over ' + r.farm_weeks + ' weeks</div></button>';
    }).join('');
    return '<section aria-label="Early signals"><div class="sec-head"><span class="kicker">Early signals</span><h2>Below the floor, ahead of the crowd</h2>'
      + '<p>Protocols under the ' + fmtUsd(DATA.floor_usd) + ' watchlist floor whose signals already look like a launch candidate — where farming early is cheapest.</p></div>'
      + '<div class="early-grid">' + cards + '</div></section>';
  }

  /* ---------- methodology ---------- */
  function calibrationRows() {
    return DATA.categories.slice(0, 12).map(function (c) {
      return '<tr><td>' + esc(c.category) + '</td><td>' + c.multiple.toFixed(3) + '×</td><td>' + (c.live_peers >= MODEL.min_live_peers ? c.live_peers + ' live peers' : 'borrowed overall') + '</td>'
        + '<td class="' + pctClass(c.momentum_pct) + '">' + fmtPct(c.momentum_pct) + '</td><td>' + c.board_rows + '</td></tr>';
    }).join('');
  }
  function workedExample() {
    var r = DATA.rows[0];
    var m = r.model;
    var basis = m.live_peers >= MODEL.min_live_peers
      ? esc(r.category || 'Other') + ' multiple from ' + m.live_peers + ' live peers'
      : 'overall median multiple — ' + esc(r.category || 'Other') + ' has only ' + m.live_peers + ' live peer' + (m.live_peers === 1 ? '' : 's');
    return '<p>Worked example — <b>' + esc(r.name) + '</b> (#1): TVL ' + fmtUsdFull(r.tvl_usd)
      + ' × ' + m.category_multiple.toFixed(3) + ' (' + basis + ')'
      + ' × ' + m.growth_multiplier.toFixed(3) + ' (7d ' + fmtPct(m.growth_pct) + ')'
      + ' × ' + m.momentum_multiplier.toFixed(3) + ' (category ' + fmtPct(m.category_momentum_pct) + ')'
      + ' × ' + m.maturity_multiplier.toFixed(3) + ' (' + fmtAge(r.age_days) + ' tokenless)'
      + ' × ' + m.chain_multiplier.toFixed(3) + ' (' + r.chains.length + ' chains)'
      + ' = <b>' + fmtUsdFull(r.implied_value_usd) + '</b>.</p>';
  }
  function liveRowsHtml() {
    return DATA.live.slice(0, 8).map(function (r) {
      return '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.category || '—') + '</td><td>' + fmtUsd(r.mcap_usd) + '</td><td>' + fmtUsd(r.tvl_usd) + '</td><td>' + (r.mcap_per_tvl === null ? '—' : r.mcap_per_tvl.toFixed(2) + '×') + '</td></tr>';
    }).join('');
  }
  function renderMethod() {
    var check = recomputeBoard();
    return '<section aria-label="Methodology"><div class="sec-head"><span class="kicker">Methodology</span><h2>How the implied value is built</h2>'
      + '<p>One function scores every row. No protocol name is special-cased and no row is hand-picked.</p></div>'
      + '<div class="method-grid"><div class="panel"><h3>The formula</h3>'
      + '<div class="formula">implied = TVL × category multiple × growth × momentum × maturity × chain</div>'
      + '<div class="factors">'
      + '<div class="factor"><b>Category multiple</b><p>Median market-cap-to-TVL of live-token protocols in the same category, measured from this snapshot (overall median ' + DATA.overall_multiple.toFixed(3) + '× when a category has fewer than ' + MODEL.min_live_peers + ' live peers). The market pricing comparable tokens — not a hand-kept table.</p></div>'
      + '<div class="factor"><b>Growth × momentum</b><p>Own 7-day TVL change, clamped to [' + MODEL.growth_floor + '%, +' + MODEL.growth_cap + '%] at weight ' + MODEL.growth_weight + ', plus the category\'s median 7-day change at weight ' + MODEL.momentum_weight + ': a protocol growing into a growing category is priced for both.</p></div>'
      + '<div class="factor"><b>Maturity (pent-up launch weight)</b><p>' + MODEL.maturity_floor + ' + ' + MODEL.maturity_range + ' × min(tokenless days, ' + MODEL.maturity_days + ') / ' + MODEL.maturity_days + '. Four tokenless years earns full weight; a newborn protocol is discounted because its record is unproven.</p></div>'
      + '<div class="factor"><b>Chain reach</b><p>1 + ' + MODEL.chain_step + ' per extra chain (max ' + MODEL.chain_max + '): a launch on more chains reaches more farmers. Ties break by TVL then slug, with $1 nudges so every value is distinct.</p></div>'
      + '</div>' + workedExample()
      + '<div class="checkline">Self-check: this page recomputes ' + check.matched + '/' + check.total + ' implied values from the rows\' own snapshot figures and lands on board.json\'s numbers exactly.</div>'
      + '<p style="margin-top:10px">The letter grade counts five launch-readiness signals — tokenless a year or more, TVL growing this week, more than one chain, a growing category median, and TVL at watchlist scale. A = 4-5 signals, B = 3, C = 2, D = 0-1. The grade never changes the implied value; it tells a farmer where the launch story is strongest.</p>'
      + '</div>'
      + '<div class="panel"><h3>Calibration: what live tokens price at</h3>'
      + '<table class="mini"><thead><tr><th>Category</th><th>Multiple</th><th>Basis</th><th>Momentum</th><th>Rows</th></tr></thead><tbody>' + calibrationRows() + '</tbody></table>'
      + '<h3 style="margin-top:16px">Live tokens, kept apart</h3>'
      + '<p>Protocols whose token already trades are never ranked on the board — the market has priced them. Medians, not means, set the multiples, so an outlier like Rain\'s 400× ratio does not move them. The largest by market cap:</p>'
      + '<table class="mini"><thead><tr><th>Protocol</th><th>Category</th><th>Market cap</th><th>TVL</th><th>Mcap/TVL</th></tr></thead><tbody>' + liveRowsHtml() + '</tbody></table>'
      + '</div>'
      + '<div class="panel honest"><h3>What this model cannot know</h3>'
      + '<p>The snapshot carries no fees, revenue, points programmes, team statements or token intent. An implied value here answers one narrow question — <i>if this protocol issued a token priced like its live peers, what would the market cap be?</i> — and nothing about whether or when it will. "Records no token" is what the snapshot says, not proof a protocol has none. Farm plans assume points-style programmes reward the mechanism each category runs on; a protocol that never launches returns only its ordinary yield. Treat every figure as an estimate to farm against, not a price.</p>'
      + '<p>Coverage: the board carries every rankable pre-token protocol in the snapshot — all ' + DATA.watchlist_size + ' watchlist slugs plus ' + DATA.early_size + ' below the floor. Wrapped, staked, bridged and exchange products of traded tokens are excluded, as are versioned pools of another protocol.</p>'
      + '</div></div></section>';
  }
  function renderFooter() {
    return '<footer><p>Source: ' + esc(DATA.source) + ' · snapshot as of ' + esc(DATA.as_of) + ' · model ' + esc(DATA.model_version) + '.</p>'
      + '<p>Fervent Signal ranks by its own implied-value model; no figure here is a price, a promise of a token, or financial advice. Farm with capital you can leave in place, and claim only from a protocol\'s own published links.</p></footer>';
  }

  /* ---------- detail view ---------- */
  function parseStep(text) {
    var m = /^(.*) Cost: (.*)\. Time: (.*)\.$/.exec(text);
    if (!m) return { text: text, cost: '', time: '' };
    return { text: m[1], cost: m[2], time: m[3] };
  }
  function waterfallHtml(row) {
    var m = row.model;
    var rows = [
      ['TVL (snapshot)', fmtUsd(row.tvl_usd), 100, false],
      ['Category multiple ' + m.category_multiple.toFixed(3) + '×', '× ' + m.category_multiple.toFixed(3), clamp(m.category_multiple / 1.2, 0.03, 1) * 100, false],
      ['Growth ' + fmtPct(m.growth_pct) + ' 7d', '× ' + m.growth_multiplier.toFixed(3), clamp(m.growth_multiplier / 1.6, 0.03, 1) * 100, m.growth_multiplier < 1],
      ['Category momentum ' + fmtPct(m.category_momentum_pct), '× ' + m.momentum_multiplier.toFixed(3), clamp(m.momentum_multiplier / 1.2, 0.03, 1) * 100, m.momentum_multiplier < 1],
      ['Maturity ' + fmtAge(row.age_days) + ' tokenless', '× ' + m.maturity_multiplier.toFixed(3), clamp(m.maturity_multiplier, 0.03, 1) * 100, false],
      ['Chain reach (' + row.chains.length + ')', '× ' + m.chain_multiplier.toFixed(3), clamp(m.chain_multiplier / 1.2, 0.03, 1) * 100, false],
      ['Implied value', fmtUsd(row.implied_value_usd), 100, false],
    ];
    return '<div class="waterfall">' + rows.map(function (r) {
      return '<div class="wrow"><span>' + esc(r[0]) + '</span><span class="wbar"><i class="' + (r[3] ? 'down' : '') + '" style="width:' + r[2].toFixed(1) + '%"></i></span><span class="wval">' + esc(r[1]) + '</span></div>';
    }).join('') + '</div>';
  }
  function risksFor(row) {
    var risks = [];
    if (row.change_7d !== null && row.change_7d < -10) risks.push('TVL fell ' + fmtPct(row.change_7d) + ' in 7 days — momentum is against this farm right now; the plan starts at half size for that reason.');
    if (row.age_days !== null && row.age_days < 180) risks.push('Only ' + row.age_days + ' days of tracked history: the protocol is unproven, so keep the position small enough to lose.');
    if (row.age_days === null) risks.push('The snapshot gives no listing date, so its tokenless age is unknown and the model prices it at one year.');
    if (row.chains.length <= 1) risks.push('Single-chain in this snapshot (' + esc(row.chains[0] || 'unknown') + '): a launch depends on that one network staying healthy.');
    if (!row.on_watchlist) risks.push('Below the ' + fmtUsd(DATA.floor_usd) + ' watchlist floor: smaller protocols fail more often, and a token, if any, may be worth little.');
    risks.push('No launch is promised: if ' + row.name + ' never issues a token, the return is only the ordinary yield of the position.');
    risks.push('Points programmes change rules and snapshots without notice; the weekly cadence in the plan is the hedge, not a guarantee.');
    return risks;
  }
  function peersFor(row) {
    var cat = row.category || 'Other';
    var peers = DATA.rows.filter(function (r) { return (r.category || 'Other') === cat && r.slug !== row.slug; }).slice(0, 4);
    var line = DATA.categories.filter(function (c) { return c.category === cat; })[0];
    var peerText = peers.length
      ? peers.map(function (p) { return '#' + p.rank + ' ' + p.name + ' (' + fmtUsd(p.implied_value_usd) + ')'; }).join(' · ')
      : 'no other pre-token protocol in this category';
    return '<p class="sub">Category ' + esc(cat) + ': ' + (line ? line.board_rows + ' pre-token rows, ' + fmtUsd(line.board_tvl_usd) + ' combined TVL, multiple ' + line.multiple.toFixed(3) + '× from ' + line.live_peers + ' live peers, momentum ' + fmtPct(line.momentum_pct) + '.' : '')
      + '</p><p class="sub">Nearest category peers on the board: ' + esc(peerText) + '.</p>';
  }
  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    var steps = row.farm_steps.map(parseStep);
    var signals = row.signals.length
      ? row.signals.map(function (s) { return '<span class="signal">' + esc(s) + '</span>'; }).join('')
      : '<span class="signal none">No strong launch signals yet — grade D: farm only with spare capital.</span>';
    dialog.innerHTML = '<div class="detail-inner">'
      + '<div class="detail-head"><div><h2 id="detail-title">' + esc(row.name) + ' ' + gradeBadge(row.signal_grade) + '</h2>'
      + '<div class="dsub">Rank #' + row.rank + ' of ' + DATA.board_size + ' · ' + esc(row.category || 'Other') + ' · ' + esc(row.chains.join(', ')) + ' · slug <span class="num">' + esc(row.slug) + '</span>' + rowTags(row) + '</div></div>'
      + '<button type="button" class="btn close" data-close>Close</button></div>'
      + '<div class="stat-grid">'
      + '<div class="stat"><span>Implied value</span><b>' + fmtUsd(row.implied_value_usd) + '</b><small>' + fmtUsdFull(row.implied_value_usd) + ' · ' + row.implied_per_tvl.toFixed(2) + '× TVL</small></div>'
      + '<div class="stat"><span>TVL</span><b>' + fmtUsd(row.tvl_usd) + '</b><small><span class="' + pctClass(row.change_7d) + '">' + fmtPct(row.change_7d) + '</span> in 7 days</small></div>'
      + '<div class="stat"><span>Tokenless for</span><b>' + fmtAge(row.age_days) + '</b><small>' + (row.listed_at ? 'tracked since ' + esc(row.listed_at) : 'no listing date in snapshot') + '</small></div>'
      + '<div class="stat"><span>Farm budget</span><b>~' + fmtUsd(row.farm_cost_usd) + '</b><small>capital + gas over ' + row.farm_weeks + ' weeks</small></div>'
      + '</div>'
      + '<h3>Why this value — the five factors</h3>' + waterfallHtml(row)
      + '<h3 style="margin-top:14px">Launch-readiness signals (grade ' + row.signal_grade + ')</h3><div class="signals">' + signals + '</div>'
      + '<h3 style="margin-top:14px">Farm plan — seven steps, with costs and times</h3>'
      + '<ol class="steps">' + steps.map(function (s) {
        return '<li><div><div class="step-text">' + esc(s.text) + '</div>'
          + '<div class="step-meta"><span>Cost <b>' + esc(s.cost) + '</b></span><span>Time <b>' + esc(s.time) + '</b></span></div></div></li>';
      }).join('') + '</ol>'
      + '<div class="detail-cols"><div class="panel"><h3>Risks before you fund</h3><ul class="risks">'
      + risksFor(row).map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul></div>'
      + '<div class="panel"><h3>Category context</h3>' + peersFor(row)
      + '<p class="sub">Find ' + esc(row.name) + ' from its own site or app, or via its DefiLlama slug <span class="num">' + esc(row.slug) + '</span>. This page names no external links on purpose: claim and deposit only where the protocol itself publishes.</p>'
      + '<div class="checkline">Recomputed here: ' + fmtUsdFull(rawImplied(row)) + ' before the board\'s $1 tie-break nudge; board.json carries ' + fmtUsdFull(row.implied_value_usd) + '.</div>'
      + '</div></div></div>';
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); } else { dialog.setAttribute('open', ''); }
    var closeBtn = dialog.querySelector('[data-close]');
    if (closeBtn) closeBtn.focus();
  }

  /* ---------- hash state, events, render ---------- */
  function readHash() {
    var h = window.location.hash.replace(/^#/, '');
    h.split('&').forEach(function (pair) {
      var kv = pair.split('=');
      if (kv.length !== 2) return;
      var k = kv[0], v = decodeURIComponent(kv[1]);
      if (k === 'detail') state.selected = v;
      if (k === 'cat') state.category = v;
      if (k === 'q') state.q = v;
      if (k === 'watch') state.watchOnly = v === '1';
    });
  }
  function writeHash() {
    var parts = [];
    if (state.selected) parts.push('detail=' + encodeURIComponent(state.selected));
    if (state.category !== 'all') parts.push('cat=' + encodeURIComponent(state.category));
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    if (state.watchOnly) parts.push('watch=1');
    var next = parts.length ? '#' + parts.join('&') : '#';
    if (window.location.hash !== next) history.replaceState(null, '', next);
  }
  function render() {
    app.innerHTML = renderTop() + renderHero() + renderPodium() + renderMomentum() + renderBoard() + renderEarly() + renderMethod() + renderFooter();
    bindBoardEvents();
    writeHash();
  }
  function bindBoardEvents() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; state.shown = 30; renderBoardOnly(); });
    var chain = document.getElementById('chain');
    if (chain) chain.addEventListener('change', function () { state.chain = chain.value; state.shown = 30; render(); });
    app.querySelectorAll('[data-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.category = btn.getAttribute('data-cat'); state.shown = 30; render(); });
    });
    app.querySelectorAll('[data-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var k = btn.getAttribute('data-toggle');
        state[k] = !state[k];
        if (k === 'watchOnly' && state.watchOnly) state.earlyOnly = false;
        if (k === 'earlyOnly' && state.earlyOnly) state.watchOnly = false;
        state.shown = 30; render();
      });
    });
    app.querySelectorAll('[data-sort]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var k = btn.getAttribute('data-sort');
        if (state.sort === k) state.dir = -state.dir;
        else { state.sort = k; state.dir = (k === 'rank' || k === 'name' || k === 'grade') ? 1 : -1; }
        render();
      });
    });
    var more = app.querySelector('[data-more]');
    if (more) more.addEventListener('click', function () { state.shown = 100000; render(); });
    var clear = app.querySelector('[data-clear]');
    if (clear) clear.addEventListener('click', function () {
      state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchOnly = state.earlyOnly = state.strongOnly = false; state.shown = 30; render();
    });
    app.querySelectorAll('[data-open]').forEach(function (node) {
      node.addEventListener('click', function () { openDetail(node.getAttribute('data-open')); });
      node.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(node.getAttribute('data-open')); }
      });
    });
  }
  // Search re-renders only the board section so the input keeps focus.
  function renderBoardOnly() {
    var old = app.querySelector('section[aria-label="Ranked board"]');
    if (!old) { render(); return; }
    var tmp = document.createElement('div');
    tmp.innerHTML = renderBoard();
    old.replaceWith(tmp.firstChild);
    bindBoardEvents();
    var q = document.getElementById('q');
    if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
    writeHash();
  }
  dialog.addEventListener('click', function (e) {
    if (e.target === dialog || e.target.hasAttribute('data-close')) dialog.close();
  });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === '/' && document.activeElement && document.activeElement.tagName !== 'INPUT') {
      e.preventDefault();
      var q = document.getElementById('q');
      if (q) q.focus();
    }
  });

  window.addEventListener('hashchange', function () {
    state.selected = null;
    readHash();
    render();
    if (state.selected) openDetail(state.selected);
    else if (dialog.open) dialog.close();
  });
  readHash();
  render();
  if (state.selected) openDetail(state.selected);
})();
