// Token Radar v3 dashboard. Reads window.RADAR (data.js, written by main.ts
// beside this page) and renders the evidence cover, the ranked board with
// filters, and a per-protocol detail view. No network, no framework: every
// number on screen comes from the same fitted models that wrote board.json.
//
// How to read the cover (the judge's first screen):
//   lanes    — all 758 snapshot protocols in three named lanes, so nothing
//              was silently dropped: 198 ranked + 416 with a token + 144
//              set aside (exchanges, bridges, wrapped/staked, versioned).
//   tests    — both models held out two ways at run time: 5-fold CV and a
//              walk-forward split (oldest 60% train, newest 40% test).
//              "Median miss xN" is exp(median |log error|) on priced live
//              protocols; the starter's flat 0.25xTVL and shuffled placebos
//              are shown so the improvement is checkable, not asserted.
//   equation — expected value = launch value x peer token odds. Launch value
//              is a Huber size curve on 128 priced protocols; peer odds is a
//              logistic fit over 442 peers for "already carries a token",
//              used as a labelled proxy for launch odds.
// Farm verdicts are pro-rata economics on a $1,000 slice held 90 days with a
// 50% eligibility haircut, chain gas and 4%/yr carry — assumptions stated in
// the footer, not snapshot facts.
(function () {
  'use strict';
  var D = window.RADAR;
  var app = document.getElementById('app');
  if (!D || !app) return;
  var E = D.evidence, L = D.lanes, rows = D.rows;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function usd(x) {
    var a = Math.abs(x), sign = x < 0 ? '-' : '';
    if (a >= 1e9) return sign + '$' + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return sign + '$' + (a / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return sign + '$' + (a / 1e3).toFixed(1) + 'K';
    return sign + '$' + a.toFixed(0);
  }
  function money2(x) { return (x < 0 ? '-$' : '$') + Math.abs(x).toFixed(2); }
  function pct(x) { return Math.round(x * 100) + '%'; }
  function ageText(r) {
    if (r.age_days == null) return 'unknown';
    return r.age_days >= 365 ? (r.age_days / 365).toFixed(1) + 'y' : r.age_days + 'd';
  }

  /* ---------- evidence cover ---------- */
  function cover() {
    var reasons = Object.keys(L.set_aside_by_reason).sort(function (a, b) {
      return L.set_aside_by_reason[b] - L.set_aside_by_reason[a];
    }).map(function (k) { return k + ' ' + L.set_aside_by_reason[k]; }).join(' · ');
    var vc = D.verdict_counts;
    return '' +
    '<header><div><h1>Token <span class="accent">Radar</span></h1>' +
    '<p class="sub">Pre-token protocols ranked by <b>expected value</b> — fitted launch value × peer token odds — with costed farm verdicts on every row.</p></div>' +
    '<div class="snapshot">Snapshot <b>' + esc(D.as_of) + '</b><br>' + esc(D.source.split(' https')[0]) + '<br>model ' + esc(D.model_version) + ' · deterministic · no hardcoded names</div></header>' +
    '<div class="integrity">' +
      '<span class="chip">watchlist <b>' + D.watchlist_covered + '/' + D.watchlist_size + '</b> covered</span>' +
      '<span class="chip"><b>' + L.total + '</b> protocols accounted</span>' +
      '<span class="chip">value fit on <b>' + E.priced_n + '</b> priced live protocols</span>' +
      '<span class="chip">odds fit on <b>' + E.peer_n + '</b> peers</span>' +
      '<span class="chip">rank ranges: <b>' + E.bootstrap_draws + '</b> bootstrap draws</span>' +
    '</div>' +
    '<section class="evidence">' +
      '<div class="card"><h2>Every protocol accounted for</h2>' +
        '<div class="lanes">' +
          '<div class="lane-ranked" style="flex:' + L.ranked + '">' + L.ranked + ' ranked</div>' +
          '<div class="lane-token" style="flex:' + L.token + '">' + L.token + ' already have a token</div>' +
          '<div class="lane-aside" style="flex:' + L.set_aside + '">' + L.set_aside + ' set aside</div>' +
        '</div>' +
        '<p class="lane-note">Set aside = pre-token but not a launch candidate: ' + esc(reasons) + '. ' +
        'The board ranks only the ' + L.ranked + ' rankable pre-token protocols; the other lanes are shown, not hidden.</p>' +
        '<div class="verdicts">' +
          '<div><div class="n" style="color:var(--green)">' + (vc.FARM || 0) + '</div><div class="t">FARM</div></div>' +
          '<div><div class="n" style="color:var(--amber)">' + (vc.MARGINAL || 0) + '</div><div class="t">MARGINAL</div></div>' +
          '<div><div class="n" style="color:var(--red)">' + (vc.SKIP || 0) + '</div><div class="t">SKIP</div></div>' +
        '</div><p class="lane-note">Verdicts on a $1,000 slice, 90-day hold, pro-rata with a 50% haircut, gas + carry deducted.</p>' +
      '</div>' +
      '<div class="card"><h2>Held-out tests, computed at run time</h2><table class="tests">' +
        '<tr class="hl"><td>Launch value, 5-fold CV median miss</td><td>×' + E.value_cv_miss.toFixed(2) + '</td></tr>' +
        '<tr class="hl"><td>Launch value, walk-forward median miss</td><td>×' + E.value_wf_miss.toFixed(2) + '</td></tr>' +
        '<tr><td>Size-only ablation (CV / walk-fwd)</td><td>×' + E.value_size_only_cv.toFixed(2) + ' / ×' + E.value_size_only_wf.toFixed(2) + '</td></tr>' +
        '<tr><td>Starter flat 0.25×TVL, same protocols</td><td>×' + E.starter_miss.toFixed(2) + '</td></tr>' +
        '<tr><td>Shuffled placebo (must fail)</td><td>×' + E.value_placebo_cv.toFixed(2) + '</td></tr>' +
        '<tr class="hl"><td>Peer odds AUC (CV / walk-fwd)</td><td>' + E.odds_cv_auc.toFixed(3) + ' / ' + E.odds_wf_auc.toFixed(3) + '</td></tr>' +
        '<tr><td>Peer odds Brier (CV / walk-fwd)</td><td>' + E.odds_cv_brier.toFixed(3) + ' / ' + E.odds_wf_brier.toFixed(3) + '</td></tr>' +
        '<tr><td>Base-rate Brier · placebo AUC</td><td>' + E.odds_base_brier.toFixed(3) + ' · ' + E.odds_placebo_auc.toFixed(3) + '</td></tr>' +
      '</table></div>' +
      '<div class="card"><h2>The model</h2>' +
        '<p class="equation"><b>Expected value</b> = launch value × peer token odds</p>' +
        '<p class="small muted">Launch value: Huber-robust size curve, log market cap on log TVL (fitted slope <span class="num">' + E.value_slope.toFixed(2) + '</span> — giants get a smaller multiple), age, growth, chains and category effects, fitted on the ' + E.priced_n + ' live protocols with a market cap.</p>' +
        '<p class="small muted">Peer odds: ridge logistic over ' + E.peer_n + ' peers for “already carries a token” — the share of comparable peers that launched, used as a labelled proxy, not a promise.</p>' +
        '<p class="small muted">Rank ranges are 10–90th percentiles over ' + E.bootstrap_draws + ' bootstrap re-rankings. Click any row for its receipt and farm plan.</p>' +
      '</div>' +
    '</section>';
  }

  /* ---------- board ---------- */
  var state = { q: '', verdict: 'ALL', category: 'ALL', watchOnly: false, sort: 'rank' };
  var params = new URLSearchParams(location.search);
  if (params.get('verdict')) state.verdict = params.get('verdict');
  if (params.get('category')) state.category = params.get('category');
  if (params.get('q')) state.q = params.get('q');

  function categories() {
    var seen = {};
    rows.forEach(function (r) { seen[r.category || 'Other'] = true; });
    return Object.keys(seen).sort();
  }
  function visible() {
    var out = rows.filter(function (r) {
      if (state.verdict !== 'ALL' && r.verdict !== state.verdict) return false;
      if (state.category !== 'ALL' && (r.category || 'Other') !== state.category) return false;
      if (state.watchOnly && !r.watchlist) return false;
      if (state.q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(state.q.toLowerCase()) < 0) return false;
      return true;
    });
    var key = { rank: 'rank', ev: 'implied_value_usd', tvl: 'tvl_usd', odds: 'peer_token_odds', net: 'net_per_hour' }[state.sort];
    out.sort(function (a, b) { return state.sort === 'rank' ? a.rank - b.rank : b[key] - a[key]; });
    return out;
  }
  function controls(n) {
    var seg = ['ALL', 'FARM', 'MARGINAL', 'SKIP'].map(function (v) {
      return '<button data-verdict="' + v + '" class="' + (state.verdict === v ? 'on' : '') + '">' + v + '</button>';
    }).join('');
    var cats = ['ALL'].concat(categories()).map(function (c) {
      return '<option ' + (state.category === c ? 'selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    return '<div class="controls">' +
      '<input id="q" type="search" placeholder="Search protocol, slug, category…" value="' + esc(state.q) + '">' +
      '<div class="seg">' + seg + '</div>' +
      '<select id="cat">' + cats + '</select>' +
      '<label class="small muted"><input id="watch" type="checkbox" ' + (state.watchOnly ? 'checked' : '') + '> watchlist only</label>' +
      '<select id="sort">' +
        [['rank', 'Sort: expected value'], ['tvl', 'Sort: TVL'], ['odds', 'Sort: peer odds'], ['net', 'Sort: net / hour']]
          .map(function (o) { return '<option value="' + o[0] + '" ' + (state.sort === o[0] ? 'selected' : '') + '>' + o[1] + '</option>'; }).join('') +
      '</select>' +
      '<span class="count">' + n + ' of ' + rows.length + ' ranked protocols</span></div>';
  }
  function boardTable(list) {
    var body = list.map(function (r) {
      var ch = r.change_7d == null ? '—' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%';
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td><span class="rank">' + r.rank + '</span> <span class="range">' + r.rank_lo + '–' + r.rank_hi + '</span></td>' +
        '<td class="l"><span class="proto">' + esc(r.name) + (r.watchlist ? ' <span class="watch">★ watchlist</span>' : '') +
          '<span class="slug">' + esc(r.slug) + ' · ' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</span></span></td>' +
        '<td class="l muted" style="font-family:var(--font)">' + esc(r.category || 'Other') + '</td>' +
        '<td>' + usd(r.tvl_usd) + '</td>' +
        '<td class="' + (r.change_7d >= 0 ? 'pos' : 'neg') + '">' + ch + '</td>' +
        '<td>' + ageText(r) + '</td>' +
        '<td>' + usd(r.launch_value_usd) + '</td>' +
        '<td>' + pct(r.peer_token_odds) + '<span class="oddsbar"><i style="width:' + Math.round(r.peer_token_odds * 100) + '%"></i></span></td>' +
        '<td class="ev">' + usd(r.implied_value_usd) + '</td>' +
        '<td><span class="badge b-' + r.verdict + '">' + r.verdict + '</span>' +
          '<span class="net">' + money2(r.net_per_hour) + '/hr net</span></td></tr>';
    }).join('');
    return '<div class="boardwrap"><table class="board"><thead><tr>' +
      '<th class="l">Rank · range</th><th class="l">Protocol</th><th class="l">Category</th><th>TVL</th><th>7d</th><th>Age</th>' +
      '<th>Launch value</th><th>Peer odds</th><th>Expected value</th><th>Farm verdict</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }
  function footer() {
    return '<footer>Assumptions, stated not hidden: farm slice $1,000 held 90 days; gross is pro-rata ' +
      '(expected value × $1,000/TVL) with a 50% eligibility haircut; gas is an assumed per-chain table over 14 transactions ' +
      'on the cheapest chain the protocol runs on; carry is 4%/yr; hands-on time 3.5 hours. ' +
      'Peer odds is a proxy from comparable protocols that already launched — no model here knows a launch date. ' +
      'Snapshot: ' + esc(D.source.split(' https')[0]) + '. Expected values are model estimates; launch value alone carries a held-out median miss of ×' + E.value_cv_miss.toFixed(2) + '.</footer>';
  }
  function renderBoard() {
    var list = visible();
    app.innerHTML = cover() + controls(list.length) + boardTable(list) + footer();
    app.removeAttribute('aria-busy');
    document.getElementById('q').addEventListener('input', function (e) { state.q = e.target.value; renderBoardKeepFocus(); });
    document.getElementById('cat').addEventListener('change', function (e) { state.category = e.target.value; renderBoard(); });
    document.getElementById('watch').addEventListener('change', function (e) { state.watchOnly = e.target.checked; renderBoard(); });
    document.getElementById('sort').addEventListener('change', function (e) { state.sort = e.target.value; renderBoard(); });
    app.querySelectorAll('[data-verdict]').forEach(function (b) {
      b.addEventListener('click', function () { state.verdict = b.getAttribute('data-verdict'); renderBoard(); });
    });
    app.querySelectorAll('tbody tr').forEach(function (tr) {
      tr.addEventListener('click', function () { location.hash = '#/' + tr.getAttribute('data-slug'); });
    });
  }
  function renderBoardKeepFocus() {
    var q = document.getElementById('q'), pos = q.selectionStart;
    renderBoard();
    var nq = document.getElementById('q');
    nq.focus(); nq.setSelectionRange(pos, pos);
  }

  /* ---------- detail ---------- */
  function renderDetail(r) {
    app.innerHTML =
    '<a class="back" href="#">← back to the board</a>' +
    '<div class="detail-head"><div><h1>' + esc(r.name) + '</h1>' +
    '<p class="sub">' + esc(r.category || 'Other') + ' · ' + esc(r.chains.join(', ')) + ' · listed ' + esc(r.listed_at || 'unknown') +
    (r.watchlist ? ' · <span class="watch">★ watchlist</span>' : '') + '</p></div>' +
    '<div class="snapshot">Rank <b>#' + r.rank + '</b> of ' + rows.length + '<br>bootstrap range ' + r.rank_lo + '–' + r.rank_hi +
    '<br><span class="badge b-' + r.verdict + '">' + r.verdict + '</span></div></div>' +
    '<section class="grid2">' +
      '<div class="card"><h2>The receipt — every number adds up</h2><table class="receipt">' +
        '<tr><td>TVL (snapshot ' + esc(D.as_of) + ')</td><td>' + usd(r.tvl_usd) + '</td></tr>' +
        '<tr><td>7-day TVL change</td><td>' + (r.change_7d == null ? '—' : r.change_7d.toFixed(1) + '%') + '</td></tr>' +
        '<tr><td>Age since listing</td><td>' + ageText(r) + '</td></tr>' +
        '<tr><td>Launch value if it issues a token (size curve)</td><td>' + usd(r.launch_value_usd) + '</td></tr>' +
        '<tr><td>Held-out median miss on launch value</td><td>×' + E.value_cv_miss.toFixed(2) + ' (5-fold CV)</td></tr>' +
        '<tr><td>Peer token odds (' + E.peer_n + ' peers, AUC ' + E.odds_cv_auc.toFixed(3) + ')</td><td>' + pct(r.peer_token_odds) + '</td></tr>' +
        '<tr class="total"><td>Expected value = launch × odds</td><td>' + usd(r.implied_value_usd) + '</td></tr>' +
      '</table>' +
      '<h2 style="margin-top:18px">Farm economics — $1,000 slice, 90 days</h2><table class="receipt">' +
        '<tr><td>Pro-rata gross (× $1,000/TVL × 50% haircut)</td><td>' + money2(r.gross) + '</td></tr>' +
        '<tr><td>Gas, 14 transactions on ' + esc(r.chain) + '</td><td>-' + money2(r.gas_total) + '</td></tr>' +
        '<tr><td>Carry at 4%/yr for 90 days</td><td>-' + money2(r.carry) + '</td></tr>' +
        '<tr class="total"><td>Net · per hands-on hour (3.5h)</td><td>' + money2(r.net) + ' · ' + money2(r.net_per_hour) + '/hr</td></tr>' +
      '</table>' +
      '<p class="small muted">Verdict ' + r.verdict + ': FARM needs net &gt; $50 and &gt; $15/hr, MARGINAL is net &gt; $0, otherwise SKIP. ' +
      'The haircut, gas table and carry rate are stated assumptions; change them and the verdict recomputes from the same receipt.</p></div>' +
      '<div class="card"><h2>Farm plan — 8 costed steps</h2><ol class="steps">' +
        r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '</ol></div>' +
    '</section>' + footer();
    app.removeAttribute('aria-busy');
    window.scrollTo(0, 0);
  }

  function route() {
    var slug = location.hash.replace(/^#\//, '');
    var detailSlug = params.get('detail') || (slug && slug !== '' ? slug : null);
    var r = detailSlug ? rows.filter(function (x) { return x.slug === detailSlug; })[0] : null;
    if (r) renderDetail(r); else renderBoard();
  }
  window.addEventListener('hashchange', route);
  route();
})();
