# AGENTS.md

This repository is the canonical Hugo source for `https://renatovassallo.github.io/`.

## Repository Model

- Edit Hugo source files only. Do not edit generated HTML, XML, CSS bundles, or files in `public/`.
- The production branch is `main`.
- Use `develop` for website updates and validation builds.
- GitHub Actions builds the site from source. `develop` uploads a downloadable `hugo-site-develop` artifact; `main` deploys to GitHub Pages.
- The theme is bespoke and lives in `layouts/` and `assets/`. There is no external theme. Design tokens are in `assets/css/tokens.css`; style everything through them, in both the light and the dark palette.

## Common Tasks

- Edit pages in `content/`; structured content lives in `data/` (CV, themes, updates, affiliations).
- Add images under `static/images/`. Logos go through `tools/clean_logos.py` (originals in `static/images/logos/src/`).
- Regenerate the CV PDF with `sh tools/make_cv_pdf.sh` after changing `data/cv.yaml`.
- Post figures (BVAR tutorial, text as data) come from `tools/make_post_figures.py`, which reruns the post's code at the pinned MacroPy commits; redraw them there, never by hand.
- Update site-wide settings, menus, and analytics in `hugo.toml`.
- Run `hugo --minify --cleanDestinationDir --printPathWarnings --printI18nWarnings` before considering changes complete.

## Conventions

- Keep `public/`, `.hugo_build.lock`, and `.DS_Store` out of git.
- Google Analytics is configured through Hugo services in `hugo.toml`; do not paste analytics snippets into generated HTML.
- Preserve the production URL `https://renatovassallo.github.io/`.
- Invent no facts. Charts drawn from simulated data must say so in their caption.
- A paper shows BibTeX only when `bibtex_authors` gives the confirmed author order.
- Prefer small, focused changes.
