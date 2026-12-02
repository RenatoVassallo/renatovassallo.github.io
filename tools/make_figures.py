#!/usr/bin/env python3
"""Generate the simulated data behind the site's schematic figures.

Pure standard library (no numpy), deterministic seeds. Writes JSON files to
data/figures/, which Hugo partials in layouts/partials/fig-*.html turn into
inline SVG. Every figure is illustrative: data are simulated, and each figure
carries a caption that says so.

    python3 tools/make_figures.py

Files written:
  fan.json         density forecast from a Bayesian VAR(2) fitted to simulated data
  cone.json        rays of the brand graphic, at equal-probability normal quantiles
(irf.json, the impulse response with credible bands, comes from tools/make_irf.py)
  similarity.json  cosine similarity between simulated periods of text embeddings
  events.json      simulated event probability, alert threshold and events
"""
import json
import math
import os
import random

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "figures")


# ---------------------------------------------------------------- linear algebra
def zeros(r, c):
    return [[0.0] * c for _ in range(r)]


def eye(n):
    m = zeros(n, n)
    for i in range(n):
        m[i][i] = 1.0
    return m


def T(a):
    return [list(r) for r in zip(*a)]


def mm(a, b):
    bt = T(b)
    return [[sum(x * y for x, y in zip(r, c)) for c in bt] for r in a]


def madd(a, b, s=1.0):
    return [[x + s * y for x, y in zip(ra, rb)] for ra, rb in zip(a, b)]


def inv(a):
    n = len(a)
    m = [list(r) + e for r, e in zip(a, eye(n))]
    for i in range(n):
        p = max(range(i, n), key=lambda r: abs(m[r][i]))
        m[i], m[p] = m[p], m[i]
        piv = m[i][i]
        m[i] = [x / piv for x in m[i]]
        for r in range(n):
            if r != i:
                f = m[r][i]
                m[r] = [x - f * y for x, y in zip(m[r], m[i])]
    return [r[n:] for r in m]


def chol(a):
    n = len(a)
    L = zeros(n, n)
    for i in range(n):
        for j in range(i + 1):
            s = sum(L[i][k] * L[j][k] for k in range(j))
            L[i][j] = math.sqrt(max(a[i][i] - s, 1e-12)) if i == j else (a[i][j] - s) / L[j][j]
    return L


def sym(a):
    return [[0.5 * (a[i][j] + a[j][i]) for j in range(len(a))] for i in range(len(a))]


def quantile(xs, q):
    s = sorted(xs)
    pos = q * (len(s) - 1)
    lo = int(math.floor(pos))
    hi = min(lo + 1, len(s) - 1)
    return s[lo] + (s[hi] - s[lo]) * (pos - lo)


def r2(x, d=3):
    return round(x, d)


# ---------------------------------------------------------------- 1. fan chart
def fan(seed=20261202):
    rng = random.Random(seed)
    n, p, H = 2, 2, 12
    c = [0.9, 0.4]
    A1 = [[0.55, 0.20], [0.10, 0.45]]
    A2 = [[-0.15, 0.05], [0.00, 0.10]]
    Ls = chol([[1.0, 0.25], [0.25, 0.6]])
    burn, Tobs = 100, 96
    y = [[2.0, 1.0], [2.0, 1.0]]
    for _ in range(burn + Tobs):
        e = [rng.gauss(0, 1) for _ in range(n)]
        u = [sum(Ls[i][k] * e[k] for k in range(n)) for i in range(n)]
        yt = [c[i] + sum(A1[i][j] * y[-1][j] + A2[i][j] * y[-2][j] for j in range(n)) + u[i] for i in range(n)]
        y.append(yt)
    y = y[-Tobs:]

    # regressors: [1, y_{t-1}, y_{t-2}]
    Y = [y[t] for t in range(p, Tobs)]
    X = [[1.0] + y[t - 1] + y[t - 2] for t in range(p, Tobs)]
    K = 1 + n * p
    Teff = len(Y)

    # conjugate Normal inverse Wishart prior, Minnesota style means and variances
    sig = []
    for i in range(n):
        s = [r[i] for r in y]
        m = sum(s) / len(s)
        sig.append(math.sqrt(sum((v - m) ** 2 for v in s) / (len(s) - 1)))
    lam = 0.3
    B0 = zeros(K, n)
    for i in range(n):
        B0[1 + i][i] = 0.5
    V0 = zeros(K, K)
    V0[0][0] = 100.0
    for l in range(1, p + 1):
        for j in range(n):
            V0[1 + (l - 1) * n + j][1 + (l - 1) * n + j] = (lam / l) ** 2 / sig[j] ** 2
    S0 = [[sig[0] ** 2, 0.0], [0.0, sig[1] ** 2]]
    nu0 = n + 2

    iV0 = inv(V0)
    XtX = mm(T(X), X)
    Vp = sym(inv(madd(iV0, XtX)))
    Bp = mm(Vp, madd(mm(iV0, B0), mm(T(X), Y)))
    Sp = madd(madd(S0, mm(T(Y), Y)), madd(mm(mm(T(B0), iV0), B0), mm(mm(T(Bp), inv(Vp)), Bp), -1.0))
    Sp = sym(Sp)
    nup = nu0 + Teff
    LV = chol(Vp)
    iSp = sym(inv(Sp))
    LiS = chol(iSp)

    draws, paths = 4000, []
    for _ in range(draws):
        # Sigma ~ IW(Sp, nup): W ~ Wishart(Sp^{-1}, nup) via Bartlett, Sigma = W^{-1}
        A = zeros(n, n)
        for i in range(n):
            A[i][i] = math.sqrt(rng.gammavariate((nup - i) / 2.0, 2.0))
            for j in range(i):
                A[i][j] = rng.gauss(0, 1)
        LA = mm(LiS, A)
        W = mm(LA, T(LA))
        Sig = sym(inv(W))
        LS = chol(Sig)
        # B | Sigma ~ MN(Bp, Sigma (x) Vp): B = Bp + LV Z LS'
        Z = [[rng.gauss(0, 1) for _ in range(n)] for _ in range(K)]
        B = madd(Bp, mm(mm(LV, Z), T(LS)))
        hist = [list(y[-1]), list(y[-2])]
        path = []
        for _h in range(H):
            x = [1.0] + hist[0] + hist[1]
            e = [rng.gauss(0, 1) for _ in range(n)]
            u = [sum(LS[i][k] * e[k] for k in range(n)) for i in range(n)]
            yn = [sum(x[k] * B[k][i] for k in range(K)) + u[i] for i in range(n)]
            path.append(yn[0])
            hist = [yn, hist[0]]
        paths.append(path)

    qs = {"q05": 0.05, "q15": 0.15, "q25": 0.25, "q50": 0.50, "q75": 0.75, "q85": 0.85, "q95": 0.95}
    fc = {k: [r2(quantile([pth[h] for pth in paths], q)) for h in range(H)] for k, q in qs.items()}
    nhist = 24
    history = [r2(r[0]) for r in y[-nhist:]]
    return {
        "note": "Simulated. Generated by tools/make_figures.py; not an estimate from any paper.",
        "seed": seed,
        "model": "BVAR(2)",
        "prior": "Normal inverse Wishart, Minnesota-style",
        "variables": n,
        "sample": Tobs,
        "draws": draws,
        "horizon": H,
        "bands": [50, 70, 90],
        "history": history,
        "forecast": fc,
    }


# ---------------------------------------------------------------- 2. the cone (brand graphic)
def cone(n=49, spread_deg=16, length=1500, gap=26):
    """Rays of the cone drawn after the name on the home page.

    Ray i sits at the i/(n+1) quantile of a normal distribution, so the rays
    are evenly spaced in probability and bunch around the median, the way the
    quantiles of a forecast density do. `spread_deg` is the angle of the 5 and
    95 percent rays. Coordinates are pixels from the origin; y grows downward.
    """
    from statistics import NormalDist
    nd = NormalDist()
    k = spread_deg / nd.inv_cdf(0.95)
    rays = []
    for i in range(1, n + 1):
        p = i / (n + 1)
        z = nd.inv_cdf(p)
        a = math.radians(z * k)
        band = "50" if 0.25 <= p <= 0.75 else "70" if 0.15 <= p <= 0.85 else "90" if 0.05 <= p <= 0.95 else "tail"
        rays.append({
            "p": round(p, 3), "band": "median" if i == (n + 1) // 2 else band,
            "x1": round(gap * math.cos(a), 1), "y1": round(gap * math.sin(a), 1),
            "x2": round(length * math.cos(a), 1), "y2": round(length * math.sin(a), 1),
            "d": round(abs(z), 2),
        })
    half = max(abs(r["y2"]) for r in rays)
    return {"note": "Brand graphic, not a chart. Rays at equal-probability normal quantiles.",
            "n": n, "length": length, "half": math.ceil(half) + 4, "rays": rays}


# ---------------------------------------------------------------- 3. similarity
def similarity(seed=7):
    rng = random.Random(seed)
    d, P, brk = 32, 16, 10
    base1 = [rng.gauss(0, 1) for _ in range(d)]
    base2 = [rng.gauss(0, 1) for _ in range(d)]
    vecs, drift = [], [0.0] * d
    for t in range(P):
        drift = [x + rng.gauss(0, 0.18) for x in drift]
        base = base1 if t < brk else [0.35 * a + 0.65 * b for a, b in zip(base1, base2)]
        vecs.append([b + dr + rng.gauss(0, 0.45) for b, dr in zip(base, drift)])

    def cos(a, b):
        return sum(x * y for x, y in zip(a, b)) / math.sqrt(sum(x * x for x in a) * sum(y * y for y in b))

    M = [[r2(cos(vecs[i], vecs[j]), 2) for j in range(P)] for i in range(P)]
    return {
        "note": "Schematic. Cosine similarity between simulated period-level text embeddings, with a shift after period 10.",
        "periods": P,
        "break": brk,
        "matrix": M,
    }


# ---------------------------------------------------------------- 4. event probability
def events(seed=11):
    rng = random.Random(seed)
    N, thr = 60, 0.4
    x, xs = -2.2, []
    for t in range(N):
        bump = 2.6 * math.exp(-((t - 21) ** 2) / 14.0) + 3.6 * math.exp(-((t - 46) ** 2) / 9.0)
        x = 0.75 * x + 0.25 * -2.2 + rng.gauss(0, 0.28)
        xs.append(x + bump)
    p = [r2(1 / (1 + math.exp(-v)), 3) for v in xs]
    ev = [t for t in range(N) if rng.random() < p[t] * 0.35]
    return {
        "note": "Schematic. Simulated monthly event probability, an alert threshold and simulated event dates.",
        "months": N,
        "threshold": thr,
        "p": p,
        "events": ev,
    }


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, fn in (("fan", fan), ("cone", cone), ("similarity", similarity), ("events", events)):
        path = os.path.join(OUT, name + ".json")
        with open(path, "w") as fh:
            json.dump(fn(), fh, separators=(",", ":"))
        print("wrote", os.path.relpath(path))


if __name__ == "__main__":
    main()
