/* Lane Intel — shared HTML renderer for the Turvo side panel and the popup. */
(function () {
  'use strict';
  const LI = globalThis.LaneIntel;
  const f = LI.fmt;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const longDate = iso => { if (!iso) return ''; const d = new Date(iso + 'T00:00:00'); return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: '2-digit', year: 'numeric' }); };

  const RADII = [[0, 'Lane'], ['zip3', 'ZIP3'], [25, '25mi'], [50, '50mi'], [100, '100mi']];
  const WINDOWS = [[0, 'All'], [30, '30d'], [90, '90d'], [180, '180d'], [365, '1 yr']];

  function chips(name, items, current, counts) {
    return `<div class="chips" data-group="${name}">` + items.map(([v, label]) =>
      `<button class="chip${String(v) === String(current) ? ' on' : ''}" data-${name}="${v}">${label}${counts && counts[v] != null ? `<span class="n">${counts[v]}</span>` : ''}</button>`
    ).join('') + '</div>';
  }

  // ---------- Snapshot ----------
  let _prefs = null, _ctx = null, _site = 'turvo', _expanded = null, _permitsOn = false, _lane = null; const st_prefs = () => _prefs, st_ctx = () => _ctx, st_expanded = () => _expanded;
  // Greenscreens network rate read off the Turvo page (rate-prediction card on shipments that aren't covered yet)
  function gsDelta(value, what = 'Target buy') {
    const ctx = _ctx || {};
    if (!(ctx.gsNet > 0) || !value) return '';
    const g = (value - ctx.gsNet) / ctx.gsNet;
    return `<span class="delta ${g > 0.02 ? 'up' : g < -0.02 ? 'down' : 'flat'}" title="${what} vs the Greenscreens network rate on this shipment (${esc(ctx.gsLabel || '')}${ctx.gsRange ? ', range ' + f.money(ctx.gsRange[0]) + ' – ' + f.money(ctx.gsRange[1]) : ''})">${g >= 0 ? '+' : ''}${(g * 100).toFixed(1)}% vs GS ${f.money(ctx.gsNet)}</span>`;
  }
  function snapshot(s, opts, lane) {
    const scope = opts.radius === 'zip3' ? `ZIP3 ${LI.Geo.zip3(lane.o) || '?'} → ${LI.Geo.zip3(lane.d) || '?'}` : opts.radius ? `within ${opts.radius} mi of both ends` : 'exact lane';
    // Benchmark column (present on both tabs) first; GS/Triumph or DAT only for loads that have no Benchmark value
    const bench = s.nBench ? { v: s.avgBench, n: s.nBench, name: 'benchmark' } : s.nGs ? { v: s.avgGs, n: s.nGs, name: 'GS/Triumph' } : s.nDat ? { v: s.avgDat, n: s.nDat, name: 'DAT' } : null;
    let benchDelta = '';
    if (bench && s.avgPay) {
      const d = (s.avgPay - bench.v) / bench.v;
      benchDelta = `<span class="delta ${d > 0.02 ? 'up' : d < -0.02 ? 'down' : 'flat'}" title="Our average buy vs the ${bench.name} benchmark on the ${bench.n} loads that have one">${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)}% vs ${bench.name} ${f.money(bench.v)}</span>`;
    }
    // DAT RateView: the headline is our most recent buy on the lane (the pricing broker wants what we actually paid last);
    // Turvo: the target buy. Either way the right column is the average with the benchmark pill.
    const onDat = _site === 'dat';
    const tb = onDat ? null : LI.targetBuy(s, (st_prefs() && st_prefs().targetMargin) || 15);
    const tbTitle = tb ? (tb.basis === 'low' ? `Lowest we've paid` : `${tb.marginPct}% margin on ${tb.billSrc} ${f.money(tb.bill)}`) : '';
    const gsPill = onDat ? '' : gsDelta(tb ? tb.value : s.avgPay, tb ? 'Target buy' : 'Avg buy');
    const left = onDat && s.last
      ? `<div class="snap-col" title="Most recent buy on this lane">
            <div class="hl-v">${f.money(s.last.pay)}</div>
            <div class="hl-l">last buy · ${scope}</div>
            <div class="hl-sub">${esc(f.title(s.last.carrier))} · ${f.date(s.last.date)}${s.last.lh > 0 && Math.abs(s.last.lh - s.last.pay) >= 1 ? ` · LH ${f.money(s.last.lh)}` : ''}</div>
          </div>`
      : `<div class="snap-col" title="${esc(tbTitle)}">
            <div class="hl-v">${tb ? f.money(tb.value) : f.money(s.avgPay)}</div>
            <div class="hl-l">${tb ? 'target buy' : 'avg buy'} · ${scope}</div>
            ${gsPill ? `<div class="deltas">${gsPill}</div>` : ''}
          </div>`;
    const showAvgCol = !!tb || (onDat && s.last);
    return `
      <div class="card snap">
        <div class="snap-cols">
          ${left}
          ${showAvgCol ? `<div class="snap-col">
            <div class="hl-v2">${f.money(s.avgPay)}</div>
            <div class="hl-l">avg buy · ${s.rated} load${s.rated === 1 ? '' : 's'}</div>
            ${benchDelta ? `<div class="deltas">${benchDelta}</div>` : ''}
          </div>` : (benchDelta ? `<div class="snap-col"><div class="deltas">${benchDelta}</div></div>` : '')}
        </div>
        <div class="stats">
          <div><span class="k">Median</span><b>${f.money(s.medianPay)}</b></div>
          <div><span class="k">Low / High</span><b>${f.money(s.minPay)} / ${f.money(s.maxPay)}</b></div>
          <div><span class="k">Per mile</span><b>${s.avgRpm != null ? '$' + s.avgRpm.toFixed(2) : '—'}</b></div>
          <div><span class="k">Margin</span><b>${f.pct(s.avgMarginPct)}</b></div>
        </div>
        ${s.excluded ? `<div class="note">${s.excluded} TONU / $0 load${s.excluded === 1 ? '' : 's'} left out of the rates</div>` : ''}
      </div>`;
  }

  // ---------- Sell snapshot: what we've sold this lane for, all-in and linehaul only ----------
  function sellSnapshot(s) {
    if (!s.nSell) return `<div class="card snap sell"><div class="snap-top"><div><div class="hl-v dim">—</div><div class="hl-l">no sell rates on file for this lane</div></div></div></div>`;
    const spread = s.avgPay ? s.avgSell - s.avgPay : null;
    const tag = spread != null ? `<span class="delta ${spread >= 0 ? 'down' : 'up'}" title="Average sell minus average buy on the same loads">${spread >= 0 ? '+' : ''}${f.money(spread)} over avg buy</span>` : '';
    const last = s.lastSell;
    return `
      <div class="card snap sell">
        <div class="snap-top">
          <div><div class="hl-v">${f.money(s.avgSell)}</div><div class="hl-l">avg sell (all-in) · ${s.nSell} load${s.nSell === 1 ? '' : 's'}${s.nSell90 ? ` · last 90 days ${f.money(s.avgSell90)} (${s.nSell90})` : ''}</div></div>
          ${tag}
        </div>
        <div class="stats">
          <div><span class="k">Linehaul only</span><b>${s.nSellLH ? f.money(s.avgSellLH) : '—'}</b></div>
          <div><span class="k">Median</span><b>${f.money(s.medianSell)}</b></div>
          <div><span class="k">Low / High</span><b>${f.money(s.minSell)} / ${f.money(s.maxSell)}</b></div>
          <div><span class="k">Per mile</span><b>${s.avgSellRpm != null ? '$' + s.avgSellRpm.toFixed(2) : '—'}</b></div>
        </div>
        ${recentSells(s, !!(st_expanded() && st_expanded().sells))}
      </div>`;
  }

  // ---------- Quote builder ----------
  // st.quote = { over:{buy,miles,fuelPm} (user-typed strings), auto:{buy,miles,fuelPm,buySrc,fuelSrc}, bands:[15,18,20] }
  const money2 = v => v == null || isNaN(v) ? '—' : '$' + (Math.round(v * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // reference points the offered-linehaul block compares against
  function quoteRef(st) {
    const s = st.summary, q = st.quote || { auto: {} };
    return { dat: q.auto.datBuy || null, avgSell: s && s.nSell ? s.avgSell : null, lastSell: s && s.lastSell ? s.lastSell.custRev : null, avgBuy: s && s.avgPay ? s.avgPay : null };
  }
  // Offered linehaul → all-in (linehaul + fuel), compared with the market (DAT), our sell history, and the buy in the field above
  function offerOut(q) {
    const r = LI.quoteBands(q);
    const lh = parseFloat(q.offerLH);
    if (!(lh > 0)) return '';
    const allIn = Math.round((lh + r.fuel) * 100) / 100, ref = q.ref || {};
    const cmp = (label, v, kind) => {
      if (!(v > 0)) return '';
      const d = allIn - v, pct = d / v * 100;
      return `<div class="q-cmp"><span class="k">${label} ${f.money(v)}</span><b class="${d >= 0 ? 'pos' : 'neg'}">${d >= 0 ? '+' : '−'}${f.money(Math.abs(d))} (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%)</b></div>`;
    };
    const buy = r.buy > 0 ? r.buy : null;
    const margin = buy ? allIn - buy : null, marginPct = buy && allIn ? margin / allIn * 100 : null;
    return `
      <div class="q-allin"><span class="k">All-in</span><b>${money2(allIn)}</b><span class="dim"> = ${money2(lh)} LH + ${money2(r.fuel)} fuel${r.miles ? ` · $${(allIn / r.miles).toFixed(2)}/mi` : ''}</span></div>
      <div class="q-cmps">
        ${cmp('vs DAT', ref.dat)}
        ${cmp('vs our avg sell', ref.avgSell)}
        ${cmp('vs our last sell', ref.lastSell)}
        ${buy ? `<div class="q-cmp"><span class="k">margin on ${f.money(buy)} buy</span><b class="${margin >= 0 ? 'pos' : 'neg'}">${margin >= 0 ? '' : '−'}${f.money(Math.abs(margin))} (${marginPct.toFixed(1)}% of sell)</b></div>` : ''}
      </div>`;
  }
  function quoteTable(q) {
    const r = LI.quoteBands(q);
    if (!r.buy) return '';
    const th = r.rows.map(b => `<th class="num">${b.pct}%<div class="sub">× ${b.mult.toFixed(2)}</div></th>`).join('');
    const row = (label, fn, cls = '') => `<tr class="${cls}"><td>${label}</td>${r.rows.map(b => `<td class="num">${fn(b)}</td>`).join('')}</tr>`;
    return `<table class="quote"><thead><tr><th></th>${th}</tr></thead><tbody>
      ${row('<b>Linehaul</b>', b => `<b>${money2(b.lh)}</b>`, 'main')}
      ${row('<span class="dim">LH per mile</span>', b => `<span class="dim">${b.lhPm != null ? '$' + b.lhPm.toFixed(2) : '—'}</span>`)}
      <tr class="fuelrow"><td>Fuel</td><td class="num" colspan="${r.rows.length}">${money2(r.fuel)}${r.miles && r.fuelPm ? `<span class="dim"> · ${r.miles} mi × $${(+r.fuelPm).toFixed(2)}</span>` : ''}</td></tr>
      ${row('<b>All-in</b>', b => `<b>${money2(b.allIn)}</b>`, 'main')}
      ${row('<span class="dim">All-in per mile</span>', b => `<span class="dim">${b.allInPm != null ? '$' + b.allInPm.toFixed(2) : '—'}</span>`)}
      ${row('<b>Margin $</b>', b => `<b>${money2(b.margin)}</b>`, 'main')}
    </tbody></table>`;
  }
  function quote(st) {
    const q = st.quote; if (!q) return '';
    const eff = k => q.over[k] !== '' && q.over[k] != null ? q.over[k] : (q.auto[k] != null ? q.auto[k] : '');
    const buy = eff('buy'), miles = eff('miles'), fuelPm = eff('fuelPm');
    const src = k => q.over[k] !== '' && q.over[k] != null ? 'manual' : (q.auto[k + 'Src'] || '');
    const s = st.summary;
    const links = [
      q.auto.datBuy ? `<button class="link" data-action="q-dat" title="Use DAT's rate card">DAT ${f.money(q.auto.datBuy)}</button>` : '',
      s && s.avgPay ? `<button class="link" data-action="q-ours" title="Use our average buy on this lane">our avg ${f.money(s.avgPay)}</button>` : '',
      s && s.last && s.last.pay ? `<button class="link" data-action="q-last" title="Use our most recent buy on this lane">last ${f.money(s.last.pay)}</button>` : '',
      `<button class="link" data-action="q-reset" title="Clear overrides">reset</button>`
    ].filter(Boolean).join(' · ');
    return `<div class="card quote-card">
      <div class="card-h"><span class="card-t">Quote builder</span><span class="card-sub">sell bands from a buy rate</span></div>
      <div class="q-in">
        <label><span class="lbl"><span>Buy rate (all-in)</span><span class="src">${esc(src('buy'))}</span></span><input type="number" step="1" min="0" data-q="buy" value="${esc(buy)}" placeholder="0"></label>
        <label><span class="lbl"><span>Miles</span><span class="src">${esc(src('miles'))}</span></span><input type="number" step="1" min="0" data-q="miles" value="${esc(miles)}" placeholder="0"></label>
        <label><span class="lbl"><span>Fuel $/mi</span><span class="src">${esc(src('fuelPm'))}</span></span><input type="number" step="0.01" min="0" data-q="fuelPm" value="${esc(fuelPm)}" placeholder="0.00"></label>
      </div>
      <div class="q-out">${quoteTable({ buy, miles, fuelPm, bands: q.bands })}</div>
      <div class="q-offer">
        <label>Offered linehaul<input type="number" step="1" min="0" data-q="offerLH" value="${esc(q.over.offerLH || '')}" placeholder="customer's LH offer"></label>
        <div class="q-offer-out">${offerOut({ buy, miles, fuelPm, offerLH: q.over.offerLH, ref: quoteRef(st) })}</div>
      </div>
    </div>`;
  }

  // three most recent sells on the lane: customer, date, linehaul / fuel / all-in
  function recentSells(s, showAll) {
    const all = (s.recent || []).filter(r => r.custRev > 0);
    const sold = showAll ? all : all.slice(0, 3);
    if (!sold.length) return '';
    // linehaul = Customer LH, else total minus fuel and accessorials; all-in = linehaul + fuel (accessorials excluded)
    const lh = r => r.custLH > 0 ? r.custLH : (r.custFuel > 0 || r.custAcc > 0) ? r.custRev - (r.custFuel || 0) - (r.custAcc || 0) : r.custRev;
    return `<table class="sells"><thead><tr><th>Recent sells</th><th class="num">Date</th><th class="num">Linehaul</th><th class="num">Fuel</th><th class="num">All-in</th></tr></thead><tbody>
      ${sold.map(r => { const l = lh(r), fuel = r.custFuel > 0 ? r.custFuel : 0; return `<tr>
        <td class="name" title="${esc(r.customer)}">${esc(f.title(r.customer))}</td>
        <td class="num dim">${f.date(r.date)}</td>
        <td class="num">${f.money(l)}</td>
        <td class="num">${fuel ? f.money(fuel) : '<span class="dim">—</span>'}</td>
        <td class="num"><b>${f.money(l + fuel)}</b></td>
      </tr>`; }).join('')}
    </tbody></table>
    ${all.length > 3 ? `<div class="sells-more"><button class="plus" data-more="sells" title="${showAll ? 'Show the three most recent' : 'Show all ' + all.length + ' shipments in this window'}">${showAll ? '−' : '+'}</button></div>` : ''}`;
  }

  // ---------- Customers: what each customer has paid on this lane ----------
  function customers(s, expanded) {
    const all = s.customers || [];
    if (!all.length) return '';
    const list = expanded ? all : all.slice(0, 5);
    return `<div class="card">
      <div class="card-h"><span class="card-t">Sell by customer</span><span class="card-sub">${all.length} customer${all.length === 1 ? '' : 's'} · most recent first</span></div>
      <div class="alltable">
        <div class="crow chead cust4"><div>Customer</div><div class="c-last">Last sell</div><div class="c-avg">Avg all-in</div><div class="c-avg">Avg LH</div></div>
        ${list.map(c => `<div class="crow copy cust4" data-copy="${esc(c.name)}" title="Click to copy customer name">
          <div class="c-name"><div class="nm">${esc(f.title(c.name))}</div><div class="sub">${c.loads} load${c.loads === 1 ? '' : 's'}${c.avgMargin != null ? ' · margin ' + f.money(c.avgMargin) : ''}</div></div>
          <div class="c-last"><b>${f.money(c.last)}</b><div class="sub">${f.date(c.lastDate)}${c.lastLH > 0 && Math.abs(c.lastLH - c.last) >= 1 ? ' · LH ' + f.money(c.lastLH) : ''}</div></div>
          <div class="c-avg"><b>${f.money(c.avg)}</b><div class="sub">${c.min === c.max ? '' : f.money(c.min) + ' — ' + f.money(c.max)}</div></div>
          <div class="c-avg"><b>${c.avgLH != null ? f.money(c.avgLH) : '—'}</b></div>
        </div>`).join('')}
      </div>
      ${all.length > 5 ? `<button class="more" data-more="customers">${expanded ? 'Hide' : 'Show'} all ${all.length} customers</button>` : ''}
    </div>`;
  }

  // ---------- Suggested carriers: top 5 by volume within 25 mi of both ends who haven't run this exact lane; collapsed ----------
  function nearby(st) {
    const list = st.nearby;
    if (list === null) return `<div class="card tender"><div class="card-h"><span class="card-t">Suggested carriers</span><span class="card-sub">loading map data…</span></div></div>`;
    if (!list || !list.length) return '';
    // open by default when a nearby carrier beats the lowest rate among the Recent carriers (or there are no recent carriers)
    const s = st.summary, recentLow = s && s.suggested && s.suggested.length ? Math.min(...s.suggested.map(c => c.min)) : null;
    const nearLow = Math.min(...list.map(c => c.min));
    const cheaper = recentLow == null || nearLow < recentLow;
    const open = st.expanded && st.expanded.nearby != null ? !!st.expanded.nearby : cheaper;
    const lowest = lowestAcross(st);
    const laneTxt = c => { const l = c.laneList && c.laneList[0]; if (!l) return ''; const more = c.laneList.length - 1; return `${esc(f.title(l.lane))}${more > 0 ? ` <span class="dim" title="${esc(c.laneList.slice(1).map(x => f.title(x.lane) + ' (' + x.n + ')').join('\n'))}">+${more} more</span>` : ''}`; };
    const rows = open ? list.map((c, i) => `
      <div class="trow copy" data-copy="${esc(c.name)}" title="Click to copy carrier name">
        <div class="rank ${i === 0 ? 'gold' : ''}${lowest != null && c.min === lowest ? ' star' : ''}" title="${lowest != null && c.min === lowest ? 'Lowest rate of any carrier listed' : ''}">${i + 1}</div>
        <div class="t-name"><div class="nm">${esc(f.title(c.name))}${c.phone ? `<span class="ph">${esc(c.phone)}</span>` : c.mc ? `<span class="ph">MC ${esc(c.mc)}</span>` : ''}${_permitsOn ? permitChips(c.name, st.lane) : ''}</div>
          <div class="sub lane-run">${laneTxt(c)}</div>
          <div class="sub">${c.loads} load${c.loads === 1 ? '' : 's'}${c.lanes > 1 ? ` on ${c.lanes} nearby lanes` : ''} · last ${f.date(c.last)} at ${f.money(c.lastPay)}</div></div>
        <div class="t-rate"><b>${f.money(Math.round(c.min))}</b><div class="sub">lowest · avg ${f.money(Math.round(c.avg))}</div></div>
      </div>`).join('') : '';
    return `<div class="card tender nearby">
      <div class="card-h clickable" data-more="nearby" title="${open ? 'Collapse' : 'Expand'}">
        <span class="card-t">Suggested carriers</span><span class="tbadge ${cheaper ? 'waterfall' : 'none'}">${list.length} within 25 mi, not yet on this lane</span><span class="spacer"></span><span class="caret">${open ? '▾' : '▸'}</span>
      </div>${rows}</div>`;
  }

  // ---------- Alcohol permits (permit-intel.js): which state permits the lane needs and which carriers hold them ----------
  // Shown when the customer is an alcohol shipper (Stateside / Surfside) — Turvo, or Uber via the provider — and on any page
  // when the user turned "permits" on for the lane. Data: PermitIntel.rankCarriers; lat/lon from Geo when loaded (better routing).
  const PI = () => globalThis.PermitIntel || null;
  function permitLane(lane) {
    const G = globalThis.LaneIntel && globalThis.LaneIntel.Geo, loc = p => (G && G.ready() ? G.locate(p) : null);
    return { oCity: f.title(lane.o.city), oState: lane.o.state, dCity: f.title(lane.d.city), dState: lane.d.state, oLatLng: loc(lane.o) || undefined, dLatLng: loc(lane.d) || undefined };
  }
  const permitTag = (st, kind, title) => `<span class="ptag ${kind}" title="${esc(title || '')}">${st}</span>`;
  // chips for a carrier name on the lane: held (green) · lapsed (amber) · missing (red); nothing when the carrier is unknown to the lists
  function permitChips(name, lane) {
    const P = PI(); if (!P || !lane) return '';
    const t = P.annotate([name], permitLane(lane))[name]; if (!t) return '';
    const held = (t.heldForLane || []).map(s => permitTag(s, 'has', (t.det && t.det[s]) || s + ' permit on file'));
    const lapsed = (t.lapsedForLane || []).map(s => permitTag(s + ' lapsed', 'lapse', (t.det && t.det[s]) || ''));
    const missing = (t.missingForLane || []).map(s => permitTag(s, 'miss', 'no ' + s + ' permit on the state list'));
    const out = held.concat(lapsed, missing).join('');
    return out ? `<span class="pchips">${out}</span>` : '';
  }
  function permits(st) {
    const P = PI(), lane = st.lane; if (!P || !lane) return '';
    const on = st.permitsOn != null ? st.permitsOn : P.isAlcoholCustomer(_ctx && _ctx.customer);
    if (!on) return '';
    const L = permitLane(lane), R = P.rankCarriers(L, { limit: 15 }), ln = R.lane, readyN = R.rows.filter(x => x.ready).length;
    const open = st.expanded && st.expanded.permits != null ? !!st.expanded.permits : true;
    const showAll = !!(st.expanded && st.expanded.permitsAll);
    const need = ln.need.length
      ? ln.need.map(n => permitTag(`${n.st} ${n.role}`, P.LICENSE_STATES.includes(n.st) ? 'has' : 'unk', P.RULES[n.st] ? P.RULES[n.st].permit : '')).join('')
      : permitTag('no carrier permit needed', 'has');
    const via = ln.through.length ? `<span class="dim">via ${ln.through.join(', ')}</span>` : '';
    const rules = ln.need.length ? `<div class="prules${st.expanded && st.expanded.permitRules ? '' : ' hide'}">${ln.need.map(n => { const x = P.RULES[n.st]; return `<div class="prule"><b>${esc(x.name)}</b> (${n.role}): ${esc(x.permit || '')} — ${esc(x.cost)}${x.bond && x.bond !== 'None' ? `; bond ${esc(x.bond)}` : ''}${x.url ? ` <a href="${esc(x.url)}" target="_blank" rel="noopener">apply</a>` : ''}</div>`; }).join('')}</div>` : '';
    const unknown = R.unknown.length ? `<div class="sub">No license list on file for ${R.unknown.join(', ')} — confirm with the carrier.</div>` : '';
    const list = showAll ? R.rows : R.rows.slice(0, 6);
    const rows = list.map((x, i) => {
      const c = x.c;
      const holds = x.held.map(s => permitTag(s + ' ✓', 'has', c.det && c.det[s])).join('') + x.lapsed.map(s => permitTag(s + ' lapsed', 'lapse', c.det && c.det[s])).join('');
      const needs = x.missing.map(s => permitTag(s, 'miss', 'still needs ' + s)).join('') + x.unknown.map(s => permitTag(s + ' ?', 'unk', 'no ' + s + ' list on file')).join('');
      const fit = x.why.length ? x.why.join('; ') : 'no history on this corridor';
      const sub = [x.pair && x.pair.top && x.pair.top[0] ? f.title(x.pair.top[0]) + (x.pair.last ? ' · last ' + x.pair.last : '') : '', c.dot ? 'DOT ' + c.dot : '', c.email && c.email !== '-' ? c.email : ''].filter(Boolean).join(' · ');
      return `<div class="trow copy prow${x.ready ? ' ready' : ''}" data-copy="${esc(c.name)}" title="Click to copy carrier name">
        <div class="rank ${x.ready ? 'gold' : ''}">${i + 1}</div>
        <div class="t-name"><div class="nm">${esc(f.title(c.name))}</div>
          <div class="sub">${holds}${needs || permitTag('nothing missing', 'has')}</div>
          <div class="sub">${esc(fit)}${sub ? ` · ${esc(sub)}` : ''}</div></div>
        <div class="t-rate"><b>${c.loads}</b><div class="sub">NS loads</div></div>
      </div>`;
    }).join('');
    const more = R.rows.length > 6 ? `<button class="link" data-more="permitsAll">${showAll ? 'Show fewer' : `Show all ${R.rows.length}`}</button>` : '';
    return `<div class="card tender permits">
      <div class="card-h clickable" data-more="permits" title="${open ? 'Collapse' : 'Expand'}">
        <span class="card-t">Alcohol permits</span><span class="tbadge ${readyN ? 'booknow' : R.rows.length ? 'waterfall' : 'none'}">${readyN ? `${readyN} ready · ${R.rows.length} hold some` : R.rows.length ? `${R.rows.length} hold some of what it needs` : 'no licensed carrier on file'}</span><span class="spacer"></span><span class="caret">${open ? '▾' : '▸'}</span>
      </div>
      ${open ? `<div class="pneed">Lane needs: ${need} ${via}${ln.need.length ? ` <button class="link" data-more="permitRules">permit details</button>` : ''}</div>${rules}${unknown}${!ln.need.length && R.rows.length ? '<div class="sub">Any carrier can run this lane; below are licensed carriers with history on the corridor.</div>' : ''}${rows}${more}
      <div class="sub pfoot">Rules verified Oct 2026; license lists ${P.LICENSE_STATES.join(', ')} as of ${P.DATA_DATE}. Routing is an estimate; confirm the corridor with dispatch.</div>` : ''}
    </div>`;
  }

  // ---------- Parade tender card: Book Now vs waterfall, exact-lane matches only, collapsed until clicked ----------
  function tender(st) {
    const s = st.summary, t = s && s.tender;
    if (!t || st.opts.radius !== 0) return '';   // "matched exactly": not shown on radius / ZIP3 matches
    const open = !!(st.expanded && st.expanded.tender);
    const url = st.prefs && st.prefs.paradeUrl;
    const badge = t.verdict === 'booknow' ? '<span class="tbadge booknow">Book Now candidate</span>'
      : t.verdict === 'waterfall' ? '<span class="tbadge waterfall">Waterfall candidate</span>'
      : '<span class="tbadge none">Not yet a tender candidate</span>';
    let body = '';
    if (open) {
      const tiers = t.verdict === 'waterfall' ? t.inBand : t.verdict === 'booknow' ? [t.lowCarrier] : [];
      const tierRows = tiers.map((c, i) => `
        <div class="trow copy" data-copy="${esc(c.name)}" title="Click to copy carrier name">
          <div class="rank ${i === 0 ? 'gold' : ''}">${i + 1}</div>
          <div class="t-name"><div class="nm">${esc(f.title(c.name))}${c.mc ? `<span class="ph">MC ${esc(c.mc)}</span>` : ''}${_permitsOn ? permitChips(c.name, _lane) : ''}</div>
            <div class="sub">${c.runs} of last ${t.window} · last ${f.date(c.last)} at ${f.money(c.lastPay)}</div></div>
          <div class="t-rate"><b>${f.money(Math.round(c.min))}</b><div class="sub">${c.min <= t.lowest ? 'base rate' : '+' + f.money(Math.round(c.min - t.lowest)) + ' over base'}</div></div>
        </div>`).join('');
      const excl = t.excluded && t.excluded.length ? `<div class="t-excl">Not included (more than $${t.spread} over the lowest rate): ${t.excluded.map(c => `${esc(f.title(c.name))} ${f.money(Math.round(c.min))}`).join(', ')}</div>` : '';
      const link = (t.verdict === 'booknow' || t.verdict === 'waterfall')
        ? (url ? `<a class="btn parade" href="${esc(url)}" target="_blank" rel="noopener">Set up in Parade ↗</a>` : `<div class="t-excl">Add the Parade link in settings to get a button here.</div>`)
        : '';
      body = `
        <div class="t-why">${esc(t.reason)}.</div>
        ${t.verdict === 'booknow' ? `<div class="t-plan">Suggested Book Now: <b>${esc(f.title(t.lowCarrier.name))}</b> at <b>${f.money(t.rate)}</b> (lowest paid on this lane in the window).</div>` : ''}
        ${t.verdict === 'waterfall' ? `<div class="t-plan">Suggested waterfall starting at <b>${f.money(t.rate)}</b> (lowest paid in the window), ${tiers.length} tiers, each carrier at their lowest rate:</div>` : ''}
        ${tierRows}${excl}${link}`;
    }
    return `<div class="card tender ${t.verdict}">
      <div class="card-h clickable" data-more="tender" title="${open ? 'Collapse' : 'Expand'}">
        <span class="card-t">Parade tender</span>${badge}<span class="spacer"></span><span class="caret">${open ? '▾' : '▸'}</span>
      </div>${body}</div>`;
  }

  // ---------- Negotiation coach ----------
  function coach(s) {
    if (!s.last) return '';
    const c = s.coach30, lines = [];
    lines.push(`<div class="coach-line"><div>The last time we moved this lane, we paid <b>${f.money(s.last.pay)}</b> to <b>${esc(f.title(s.last.carrier))}</b></div><div class="coach-sub">${longDate(s.last.date)}${s.last.broker ? ' · ' + esc(s.last.broker) : ''}${s.last.id ? ' · #' + esc(s.last.id) : ''}</div></div>`);
    if (c && c.low) {
      const w = c.days ? `in the last ${c.days} days` : 'on record';
      lines.push(`<div class="coach-line"><div>The lowest we've moved it ${w} is <b>${f.money(c.low.pay)}</b></div><div class="coach-sub">${longDate(c.low.date)} · ${esc(f.title(c.low.carrier))}</div></div>`);
      if (c.n > 1) lines.push(`<div class="coach-line"><div>The most we've paid ${w} is <b>${f.money(c.high.pay)}</b></div><div class="coach-sub">${longDate(c.high.date)} · ${esc(f.title(c.high.carrier))}</div></div>`);
    }
    return `<div class="card"><div class="card-h"><span class="card-t">Talking points</span></div>${lines.join('')}</div>`;
  }

  // ---------- Short-term history ----------
  function shortTerm(s) {
    if (!s.short || !s.short.some(w => w.n)) return '';
    return `<div class="card"><div class="card-h"><span class="card-t">Recent pace</span></div>
      <div class="tiles">${s.short.map(w => `
        <div class="tile${w.n ? '' : ' off'}">
          <div class="t-l">Last ${w.days} days</div>
          <div class="t-v">${w.n ? f.money(w.avg) : '—'}</div>
          <div class="t-s">${w.n ? `Min ${f.money(w.min)} · Max ${f.money(w.max)}` : 'no loads'}</div>
          <div class="t-n">${w.n} load${w.n === 1 ? '' : 's'}</div>
        </div>`).join('')}</div></div>`;
  }

  // ---------- Long-term chart ----------
  function longTerm(byMonth, withSell) {
    if (!byMonth || byMonth.length < 2) return '';
    const W = 400, H = 150, L = 44, Rp = 8, T = 10, B = 22;
    const vals = byMonth.flatMap(m => [m.p10, m.p90, m.avg, m.bench, withSell ? m.sell : null].filter(v => v != null));
    let lo = Math.min(...vals), hi = Math.max(...vals); const pad = Math.max(50, (hi - lo) * 0.1); lo -= pad; hi += pad;
    const x = i => L + (i / (byMonth.length - 1)) * (W - L - Rp);
    const y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const band = byMonth.map((m, i) => `${x(i).toFixed(1)},${y(m.p90).toFixed(1)}`).join(' ') + ' ' + [...byMonth].reverse().map((m, i) => `${x(byMonth.length - 1 - i).toFixed(1)},${y(m.p10).toFixed(1)}`).join(' ');
    const line = byMonth.map((m, i) => `${x(i).toFixed(1)},${y(m.avg).toFixed(1)}`).join(' ');
    const benchPts = byMonth.map((m, i) => m.bench != null ? `${x(i).toFixed(1)},${y(m.bench).toFixed(1)}` : null).filter(Boolean);
    const hasBench = benchPts.length >= 2;
    const sellPts = withSell ? byMonth.map((m, i) => m.sell != null ? `${x(i).toFixed(1)},${y(m.sell).toFixed(1)}` : null).filter(Boolean) : [];
    const hasSell = sellPts.length >= 2;
    const ticks = [lo + pad, (lo + hi) / 2, hi - pad];
    const grid = ticks.map(v => `<line x1="${L}" x2="${W - Rp}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="grid"/><text x="${L - 6}" y="${(y(v) + 3).toFixed(1)}" class="ytick">${f.money(v)}</text>`).join('');
    const dots = byMonth.map((m, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(m.avg).toFixed(1)}" r="3" class="dot"><title>${f.month(m.ym)}: avg ${f.money(m.avg)} · typical ${f.money(m.p10)}–${f.money(m.p90)} · low ${f.money(m.min)} / high ${f.money(m.max)} · ${m.n} load${m.n === 1 ? '' : 's'}${m.bench ? ' · benchmark ' + f.money(m.bench) : ''}${withSell && m.sell ? ' · avg sell ' + f.money(m.sell) + ' (' + m.nSell + ')' : ''}</title></circle>`).join('');
    const xl = byMonth.map((m, i) => `<text x="${x(i).toFixed(1)}" y="${H - 6}" class="xtick">${f.month(m.ym).split(' ')[0]}</text>`).join('');
    return `<div class="card"><div class="card-h"><span class="card-t">Trend</span>
        <span class="legend"><i class="sw band"></i>typical range <i class="sw line"></i>avg buy ${hasBench ? '<i class="sw bench"></i>benchmark' : ''}${hasSell ? ' <i class="sw sell"></i>avg sell' : ''}</span></div>
      <svg viewBox="0 0 ${W} ${H}" class="lt">${grid}<polygon points="${band}" class="band"/>${hasBench ? `<polyline points="${benchPts.join(' ')}" class="bench"/>` : ''}${hasSell ? `<polyline points="${sellPts.join(' ')}" class="sellline"/>` : ''}<polyline points="${line}" class="avg"/>${dots}${xl}</svg></div>`;
  }

  // ---------- Suggested carriers ----------
  // lowest rate across the Recent and Suggested carrier lists; those carriers get a star instead of a circle
  function lowestAcross(st) {
    const s = st.summary, vals = [];
    if (s && s.suggested) for (const c of s.suggested) if (c.min > 0) vals.push(c.min);
    if (Array.isArray(st.nearby)) for (const c of st.nearby) if (c.min > 0) vals.push(c.min);
    return vals.length ? Math.min(...vals) : null;
  }
  function suggested(s, st) {
    if (!s.suggested || !s.suggested.length) return '';
    const lowest = st ? lowestAcross(st) : null;
    // compare each carrier's lowest rate with the target buy (falls back to the lane median if there's no target)
    const tb = LI.targetBuy(s, (st_prefs() && st_prefs().targetMargin) || 15);
    const ref = tb ? tb.value : s.medianPay, refName = tb ? 'target' : 'lane';
    const rows = s.suggested.map((c, i) => `
      <div class="sug copy" data-copy="${esc(c.name)}" title="Click to copy carrier name">
        <div class="rank gold${lowest != null && c.min === lowest ? ' star' : ''}" title="${lowest != null && c.min === lowest ? 'Lowest rate of any carrier listed' : ''}">${i + 1}</div>
        <div class="sug-body">
          <div class="nm">${esc(f.title(c.name))}${c.phone ? `<span class="ph">${esc(c.phone)}</span>` : ''}${_permitsOn ? permitChips(c.name, st.lane) : ''}</div>
          <div class="sub"><b>${f.money(c.min)}</b> lowest${c.loads > 1 ? ` <span class="dim">(avg ${f.money(c.avg)})</span>` : ''} <span class="vs ${c.min - ref <= 0 ? 'good' : 'bad'}" title="Their lowest rate vs the ${refName === 'target' ? 'target buy' : 'lane median'} ${f.money(ref)}">${c.min - ref <= 0 ? '−' : '+'}${f.money(Math.abs(c.min - ref))} vs ${refName}</span> · ${c.loads} load${c.loads === 1 ? '' : 's'} · last ${f.date(c.lastDate)}</div>
          <div class="why">${esc(c.why)}</div>
        </div>
        <div class="fit" title="Fit score: cost 50%, volume 30%, recency 20%"><div class="fit-v">${c.fit}</div><div class="fit-bar"><i style="width:${c.fit}%"></i></div><div class="fit-l">fit</div></div>
      </div>`).join('');
    return `<div class="card"><div class="card-h"><span class="card-t">Recent carriers</span><span class="card-sub">${s.suggestedWindow} · cost, volume &amp; recency</span></div>${rows}</div>`;
  }

  // ---------- Carriers ----------
  function miniList(list, metric) {
    if (!list.length) return '<div class="none">No loads in the last 13 weeks</div>';
    return list.map((c, i) => `
      <div class="mini copy" data-copy="${esc(c.name)}" title="Click to copy carrier name">
        <div class="rank">${i + 1}</div>
        <div class="mini-body">
          <div class="nm">${esc(f.title(c.name))}</div>
          <div class="sub">${c.loads} load${c.loads === 1 ? '' : 's'} · last ${f.date(c.lastDate)}${c.phone ? ' · ' + esc(c.phone) : ''}</div>
        </div>
        <div class="mini-v"><b>${f.money(metric === 'cost' ? c.avg : c.avg)}</b><div class="sub">${metric === 'cost' && c.min !== c.max ? f.money(c.min) + '–' + f.money(c.max) : 'avg'}</div></div>
      </div>`).join('');
  }
  function carriers(s, expanded) {
    if (!s.carriers.length) return '';
    const all = s.carriers;
    const table = expanded ? `<div class="alltable">
      <div class="crow chead"><div>Carrier</div><div class="c-last">Last</div><div class="c-avg">Average</div></div>
      ${all.map(c => `<div class="crow copy" data-copy="${esc(c.name)}" title="Click to copy carrier name">
        <div class="c-name"><div class="nm">${esc(f.title(c.name))}</div><div class="sub">${c.loads} load${c.loads === 1 ? '' : 's'}${c.mc ? ' · MC ' + esc(c.mc) : ''}${c.phone ? ' · ' + esc(c.phone) : ''}</div></div>
        <div class="c-last"><b>${f.money(c.last)}</b><div class="sub">${f.date(c.lastDate)}</div></div>
        <div class="c-avg"><b>${f.money(c.avg)}</b><div class="sub">${c.min === c.max ? '' : f.money(c.min) + ' — ' + f.money(c.max)}</div></div>
      </div>`).join('')}</div>` : '';
    return `<div class="card">
      <div class="card-h"><span class="card-t">Carriers</span><span class="card-sub">last 13 weeks · ${s.n13} load${s.n13 === 1 ? '' : 's'} · ${s.carriers13} carrier${s.carriers13 === 1 ? '' : 's'}</span></div>
      <div class="two">
        <div><div class="col-t">Most used</div>${miniList(s.byVolume, 'vol')}</div>
        <div><div class="col-t">Lowest cost</div>${miniList(s.byCost, 'cost')}</div>
      </div>
      <button class="more" data-more="carriers">${expanded ? 'Hide' : 'Show'} all ${all.length} carrier${all.length === 1 ? '' : 's'} on this lane (all time)</button>
      ${table}
    </div>`;
  }

  // ---------- Recent rates: buy and sell side by side, linehaul / fuel / accessorial split where the sheet has it ----------
  // totals shown are linehaul + fuel; accessorials are listed but not in the number ("+ acc")
  const split = (total, lh, fuel, acc) => {
    // nothing to break out when the sheet only has a linehaul equal to the total (no fuel / accessorial on that load)
    if (!(fuel > 0) && !(acc > 0) && (!(lh > 0) || Math.abs(lh - total) < 1)) return '';
    const parts = [];
    if (lh > 0) parts.push('LH ' + f.money(lh));
    if (fuel > 0) parts.push('fuel ' + f.money(fuel));
    if (acc > 0) parts.push('+ acc ' + f.money(acc));
    return parts.length ? `<div class="sub">${parts.join(' · ')}</div>` : '';
  };
  function rates(s, limit) {
    const rows0 = s.recent.filter(r => r.pay > 0 || r.custRev > 0);
    if (!rows0.length) return '';
    const rows = rows0.slice(0, limit).map(r => {
      const mg = r.custRev > 0 && r.pay > 0 ? r.custRev - r.pay : null;
      return `
      <tr>
        <td class="dim">${f.date(r.date)}</td>
        <td class="name" title="${esc(r.customer)}">${esc(f.title(r.customer))}<div class="sub" title="${esc(r.carrier)}">${esc(f.title(r.carrier))}</div></td>
        <td class="num"><b>${f.money(r.pay)}</b>${split(r.pay, r.lh, r.fuel, r.acc)}</td>
        <td class="num">${r.custRev > 0 ? `<b>${f.money(r.custRev)}</b>${split(r.custRev, r.custLH, r.custFuel, r.custAcc)}` : '<span class="dim">—</span>'}</td>
        <td class="num ${mg == null ? 'dim' : mg >= 0 ? 'pos' : 'neg'}">${mg == null ? '—' : f.money(mg)}</td>
      </tr>`; }).join('');
    const sub = s.lastSell ? `last sell ${f.money(s.lastSell.custRev)} (${f.date(s.lastSell.date)}) · avg sell ${f.money(s.avgSell)} · ${s.nSell} with sell rate` : 'no sell rates on file';
    return `<div class="card"><div class="card-h"><span class="card-t">Recent rates</span><span class="card-sub">${sub}</span></div>
      <table class="rates"><thead><tr><th>Date</th><th>Customer / carrier</th><th class="num">Buy</th><th class="num">Sell</th><th class="num">Margin</th></tr></thead>
      <tbody>${rows}</tbody></table>
      ${rows0.length > limit ? `<button class="more" data-more="rates">Show all ${rows0.length}</button>` : ''}</div>`;
  }

  // ---------- Recent loads ----------
  function loads(recent, limit, showDist) {
    if (!recent.length) return '';
    const rows = recent.slice(0, limit).map(r => `
      <tr>
        <td class="dim">${f.date(r.date)}</td>
        <td class="copy mono" data-copy="${esc(r.id)}" title="Click to copy shipment #">${esc(r.id)}</td>
        <td class="name" title="${esc(r.carrier)}">${esc(f.title(r.carrier))}</td>
        <td class="num"><b>${f.money(r.pay)}</b></td>
        <td class="num dim">${r.miles > 0 && r.pay ? '$' + (r.pay / r.miles).toFixed(2) : '—'}</td>
        <td class="dim" title="${esc(r.customer)}">${esc(r.customer)}</td>
        <td class="dim" title="${esc(r.broker)}">${esc(r.broker.split(' ')[0])}</td>
        ${showDist ? `<td class="num dim" title="miles from lane origin / destination">${r.oDist}/${r.dDist}</td>` : ''}
      </tr>`).join('');
    return `<div class="card"><div class="card-h"><span class="card-t">Loads</span><span class="card-sub">${recent.length} load${recent.length === 1 ? '' : 's'}</span></div>
      <table class="loads"><thead><tr><th>Date</th><th>Ship #</th><th>Carrier</th><th class="num">Pay</th><th class="num">$/mi</th><th>Cust</th><th>Broker</th>${showDist ? '<th class="num">±mi</th>' : ''}</tr></thead>
      <tbody>${rows}</tbody></table>
      ${recent.length > limit ? `<button class="more" data-more="loads">Show all ${recent.length}</button>` : ''}</div>`;
  }

  /**
   * state: { lane, context:{equipment,miles,customer}, opts:{radius,days}, summary, counts, reverse:{rated,avgPay}|null,
   *          meta, status, expanded:{carriers,loads}, dataMissing:boolean }
   */
  function renderBody(st) {
    _prefs = st.prefs || null; _ctx = st.context || null; _site = st.site || 'turvo'; _expanded = st.expanded || null; _lane = st.lane || null;
    _permitsOn = !!(globalThis.PermitIntel && st.lane && (st.permitsOn != null ? st.permitsOn : globalThis.PermitIntel.isAlcoholCustomer(st.context && st.context.customer)));
    const { lane, opts, summary: s, counts } = st;
    if (st.dataMissing) {
      return `<div class="empty setup">
        <div class="h">No lane data loaded yet</div>
        <p>${st.status && st.status.error ? esc(st.status.error) : 'Point the extension at your lane history sheet to get started.'}</p>
        <button class="btn" data-action="options">Open settings</button>
        <button class="btn ghost" data-action="refresh">Retry</button></div>`;
    }
    if (!lane) return `<div class="empty"><div class="h">No lane detected</div><p>${st.site === 'dat' ? 'Look up a lane in RateView or Triumph' : 'Open a shipment in Turvo'} and the lane history will appear here.</p></div>`;

    const ctx = st.context || {};
    const head = `
      <div class="lane">
        <div class="route"><span>${esc(lane.o.label)}</span><span class="arr">→</span><span>${esc(lane.d.label)}</span>
          <button class="iconbtn" data-action="flip" title="Look up the reverse lane">⇄</button></div>
        <div class="ctx">${[ctx.equipment, ctx.miles ? ctx.miles + ' mi' : '', ctx.customer, ctx.datRate, lane.o.zip3 && lane.d.zip3 ? `ZIP3 ${lane.o.zip3} → ${lane.d.zip3}` : ''].filter(Boolean).map(esc).join(' · ')}</div>
      </div>
      <div class="controls">${chips('radius', RADII, opts.radius, counts)}${chips('days', WINDOWS, opts.days)}</div>`;

    if (!s || !s.total) {
      const order = ['0', 'zip3', '25', '50', '100'], cur = order.indexOf(String(opts.radius));
      const hint = counts && order.slice(cur + 1).map(r => [r, counts[r]]).find(([, n]) => n > 0);
      const fb = st.fallback && st.fallback.summary ? st.fallback : null;
      let target = '';
      if (fb) {
        const tb = LI.targetBuy(fb.summary, (st.prefs && st.prefs.targetMargin) || 15);
        if (tb) target = `
          <div class="card snap">
            <div class="snap-cols">
              <div class="snap-col" title="${esc(tb.basis === 'low' ? 'Lowest we\'ve paid within ' + fb.radius + ' mi' : tb.marginPct + '% margin on ' + tb.billSrc + ' ' + f.money(tb.bill) + ' within ' + fb.radius + ' mi')}">
                <div class="hl-v">${f.money(tb.value)}</div><div class="hl-l">target buy · lanes within ${fb.radius} mi</div>
                ${gsDelta(tb.value) ? `<div class="deltas">${gsDelta(tb.value)}</div>` : ''}
              </div>
              <div class="snap-col">
                <div class="hl-v2">${f.money(fb.summary.avgPay)}</div><div class="hl-l">avg buy · ${fb.summary.rated} load${fb.summary.rated === 1 ? '' : 's'} nearby</div>
              </div>
            </div>
            <div class="note">No history on this exact lane${opts.days ? ' in the last ' + opts.days + ' days' : ''}; numbers come from loads with both ends within ${fb.radius} mi.</div>
          </div>`;
      }
      const openNearby = Object.assign({}, st, { expanded: Object.assign({ nearby: true }, st.expanded || {}) });   // suggested carriers open by default here
      return head + target
        + (target ? '' : `<div class="empty"><div class="h">No history on this lane${opts.days ? ' in the last ' + opts.days + ' days' : ''}</div>
        <p>${hint ? `Try <b>${RADII.find(x => String(x[0]) === hint[0])[1]}</b> — ${hint[1]} load${hint[1] === 1 ? '' : 's'} nearby.` : (opts.days ? 'Widen the time window.' : 'Nothing within 100 miles of both ends.')}</p></div>`)
        + (_site === 'dat' ? '' : nearby(openNearby))   // carriers who run nearby lanes are the best lead when this one has no history (Turvo only)
        + permits(st)
        + ((globalThis.LaneIntelConfig && globalThis.LaneIntelConfig.sell === false) ? '' : quote(st));   // the quote builder still works off DAT's rate / miles when we have no history
    }
    const rev = st.reverse && st.reverse.rated ? `<div class="reverse">Reverse lane: <b>${st.reverse.rated}</b> load${st.reverse.rated === 1 ? '' : 's'} · avg <b>${f.money(st.reverse.avgPay)}</b> <button class="link" data-action="flip">view</button></div>` : '';
    const SELL = !(globalThis.LaneIntelConfig && globalThis.LaneIntelConfig.sell === false);   // Turvo-only build hides the sell side
    const onDat = _site === 'dat';   // DAT RateView is the pricing view: no carrier / tender / pace / rates cards
    return head + snapshot(s, opts, lane)
      + (SELL ? sellSnapshot(s) + quote(st) + customers(s, !!(st.expanded && st.expanded.customers)) : '')
      + (onDat ? '' : suggested(s, st) + nearby(st)) + permits(st) + (onDat ? '' : tender(st) + coach(s) + shortTerm(s))
      + (SELL && !onDat ? rates(s, st.expanded && st.expanded.rates ? 999 : 6) : '')
      + (onDat ? '' : carriers(s, !!(st.expanded && st.expanded.carriers)))
      + longTerm(s.byMonth, SELL)
      + loads(s.recent, st.expanded && st.expanded.loads ? 999 : 10, opts.radius > 0)
      + rev;
  }

  function renderFooter(st) {
    const m = st.meta, stt = st.status || {};
    if (!m) return `<span>${stt.refreshing ? 'Loading data…' : 'No data'}</span><button class="link" data-action="refresh">refresh</button>`;
    const through = m.maxDate ? ` · through ${f.date(m.maxDate)}` : '';
    return `<span title="${m.lanes} lanes · ${m.carriers} carriers · history from ${f.date(m.minDate)}">${f.int(m.rowCount)} loads${through}</span>
      <span class="${stt.ok === false ? 'err' : ''}" title="${esc(stt.error || '')}">${stt.refreshing ? 'refreshing…' : (stt.ok === false ? 'refresh failed' : 'updated ' + f.ago(m.fetchedAt))}</span>
      <button class="link" data-action="refresh" title="Pull the latest rows from the sheet">⟳</button>`;
  }

  globalThis.LaneIntelRender = { renderBody, renderFooter, quoteTable, offerOut, quoteRef, esc, RADII, WINDOWS };
})();
