#!/usr/bin/env python3
"""Generate data/figures/irf.json, the illustrative impulse response with credible bands
shown in the "Shocks and dynamics" research theme.

The figure is a teaching example, not a result from any paper:
  1. simulate 200 quarters from a known three-variable VAR(1)
     (output growth, inflation, policy rate);
  2. estimate the VAR and draw from its posterior under a flat
     (Jeffreys) prior: Sigma ~ IW, vec(B) | Sigma ~ Normal;
  3. identify a policy-rate shock recursively (Cholesky, rate ordered last);
  4. store quantiles of the response of output growth to a one standard
     deviation rate shock.

Standard library only, fixed seed, so the file is reproducible:
    python3 tools/make_irf.py
"""
import json
import math
import os
import random

SEED = 20261202
T = 200          # simulated quarters
H = 20           # horizons 0..H
DRAWS = 2000     # posterior draws kept
QUANTILES = {"q05": 0.05, "q16": 0.16, "q50": 0.50, "q84": 0.84, "q95": 0.95}

# Data-generating process: y_t = c + A y_{t-1} + u_t, ordering (output, inflation, rate)
A_TRUE = [[0.55, -0.05, -0.30],
          [0.12, 0.60, -0.04],
          [0.15, 0.30, 0.80]]
C_TRUE = [0.8, 0.4, 0.2]
SIGMA_TRUE = [[0.49, 0.03, 0.04],
              [0.03, 0.16, 0.02],
              [0.04, 0.02, 0.09]]


# small dense linear algebra
def zeros(r, c):
    return [[0.0] * c for _ in range(r)]


def mat(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(len(b))) for j in range(len(b[0]))] for i in range(len(a))]


def tr(a):
    return [list(r) for r in zip(*a)]


def chol(a):
    n = len(a)
    l = zeros(n, n)
    for i in range(n):
        for j in range(i + 1):
            s = a[i][j] - sum(l[i][k] * l[j][k] for k in range(j))
            l[i][j] = math.sqrt(max(s, 1e-12)) if i == j else s / l[j][j]
    return l


def inv(a):
    n = len(a)
    m = [list(r) + [1.0 if i == j else 0.0 for j in range(n)] for i, r in enumerate(a)]
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(m[r][c]))
        m[c], m[p] = m[p], m[c]
        pv = m[c][c]
        m[c] = [v / pv for v in m[c]]
        for r in range(n):
            if r != c:
                f = m[r][c]
                m[r] = [vr - f * vc for vr, vc in zip(m[r], m[c])]
    return [r[n:] for r in m]


def spectral_radius_ok(a, iters=200):
    """Stability check: powers of A shrink."""
    p = a
    for _ in range(iters):
        p = mat(p, a)
    return max(abs(v) for r in p for v in r) < 1e-3


# simulate
rng = random.Random(SEED)
L_true = chol(SIGMA_TRUE)
n = 3
y = [[2.0, 1.5, 3.0]]
for _ in range(T + 50):
    e = [rng.gauss(0, 1) for _ in range(n)]
    u = [sum(L_true[i][k] * e[k] for k in range(n)) for i in range(n)]
    prev = y[-1]
    y.append([C_TRUE[i] + sum(A_TRUE[i][j] * prev[j] for j in range(n)) + u[i] for i in range(n)])
y = y[-(T + 1):]

Y = y[1:]
X = [row + [1.0] for row in y[:-1]]          # lagged values then constant
k = n + 1
XtX_inv = inv(mat(tr(X), X))
B_hat = mat(XtX_inv, mat(tr(X), Y))           # k x n
resid = [[Y[t][i] - sum(X[t][j] * B_hat[j][i] for j in range(k)) for i in range(n)] for t in range(T)]
S = mat(tr(resid), resid)
df = T - k


def draw_inverse_wishart(scale, nu):
    """Bartlett decomposition: W ~ Wishart(nu, scale^-1), return W^-1."""
    lw = chol(inv(scale))
    a = zeros(n, n)
    for i in range(n):
        a[i][i] = math.sqrt(2.0 * rng.gammavariate((nu - i) / 2.0, 1.0))
        for j in range(i):
            a[i][j] = rng.gauss(0, 1)
    la = mat(lw, a)
    return inv(mat(la, tr(la)))


L_xx = chol(XtX_inv)
responses = []
while len(responses) < DRAWS:
    sigma = draw_inverse_wishart(S, df)
    l_s = chol(sigma)
    z = [[rng.gauss(0, 1) for _ in range(n)] for _ in range(k)]
    # B = B_hat + chol(XtX_inv) Z chol(Sigma)'  gives vec(B) ~ N(vec(B_hat), Sigma kron XtX_inv)
    B = [[B_hat[i][j] + v for j, v in enumerate(row)] for i, row in enumerate(mat(mat(L_xx, z), tr(l_s)))]
    A = [[B[j][i] for j in range(n)] for i in range(n)]   # n x n lag matrix
    if not spectral_radius_ok(A):
        continue
    shock = [l_s[i][2] for i in range(n)]                 # impact of a 1 s.d. rate shock
    path, state = [], shock
    for h in range(H + 1):
        path.append(state[0])                             # output growth response
        state = [sum(A[i][j] * state[j] for j in range(n)) for i in range(n)]
    responses.append(path)


def quantile(xs, q):
    xs = sorted(xs)
    pos = q * (len(xs) - 1)
    lo = math.floor(pos)
    hi = min(lo + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo)


out = {"h": list(range(H + 1))}
for key, q in QUANTILES.items():
    out[key] = [round(quantile([r[h] for r in responses], q), 3) for h in range(H + 1)]

lo = min(min(out["q05"]), 0.0)
hi = max(max(out["q95"]), 0.0)
step = 0.05
out["ymin"] = round(math.floor(lo / step) * step, 2)
out["ymax"] = round(math.ceil(hi / step) * step, 2)
out["yticks"] = [round(out["ymin"] + i * step, 2) for i in range(int(round((out["ymax"] - out["ymin"]) / step)) + 1)]
out["xticks"] = [0, 4, 8, 12, 16, 20]
# Direct labels with short leaders, anchored where the bands are widest.
th = 4
lab_h = 8
out["labels"] = [
    {"text": "Posterior median", "cls": "lab lab--mark", "h": th, "v": out["q50"][th],
     "lh": lab_h, "lv": round(out["q50"][th] - 0.004, 3)},
    {"text": "68% band", "cls": "lab", "h": th, "v": round((out["q50"][th] + out["q16"][th]) / 2, 3),
     "lh": lab_h, "lv": round(out["q50"][th] - 0.026, 3)},
    {"text": "90% band", "cls": "lab", "h": th, "v": round((out["q16"][th] + out["q05"][th]) / 2, 3),
     "lh": lab_h, "lv": round(out["q50"][th] - 0.048, 3)},
]
out["meta"] = {
    "illustrative": True,
    "model": "Three-variable VAR(1): output growth, inflation, policy rate",
    "sample": f"{T} simulated quarters, seed {SEED}",
    "posterior": f"{DRAWS} draws, flat prior, Normal-inverse-Wishart",
    "identification": "Recursive (Cholesky), policy rate ordered last",
    "shock": "One standard deviation policy-rate shock",
    "response": "Output growth, percentage points",
}

path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "figures", "irf.json")
with open(path, "w") as fh:
    json.dump(out, fh, indent=1)
print("wrote", os.path.normpath(path))
print("median:", out["q50"])
print("y range:", out["ymin"], out["ymax"], out["yticks"])
