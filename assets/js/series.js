/* Interactive series charts: hover values, keyboard reading, drag-to-zoom and
   period presets, on top of partials/fig-series.html.
   Progressive enhancement only: without this file the server-rendered SVG is the
   complete chart. With it, each [data-series] box re-renders the same chart (same
   classes and viewBox, so no layout shift) from its embedded JSON and adds the
   interaction. Follows main.js: init(root) is idempotent per <main>, never looks
   elements up by id, and re-runs on `bundle:route`.
   Language: each box carries its strings and decimal separator in data-i18n
   (from Hugo's i18n/<lang>.yaml via partials/fig-series.html); the English below
   is only the fallback when the attribute is missing. */
(function () {
  "use strict";

  var MINUS = "−";
  var EN = {
    dec: ".", hint: "Hover for values · drag to zoom", all: "All", y10: "10y", y5: "5y", ysuf: "y",
    reset: "Reset zoom", value: "value", band: "60% band", to: " to ", estimate: "estimate",
    zoomed: "Zoomed to {a} to {b}.", keys: "Use the arrow keys to read values."
  };

  function strings(box) {
    var t = {}, k, u = null;
    try { u = JSON.parse(box.getAttribute("data-i18n") || "null"); } catch (e) { u = null; }
    for (k in EN) t[k] = u && typeof u[k] === "string" ? u[k] : EN[k];
    return t;
  }
  /* numbers in the page language: U+2212 minus, i18n decimal separator */
  function num(v, d, t) {
    var s = Number(v).toFixed(d == null ? 2 : d);
    if (t && t.dec !== ".") s = s.replace(".", t.dec);
    return s.charAt(0) === "-" ? MINUS + s.slice(1) : s;
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function niceStep(span) {
    return span <= 3 ? 0.5 : span <= 9 ? 1 : span <= 24 ? 2 : span <= 60 ? 5 : 10;
  }
  function isQuarterly(d) { return d.x.length && /^\d{4}Q\d$/.test(d.x[0]); }

  /* index -> value lookups, rebuilt from the gap-free segments */
  function lookups(d) {
    var lines = (d.lines || []).map(function (l) {
      var at = {};
      (l.segments || []).forEach(function (s) { s.forEach(function (p) { at[p[0]] = p[1]; }); });
      return { line: l, at: at };
    });
    var bands = (d.bands || []).map(function (b) {
      var at = {};
      (b.segments || []).forEach(function (s) { s.forEach(function (p) { at[p[0]] = [p[1], p[2]]; }); });
      return { band: b, at: at };
    });
    return { lines: lines, bands: bands };
  }

  /* y range of what is visible in [a, b]; the full view keeps the exported range,
     so off-scale quarters (COVID) stay clipped until someone zooms on them */
  function yRange(st) {
    var d = st.d, a = st.a, b = st.b, vals = [], i;
    if (!st.zoomed) return [+d.y[0], +d.y[1]];
    /* quarters flagged off scale (COVID) stay clipped in wide windows, so a 10-year
       view is not flattened by one quarter; zoom in close to see them whole */
    var skip = {};
    if (b - a + 1 > 12) (d.offscale || []).forEach(function (o) {
      var k = d.x.indexOf(o.quarter); if (k >= 0) skip[k] = true;
    });
    st.lk.lines.forEach(function (s) { for (i = a; i <= b; i++) if (s.at[i] != null && !skip[i]) vals.push(s.at[i]); });
    st.lk.bands.forEach(function (s) { for (i = a; i <= b; i++) if (s.at[i] && !skip[i]) vals.push(s.at[i][0], s.at[i][1]); });
    (d.points || []).forEach(function (p) {
      if (p.i >= a && p.i <= b) { vals.push(p.y); if (p.lo != null) vals.push(p.lo, p.hi); }
    });
    if (!vals.length) return [+d.y[0], +d.y[1]];
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var pad = 0.08 * Math.max(hi - lo, 0.5);
    lo -= pad; hi += pad;
    var step = niceStep(hi - lo);
    return [Math.floor(lo / step) * step, Math.ceil(hi / step) * step];
  }

  function ticks(st) {
    var d = st.d, a = st.a, b = st.b, out = [], i;
    if (!st.zoomed) return (d.xticks || []).map(function (t) {
      var lab = d.x[t];
      return { i: t, label: /Q1$/.test(lab) ? lab.slice(0, 4) : lab };
    });
    var n = b - a + 1, every = Math.max(1, Math.ceil(n / 8));
    for (i = a; i <= b; i += every) out.push({ i: i, label: d.x[i] });
    return out;
  }

  /* stacked bars per weekly change (positive parts up, negative down) and a tick at
     the total: the lower panel (d.strip) or, alone, a bars-only chart (d.bars: own x
     axis, grid at sp.ticks, no label); mirrors partials/fig-series.html */
  function strip(sp, a, b, X, sx, sT, sH, x0, x1, fs, t, alone) {
    function f(v) { return v.toFixed(1); }
    var lim = +sp.lim, z = sT + sH / 2, ss = (sH / 2) / lim;
    var bw = alone ? Math.min(sx * 4, fs * 2) : Math.min(sx * 5, fs * 1.2);
    var o = ['<g class="series__strip">' + (alone ? "" : '<text class="ch-tick strip__label" x="' + x0 + '" y="' + f(sT - fs * 0.7) + '">' + esc(sp.label) + "</text>")];
    (sp.ticks || [lim, 0, -lim]).forEach(function (k) {
      var y = z - k * ss;
      o.push('<line class="' + (k ? "strip__grid" : "series__zero") + '" x1="' + x0 + '" x2="' + x1 + '" y1="' + f(y) + '" y2="' + f(y) + '"/>' +
        '<text class="ch-tick" x="' + f(x0 - fs * 0.5) + '" y="' + f(y + fs * 0.35) + '" text-anchor="end">' +
        (k > 0 ? "+" : "") + num(k, lim < 1 ? 2 : 1, t) + "</text>");
    });
    (sp.bars || []).forEach(function (bar) {
      if (bar.i < a || bar.i > b) return;
      var x = X(bar.i) - bw / 2, up = 0, dn = 0;
      o.push('<g class="strip__bar">');
      bar.parts.forEach(function (p) {
        var v = +p.v, top, bot;
        if (v > 0) { top = z - Math.min(lim, up + v) * ss; bot = z - Math.min(lim, up) * ss; up += v; }
        else { top = z + Math.min(lim, dn) * ss; bot = z + Math.min(lim, dn - v) * ss; dn -= v; }
        o.push('<rect class="strip-seg strip-seg--' + esc(p.key) + '" x="' + f(x) + '" y="' + f(top) +
          '" width="' + f(bw) + '" height="' + f(Math.max(0.5, bot - top)) + '"/>');
      });
      var yt = z - Math.max(-lim, Math.min(lim, +bar.total)) * ss;
      o.push('<line class="strip__total" x1="' + f(x - 2) + '" x2="' + f(x + bw + 2) + '" y1="' + f(yt) + '" y2="' + f(yt) + '"/>');
      /* alone: the move's number over its bar, as on the path's markers */
      if (alone && bar.n != null) o.push('<text class="ch-tick strip__n" x="' + f(x + bw / 2) + '" y="' +
        f(z - Math.min(lim, up) * ss - fs * 0.5) + '" text-anchor="middle">' + esc(bar.n) + "</text>");
      o.push("</g>");
    });
    o.push("</g>");
    return o.join("");
  }

  function render(box) {
    var st = box._series, d = st.d, a = st.a, b = st.b;
    var W = st.w, H = st.h, fs = st.fs;
    var L = fs * 3.2, R = fs * (d.right || 1.2), T = fs * 1.4, B = fs * 2.4, pw = W - L - R, ph = H - T - B;
    /* optional lower panel (d.strip): the path keeps the top, the strip the bottom */
    var ph0 = ph, sT = 0, sH = 0;
    if (d.strip) { sH = ph0 * d.strip.frac; ph = ph0 - sH - fs * 2.4; sT = T + ph + fs * 2.4; }
    else if (d.bars) { sH = ph0; sT = T; }
    var sx = pw / Math.max(1, b - a);
    var yr = yRange(st), y0 = yr[0], y1 = yr[1], sy = ph / (y1 - y0);
    function X(i) { return L + (i - a) * sx; }
    function Y(v) { return T + (y1 - Math.max(y0, Math.min(y1, v))) * sy; }
    function f(v) { return v.toFixed(1); }
    st.geo = { L: L, T: T, pw: pw, ph: ph0, sx: sx, X: X, Y: Y, W: W };

    var o = ['<svg class="series series--live" viewBox="0 0 ' + W + " " + H +
      '" role="img" tabindex="0" aria-label="' + esc(d.aria) +
      (st.zoomed ? " " + esc(st.t.zoomed.replace("{a}", d.x[a]).replace("{b}", d.x[b])) : "") +
      " " + esc(st.t.keys) + '" style="--fs:' + fs + 'px">'];
    var step = niceStep(y1 - y0), v;
    /* optional forecast region (d.region {i, before, after}): shaded from the origin
       to the right edge, the origin dotted, "history | forecast" above it */
    var rg = d.region, rx = rg && rg.i >= a && rg.i <= b ? X(rg.i) : null;
    if (rx !== null) o.push('<rect class="series__region" x="' + f(rx) + '" y="' + T + '" width="' + f(W - R - rx) +
      '" height="' + ph0 + '"/>');
    o.push('<g class="series__grid">');
    for (v = Math.ceil(y0 / step - 1e-9) * step; !d.bars && v <= y1 + 1e-9; v += step) {
      o.push('<line x1="' + L + '" x2="' + (W - R) + '" y1="' + f(Y(v)) + '" y2="' + f(Y(v)) + '"' +
        (d.zero && Math.abs(v) < 1e-9 ? ' class="series__zero"' : "") + "/>");
      o.push('<text class="ch-tick" x="' + f(L - fs * 0.5) + '" y="' + f(Y(v) + fs * 0.35) +
        '" text-anchor="end">' + num(v, step < 1 ? 1 : 0, st.t) + "</text>");
    }
    o.push('</g><g class="series__xaxis">');
    var lastX = -1e9;
    ticks(st).filter(function (t) {
      var ok = X(t.i) - lastX >= fs * 3.6;
      if (ok) lastX = X(t.i);
      return ok;
    }).forEach(function (t) {
      o.push('<line x1="' + f(X(t.i)) + '" x2="' + f(X(t.i)) + '" y1="' + (T + ph0) + '" y2="' +
        f(T + ph0 + fs * 0.4) + '"/><text class="ch-tick" x="' + f(X(t.i)) + '" y="' +
        f(T + ph0 + fs * 1.6) + '" text-anchor="middle">' + esc(t.label) + "</text>");
    });
    o.push("</g>");
    (d.bands || []).forEach(function (bd) {
      (bd.segments || []).forEach(function (s) {
        var up = [], dn = [], pu = null, pd = null;
        s.forEach(function (p) {
          if (p[0] < a || p[0] > b) return;
          var x = f(X(p[0])), yu = Y(p[2]), yd = Y(p[1]);
          if (bd.step && pu !== null) { up.push(x + "," + f(pu)); dn.unshift(x + "," + f(pd)); }
          up.push(x + "," + f(yu));
          dn.unshift(x + "," + f(yd));
          pu = yu; pd = yd;
        });
        if (up.length > 1) o.push('<polygon class="ch-band ' + bd.cls + '" points="' + up.join(" ") + " " + dn.join(" ") + '"/>');
        /* drawn edges (bd.edge: "dash" or "solid"), as on the illustrative fan */
        if (bd.edge && up.length > 1) o.push('<polyline class="ch-bedge ch-bedge--' + bd.edge + " " + bd.cls +
          '-edge" points="' + up.join(" ") + '"/><polyline class="ch-bedge ch-bedge--' + bd.edge + " " + bd.cls +
          '-edge" points="' + dn.slice().reverse().join(" ") + '"/>');
      });
    });
    if (rx !== null) {
      o.push('<line class="series__origin" x1="' + f(rx) + '" x2="' + f(rx) + '" y1="' + f(T - fs * 0.6) + '" y2="' + (T + ph0) + '"/>');
      if (rg.before) o.push('<text class="ch-label series__rlabel" x="' + f(rx - fs * 0.5) + '" y="' + f(T - fs * 0.6) +
        '" text-anchor="end">' + esc(rg.before) + "</text>");
      if (rg.after) o.push('<text class="ch-label series__rlabel" x="' + f(rx + fs * 0.5) + '" y="' + f(T - fs * 0.6) + '">' +
        esc(rg.after) + "</text>");
    }
    if (d.strip || d.bars) o.push(strip(d.strip || d.bars, a, b, X, sx, sT, sH, L, W - R, fs, st.t, !d.strip));
    var placed = [];
    (d.vlines || []).slice().reverse().forEach(function (v) {   /* the newest label wins */
      if (v.i < a || v.i > b) return;
      var x = X(v.i), wl = String(v.text).length * fs * 0.82 * 0.66, end = v.i >= b;
      var x0 = end ? x - wl : x - wl / 2, x1 = end ? x : x + wl / 2;
      var free = placed.every(function (r) { return x1 + fs * 0.5 < r[0] || x0 - fs * 0.5 > r[1]; });
      o.push('<line class="series__vline" x1="' + f(x) + '" x2="' + f(x) + '" y1="' + T + '" y2="' + (T + ph0) + '"/>');
      if (!free) return;
      placed.push([x0, x1]);
      o.push('<text class="series__vlabel" x="' + f(x) + '" y="' + f(T - fs * 0.4) + '" text-anchor="' +
        (end ? "end" : "middle") + '">' + esc(v.text) + "</text>");
    });
    (d.lines || []).forEach(function (l) {
      (l.segments || []).forEach(function (s) {
        var pts = [], prev = null;
        s.forEach(function (p) {
          if (p[0] < a || p[0] > b) return;
          var x = X(p[0]), y = Y(p[1]);
          if (l.step && prev !== null) pts.push(f(x) + "," + f(prev));
          pts.push(f(x) + "," + f(y));
          prev = y;
        });
        if (pts.length > 1) o.push('<polyline class="ch-line ' + l.cls + '" points="' + pts.join(" ") + '"/>');
      });
    });
    /* numbered badges need room: if two would touch, draw only the markers */
    var nx = (d.notes || []).filter(function (nt) { return nt.i >= a && nt.i <= b; })
      .map(function (nt) { return X(nt.i); }).sort(function (p, q) { return p - q; });
    var roomy = nx.every(function (x, k) { return !k || x - nx[k - 1] >= fs * 1.75; });
    (d.notes || []).forEach(function (nt) {
      if (nt.i < a || nt.i > b) return;
      if (!roomy) {
        o.push('<circle class="series__mark" cx="' + f(X(nt.i)) + '" cy="' + f(Y(nt.y)) + '" r="3"/>');
        return;
      }
      var x = X(nt.i), y = Y(nt.y), by = y - fs * 2, r = fs * 0.78;
      if (by < T + fs) by = y + fs * 2;
      o.push('<g class="series__note"><line class="ch-leader" x1="' + f(x) + '" x2="' + f(x) + '" y1="' + f(y) +
        '" y2="' + f(by) + '"/><circle class="series__mark" cx="' + f(x) + '" cy="' + f(y) + '" r="3.5"/>' +
        '<rect class="series__badge" x="' + f(x - r) + '" y="' + f(by - r) + '" width="' + f(2 * r) + '" height="' + f(2 * r) +
        '"/><text class="series__badge-n" x="' + f(x) + '" y="' + f(by + fs * 0.36) + '" text-anchor="middle">' + nt.n + "</text></g>");
    });
    (d.points || []).forEach(function (pt) {
      if (pt.i < a || pt.i > b) return;
      var x = X(pt.i), y = Y(pt.y);
      if (pt.lo != null) {
        var ylo = Y(pt.lo), yhi = Y(pt.hi);
        o.push('<line class="series__whisker" x1="' + f(x) + '" x2="' + f(x) + '" y1="' + f(ylo) + '" y2="' + f(yhi) + '"/>' +
          '<line class="series__whisker" x1="' + f(x - 6) + '" x2="' + f(x + 6) + '" y1="' + f(ylo) + '" y2="' + f(ylo) + '"/>' +
          '<line class="series__whisker" x1="' + f(x - 6) + '" x2="' + f(x + 6) + '" y1="' + f(yhi) + '" y2="' + f(yhi) + '"/>');
      }
      o.push('<circle class="series__point' + (pt.cls ? " " + esc(pt.cls) : "") + '" cx="' + f(x) + '" cy="' + f(y) +
        '" r="5"/><text class="ch-label ' + esc(pt.lcls || "ch-label--accent ch-label--strong") + '" x="' +
        f(pt.anchor === "start" ? x + fs * 0.8 : x - fs * 0.8) + '" y="' + f(y + fs * (0.35 + (+pt.dy || 0))) +
        '" text-anchor="' + (pt.anchor === "start" ? "start" : "end") + '">' + esc(pt.text) + "</text>");
    });
    /* end labels (bands' and lines' endlabel) right of the last visible quarter, pushed
       apart so they never overlap */
    var ends = [];
    (d.bands || []).forEach(function (bd) {
      if (!bd.endlabel) return;
      var s = bd.segments[bd.segments.length - 1], p = s && s[s.length - 1];
      if (p && p[0] === b) ends.push({ y: Y(p[2]), text: bd.endlabel, cls: "ch-label--accent" });
    });
    (d.lines || []).forEach(function (l) {
      if (!l.endlabel) return;
      var s = l.segments[l.segments.length - 1], p = s && s[s.length - 1];
      if (p && p[0] === b) ends.push({ y: Y(p[1]), text: l.endlabel, cls: "ch-label--accent ch-label--strong" });
    });
    ends.sort(function (p, q) { return p.y - q.y; });
    ends.forEach(function (e, k) {
      if (k && e.y - ends[k - 1].y < fs * 1.05) e.y = ends[k - 1].y + fs * 1.05;
      o.push('<text class="ch-label ' + e.cls + '" x="' + f(X(b) + fs * 0.6) + '" y="' + f(e.y + fs * 0.35) + '">' +
        esc(e.text) + "</text>");
    });
    o.push('<line class="series__cross" x1="0" x2="0" y1="' + T + '" y2="' + (T + ph0) + '" visibility="hidden"/>');
    o.push('<g class="series__dots"></g>');
    o.push('<rect class="series__sel" x="0" y="' + T + '" width="0" height="' + ph0 + '" visibility="hidden"/>');
    o.push('<rect class="series__hit" x="' + f(L - sx / 2) + '" y="' + T + '" width="' + f(pw + sx) + '" height="' + ph0 + '"/>');
    o.push("</svg>");

    var old = box.querySelector("svg.series");
    var tmp = document.createElement("div");
    tmp.innerHTML = o.join("");
    var svg = tmp.firstChild;
    old.parentNode.replaceChild(svg, old);
    st.svg = svg;
    bindSvg(box);
    syncTools(box);
  }

  /* ---------------- reading values ---------------- */
  function indexAt(box, clientX) {
    var st = box._series, g = st.geo, rect = st.svg.getBoundingClientRect();
    var x = (clientX - rect.left) * (g.W / rect.width);
    var i = Math.round((x - g.L) / g.sx) + st.a;
    return Math.max(st.a, Math.min(st.b, i));
  }

  function show(box, i) {
    var st = box._series, d = st.d, g = st.geo, unit = d.unit || "", t = st.t;
    st.cur = i;
    var x = g.X(i), cross = st.svg.querySelector(".series__cross");
    cross.setAttribute("x1", x.toFixed(1)); cross.setAttribute("x2", x.toFixed(1));
    cross.setAttribute("visibility", "visible");
    var dots = [], rows = [];
    st.lk.lines.forEach(function (s) {
      var v = s.at[i];
      /* notip: drawn only (a connector); tipfrom: listed from that index on */
      if (v == null || s.line.notip || (s.line.tipfrom != null && i < s.line.tipfrom)) return;
      dots.push('<circle class="series__hl ' + s.line.cls + '" cx="' + x.toFixed(1) + '" cy="' + g.Y(v).toFixed(1) + '" r="4"/>');
      rows.push('<li><span class="legend__sw legend__sw--' + s.line.cls.replace("ch-line--", "") + '"></span>' +
        esc(s.line.label || t.value) + "<b>" + num(v, 2, t) + unit + "</b></li>");
    });
    var tb = ((d.points || []).filter(function (p) { return p.i === i && p.tipband; })[0] || {}).tipband;
    /* bands are drawn widest first (so narrower shades sit on top); list them narrowest first */
    st.lk.bands.slice().reverse().forEach(function (s) {
      var bd = s.at[i];
      if (!bd || Math.abs(bd[1] - bd[0]) < 1e-9) return;
      var mod = s.band.cls.replace("ch-band--", "");
      /* a point may re-colour the bands at its quarter (the nowcast quarter of the fan) */
      if (tb) mod = mod.replace(/^[a-z]+(?=\d)/, tb);
      rows.push('<li><span class="series-tip__band series-tip__band--' + esc(mod) + '"></span>' +
        esc(s.band.label || t.band) + "<b>" + num(bd[0], 2, t) + esc(t.to) + num(bd[1], 2, t) + unit + "</b></li>");
    });
    (d.points || []).forEach(function (p) {
      if (p.i !== i) return;
      rows.push('<li><span class="series-tip__pt' + (p.cls ? " " + p.cls.replace("series__point", "series-tip__pt") : "") + '"></span>' +
        esc(p.label || (p.text && p.cls ? p.text.replace(/ [\u2212\-]?[\d.,]+$/, "") : (p.lo != null ? t.estimate : t.value))) + "<b>" + num(p.y, 2, t) + unit + "</b></li>");
      if (p.lo != null) rows.push("<li><span class=\"series-tip__band\"></span>" + esc(p.band || t.band) + "<b>" + num(p.lo, 2, t) + esc(t.to) + num(p.hi, 2, t) + unit + "</b></li>");
    });
    (d.notes || []).forEach(function (nt) {
      if (nt.i === i) rows.push('<li class="series-tip__note"><span class="move__n">' + nt.n + "</span>" + esc(nt.text) + "</li>");
    });
    (((d.strip || d.bars) && (d.strip || d.bars).bars) || []).forEach(function (bar) {
      if (bar.i !== i) return;
      var sp = d.strip || d.bars;
      if (sp.total_label) rows.push('<li class="series-tip__news"><span class="strip-tick" aria-hidden="true"></span>' +
        esc(sp.total_label) + "<b>" + (bar.total > 0 ? "+" : "") + num(bar.total, 2, t) + "</b></li>");
      bar.items.forEach(function (it) {
        rows.push('<li class="series-tip__news"><span class="legend__sq strip-sq--' + esc(it.key) + '"></span>' +
          esc(it.label) + "<b>" + (it.v > 0 ? "+" : "") + num(it.v, 2, t) + "</b></li>");
      });
    });
    st.svg.querySelector(".series__dots").innerHTML = dots.join("");
    var tip = st.tip;
    tip.innerHTML = '<p class="series-tip__x">' + esc((d.xtip && d.xtip[i]) || d.x[i]) + "</p><ul>" + rows.join("") + "</ul>";
    tip.hidden = false;
    var br = box.getBoundingClientRect(), sr = st.svg.getBoundingClientRect();
    var px = sr.left - br.left + x * (sr.width / g.W);
    var right = px > br.width / 2;
    tip.style.left = right ? "" : (px + 14) + "px";
    tip.style.right = right ? (br.width - px + 14) + "px" : "";
    tip.style.top = (sr.top - br.top + g.T * (sr.height / st.h)) + "px";
  }

  function hide(box) {
    var st = box._series;
    st.tip.hidden = true;
    st.svg.querySelector(".series__cross").setAttribute("visibility", "hidden");
    st.svg.querySelector(".series__dots").innerHTML = "";
  }

  /* ---------------- zoom ---------------- */
  function zoom(box, a, b) {
    var st = box._series, n = st.d.x.length;
    a = Math.max(0, Math.min(a, b)); b = Math.min(n - 1, Math.max(a, b));
    if (b - a < 2) return;
    st.a = a; st.b = b; st.zoomed = !(a === 0 && b === n - 1);
    render(box);
  }
  function reset(box) { zoom(box, 0, box._series.d.x.length - 1); }

  function bindSvg(box) {
    var st = box._series, svg = st.svg;
    svg.addEventListener("pointerdown", function (e) {
      if (e.button !== 0) return;
      st.drag = indexAt(box, e.clientX);
      try { svg.setPointerCapture(e.pointerId); } catch (err) { /* old browsers */ }
    });
    svg.addEventListener("pointermove", function (e) {
      var i = indexAt(box, e.clientX);
      show(box, i);
      if (st.drag == null) return;
      var sel = svg.querySelector(".series__sel"), x0 = st.geo.X(Math.min(st.drag, i)), x1 = st.geo.X(Math.max(st.drag, i));
      sel.setAttribute("x", x0.toFixed(1)); sel.setAttribute("width", Math.max(0, x1 - x0).toFixed(1));
      sel.setAttribute("visibility", Math.abs(i - st.drag) >= 1 ? "visible" : "hidden");
    });
    svg.addEventListener("pointerup", function (e) {
      if (st.drag == null) return;
      var i = indexAt(box, e.clientX), a = st.drag;
      st.drag = null;
      svg.querySelector(".series__sel").setAttribute("visibility", "hidden");
      if (Math.abs(i - a) >= 2) zoom(box, Math.min(a, i), Math.max(a, i));
    });
    svg.addEventListener("pointerleave", function () { if (st.drag == null) hide(box); });
    svg.addEventListener("dblclick", function () { reset(box); });
    svg.addEventListener("focus", function () { show(box, st.cur != null && st.cur >= st.a && st.cur <= st.b ? st.cur : st.b); });
    svg.addEventListener("blur", function () { hide(box); });
    svg.addEventListener("keydown", function (e) {
      var i = st.cur == null ? st.b : st.cur;
      if (e.key === "ArrowLeft") i = Math.max(st.a, i - 1);
      else if (e.key === "ArrowRight") i = Math.min(st.b, i + 1);
      else if (e.key === "Home") i = st.a;
      else if (e.key === "End") i = st.b;
      else if (e.key === "Escape") { hide(box); return; }
      else return;
      e.preventDefault();
      show(box, i);
    });
  }

  /* ---------------- toolbar: period presets and reset ---------------- */
  function syncTools(box) {
    var st = box._series;
    [].forEach.call(st.tools.querySelectorAll("button"), function (bt) {
      var k = bt.getAttribute("data-range");
      var on = k === "reset" ? st.zoomed : (k === "all" ? !st.zoomed : (st.zoomed && st.a === +k && st.b === st.d.x.length - 1));
      if (k === "reset") bt.hidden = !st.zoomed || st.presets;
      else bt.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function tools(box) {
    var st = box._series, n = st.d.x.length, html = [], t = st.t;
    st.presets = isQuarterly(st.d) && n >= 24;
    if (st.presets) {
      html.push('<button type="button" data-range="all">' + esc(t.all) + "</button>");
      /* window presets in years: the chart's own list (d.presets) or 10 and 5;
         the longest is offered only when the series is clearly longer */
      var ys = st.d.presets || [10, 5];
      ys.forEach(function (y, j) {
        var q = 4 * y + 1;
        if (j === ys.length - 1 || n > q + 4)
          html.push('<button type="button" data-range="' + Math.max(0, n - q) + '">' +
                    esc(y === 10 ? t.y10 : y === 5 ? t.y5 : y + (t.ysuf || "y")) + "</button>");
      });
    }
    html.push('<button type="button" data-range="reset" hidden>' + esc(t.reset) + "</button>");
    var bar = document.createElement("div");
    bar.className = "series-tools";
    bar.innerHTML = '<span class="series-tools__hint">' + esc(t.hint) + "</span>" + html.join("");
    bar.addEventListener("click", function (e) {
      var bt = e.target.closest("button");
      if (!bt) return;
      var k = bt.getAttribute("data-range");
      if (k === "all" || k === "reset") reset(box);
      else zoom(box, +k, n - 1);
    });
    box.insertBefore(bar, box.firstChild);
    st.tools = bar;
  }

  /* ---------------- per-<main> setup ---------------- */
  function setupBox(box) {
    if (box.hasAttribute("data-series-ready")) return;
    var src = box.querySelector("script[data-series-json]");
    if (!src || !box.querySelector("svg.series")) return;
    var d;
    try { d = JSON.parse(src.textContent); } catch (e) { return; }
    box.setAttribute("data-series-ready", "");
    box._series = { d: d, lk: lookups(d), a: 0, b: d.x.length - 1, zoomed: false, t: strings(box),
      w0: +box.getAttribute("data-w"), h0: +box.getAttribute("data-h"), fs: +box.getAttribute("data-fs") };
    fit(box);
    var tip = document.createElement("div");
    tip.className = "series-tip"; tip.hidden = true;
    tip.setAttribute("aria-live", "polite");
    box.appendChild(tip);
    box._series.tip = tip;
    tools(box);
    render(box);
  }

  /* geometry for the box's real width: on a narrow screen the viewBox takes the CSS
     width (one unit = one pixel, so text keeps its size) and a taller aspect;
     wide screens keep the designed size. Returns true if the size changed. */
  function fit(box) {
    var st = box._series, cw = box.clientWidth, w = st.w0, h = st.h0;
    if (cw && cw < st.w0 * 0.8) {
      w = Math.round(cw);
      h = Math.round(Math.max(st.h0 * w / st.w0, Math.min(st.h0, w * (st.d.strip ? 1.3 : 0.8))));
    }
    var changed = w !== st.w || h !== st.h;
    st.w = w; st.h = h;
    return changed;
  }
  var resizing = null;
  window.addEventListener("resize", function () {
    clearTimeout(resizing);
    resizing = setTimeout(function () {
      [].forEach.call(document.querySelectorAll("[data-series-ready]"), function (box) {
        if (box._series && fit(box)) render(box);
      });
    }, 150);
  }, { passive: true });

  /* public: redraw a chart with new data (the scenario tool), zoom reset */
  window.NFSeries = {
    update: function (box, d) {
      var st = box && box._series;
      if (!st) return false;
      st.d = d; st.lk = lookups(d); st.a = 0; st.b = d.x.length - 1; st.zoomed = false;
      render(box);
      return true;
    }
  };

  function init(root) {
    if (!root) return;
    [].forEach.call(root.querySelectorAll("[data-series]"), setupBox);
  }
  function start() {
    init(document.querySelector("main:not([hidden])") || document.querySelector("main"));
  }
  document.addEventListener("bundle:route", function (e) { if (e.detail && e.detail.main) init(e.detail.main); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
