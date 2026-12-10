#!/usr/bin/env python3
"""Redraw the figures of two posts in the site's visual system.

  static/images/posts/bvar_tutorial/{variables,post_dist,irfs}.svg
      Computed, not traced: the script runs the post's own code (data, OLS,
      Minnesota / inverse-Wishart prior, Gibbs sampler, Cholesky IRFs) as it
      stood when the post was written: the dataset of MacroPy commit 270ecb8
      (Peru_Data.csv, 1997Q1 to 2019Q4) and MacroPy itself at 98e40ca (30 June
      2025), with a fixed seed. Later MacroPy releases changed the prior
      defaults; at the current release the median of b12 moves from about
      -0.21 to -0.25 and the peak response of gdp from 0.64 to 0.59.
  static/images/posts/text_as_data/xyplot.svg
      A schematic with no data: three families of text methods placed by
      complexity and semantic richness, as in the original drawing.

Style: the colours, sizes and fonts of the site (assets/css/tokens.css, light
palette), the same values as the macroeconometrics book's
styles/matplotlib.mplstyle. Figures sit on the light plate in both themes, so
the light palette is the right one. Text is converted to paths, so the SVG
needs no web font.

Needs numpy, scipy, pandas, matplotlib and a clone of MacroPy (both commits
are read from its history with git, nothing is installed):

    MACROPY=~/GitRepos/Macroeconometrics/MacroPy \
    python tools/make_post_figures.py
"""
from __future__ import annotations

import io
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.font_manager as fm
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
OUT_BVAR = ROOT / "static" / "images" / "posts" / "bvar_tutorial"
OUT_TEXT = ROOT / "static" / "images" / "posts" / "text_as_data"

MACROPY = Path(os.environ.get("MACROPY", Path.home() / "GitRepos/Macroeconometrics/MacroPy")).expanduser()
DATA_COMMIT = "270ecb8"
CODE_COMMIT = "98e40ca"
DATA_URL = f"https://raw.githubusercontent.com/RenatoVassallo/MacroPy/{DATA_COMMIT}/datasets/Peru_Data.csv"
SEED = 20250630  # the post's date

# Light palette of assets/css/tokens.css
INK, MUTED, RULE_STRONG = "#0A0A0A", "#5A5A5A", "#858585"
GRID, ACCENT, SUPPORT = "#E3E3E3", "#C8102E", "#1F5FA8"
BAND_INNER, BAND_OUTER = 0.30, 0.12   # --chart-band-1, a little above --chart-band-3
MINUS = "−"

FONT_DIRS = [
    Path.home() / "GitRepos/Macroeconometrics/teaching/MacroeconometricsBook/styles/fonts",
    Path.home() / "Library/Fonts",
    Path("/usr/local/texlive/2025/texmf-dist/fonts/opentype/ibm/plex"),
]

STYLE = {
    "font.family": "sans-serif",
    "font.sans-serif": ["IBM Plex Sans", "DejaVu Sans"],
    "font.size": 8.5, "axes.labelsize": 8.5, "axes.titlesize": 9,
    "xtick.labelsize": 8, "ytick.labelsize": 8,
    "text.color": INK, "axes.labelcolor": MUTED,
    "axes.edgecolor": RULE_STRONG, "axes.linewidth": 0.6,
    "axes.facecolor": "none", "figure.facecolor": "none",
    "axes.spines.top": False, "axes.spines.right": False,
    "axes.axisbelow": True, "axes.grid": True, "axes.grid.axis": "y",
    "axes.titlelocation": "left", "axes.titlepad": 6.0, "axes.titleweight": "medium",
    "grid.color": GRID, "grid.linewidth": 0.5,
    "xtick.color": RULE_STRONG, "ytick.color": RULE_STRONG,
    "xtick.labelcolor": MUTED, "ytick.labelcolor": MUTED,
    "xtick.major.size": 3.0, "ytick.major.size": 3.0,
    "xtick.major.width": 0.6, "ytick.major.width": 0.6,
    "lines.linewidth": 1.2, "lines.solid_capstyle": "round",
    "figure.constrained_layout.use": True,
    "savefig.transparent": True, "savefig.bbox": "tight", "savefig.pad_inches": 0.02,
    "svg.fonttype": "path", "svg.hashsalt": "renatovassallo",
    "axes.unicode_minus": True,
    "mathtext.fontset": "custom", "mathtext.rm": "IBM Plex Sans",
    "mathtext.it": "IBM Plex Sans:italic", "mathtext.bf": "IBM Plex Sans:bold",
}
WIDTH = 7.0  # inches, as the book's web figures


def setup() -> None:
    for folder in FONT_DIRS:
        for f in sorted(list(folder.glob("IBMPlexSans*.[ot]tf"))):
            fm.fontManager.addfont(str(f))
    if "IBM Plex Sans" not in {f.name for f in fm.fontManager.ttflist}:
        sys.exit("IBM Plex Sans not found; add its folder to FONT_DIRS.")
    plt.rcParams.update(STYLE)


def save(fig, path: Path) -> None:
    fig.savefig(path, format="svg", metadata={"Date": None, "Creator": None})
    plt.close(fig)
    print("wrote", path.relative_to(ROOT))


def load_data() -> pd.DataFrame:
    """Peru_Data.csv as of MacroPy 270ecb8: local clone first, else GitHub."""
    try:
        raw = subprocess.run(["git", "-C", str(MACROPY), "show", f"{DATA_COMMIT}:datasets/Peru_Data.csv"],
                             check=True, capture_output=True).stdout
    except Exception:
        raw = urllib.request.urlopen(DATA_URL, timeout=30).read()
    df = pd.read_csv(io.BytesIO(raw), index_col=0, parse_dates=True)
    df = df.rename(columns={"g_ipx": "xpi", "g_pbi": "gdp"})[["xpi", "gdp"]]
    return df


# the post's code
def run_bvar(df: pd.DataFrame):
    """The post's sections 2 to 5, verbatim apart from progress bars."""
    import tarfile
    import tempfile

    src = Path(tempfile.mkdtemp(prefix="macropy_"))
    tar = subprocess.run(["git", "-C", str(MACROPY), "archive", CODE_COMMIT, "src"],
                         check=True, capture_output=True).stdout
    tarfile.open(fileobj=io.BytesIO(tar)).extractall(src, filter="data")
    sys.path.insert(0, str(src / "src"))
    from MacroPy import NormalWishartPrior, prepare_data
    from numpy.linalg import eigvals, inv
    from numpy.random import multivariate_normal
    from scipy.stats import invwishart

    np.random.seed(SEED)
    y = df.to_numpy()
    lags, constant = 1, True
    yy, XX = prepare_data(y, lags, constant)

    T, n_endo = yy.shape
    K = XX.shape[1]
    B_OLS = np.linalg.inv(XX.T @ XX) @ XX.T @ yy
    b_ols = B_OLS.flatten(order="F")
    residuals = yy - XX @ B_OLS
    Sigma_ols = (residuals.T @ residuals) / (T - K)

    ncoeff_eq = n_endo * lags + 1
    prior = NormalWishartPrior(yy, XX, lags, ncoeff_eq)
    b_prior, H_prior = prior["b0"], prior["H"]
    alpha0, Scale0 = prior["alpha0"], prior["Scale0"]

    post_draws, burnin = 1000, 500
    Sigma = Sigma_ols.copy()
    beta_draws, Sigma_draws = [], []
    XtX = XX.T @ XX
    invH = inv(H_prior)
    for _ in range(post_draws):
        Sigma_inv = inv(Sigma)
        V_post = inv(invH + np.kron(Sigma_inv, XtX))
        M_post = V_post @ (invH @ b_prior + np.kron(Sigma_inv, XtX) @ b_ols)
        while True:
            beta_vec = multivariate_normal(mean=M_post, cov=V_post)
            B = beta_vec.reshape((ncoeff_eq, n_endo), order="F")
            Bcomp = np.zeros((n_endo * lags, n_endo * lags))
            Bcomp[:n_endo, :] = B[:-1, :].T
            if lags > 1:
                Bcomp[n_endo:, :-n_endo] = np.eye(n_endo * (lags - 1))
            if np.all(np.abs(eigvals(Bcomp)) < 1):
                break
        resid = yy - XX @ B
        Scale1 = resid.T @ resid + Scale0
        alpha1 = alpha0 + yy.shape[0]
        Sigma = invwishart.rvs(df=alpha1, scale=Scale1)
        beta_draws.append(beta_vec)
        Sigma_draws.append(Sigma)
    beta_draws = np.array(beta_draws[burnin:])
    Sigma_draws = np.array(Sigma_draws[burnin:])

    H = 20
    ir_draws = []
    for d in range(len(beta_draws)):
        B = beta_draws[d].reshape((ncoeff_eq, n_endo), order="F")
        Sigma = Sigma_draws[d]
        Bcomp = np.zeros((n_endo * lags, n_endo * lags))
        Bcomp[:n_endo, :] = B[:-1, :].T
        if lags > 1:
            Bcomp[n_endo:, :-n_endo] = np.eye(n_endo * (lags - 1))
        S = np.linalg.cholesky(Sigma)
        irf = np.zeros((H, n_endo, n_endo))
        for m in range(n_endo):
            impulse = np.zeros((n_endo, 1))
            impulse[m, 0] = 1
            irf[0, :, m] = (S @ impulse).flatten()
            for h in range(1, H):
                Bcomp_h = np.linalg.matrix_power(Bcomp, h)
                irf[h, :, m] = (Bcomp_h[:n_endo, :n_endo] @ S @ impulse).flatten()
        ir_draws.append(irf)
    return beta_draws, np.array(ir_draws), ncoeff_eq, n_endo


# figures
def tick_minus(ax):
    fmt = matplotlib.ticker.FuncFormatter(lambda v, _: f"{v:g}".replace("-", MINUS))
    ax.yaxis.set_major_formatter(fmt)


def fig_variables(df: pd.DataFrame) -> None:
    fig, axes = plt.subplots(1, 2, figsize=(WIDTH, 0.36 * WIDTH))
    titles = {"xpi": "Export price index growth, xpi (%)", "gdp": "Real GDP growth, gdp (%)"}
    for ax, col in zip(axes, ["xpi", "gdp"]):
        ax.axhline(0, color=RULE_STRONG, lw=0.6)
        ax.plot(df.index, df[col], color=INK, lw=1.2)
        ax.set_title(titles[col])
        ax.xaxis.set_major_locator(matplotlib.dates.YearLocator(5))
        ax.xaxis.set_major_formatter(matplotlib.dates.DateFormatter("%Y"))
        ax.margins(x=0.01)
        tick_minus(ax)
    save(fig, OUT_BVAR / "variables.svg")


def fig_posteriors(beta: np.ndarray, ncoeff_eq: int, n_endo: int) -> dict:
    from scipy.stats import gaussian_kde

    names = ["xpi", "gdp"]
    fig, axes = plt.subplots(2, 2, figsize=(WIDTH, 0.66 * WIDTH))
    fig.get_layout_engine().set(h_pad=0.12, hspace=0.08)
    medians = {}
    for j in range(n_endo):            # equation
        for i in range(n_endo):        # lagged regressor
            ax = axes[j, i]
            draws = beta[:, j * ncoeff_eq + i]
            med = float(np.median(draws))
            medians[f"b{j + 1}{i + 1}"] = med
            lo, hi = draws.min(), draws.max()
            pad = 0.08 * (hi - lo)
            grid = np.linspace(lo - pad, hi + pad, 300)
            dens = gaussian_kde(draws)(grid)
            ax.fill_between(grid, dens, color=ACCENT, alpha=BAND_INNER * 0.6, lw=0)
            ax.plot(grid, dens, color=ACCENT, lw=1.2)
            # the median line rises above the whole density, labelled at its top,
            # so the label never meets the curve
            top = dens.max() * 1.08
            ax.plot([med, med], [0, top], color=INK, lw=0.9, ls=(0, (3, 2)))
            ax.annotate(f"median {med:.2f}".replace("-", MINUS), (med, top), xytext=(0, 2),
                        textcoords="offset points", color=INK, fontsize=8, va="bottom", ha="center")
            ax.set_ylim(0, dens.max() * 1.28)
            ax.set_title(f"$b_{{{j + 1}{i + 1}}}$: {names[i]}$_{{t-1}}$ in the {names[j]} equation")
            ax.set_yticks([])
            ax.spines["left"].set_visible(False)
            ax.grid(False)
            ax.xaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(
                lambda v, _: f"{v:g}".replace("-", MINUS)))
    save(fig, OUT_BVAR / "post_dist.svg")
    return medians


def fig_irfs(ir: np.ndarray) -> None:
    shock = 0  # xpi
    H = ir.shape[1]
    h = np.arange(H)
    fig, axes = plt.subplots(1, 2, figsize=(WIDTH, 0.36 * WIDTH))
    for ax, k, name in zip(axes, [0, 1], ["xpi", "gdp"]):
        r = ir[:, :, k, shock]
        q05, q16, q50, q84, q95 = np.percentile(r, [5, 16, 50, 84, 95], axis=0)
        ax.axhline(0, color=RULE_STRONG, lw=0.6)
        ax.fill_between(h, q05, q95, color=ACCENT, alpha=BAND_OUTER, lw=0)
        ax.fill_between(h, q16, q84, color=ACCENT, alpha=BAND_INNER, lw=0)
        ax.plot(h, q50, color=ACCENT, lw=1.6)
        ax.set_title(f"Response of {name}")
        ax.set_xlabel("Quarters after the shock")
        ax.set_xlim(0, H - 1)
        ax.set_xticks(range(0, H, 4))
        tick_minus(ax)
    # direct labels on the right panel instead of a legend
    ax = axes[1]
    r = ir[:, :, 1, shock]
    q05, q16, q50, q84, q95 = np.percentile(r, [5, 16, 50, 84, 95], axis=0)
    x = H - 1
    for y, lab in [(q95[x], "90%"), (q84[x], "68%"), (q50[x], "median")]:
        ax.annotate(lab, (x, y), xytext=(4, 0), textcoords="offset points", va="center",
                    fontsize=7.5, color=INK if lab == "median" else MUTED, annotation_clip=False)
    save(fig, OUT_BVAR / "irfs.svg")


def fig_xyplot() -> None:
    fig, ax = plt.subplots(figsize=(0.62 * WIDTH, 0.47 * WIDTH))
    x = np.linspace(0.05, 0.95, 200)
    y = 1 - (1 - x) ** 2.2
    ax.plot(x, y * 0.85 + 0.05, color=INK, lw=1.3)
    pts = [(0.12, "Dictionary\nmethods"), (0.45, "Zero-shot\nlearning"), (0.80, "Few-shot\nlearning")]
    for xp, lab in pts:
        yp = (1 - (1 - xp) ** 2.2) * 0.85 + 0.05
        ax.scatter([xp], [yp], s=36, color=SUPPORT, zorder=3, edgecolor="white", linewidth=1.2)
        ax.annotate(lab, (xp, yp), xytext=(9, -6), textcoords="offset points", va="top",
                    fontsize=8.5, color=INK, linespacing=1.2)
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1.02)
    ax.set_xticks([])
    ax.set_yticks([])
    ax.grid(False)
    ax.set_xlabel("Semantic richness →", loc="right")
    ax.set_ylabel("Complexity →", loc="top")
    save(fig, OUT_TEXT / "xyplot.svg")


def main() -> None:
    setup()
    df = load_data()
    assert str(df.index[0].date()) == "1997-03-01", df.index[0]
    fig_variables(df)
    beta, ir, ncoeff_eq, n_endo = run_bvar(df)
    medians = fig_posteriors(beta, ncoeff_eq, n_endo)
    fig_irfs(ir)
    fig_xyplot()
    print("posterior medians:", {k: round(v, 3) for k, v in medians.items()})
    print("sample:", df.index[0].date(), "to", df.index[-1].date(), f"({len(df)} quarters)")


if __name__ == "__main__":
    main()
