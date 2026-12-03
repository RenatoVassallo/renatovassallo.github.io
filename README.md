# renatovassallo.github.io

Source for the live site at **https://renatovassallo.github.io/**. A static site built with Hugo (extended); the theme is bespoke (in `layouts/` and `assets/`), with no external theme dependency.

## Preview

```sh
hugo server        # live local preview at http://localhost:1313
```

## Branches and workflow

Work on **`develop`**, then publish by merging into **`main`**. Pushing `main` deploys the live site through GitHub Actions.

```sh
git checkout develop
# make changes, then preview locally:  hugo server   (http://localhost:1313)
git add -A && git commit -m "Describe the change"
git push origin develop        # builds a downloadable preview (repo → Actions tab)

git checkout main && git merge develop && git push origin main   # deploys to Pages
git checkout develop           # keep working on develop
```

The live site updates about a minute after the `main` deploy finishes. `public/` and `resources/` are generated and stay out of git.

## Where to make changes

- **A paper** → one file in `content/research/` (see Tricky bits)
- **A software project** → one file in `content/software/`
- **A course** → a folder `content/teaching/<slug>/index.md`
- **A blog post** → one file in `content/posts/`
- **Home "Currently" and updates log** → `data/updates.yaml`
- **Research themes** → `data/themes.yaml` (papers, software, posts and courses opt in with `themes: [key]`)
- **CV (page and PDF)** → `data/cv.yaml` (see Tricky bits)
- **Affiliation logos** → `data/affiliations.yaml` (see Tricky bits)
- **Bio / About page** → `content/about/index.md`
- **Menu, social links, analytics** → `hugo.toml`
- **Images and PDFs** → `static/images/`, `static/pdf/`

## Tricky bits

- **Papers**: one file per paper in `content/research/`. Set `date: YYYY-MM-DD` (the list sorts by it, newest first, and shows the month) and `pubtype: working_paper` or `publication`. Copy an existing file as a template.
- **BibTeX**: a paper shows a "Copy BibTeX" control only when its front matter has `bibtex_authors`, listed in the paper's own author order (for example `["Rodríguez, Gabriel", "Vassallo, Renato"]`). Without the field, no BibTeX is shown.
- **Home page selection**: `selected: true` on a paper lists it under "Selected papers".
- **Updating the CV**: edit `data/cv.yaml` (papers come from `content/research/`), set `cvUpdated` in `hugo.toml`, then run `sh tools/make_cv_pdf.sh`. It prints the `/cv/` page to `static/pdf/cv/renato-vassallo-cv.pdf` (needs Google Chrome), so the page and the PDF always match. Commit the PDF.
- **Adding a logo**: put the original PNG in `static/images/logos/src/`, run `python3 tools/clean_logos.py` (removes the white background and trims), then add it to `data/affiliations.yaml`. Use `scale:` there to balance one logo against the others.
- **Charts**: the theme charts and the fan chart are inline SVG drawn from `data/figures/*.json`, which `tools/make_figures.py` and `tools/make_irf.py` generate from simulated data. Use the fan chart in a post with `{{</* fan caption="..." */>}}`.
- **Code blocks**: fenced code (```python and friends) is highlighted automatically. Add `math: true` to a post's front matter to enable equations (rendered with MathJax).
- **Bilingual posts**: wrap the two versions in shortcodes.

  ```md
  {{< language-toggle default="en" label="Read in / Leer en" >}}
  {{< lang code="en" active="true" >}} … English … {{< /lang >}}
  {{< lang code="es" >}} … Español … {{< /lang >}}
  ```
