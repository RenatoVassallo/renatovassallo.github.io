/* NowForecasting scenario engine: exact Gaussian conditioning of a VAR's forecast
   paths, draw by draw, in the browser. The JavaScript twin of
   forecast/scenario.py:Engine (tests/test_scenario.py checks they agree).
   Copied to the website by publish/site_export.py together with the payload it
   reads, so the two always match (payload "version").

   Per draw d, under hard conditions Y_C = c the stacked path is Gaussian:
   mean = m + Sigma[:, C] K^-1 (c - m_C), var = diag(Sigma - Sigma[:, C] K^-1
   Sigma[C, :]), K = Sigma[C, C], Sigma = M M' with M block lower Toeplitz from
   the impulse blocks theta. The fan is the exact quantile of the equal-weight
   mixture of these Gaussians (Rao-Blackwellised: no simulated shocks).
   Severity: d2 of the user's cells given the h0 conditions, from the same
   Cholesky factor.
   Spread factor (payload "spread", one per step, 1 at h0): the target's path
   is published as med + k (y - med), med the predictive median of the step
   under the conditions in force; per draw the mean and sd are mapped. */
(function (root) {
  "use strict";
  var VERSION = 4;

  /* standard normal CDF: Hart (1968), as in forecast/scenario.py:ncdf */
  function ncdf(x) {
    var a = Math.abs(x), t;
    if (a > 37) t = 0;
    else {
      var e = Math.exp(-0.5 * a * a);
      if (a < 7.07106781186547) {
        var num = ((((((3.52624965998911e-02 * a + 0.700383064443688) * a + 6.37396220353165) * a
          + 33.912866078383) * a + 112.079291497871) * a + 221.213596169931) * a + 220.206867912376);
        var den = (((((((8.83883476483184e-02 * a + 1.75566716318264) * a + 16.064177579207) * a
          + 86.7807322029461) * a + 296.564248779674) * a + 637.333633378831) * a
          + 793.826512519948) * a + 440.413735824752);
        t = e * num / den;
      } else {
        var b = a + 0.65; b = a + 4 / b; b = a + 3 / b; b = a + 2 / b; b = a + 1 / b;
        t = e / b / 2.506628274631;
      }
    }
    return x > 0 ? 1 - t : t;
  }

  /* numpy "linear" quantile of an array (sorted in place) */
  function empQuantile(col, p) {
    col.sort();
    var pos = p * (col.length - 1), lo = Math.floor(pos), hi = Math.min(col.length - 1, lo + 1);
    return col[lo] + (col[hi] - col[lo]) * (pos - lo);
  }

  /* p-quantile of the equal-weight mixture of N(mu[i], sd[i]^2): safeguarded
     Newton from the moment-matched normal (forecast/scenario.py:mix_quantile) */
  function mixQuantile(mu, sd, p) {
    var D = mu.length, i, smax = 0;
    for (i = 0; i < D; i++) if (sd[i] > smax) smax = sd[i];
    if (smax < 1e-9) return empQuantile(Float64Array.from(mu), p);
    var mean = 0, m2 = 0, lo = Infinity, hi = -Infinity;
    for (i = 0; i < D; i++) {
      mean += mu[i]; m2 += sd[i] * sd[i] + mu[i] * mu[i];
      lo = Math.min(lo, mu[i] - 10 * sd[i]); hi = Math.max(hi, mu[i] + 10 * sd[i]);
    }
    mean /= D;
    var s = Math.sqrt(Math.max(m2 / D - mean * mean, 1e-300));
    var x = Math.min(Math.max(mean + s * 4.91 * (Math.pow(p, 0.14) - Math.pow(1 - p, 0.14)), lo), hi);
    for (var it = 0; it < 100; it++) {
      var F = 0, f = 0;
      for (i = 0; i < D; i++) {
        if (sd[i] > 0) {
          var u = (x - mu[i]) / sd[i];
          F += ncdf(u); f += Math.exp(-0.5 * u * u) / (2.5066282746310002 * sd[i]);
        } else if (x >= mu[i]) F += 1;
      }
      F /= D; f /= D;
      if (F < p) lo = x; else hi = x;
      if (Math.abs(F - p) < 1e-12 || hi - lo < 1e-10) break;
      var xn = f > 0 ? x - (F - p) / f : lo - 1;
      x = (xn > lo && xn < hi) ? xn : 0.5 * (lo + hi);
    }
    return x;
  }

  function Engine(p) {
    if (p.version !== VERSION) throw new Error("scenario payload version " + p.version + " != engine " + VERSION);
    var D = p.n_draws, H = p.H, n = p.n, N = H * n;
    this.p = p; this.D = D; this.H = H; this.n = n; this.N = N;
    this.ix = {}; for (var i = 0; i < n; i++) this.ix[p.order[i]] = i;
    var M = new Float64Array(N * N);
    this.S = new Float64Array(D * N * N);           /* Sigma per draw */
    this.m = new Float64Array(p.m);
    this.anchor = new Float64Array(p.anchor);
    /* other h0 cells pinned per draw (an unpublished China quarter at its
       satellite nowcast density): [{h, v, values}] */
    this.anchorCells = (p.anchor_cells || []).map(function (a) {
      return { h: a.h, v: a.v, values: new Float64Array(a.values) };
    });
    for (var d = 0; d < D; d++) {
      M.fill(0);
      var tb = d * H * n * n;
      for (var h = 0; h < H; h++) for (var k = 0; k <= h; k++) {
        var t0 = tb + (h - k) * n * n;
        for (var a = 0; a < n; a++) for (var b = 0; b < n; b++)
          M[(h * n + a) * N + k * n + b] = p.theta[t0 + a * n + b];
      }
      var so = d * N * N;
      for (var r = 0; r < N; r++) {
        for (var s = 0; s <= r; s++) {               /* M is lower triangular */
          var acc = 0, lim = Math.min(r, s);
          for (var j = 0; j <= lim; j++) acc += M[r * N + j] * M[s * N + j];
          this.S[so + r * N + s] = acc; this.S[so + s * N + r] = acc;
        }
      }
    }
  }

  Engine.prototype.cell = function (h, v) { return h * this.n + this.ix[v]; };

  /* user: [{h, v, value}] hard conditions on top of the observed ones (p.fixed);
     a user cell that is observed is skipped (the data win). Returns {mu, sd:
     Float64Array(D * N) per draw and cell (draw, h, variable), d2:
     Float64Array(D), q: number of user cells}. */
  Engine.prototype.moments = function (user) {
    var p = this.p, D = this.D, N = this.N;
    var cells = [this.cell(0, p.target)], fixed = [null], perDraw = [this.anchor];
    this.anchorCells.forEach(function (a) {
      cells.push(this.cell(a.h, a.v)); fixed.push(null); perDraw.push(a.values);
    }, this);
    p.fixed.forEach(function (f) { cells.push(this.cell(f.h, f.v)); fixed.push(f.value); perDraw.push(null); }, this);
    var k0 = cells.length;
    (user || []).forEach(function (u) {
      var c = this.cell(u.h, u.v);
      if (cells.indexOf(c) >= 0) return;
      cells.push(c); fixed.push(u.value); perDraw.push(null);
    }, this);
    var q = cells.length;
    var mu = new Float64Array(D * N), sd = new Float64Array(D * N), d2 = new Float64Array(D);
    var L = new Float64Array(q * q), y = new Float64Array(q), x = new Float64Array(q), w = new Float64Array(q);
    var isC = new Int32Array(N).fill(-1);
    for (var i = 0; i < q; i++) isC[cells[i]] = i;
    for (var d = 0; d < D; d++) {
      var so = d * N * N, mo = d * N, k, j;
      /* Cholesky of K = Sigma[C, C] */
      for (i = 0; i < q; i++) {
        for (j = 0; j <= i; j++) {
          var s = this.S[so + cells[i] * N + cells[j]];
          for (k = 0; k < j; k++) s -= L[i * q + k] * L[j * q + k];
          L[i * q + j] = i === j ? Math.sqrt(s) : s / L[j * q + j];
        }
      }
      /* y = L^-1 (c - m_C); d2 = |y[k0..]|^2; x = L'^-1 y */
      for (i = 0; i < q; i++) {
        var r = (perDraw[i] ? perDraw[i][d] : fixed[i]) - this.m[mo + cells[i]];
        for (k = 0; k < i; k++) r -= L[i * q + k] * y[k];
        y[i] = r / L[i * q + i];
      }
      var dd = 0; for (i = k0; i < q; i++) dd += y[i] * y[i];
      d2[d] = dd;
      for (i = q - 1; i >= 0; i--) {
        var v = y[i];
        for (k = i + 1; k < q; k++) v -= L[k * q + i] * x[k];
        x[i] = v / L[i * q + i];
      }
      /* every cell: mean m + Sigma[row, C] x, var Sigma[row,row] - |L^-1 Sigma[C,row]|^2 */
      for (var row = 0; row < N; row++) {
        var sr = so + row * N;
        if (isC[row] >= 0) {
          var ci = isC[row];
          mu[mo + row] = perDraw[ci] ? perDraw[ci][d] : fixed[ci]; sd[mo + row] = 0;
          continue;
        }
        var acc = this.m[mo + row], ss = 0;
        for (i = 0; i < q; i++) {
          var sc = this.S[sr + cells[i]];
          acc += sc * x[i];
          for (k = 0; k < i; k++) sc -= L[i * q + k] * w[k];
          w[i] = sc / L[i * q + i];
          ss += w[i] * w[i];
        }
        mu[mo + row] = acc;
        sd[mo + row] = Math.sqrt(Math.max(this.S[sr + row] - ss, 0));
      }
    }
    if (p.spread) {
      var cm = new Float64Array(D), cs = new Float64Array(D);
      for (var h = 1; h < this.H; h++) {
        var kk = p.spread[h], c = this.cell(h, p.target);
        if (kk === 1 || isC[c] >= 0) continue;
        for (d = 0; d < D; d++) { cm[d] = mu[d * N + c]; cs[d] = sd[d * N + c]; }
        var med = mixQuantile(cm, cs, 0.5);
        for (d = 0; d < D; d++) {
          mu[d * N + c] = med + kk * (mu[d * N + c] - med);
          sd[d * N + c] = kk * sd[d * N + c];
        }
      }
    }
    return { mu: mu, sd: sd, d2: d2, q: q - k0 };
  };

  /* mixture quantiles of variable v (default the target) at h = 0..H-1:
     {key: [H values]} */
  Engine.prototype.quantiles = function (mom, qs, v) {
    var D = this.D, H = this.H, N = this.N, j = this.ix[v || this.p.target], out = {};
    var cm = new Float64Array(D), cs = new Float64Array(D);
    Object.keys(qs).forEach(function (k) { out[k] = new Array(H); });
    for (var h = 0; h < H; h++) {
      var c = h * this.n + j;
      for (var d = 0; d < D; d++) { cm[d] = mom.mu[d * N + c]; cs[d] = mom.sd[d * N + c]; }
      Object.keys(qs).forEach(function (k) { out[k][h] = mixQuantile(cm, cs, qs[k]); });
    }
    return out;
  };

  /* upper-tail probability of a chi-square with k degrees of freedom */
  function chi2sf(x, k) {
    if (x <= 0) return 1;
    return 1 - lowerGamma(k / 2, x / 2);
  }
  function lowerGamma(s, x) {                       /* regularized P(s, x) */
    if (x < s + 1) {
      var sum = 1 / s, term = sum;
      for (var n = 1; n < 500; n++) { term *= x / (s + n); sum += term; if (term < sum * 1e-15) break; }
      return sum * Math.exp(-x + s * Math.log(x) - lnGamma(s));
    }
    var b = x + 1 - s, c = 1 / 1e-300, dd = 1 / b, h = dd;    /* continued fraction (Lentz) */
    for (var i = 1; i < 500; i++) {
      var an = -i * (i - s); b += 2;
      dd = an * dd + b; if (Math.abs(dd) < 1e-300) dd = 1e-300;
      c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      dd = 1 / dd; var del = dd * c; h *= del;
      if (Math.abs(del - 1) < 1e-15) break;
    }
    return 1 - Math.exp(-x + s * Math.log(x) - lnGamma(s)) * h;
  }
  function lnGamma(z) {                             /* Lanczos, g = 7 */
    var g = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
      -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
      1.5056327351493116e-7];
    if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
    z -= 1;
    var a = g[0], t = z + 7.5;
    for (var i = 1; i < 9; i++) a += g[i] / (z + i);
    return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a);
  }

  var api = { Engine: Engine, ncdf: ncdf, mixQuantile: mixQuantile, chi2sf: chi2sf, VERSION: VERSION };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.NFScenarioEngine = api;
})(typeof self !== "undefined" ? self : this);
