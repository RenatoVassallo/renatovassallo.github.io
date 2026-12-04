/* Progressive enhancement only: every page is complete without this file.
   Structure: setup() runs once for the header and delegated listeners;
   init(root) runs for a <main> element at load and again on `bundle:route`
   (the single-file preview swaps <main> elements). init is idempotent and
   never looks elements up by id or reads location.pathname. */
(function () {
  "use strict";

  var LANG_KEY = "rv-post-language";
  var THEME_KEY = "rv-theme";
  var docEl = document.documentElement;
  var mqDark = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  var live; // one polite live region for copy confirmations
  /* UI strings: English here; a translated page (Hugo i18n, layouts/_default/baseof.html)
     hands its own in <body data-ui>. */
  var UI = {
    theme_dark: "Switch to dark theme", theme_light: "Switch to light theme",
    copy: "Copy", copied: "Copied", code_copied: "Code copied to clipboard",
    copy_blocked: "Copy blocked by the browser. The code is selected; press Control or Command plus C."
  };
  var uiRead = false;
  function ui(key) {
    if (!uiRead && document.body) {
      uiRead = true;
      try {
        var u = JSON.parse(document.body.getAttribute("data-ui") || "null");
        if (u) for (var k in UI) if (typeof u[k] === "string") UI[k] = u[k];
      } catch (e) { /* keep English */ }
    }
    return UI[key];
  }

  function store(key, value) { try { localStorage.setItem(key, value); } catch (e) { /* storage blocked */ } }
  function read(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function announce(msg) {
    if (!live) return;
    live.textContent = "";
    setTimeout(function () { live.textContent = msg; }, 30);
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try { return navigator.clipboard.writeText(text); } catch (e) { return Promise.reject(e); }
    }
    return Promise.reject(new Error("Clipboard unavailable"));
  }
  function selectContents(el) {
    try {
      var range = document.createRange();
      range.selectNodeContents(el);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) { /* ignore */ }
  }

  /* ---------------- theme ---------------- */
  function effectiveTheme() {
    var t = docEl.getAttribute("data-theme");
    if (t === "light" || t === "dark") return t;
    return mqDark && mqDark.matches ? "dark" : "light";
  }
  function syncThemeButtons() {
    var label = ui(effectiveTheme() === "dark" ? "theme_light" : "theme_dark");
    [].forEach.call(document.querySelectorAll("[data-theme-toggle]"), function (b) {
      b.setAttribute("aria-label", label);
      b.setAttribute("title", label);
    });
  }

  /* ---------------- header menu ---------------- */
  function menuParts() {
    return { btn: document.querySelector("[data-menu-toggle]"), panel: document.querySelector("[data-menu-panel]") };
  }
  function setMenu(open) {
    var m = menuParts();
    if (!m.btn || !m.panel) return;
    m.panel.hidden = !open;
    m.btn.setAttribute("aria-expanded", String(open));
  }

  /* ---------------- bilingual panels ---------------- */
  function setLanguage(root, lang) {
    var panels = root.querySelectorAll("[data-language-panel]");
    var has = [].some.call(panels, function (p) { return p.getAttribute("data-language-panel") === lang; });
    if (!has) return;
    [].forEach.call(root.querySelectorAll("[data-language-button]"), function (b) {
      b.setAttribute("aria-pressed", String(b.getAttribute("data-language-button") === lang));
    });
    [].forEach.call(panels, function (p) {
      p.classList.toggle("is-active", p.getAttribute("data-language-panel") === lang);
    });
  }

  /* ---------------- table of contents ---------------- */
  var tocState = null; // { links: [a], targets: [el] } for the visible post
  function headingText(h) {
    var c = h.cloneNode(true);
    [].forEach.call(c.querySelectorAll(".h-anchor"), function (a) { a.remove(); });
    return c.textContent.trim();
  }
  function buildAutoToc(main) {
    var nav = main.querySelector("[data-toc-auto]");
    if (!nav) return;
    var scope = main.querySelector(".bilingual-panel.is-active") || main.querySelector(".post-body .prose");
    if (!scope) return;
    var old = nav.querySelector("ul");
    if (old) old.remove();
    var hs = scope.querySelectorAll("h2[id]");
    if (!hs.length) return;
    var ul = document.createElement("ul");
    [].forEach.call(hs, function (h) {
      var li = document.createElement("li");
      var a = document.createElement("a");
      a.href = "#" + h.id;
      a.textContent = headingText(h);
      li.appendChild(a);
      ul.appendChild(li);
    });
    nav.appendChild(ul);
  }
  function trackToc(main) {
    var links = [].slice.call(main.querySelectorAll(".toc--rail a[href^='#']"));
    var targets = [];
    links.forEach(function (a) {
      var id = decodeURIComponent(a.getAttribute("href").slice(1));
      var el = null;
      try { el = main.querySelector("#" + CSS.escape(id)); } catch (e) { el = null; }
      targets.push(el);
    });
    tocState = links.length ? { main: main, links: links, targets: targets } : null;
    updateToc();
  }
  function updateToc() {
    if (!tocState || tocState.main.hidden) return;
    var line = 120, active = -1;
    tocState.targets.forEach(function (el, i) {
      if (el && el.offsetParent !== null && el.getBoundingClientRect().top < line) active = i;
    });
    tocState.links.forEach(function (a, i) {
      if (i === active) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current");
    });
  }

  /* ---------------- research filters ---------------- */
  function applyFilters(sec) {
    var form = sec.querySelector("[data-filters]");
    if (!form) return;
    var th = form.querySelector("input[name='theme']:checked");
    var st = form.querySelector("input[name='status']:checked");
    var theme = th ? th.value : "all", status = st ? st.value : "all";
    var rows = sec.querySelectorAll(".paper");
    var n = 0;
    [].forEach.call(rows, function (r) {
      var themes = (r.getAttribute("data-themes") || "").split(" ");
      var ok = (theme === "all" || themes.indexOf(theme) !== -1) && (status === "all" || r.getAttribute("data-status") === status);
      r.hidden = !ok;
      if (ok) n++;
    });
    var count = sec.querySelector("[data-filter-count]");
    if (count) count.textContent = (theme === "all" && status === "all") ? rows.length + " papers, newest first" : "Showing " + n + " of " + rows.length + " papers";
    var empty = sec.querySelector("[data-filter-empty]");
    if (empty) empty.hidden = n !== 0;
  }

  /* ---------------- writing search ---------------- */
  function applySearch(sec, q) {
    q = (q || "").trim().toLowerCase();
    var rows = sec.querySelectorAll(".prow");
    var n = 0;
    [].forEach.call(rows, function (r) {
      var ok = !q || (r.getAttribute("data-search") || "").indexOf(q) !== -1;
      r.hidden = !ok;
      if (ok) n++;
    });
    var count = sec.querySelector("[data-search-count]");
    if (count) count.textContent = q ? "Showing " + n + " of " + rows.length + " posts" : rows.length + " posts, newest first";
    var empty = sec.querySelector("[data-search-empty]");
    if (empty) empty.hidden = n !== 0;
  }

  /* ---------------- per-<main> setup ---------------- */
  function init(root) {
    if (!root) return;
    if (!root.hasAttribute("data-ready")) {
      root.setAttribute("data-ready", "");
      [].forEach.call(root.querySelectorAll("[data-copy-code], [data-copy-bib], [data-search-box]"), function (el) { el.hidden = false; });
      [].forEach.call(root.querySelectorAll("[data-filter-root]"), applyFilters);
    }
    [].forEach.call(root.querySelectorAll("[data-bilingual-root]"), function (b) {
      var toggle = b.querySelector("[data-bilingual-toggle]");
      var def = toggle ? toggle.getAttribute("data-default-language") : "en";
      setLanguage(b, read(LANG_KEY) || def);
    });
    buildAutoToc(root);
    trackToc(root);
  }

  /* ---------------- one-time setup ---------------- */
  function setup() {
    live = document.createElement("p");
    live.className = "sr-only";
    live.setAttribute("aria-live", "polite");
    document.body.appendChild(live);

    syncThemeButtons();
    if (mqDark && mqDark.addEventListener) mqDark.addEventListener("change", syncThemeButtons);

    document.addEventListener("click", function (e) {
      var t = e.target instanceof Element ? e.target : null;
      if (!t) return;

      var themeBtn = t.closest("[data-theme-toggle]");
      if (themeBtn) {
        var next = effectiveTheme() === "dark" ? "light" : "dark";
        docEl.setAttribute("data-theme", next);
        store(THEME_KEY, next);
        syncThemeButtons();
        return;
      }

      var menuBtn = t.closest("[data-menu-toggle]");
      if (menuBtn) { setMenu(menuBtn.getAttribute("aria-expanded") !== "true"); return; }
      if (t.closest("[data-menu-panel] a")) setMenu(false);

      var langBtn = t.closest("[data-language-button]");
      if (langBtn) {
        var broot = langBtn.closest("[data-bilingual-root]");
        var lang = langBtn.getAttribute("data-language-button");
        if (broot) {
          setLanguage(broot, lang);
          store(LANG_KEY, lang);
          var main = broot.closest("main");
          if (main) { buildAutoToc(main); trackToc(main); }
        }
        return;
      }

      var codeBtn = t.closest("[data-copy-code]");
      if (codeBtn) {
        var block = codeBtn.closest(".code");
        var code = block && block.querySelector("pre");
        if (!code) return;
        copyText(code.textContent.replace(/\n$/, "")).then(function () {
          codeBtn.textContent = ui("copied");
          codeBtn.setAttribute("data-state", "done");
          announce(ui("code_copied"));
          setTimeout(function () { codeBtn.textContent = ui("copy"); codeBtn.removeAttribute("data-state"); }, 1600);
        }, function () {
          selectContents(code);
          announce(ui("copy_blocked"));
        });
        return;
      }

      var bibBtn = t.closest("[data-copy-bib]");
      if (bibBtn) {
        var row = bibBtn.closest(".paper");
        var pre = row && row.querySelector("[data-bib]");
        var status = row && row.querySelector("[data-copy-status]");
        if (!pre) return;
        copyText(pre.textContent).then(function () {
          if (status) status.textContent = "BibTeX copied";
          setTimeout(function () { if (status) status.textContent = ""; }, 2400);
        }, function () {
          var d = pre.closest("details");
          if (d) d.open = true;
          selectContents(pre);
          if (status) status.textContent = "Copy blocked. Entry selected below";
        });
      }
    });

    document.addEventListener("change", function (e) {
      var t = e.target;
      if (!(t instanceof Element)) return;
      var sec = t.closest("[data-filter-root]");
      if (sec && t.matches("input[type='radio']")) {
        sec.setAttribute("data-filtered", "");
        applyFilters(sec);
      }
    });
    document.addEventListener("input", function (e) {
      var t = e.target;
      if (!(t instanceof Element) || !t.matches(".search__input")) return;
      var sec = t.closest("[data-search-root]");
      if (sec) applySearch(sec, t.value);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      var m = menuParts();
      if (m.panel && !m.panel.hidden) { setMenu(false); m.btn.focus(); }
    });
    window.addEventListener("resize", function () { if (window.innerWidth >= 960) setMenu(false); }, { passive: true });

    var ticking = false;
    window.addEventListener("scroll", function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () { ticking = false; updateToc(); });
    }, { passive: true });
  }

  function start() {
    setup();
    var main = document.querySelector("main:not([hidden])") || document.querySelector("main");
    init(main);
  }
  document.addEventListener("bundle:route", function (e) { if (e.detail && e.detail.main) init(e.detail.main); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
