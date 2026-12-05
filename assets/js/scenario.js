/* NowForecasting scenario tool (monitor, section "The forecast").

   The payload (static/data/nowcast/scenario.json, written by NowForecasting
   products/site_export.py) carries the BVAR's draws; scenario-engine.js does the
   exact conditioning. This file is only the interface: per variable and quarter a
   cell is FREE (the model forecasts it) or FIXED (the user's value); presets fix
   all seven quarters; dragging or typing fixes one. Observed data are fixed by the
   payload and cannot be edited. Every change recomputes the fan, the table and the
   plausibility line; "Unconditional" restores the published chart. */
(function () {
  "use strict";
  var root = document.querySelector("[data-scenario]");
  if (!root || !window.NFScenarioEngine || !window.fetch) return;

  var t = JSON.parse(root.getAttribute("data-i18n") || "{}");
  var bar = root.querySelector("[data-sc-bar]");
  var panel = root.querySelector("[data-sc-panel]");
  var plaus = root.querySelector("[data-sc-plaus]");
  var figlabel = root.querySelector("[data-sc-figlabel]");
  var tablabel = root.querySelector("[data-sc-tablelabel]");
  var tbody = root.querySelector("[data-sc-table] tbody");
  var varsBox = root.querySelector("[data-sc-vars]");
  var chartBox = root.querySelector("[data-series]");
  if (!bar || !panel || !chartBox) return;

  var QS = { lo90: 0.05, lo60: 0.2, lo30: 0.35, median: 0.5, hi30: 0.65, hi60: 0.8, hi90: 0.95 };
  var MINUS = "−", SVGNS = "http://www.w3.org/2000/svg";
  var P = null, eng = null, loading = null, base = null, tableHTML = tbody ? tbody.innerHTML : "";
  var state = { mode: "unc", size: 1, cells: {} }, cards = {}, freeMed = {}, pending = false;

  bar.hidden = false;

  /* ---------------- helpers ---------------- */
  function fmt(v, d) {
    var a = Math.abs(v).toFixed(d == null ? 1 : d);
    return (v < 0 && +a !== 0 ? MINUS : "") + a.replace(".", t.dec || ".");
  }
  function fill(s, o) { return String(s).replace(/\{(\w+)\}/g, function (_, k) { return o[k]; }); }
  function el(tag, attrs, parent) {
    var e = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(e);
    return e;
  }
  function observed(v, h) {
    for (var i = 0; i < P.fixed.length; i++) if (P.fixed[i].v === v && P.fixed[i].h === h) return P.fixed[i];
    return null;
  }

  /* ---------------- load ---------------- */
  function load() {
    if (loading) return loading;
    plaus.hidden = false; plaus.textContent = t.loading;
    loading = fetch(root.getAttribute("data-url")).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then(function (p) {
      P = p;
      eng = new window.NFScenarioEngine.Engine(p);
      P.user_vars.forEach(function (v) { state.cells[v] = new Array(P.H).fill(null); });
      build();
      return eng;
    });
    loading.catch(function () { plaus.textContent = t.error; loading = null; });
    return loading;
  }

  /* ---------------- mode ---------------- */
  [].forEach.call(bar.querySelectorAll("[data-mode]"), function (b) {
    b.addEventListener("click", function () { setMode(b.getAttribute("data-mode")); });
  });
  function setMode(m) {
    state.mode = m;
    [].forEach.call(bar.querySelectorAll("[data-mode]"), function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-mode") === m ? "true" : "false");
    });
    if (m === "unc") {
      panel.hidden = true; plaus.hidden = true;
      if (figlabel) figlabel.textContent = t.fig_unc;
      if (tablabel) tablabel.textContent = t.tab_unc;
      if (base) window.NFSeries.update(chartBox, base);
      if (tbody) tbody.innerHTML = tableHTML;
      return;
    }
    load().then(function () {
      panel.hidden = false;
      if (figlabel) figlabel.textContent = t.fig_sc;
      if (tablabel) tablabel.textContent = t.tab_sc;
      schedule();
    });
  }

  /* ---------------- presets ---------------- */
  function applyPreset(v, kind) {
    var pr = P.presets[v], key = { base: "median", opt: state.size === 2 ? "q98" : "q84",
      pess: state.size === 2 ? "q02" : "q16" }[kind];
    for (var h = 1; h < P.H; h++) {
      if (observed(v, h)) continue;
      state.cells[v][h] = kind === "free" ? null : pr[key][h - 1];
    }
    cards[v].preset = kind;
    schedule();
  }
  function presetOf(v) {
    var c = state.cells[v], kinds = ["free", "base", "opt", "pess"];
    for (var i = 0; i < kinds.length; i++) {
      var k = kinds[i], key = { base: "median", opt: state.size === 2 ? "q98" : "q84",
        pess: state.size === 2 ? "q02" : "q16" }[k], ok = true;
      for (var h = 1; h < P.H && ok; h++) {
        if (observed(v, h)) continue;
        ok = k === "free" ? c[h] == null : (c[h] != null && Math.abs(c[h] - P.presets[v][key][h - 1]) < 1e-9);
      }
      if (ok) return k;
    }
    return "custom";
  }

  /* ---------------- build the variable cards ---------------- */
  function build() {
    varsBox.innerHTML = "";
    P.user_vars.forEach(function (v) {
      var card = document.createElement("div");
      card.className = "nc-sc-var";
      var title = document.createElement("p");
      title.className = "nc-sc-var__t"; title.textContent = t["var_" + v] || v;
      card.appendChild(title);
      var pres = document.createElement("div");
      pres.className = "nc-sc-var__presets"; pres.setAttribute("role", "group");
      pres.setAttribute("aria-label", title.textContent);
      ["free", "base", "opt", "pess"].forEach(function (k) {
        var b = document.createElement("button");
        b.type = "button"; b.className = "nc-sc-chip"; b.textContent = t[k];
        b.setAttribute("data-preset", k); b.setAttribute("aria-pressed", k === "free" ? "true" : "false");
        b.addEventListener("click", function () { applyPreset(v, k); });
        pres.appendChild(b);
      });
      var cust = document.createElement("span");
      cust.className = "nc-sc-var__custom"; cust.textContent = t.custom; cust.hidden = true;
      pres.appendChild(cust);
      card.appendChild(pres);
      var svg = el("svg", { "class": "nc-sc-mini", viewBox: "0 0 320 150", role: "group",
        "aria-label": title.textContent });
      card.appendChild(svg);
      var inputs = document.createElement("div");
      inputs.className = "nc-sc-var__inputs";
      var ins = [];
      for (var h = 1; h < P.H; h++) (function (h) {
        var lab = document.createElement("label");
        var q = document.createElement("span"); q.textContent = P.quarters[h];
        var inp = document.createElement("input");
        inp.type = "text"; inp.inputMode = "decimal"; inp.autocomplete = "off";
        inp.setAttribute("aria-label", title.textContent + ", " + P.quarters[h]);
        var ob = observed(v, h);
        if (ob) {
          inp.value = fmt(ob.value, 1); inp.disabled = true;
          q.textContent += " · " + (ob.months ? fill(t.partial, { k: ob.months }) : t.observed);
        }
        inp.addEventListener("change", function () {
          var s = inp.value.trim().replace(MINUS, "-").replace(",", ".");
          if (s === "") state.cells[v][h] = null;
          else if (isFinite(+s)) state.cells[v][h] = +s;
          schedule();
        });
        lab.appendChild(q); lab.appendChild(inp); inputs.appendChild(lab); ins[h] = inp;
      })(h);
      card.appendChild(inputs);
      var src = document.createElement("p");
      src.className = "nc-note nc-sc-var__src";
      src.textContent = t["src_" + (P.preset_source && P.preset_source[v] || "bvar")] || "";
      card.appendChild(src);
      varsBox.appendChild(card);
      cards[v] = { card: card, svg: svg, inputs: ins, pres: pres, cust: cust, preset: "free" };
      drag(v);
    });
    root.querySelector("[data-reset]").addEventListener("click", function () {
      P.user_vars.forEach(function (v) { applyPreset(v, "free"); });
    });
    [].forEach.call(root.querySelectorAll("[data-size]"), function (b) {
      b.addEventListener("click", function () {
        var s = +b.getAttribute("data-size"), was = state.size;
        var keep = {}; P.user_vars.forEach(function (v) { keep[v] = presetOf(v); });
        state.size = s;
        [].forEach.call(root.querySelectorAll("[data-size]"), function (x) {
          x.setAttribute("aria-pressed", x === b ? "true" : "false");
        });
        if (was !== s) P.user_vars.forEach(function (v) {
          if (keep[v] === "opt" || keep[v] === "pess") applyPreset(v, keep[v]);
        });
        schedule();
      });
    });
  }

  /* ---------------- compute ---------------- */
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(function () { pending = false; compute(); });
  }
  function userCells() {
    var u = [];
    P.user_vars.forEach(function (v) {
      for (var h = 1; h < P.H; h++) if (state.cells[v][h] != null) u.push({ h: h, v: v, value: state.cells[v][h] });
    });
    return u;
  }
  function compute() {
    if (!eng || state.mode !== "sc") return;
    var u = userCells();
    var r = eng.moments(u);
    var q = eng.quantiles(r, QS);
    /* the model's conditional median of each variable under this scenario */
    P.user_vars.forEach(function (v) {
      freeMed[v] = eng.quantiles(r, { m: 0.5 }, v).m;
    });
    drawChart(q);
    drawTable(q);
    drawPlaus(r);
    P.user_vars.forEach(drawCard);
  }

  function drawChart(q) {
    if (!base) {
      var src = chartBox.querySelector("script[data-series-json]");
      base = JSON.parse(src.textContent);
    }
    var d = JSON.parse(JSON.stringify(base)), k = d.x.indexOf(P.quarters[0]);
    if (k < 1) return;
    d.bands.forEach(function (b) {
      var c = b.cls.replace("ch-band--fc", "");
      var seg = b.segments[0].filter(function (pt) { return pt[0] <= k; });
      for (var h = 1; h < P.H; h++) seg.push([k + h, q["lo" + c][h], q["hi" + c][h]]);
      b.segments = [seg];
    });
    d.lines.forEach(function (l) {
      if (l.cls !== "ch-line--fc") return;
      var seg = [[k, l.segments[0][0][1]]];
      for (var h = 1; h < P.H; h++) seg.push([k + h, q.median[h]]);
      l.segments = [seg];
    });
    d.aria = t.fig_sc;
    window.NFSeries.update(chartBox, d);
  }

  function drawTable(q) {
    if (!tbody) return;
    [].forEach.call(tbody.querySelectorAll("tr[data-h]"), function (tr) {
      var h = +tr.getAttribute("data-h");
      if (h < 1) return;
      [].forEach.call(tr.querySelectorAll("[data-k]"), function (c) { c.textContent = fmt(q[c.getAttribute("data-k")][h], 1); });
    });
  }

  function drawPlaus(r) {
    plaus.hidden = false;
    if (!r.q) { plaus.textContent = t.plaus_none; plaus.className = "nc-sc-plaus"; return; }
    var s = Array.prototype.slice.call(r.d2).sort(function (a, b) { return a - b; });
    /* severity along the scenario's own direction: z = sqrt(d2) (Mahalanobis, in
       sd), P = Phi(-z) the model's probability of an outcome at least this far out
       in that direction (exact per Gaussian draw; median d2 over draws). The
       chi-square with q degrees of freedom is NOT used: a smooth path is closer to
       the centre than a typical wiggly draw, so it would call a 2 sd stress on
       every variable "plausible". */
    var med = s[Math.floor(s.length / 2)], z = Math.sqrt(med);
    var p = window.NFScenarioEngine.chi2sf(med, 1) / 2;
    var lab = z < 1 ? "mild" : z < 2 ? "moderate" : z < 3 ? "severe" : "extreme";
    plaus.className = "nc-sc-plaus is-" + lab;
    plaus.textContent = fill(t.plaus, { z: fmt(z, 1), label: t["sev_" + lab],
      p: p < 0.001 ? "<" + fmt(0.1, 1) : fmt(100 * p, p < 0.01 ? 2 : 1) });
  }

  /* ---------------- the mini chart of one variable ---------------- */
  var G = { W: 320, H: 150, L: 34, R: 8, T: 10, B: 22, nh: 8 };
  function geom(v) {
    var hist = P.history[v].slice(-G.nh), pr = P.presets[v], vals = hist.slice();
    ["q02", "q98", "median"].forEach(function (k) { vals = vals.concat(pr[k]); });
    vals = vals.concat(freeMed[v] || []);
    P.fixed.forEach(function (f) { if (f.v === v) vals.push(f.value); });
    state.cells[v].forEach(function (x) { if (x != null) vals.push(x); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), pad = (hi - lo) * 0.12 || 1;
    var g = cards[v].g || {};
    /* keep the scale while dragging; widen it only when a value leaves it */
    if (g.lo == null || !cards[v].dragging || lo < g.lo || hi > g.hi) { g.lo = lo - pad; g.hi = hi + pad; }
    var n = G.nh + P.H, sx = (G.W - G.L - G.R) / (n - 1);
    g.n = n; g.X = function (i) { return G.L + i * sx; };
    g.Y = function (y) { return G.T + (g.hi - y) / (g.hi - g.lo) * (G.H - G.T - G.B); };
    g.inv = function (py) { return g.hi - (py - G.T) / (G.H - G.T - G.B) * (g.hi - g.lo); };
    g.hist = hist;
    cards[v].g = g;
    return g;
  }
  function drawCard(v) {
    var c = cards[v], g = geom(v), svg = c.svg, pr = P.presets[v], k0 = G.nh;
    var pk = presetOf(v);
    [].forEach.call(c.pres.querySelectorAll("[data-preset]"), function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-preset") === pk ? "true" : "false");
    });
    c.cust.hidden = pk !== "custom";
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    /* the forecast region, shaded from the origin (the site's figure grammar) */
    el("rect", { x: g.X(k0 - 0.5), y: G.T, width: G.W - G.R - g.X(k0 - 0.5), height: G.H - G.B - G.T,
      "class": "nc-sc-mini__region" }, svg);
    /* grid: three ticks */
    var step = niceStep((g.hi - g.lo) / 3), y;
    for (y = Math.ceil(g.lo / step) * step; y <= g.hi; y += step) {
      el("line", { x1: G.L, x2: G.W - G.R, y1: g.Y(y), y2: g.Y(y), "class": "nc-sc-mini__grid" }, svg);
      el("text", { x: G.L - 4, y: g.Y(y) + 3.5, "text-anchor": "end", "class": "nc-sc-mini__tick" }, svg)
        .textContent = fmt(y, step < 1 ? 1 : 0);
    }
    /* the preset band (+/- size sd) and the base path */
    var lo = state.size === 2 ? pr.q02 : pr.q16, hi = state.size === 2 ? pr.q98 : pr.q84, up = [], dn = [];
    for (var h = 1; h < P.H; h++) { up.push(g.X(k0 + h) + "," + g.Y(hi[h - 1])); dn.unshift(g.X(k0 + h) + "," + g.Y(lo[h - 1])); }
    el("polygon", { points: up.concat(dn).join(" "), "class": "nc-sc-mini__band" }, svg);
    el("polyline", { points: up.join(" "), "class": "nc-sc-mini__edge" }, svg);
    el("polyline", { points: dn.slice().reverse().join(" "), "class": "nc-sc-mini__edge" }, svg);
    el("polyline", { points: pr.median.map(function (m, i) { return g.X(k0 + 1 + i) + "," + g.Y(m); }).join(" "),
      "class": "nc-sc-mini__base" }, svg);
    /* history */
    el("polyline", { points: g.hist.map(function (x, i) { return g.X(i) + "," + g.Y(x); }).join(" "),
      "class": "nc-sc-mini__hist" }, svg);
    /* the path: h0 (observed or the model's) then h1..h7 (fixed or free) */
    var path = [], fm = freeMed[v] || [];
    var o0 = observed(v, 0), v0 = o0 ? o0.value : fm[0];
    path.push([k0, v0]);
    for (h = 1; h < P.H; h++) {
      var ob = observed(v, h), x = ob ? ob.value : state.cells[v][h] != null ? state.cells[v][h] : fm[h];
      path.push([k0 + h, x]);
    }
    el("polyline", { points: [[k0 - 1, g.hist[g.hist.length - 1]]].concat(path).map(function (p) {
      return g.X(p[0]) + "," + g.Y(p[1]); }).join(" "), "class": "nc-sc-mini__path" }, svg);
    /* points: observed (ink), fixed (accent, draggable), free (hollow, draggable) */
    path.forEach(function (p, j) {
      var ob = observed(v, j), fixed = j > 0 && state.cells[v][j] != null;
      var cls = ob ? (ob.months ? "is-partial" : "is-observed") : j === 0 ? "is-model" : fixed ? "is-fixed" : "is-free";
      var dot = el("circle", { cx: g.X(p[0]), cy: g.Y(p[1]), r: j > 0 && !ob ? 5 : 3.5,
        "class": "nc-sc-mini__pt " + cls }, svg);
      if (j > 0 && !ob) {
        dot.setAttribute("tabindex", "0");
        dot.setAttribute("role", "slider");
        dot.setAttribute("data-h", j);
        dot.setAttribute("aria-label", (t["var_" + v] || v) + ", " + P.quarters[j]);
        dot.setAttribute("aria-valuenow", p[1].toFixed(2));
        dot.setAttribute("aria-valuetext", fill(t.point, { v: fmt(p[1], 1), q: P.quarters[j] }) +
          (fixed ? "" : " (" + t.free + ")"));
      }
    });
    /* x labels: first history quarter, h0, last */
    [[0, g.hist.length ? P.history.quarters.slice(-G.nh)[0] : ""], [k0, P.quarters[0]], [g.n - 1, P.quarters[P.H - 1]]]
      .forEach(function (a, i) {
        el("text", { x: g.X(a[0]), y: G.H - 6, "text-anchor": i === 0 ? "start" : i === 2 ? "end" : "middle",
          "class": "nc-sc-mini__tick" }, svg).textContent = a[1];
      });
    el("line", { x1: g.X(k0 - 0.5), x2: g.X(k0 - 0.5), y1: G.T, y2: G.H - G.B, "class": "nc-sc-mini__now" }, svg);
    /* inputs */
    for (h = 1; h < P.H; h++) {
      var inp = c.inputs[h];
      if (observed(v, h) || inp === document.activeElement) continue;
      var cv = state.cells[v][h];
      inp.value = cv != null ? fmt(cv, 1).replace(MINUS, "-") : "";
      inp.placeholder = fm[h] != null ? fmt(fm[h], 1).replace(MINUS, "-") : "";
      inp.classList.toggle("is-fixed", cv != null);
    }
  }
  function niceStep(span) {
    var p = Math.pow(10, Math.floor(Math.log(span) / Math.LN10)), r = span / p;
    return (r < 1.5 ? 1 : r < 3 ? 2 : r < 7 ? 5 : 10) * p;
  }

  /* ---------------- dragging and keys ---------------- */
  function drag(v) {
    var c = cards[v], svg = c.svg, active = null;
    function at(e) {
      var pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
      return pt.matrixTransform(svg.getScreenCTM().inverse());
    }
    function column(x) {
      var g = c.g; if (!g) return null;
      var i = Math.round((x - G.L) / ((G.W - G.L - G.R) / (g.n - 1))) - G.nh;
      return i >= 1 && i < P.H && !observed(v, i) ? i : null;
    }
    function set(h, y) { state.cells[v][h] = Math.round(c.g.inv(y) * 10) / 10; schedule(); }
    svg.addEventListener("pointerdown", function (e) {
      var p = at(e), h = column(p.x);
      if (h == null) return;
      active = h; c.dragging = true;
      svg.setPointerCapture(e.pointerId);
      set(h, p.y); e.preventDefault();
    });
    svg.addEventListener("pointermove", function (e) { if (active != null) set(active, at(e).y); });
    function end() { active = null; c.dragging = false; schedule(); }
    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", end);
    svg.addEventListener("keydown", function (e) {
      var h = +(e.target.getAttribute && e.target.getAttribute("data-h"));
      if (!h) return;
      var cur = state.cells[v][h] != null ? state.cells[v][h] : (freeMed[v] || [])[h];
      var d = { ArrowUp: 0.1, ArrowDown: -0.1, PageUp: 1, PageDown: -1 }[e.key];
      if (d != null) state.cells[v][h] = Math.round((cur + (e.shiftKey ? d * 10 : d)) * 10) / 10;
      else if (e.key === "Delete" || e.key === "Backspace") state.cells[v][h] = null;
      else return;
      e.preventDefault();
      compute();
      var again = svg.querySelector('[data-h="' + h + '"]');
      if (again) again.focus();
    });
  }
})();
