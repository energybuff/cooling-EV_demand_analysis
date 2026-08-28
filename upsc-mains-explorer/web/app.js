/* UPSC Mains Explorer - vanilla JS, no dependencies. */
(function () {
  "use strict";

  var DATA = null;
  var MICRO = {};       // microtheme id -> descriptor
  var SECTION = {};     // section id -> {name, paper}
  var PAPER = {};       // paper id -> paper record
  var LS = "upsc-mains-explorer:v1";

  var state = {
    view: "browse",
    q: "",
    papers: new Set(),
    years: new Set(),
    marks: new Set(),
    themes: new Set(),
    onlyBookmarked: false,
    onlyUnclassified: false,
    hideAttempted: false,
    groupBy: "microtheme"
  };
  var store = { bookmarks: [], attempted: [], theme: null };
  var practice = { list: [], i: 0, started: 0, tick: null };

  /* ------------------------------------------------------------------ util */
  function $(sel) { return document.querySelector(sel); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function esc(s) {
    return s.replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function norm(s) { return s.toLowerCase().replace(/[^a-z0-9 ]+/g, " "); }

  function loadStore() {
    try {
      var raw = localStorage.getItem(LS);
      if (raw) store = Object.assign(store, JSON.parse(raw));
    } catch (e) { /* private mode, blocked storage - carry on with defaults */ }
    store.bookmarks = store.bookmarks || [];
    store.attempted = store.attempted || [];
  }
  function saveStore() {
    try { localStorage.setItem(LS, JSON.stringify(store)); } catch (e) { /* ignore */ }
  }
  function has(list, id) { return list.indexOf(id) !== -1; }
  function toggleIn(list, id) {
    var i = list.indexOf(id);
    if (i === -1) list.push(id); else list.splice(i, 1);
    saveStore();
  }

  /* --------------------------------------------------------------- filter */
  function terms() {
    return norm(state.q).split(/\s+/).filter(function (t) { return t.length > 1; });
  }

  function haystack(q) {
    var s = q.text + " " + q.paper + " " + q.year;
    q.microthemes.forEach(function (m) {
      if (MICRO[m]) s += " " + MICRO[m].name + " " + MICRO[m].section_name;
    });
    return norm(s);
  }

  function filtered() {
    var ts = terms();
    return DATA.questions.filter(function (q) {
      if (state.papers.size && !state.papers.has(q.paper)) return false;
      if (state.years.size && !state.years.has(q.year)) return false;
      if (state.marks.size && !state.marks.has(String(q.marks))) return false;
      if (state.themes.size) {
        var hit = q.microthemes.some(function (m) { return state.themes.has(m); });
        if (!hit) return false;
      }
      if (state.onlyBookmarked && !has(store.bookmarks, q.id)) return false;
      if (state.onlyUnclassified && q.microthemes.length) return false;
      if (state.hideAttempted && has(store.attempted, q.id)) return false;
      if (ts.length) {
        var hay = haystack(q);
        for (var i = 0; i < ts.length; i++) if (hay.indexOf(ts[i]) === -1) return false;
      }
      return true;
    });
  }

  function highlight(text) {
    var ts = terms();
    if (!ts.length) return esc(text);
    var pattern = ts.map(function (t) {
      return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }).join("|");
    return esc(text).replace(new RegExp("(" + pattern + ")", "gi"), "<mark>$1</mark>");
  }

  /* ------------------------------------------------------------ rendering */
  function questionCard(q) {
    var card = el("div", "card" + (has(store.attempted, q.id) ? " card attempted" : ""));
    card.className = "card" + (has(store.attempted, q.id) ? " attempted" : "");

    var txt = el("div", "qtext");
    txt.innerHTML = highlight(q.text);
    card.appendChild(txt);

    var meta = el("div", "meta");
    meta.appendChild(el("span", "badge paper", q.paper));
    meta.appendChild(el("span", "badge", String(q.year)));
    if (q.section) meta.appendChild(el("span", "badge", "Sec " + q.section));
    if (q.marks) meta.appendChild(el("span", "badge", q.marks + " marks"));
    if (q.word_limit) meta.appendChild(el("span", "badge", q.word_limit + " words"));
    if (q.year_corrected) {
      var fix = el("span", "badge flag", "year corrected");
      fix.title = "Source dump filed this under " + q.year_source + "; re-attributed to " + q.year + ".";
      meta.appendChild(fix);
    }
    if (!q.microthemes.length) {
      meta.appendChild(el("span", "tag none", "unclassified"));
    } else {
      q.microthemes.forEach(function (id) {
        var m = MICRO[id];
        if (!m) return;
        var tag = el("button", "tag", m.name);
        tag.title = m.section_name + " - " + m.syllabus +
          (q.tagged_by === "manual" ? "\n\n(manually assigned)" : "");
        tag.onclick = function () {
          state.themes = new Set([id]);
          render();
        };
        meta.appendChild(tag);
      });
    }
    card.appendChild(meta);

    var actions = el("div", "actions");
    var star = el("button", "icon-btn" + (has(store.bookmarks, q.id) ? " on" : ""), "★");
    star.title = "Bookmark";
    star.onclick = function () { toggleIn(store.bookmarks, q.id); render(); };
    var done = el("button", "icon-btn" + (has(store.attempted, q.id) ? " on" : ""), "✓");
    done.title = "Mark as attempted";
    done.onclick = function () { toggleIn(store.attempted, q.id); render(); };
    var copy = el("button", "icon-btn", "⎘");
    copy.title = "Copy question";
    copy.onclick = function () {
      navigator.clipboard && navigator.clipboard.writeText(q.text);
      copy.textContent = "✓";
      setTimeout(function () { copy.textContent = "⎘"; }, 900);
    };
    actions.appendChild(star);
    actions.appendChild(done);
    actions.appendChild(copy);
    card.appendChild(actions);
    return card;
  }

  function groupKeys(list) {
    var groups = new Map();
    list.forEach(function (q) {
      var keys;
      if (state.groupBy === "microtheme") {
        keys = q.microthemes.length ? q.microthemes : ["__none__"];
      } else if (state.groupBy === "year") {
        keys = [String(q.year)];
      } else if (state.groupBy === "paper") {
        keys = [q.paper];
      } else {
        keys = ["__all__"];
      }
      keys.forEach(function (k) {
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(q);
      });
    });
    return groups;
  }

  function renderBrowse(list) {
    var host = $("#view-browse");
    host.innerHTML = "";
    if (!list.length) {
      host.appendChild(el("div", "empty", "No questions match these filters."));
      return;
    }
    var groups = groupKeys(list);
    var keys = Array.from(groups.keys());
    if (state.groupBy === "microtheme") {
      keys.sort(function (a, b) {
        if (a === "__none__") return 1;
        if (b === "__none__") return -1;
        return groups.get(b).length - groups.get(a).length || a.localeCompare(b);
      });
    } else if (state.groupBy === "year") {
      keys.sort(function (a, b) { return Number(b) - Number(a); });
    } else {
      keys.sort();
    }

    keys.forEach(function (key) {
      var rows = groups.get(key);
      if (state.groupBy !== "none") {
        var head = el("div", "group-head");
        var title, ctx = "";
        if (state.groupBy === "microtheme") {
          if (key === "__none__") {
            title = "Unclassified";
            ctx = "no microtheme keyword matched - add a rule or an override";
          } else {
            title = MICRO[key] ? MICRO[key].name : key;
            ctx = MICRO[key] ? MICRO[key].paper + " · " + MICRO[key].section_name : "";
          }
        } else if (state.groupBy === "paper") {
          title = PAPER[key] ? PAPER[key].name : key;
          ctx = PAPER[key] ? PAPER[key].subtitle : "";
        } else {
          title = key;
        }
        head.appendChild(el("h3", null, title));
        if (ctx) head.appendChild(el("span", "ctx", ctx));
        head.appendChild(el("span", "n", rows.length + ""));
        host.appendChild(head);
        if (state.groupBy === "microtheme" && MICRO[key]) {
          host.appendChild(el("p", "group-syllabus", MICRO[key].syllabus));
        }
      }
      rows.forEach(function (q) { host.appendChild(questionCard(q)); });
    });
  }

  function renderThemes(list) {
    var host = $("#view-themes");
    host.innerHTML = "";
    var counts = {};
    list.forEach(function (q) {
      q.microthemes.forEach(function (m) { counts[m] = (counts[m] || 0) + 1; });
    });
    var intro = el("p", "prose");
    intro.textContent = "How often each microtheme has been asked, within the current filter. " +
      "This is the weightage map: the long bars are where the marks live.";
    host.appendChild(intro);

    DATA.papers.forEach(function (paper) {
      var rows = [];
      paper.sections.forEach(function (s) {
        s.microthemes.forEach(function (m) {
          rows.push({ id: m.id, name: m.name, section: s.name, n: counts[m.id] || 0 });
        });
      });
      var total = rows.reduce(function (a, r) { return a + r.n; }, 0);
      if (!total) return;
      rows.sort(function (a, b) { return b.n - a.n; });
      var max = rows[0].n || 1;
      var head = el("div", "group-head");
      head.appendChild(el("h3", null, paper.id + " · " + paper.name));
      head.appendChild(el("span", "ctx", paper.subtitle));
      head.appendChild(el("span", "n", total + " tags"));
      host.appendChild(head);
      rows.forEach(function (r) {
        if (!r.n) return;
        var row = el("div", "bar-row");
        var label = el("div", "label", r.name);
        label.title = r.section + " - click to filter";
        label.onclick = function () { state.themes = new Set([r.id]); state.view = "browse"; syncViewButtons(); render(); };
        var track = el("div");
        var bar = el("div", "bar");
        bar.style.width = Math.max(2, Math.round((r.n / max) * 100)) + "%";
        track.appendChild(bar);
        row.appendChild(label);
        row.appendChild(track);
        row.appendChild(el("div", "n", String(r.n)));
        host.appendChild(row);
      });
    });
  }

  function renderCoverage() {
    var host = $("#view-coverage");
    host.innerHTML = "";
    var years = [];
    DATA.coverage.forEach(function (c) { if (years.indexOf(c.year) === -1) years.push(c.year); });
    years.sort();
    var papers = [];
    DATA.coverage.forEach(function (c) { if (papers.indexOf(c.paper) === -1) papers.push(c.paper); });

    var p = el("p", "prose");
    p.innerHTML = "Questions held in this bank against the number the Commission actually set, " +
      "per paper per year. Amber and red cells are gaps, not errors in the exam pattern - " +
      "see <b>About this data</b> for where the questions come from and " +
      "<code>tools/add_paper.py</code> for how to fill a gap in a couple of minutes.";
    host.appendChild(p);

    var table = el("table", "cov-table");
    var thead = el("thead");
    var hr = el("tr");
    hr.appendChild(el("th", null, "Paper"));
    years.forEach(function (y) { hr.appendChild(el("th", null, String(y))); });
    hr.appendChild(el("th", null, "total"));
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = el("tbody");
    papers.forEach(function (paper) {
      var tr = el("tr");
      tr.appendChild(el("th", null, paper));
      var have = 0, want = 0;
      years.forEach(function (y) {
        var c = DATA.coverage.filter(function (x) { return x.paper === paper && x.year === y; })[0];
        var td = el("td");
        if (!c) { tr.appendChild(td); return; }
        have += c.have; want += c.expected;
        var ratio = c.expected ? c.have / c.expected : 0;
        td.className = ratio > 1.1 ? "cov-over" : (ratio >= 0.9 ? "cov-full" : (ratio > 0 ? "cov-part" : "cov-none"));
        td.textContent = c.have + "/" + c.expected;
        td.title = ratio > 1.1
          ? paper + " " + y + ": more questions than the paper had - the source dump has filed some of a\nneighbouring year here. See the note below."
          : paper + " " + y + ": " + c.have + " of about " + c.expected + " questions";
        tr.appendChild(td);
      });
      var totalTd = el("td", null, have + "/" + want);
      totalTd.style.fontWeight = "600";
      tr.appendChild(totalTd);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    var scroller = el("div", "cov-scroll");
    scroller.appendChild(table);
    host.appendChild(scroller);

    var notes = el("div", "prose");
    notes.innerHTML =
      "<h3>Reading the numbers</h3><ul>" +
      "<li><b>GS1-GS3, 2014-2021</b> come from a community transcription of the papers, " +
      "cleaned and de-duplicated by <code>tools/import_upsc_star.py</code>.</li>" +
      "<li><b>Essay, 2014-2025</b> was transcribed topic by topic and cross-checked against " +
      "several independent publications of each year's paper.</li>" +
      "<li><b>GS1 year labels drift.</b> The upstream dump mis-files questions across adjacent years - " +
      "visible above as 2016 running short while 2018 and 2019 run over. The 22 questions belonging to " +
      "GS1 2014 have been put back and carry a <i>year corrected</i> badge; the rest are left as the source " +
      "had them rather than guessed at. Paper and question text are unaffected.</li>" +
      "<li><b>GS4 and 2022-2025</b> are not in the bank yet. Nothing was invented to fill them: " +
      "a question bank whose entries might not be real questions is worse than a short one.</li>" +
      "</ul>";
    host.appendChild(notes);
  }

  function fmtTime(ms) {
    var s = Math.floor(ms / 1000);
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  }

  function renderPractice(list) {
    var host = $("#view-practice");
    host.innerHTML = "";
    var wrap = el("div", "practice-wrap");

    var bar = el("div", "practice-bar");
    var shuffle = el("button", "primary", practice.list.length ? "Reshuffle" : "Start with " + list.length + " questions");
    shuffle.onclick = function () {
      practice.list = list.slice();
      for (var i = practice.list.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var t = practice.list[i]; practice.list[i] = practice.list[j]; practice.list[j] = t;
      }
      practice.i = 0;
      practice.started = Date.now();
      render();
    };
    bar.appendChild(shuffle);
    var timer = el("span", "timer", "00:00");
    bar.appendChild(timer);
    if (practice.list.length) {
      bar.appendChild(el("span", "progress", (practice.i + 1) + " of " + practice.list.length));
    }
    wrap.appendChild(bar);

    if (!practice.list.length) {
      var hint = el("p", "prose");
      hint.textContent = "Practice draws from whatever the filters currently select - pick a microtheme " +
        "in the sidebar for targeted answer writing, or leave it open for a mixed set. " +
        "The timer starts when you shuffle; a 10-mark answer is 150 words in about 7 minutes.";
      wrap.appendChild(hint);
      host.appendChild(wrap);
      return;
    }

    var q = practice.list[practice.i];
    var card = el("div", "practice-card");
    card.appendChild(el("div", "qtext", q.text));
    var meta = el("div", "meta");
    meta.appendChild(el("span", "badge paper", q.paper));
    meta.appendChild(el("span", "badge", String(q.year)));
    if (q.marks) meta.appendChild(el("span", "badge", q.marks + " marks"));
    if (q.word_limit) meta.appendChild(el("span", "badge", q.word_limit + " words"));
    q.microthemes.forEach(function (id) {
      if (MICRO[id]) meta.appendChild(el("span", "tag", MICRO[id].name));
    });
    card.appendChild(meta);
    wrap.appendChild(card);

    var nav = el("div", "practice-bar");
    var prev = el("button", "ghost", "← Previous");
    prev.disabled = practice.i === 0;
    prev.onclick = function () { practice.i--; render(); };
    var next = el("button", "ghost", "Next →");
    next.disabled = practice.i >= practice.list.length - 1;
    next.onclick = function () { practice.i++; render(); };
    var mark = el("button", "ghost", has(store.attempted, q.id) ? "✓ Attempted" : "Mark attempted");
    mark.onclick = function () { toggleIn(store.attempted, q.id); render(); };
    nav.appendChild(prev);
    nav.appendChild(next);
    nav.appendChild(mark);
    wrap.appendChild(nav);
    host.appendChild(wrap);

    if (practice.tick) clearInterval(practice.tick);
    practice.tick = setInterval(function () {
      if (!document.body.contains(timer)) { clearInterval(practice.tick); return; }
      timer.textContent = fmtTime(Date.now() - practice.started);
    }, 500);
  }

  /* --------------------------------------------------------------- chrome */
  function renderSidebar(list) {
    var counts = {};
    list.forEach(function (q) {
      q.microthemes.forEach(function (m) { counts[m] = (counts[m] || 0) + 1; });
    });

    var papers = $("#paper-chips");
    papers.innerHTML = "";
    DATA.papers.forEach(function (p) {
      var c = el("button", "chip" + (state.papers.has(p.id) ? " on" : ""), p.id);
      c.title = p.name + " - " + p.subtitle;
      c.onclick = function () {
        state.papers.has(p.id) ? state.papers.delete(p.id) : state.papers.add(p.id);
        render();
      };
      papers.appendChild(c);
    });

    var yearBox = $("#year-chips");
    yearBox.innerHTML = "";
    DATA.years.forEach(function (y) {
      var c = el("button", "chip" + (state.years.has(y) ? " on" : ""), String(y));
      c.onclick = function () {
        state.years.has(y) ? state.years.delete(y) : state.years.add(y);
        render();
      };
      yearBox.appendChild(c);
    });

    var markBox = $("#marks-chips");
    markBox.innerHTML = "";
    var allMarks = [];
    DATA.questions.forEach(function (q) {
      if (q.marks && allMarks.indexOf(String(q.marks)) === -1) allMarks.push(String(q.marks));
    });
    allMarks.sort(function (a, b) { return Number(a) - Number(b); });
    allMarks.forEach(function (m) {
      var c = el("button", "chip" + (state.marks.has(m) ? " on" : ""), m);
      c.onclick = function () {
        state.marks.has(m) ? state.marks.delete(m) : state.marks.add(m);
        render();
      };
      markBox.appendChild(c);
    });

    var tree = $("#theme-tree");
    tree.innerHTML = "";
    DATA.papers.forEach(function (paper) {
      if (state.papers.size && !state.papers.has(paper.id)) return;
      var block = el("div", "tree-paper");
      block.appendChild(el("div", "tp-label", paper.id));
      paper.sections.forEach(function (section) {
        var total = section.microthemes.reduce(function (a, m) { return a + (counts[m.id] || 0); }, 0);
        var det = el("details", "tree-section");
        det.open = state.themes.size > 0 &&
          section.microthemes.some(function (m) { return state.themes.has(m.id); });
        var sum = el("summary");
        sum.appendChild(el("span", null, section.name));
        sum.appendChild(el("span", "n", String(total)));
        det.appendChild(sum);
        section.microthemes.forEach(function (m) {
          var row = el("div", "tree-micro" + (state.themes.has(m.id) ? " on" : ""));
          row.title = m.syllabus;
          row.appendChild(el("span", null, m.name));
          row.appendChild(el("span", "n", String(counts[m.id] || 0)));
          row.onclick = function () {
            state.themes.has(m.id) ? state.themes.delete(m.id) : state.themes.add(m.id);
            render();
          };
          det.appendChild(row);
        });
        block.appendChild(det);
      });
      tree.appendChild(block);
    });
  }

  var VIEWS = ["browse", "themes", "coverage", "practice"];

  function syncViewButtons() {
    document.querySelectorAll("#views button").forEach(function (b) {
      b.classList.toggle("active", b.dataset.view === state.view);
    });
    VIEWS.forEach(function (v) {
      $("#view-" + v).classList.toggle("hidden", v !== state.view);
    });
    $(".toolbar").style.display = (state.view === "browse") ? "" : "none";
  }

  function render() {
    var list = filtered();
    renderSidebar(list);
    $("#result-count").innerHTML = "<b>" + list.length + "</b> of " + DATA.questions.length +
      " questions" + (state.themes.size ? " · " + state.themes.size + " microtheme filter(s)" : "");
    if (state.view === "browse") renderBrowse(list);
    else if (state.view === "themes") renderThemes(list);
    else if (state.view === "coverage") renderCoverage();
    else renderPractice(list);
    $("#foot-meta").textContent =
      DATA.questions.length + " questions · " + Object.keys(MICRO).length +
      " microthemes · bank built " + DATA.generated +
      " · " + store.bookmarks.length + " bookmarked, " + store.attempted.length + " attempted";
  }

  function markdownForSelection() {
    var list = filtered();
    var lines = ["# UPSC Mains questions", "", "_" + list.length + " questions_", ""];
    var groups = groupKeys(list);
    Array.from(groups.keys()).sort().forEach(function (key) {
      var title = key === "__all__" ? "All" :
        (MICRO[key] ? MICRO[key].name : (key === "__none__" ? "Unclassified" : key));
      lines.push("## " + title, "");
      groups.get(key).forEach(function (q) {
        lines.push("- " + q.text + "  \n  _" + q.paper + " " + q.year +
          (q.marks ? " \u00b7 " + q.marks + " marks" : "") + "_");
      });
      lines.push("");
    });
    return lines.join("\n");
  }

  // Saving a file works two ways: a published page asks its host, which
  // prompts the viewer; a local copy hands the browser a blob itself.
  var downloadsNs = null;
  var downloadsChecked = false;

  function resolveDownloads(done) {
    if (downloadsChecked) { done(downloadsNs); return; }
    if (!(window.claude && typeof window.claude.use === "function")) {
      downloadsChecked = true;
      done(null);
      return;
    }
    window.claude.use("downloads").then(function (ns) {
      downloadsNs = ns;
      downloadsChecked = true;
      if (!ns) $("#export").hidden = true;   // no save surface here
      done(ns);
    }, function () {
      downloadsChecked = true;
      done(null);
    });
  }

  function exportMarkdown() {
    var text = markdownForSelection();
    var btn = $("#export");
    var label = btn.textContent;
    function flash(message) {
      btn.textContent = message;
      setTimeout(function () { btn.textContent = label; }, 1400);
    }
    resolveDownloads(function (ns) {
      if (ns) {
        ns.save({ filename: "upsc-mains-questions.md", data: text }).then(
          function () { flash("Saved"); },
          function (err) { flash(err && err.code === "declined" ? "Cancelled" : "Save failed"); }
        );
        return;
      }
      var blob = new Blob([text], { type: "text/markdown" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "upsc-mains-questions.md";
      a.click();
      URL.revokeObjectURL(a.href);
      flash("Exported");
    });
  }

  function wire() {
    var timer = null;
    $("#search").addEventListener("input", function (e) {
      clearTimeout(timer);
      var v = e.target.value;
      timer = setTimeout(function () { state.q = v; render(); }, 140);
    });
    $("#clear-search").onclick = function () { $("#search").value = ""; state.q = ""; render(); };
    $("#group-by").onchange = function (e) { state.groupBy = e.target.value; render(); };
    $("#only-bookmarked").onchange = function (e) { state.onlyBookmarked = e.target.checked; render(); };
    $("#only-unclassified").onchange = function (e) { state.onlyUnclassified = e.target.checked; render(); };
    $("#hide-attempted").onchange = function (e) { state.hideAttempted = e.target.checked; render(); };
    $("#clear-themes").onclick = function () { state.themes = new Set(); render(); };
    $("#export").onclick = exportMarkdown;
    document.querySelectorAll("#views button").forEach(function (b) {
      b.onclick = function () {
        state.view = b.dataset.view;
        location.hash = b.dataset.view === "browse" ? "" : b.dataset.view;
        syncViewButtons();
        render();
      };
    });
    $("#theme-toggle").onclick = function () {
      // Respect whatever the host or the OS has chosen until the reader
      // overrides it here; only then do we stamp the root element.
      var current = document.documentElement.dataset.theme ||
        (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
      store.theme = current === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = store.theme;
      saveStore();
    };
    $("#about-btn").onclick = function () { $("#about").showModal(); };
    document.addEventListener("keydown", function (e) {
      if (e.key === "/" && document.activeElement !== $("#search")) {
        e.preventDefault(); $("#search").focus();
      }
      if (e.key === "Escape" && document.activeElement === $("#search")) $("#search").blur();
      if (state.view === "practice" && practice.list.length) {
        if (e.key === "ArrowRight" && practice.i < practice.list.length - 1) { practice.i++; render(); }
        if (e.key === "ArrowLeft" && practice.i > 0) { practice.i--; render(); }
      }
    });
  }

  function aboutBody() {
    $("#about-body").innerHTML =
      "<div class='prose'>" +
      "<p>Previous-year questions of the UPSC Civil Services (Main) examination, each mapped to a " +
      "<b>microtheme</b> - a single line of the official syllabus rather than a broad subject.</p>" +
      "<h3>Where the questions come from</h3>" +
      "<ul>" +
      "<li>GS1-GS3 (2013-2021): a community transcription of the papers, " +
      "<a href='https://github.com/amanbh2/UPSC-Star'>amanbh2/UPSC-Star</a>, cleaned and de-duplicated here. " +
      "That dump files the whole of GS1 2014 under later years; <code>data/corrections.json</code> puts those " +
      "22 questions back, and they carry a <i>year corrected</i> badge.</li>" +
      "<li>Essay (2014-2025): transcribed topic by topic, cross-checked against several independent " +
      "publications of each year's paper.</li>" +
      "<li>GS4 and 2022-2025 are missing. See the Coverage view.</li>" +
      "</ul>" +
      "<h3>How the tagging works</h3>" +
      "<p>Each microtheme carries the surface forms that mark it; a question is scored against the " +
      "microthemes of its own paper, with longer phrases weighted higher, and keeps the best match plus " +
      "any within 55% of it (up to three). Hand-assignments in <code>data/overrides.json</code> beat the " +
      "tagger. Questions nothing matched sit under <i>Unclassified</i> - filter to them and fix the rule.</p>" +
      "<h3>Verify before you rely on it</h3>" +
      "<p>The question text here is a transcription, not the Commission's PDF. For anything that matters, " +
      "check upsc.gov.in. Bookmarks and attempts live in this browser only.</p>" +
      "</div>";
  }

  function boot(data) {
    DATA = data;
    DATA.papers.forEach(function (p) {
      PAPER[p.id] = p;
      p.sections.forEach(function (s) {
        SECTION[s.id] = { name: s.name, paper: p.id };
        s.microthemes.forEach(function (m) {
          MICRO[m.id] = {
            id: m.id, name: m.name, syllabus: m.syllabus,
            paper: p.id, section: s.id, section_name: s.name
          };
        });
      });
    });
    loadStore();
    var hash = (location.hash || "").replace("#", "");
    if (VIEWS.indexOf(hash) !== -1) state.view = hash;
    if (store.theme) document.documentElement.dataset.theme = store.theme;
    wire();
    resolveDownloads(function () { /* hides Export where saving is unavailable */ });
    aboutBody();
    syncViewButtons();
    render();
  }

  var inline = JSON.parse(document.getElementById("app-data").textContent);
  if (inline) {
    boot(inline);
  } else {
    fetch("data.json")
      .then(function (r) { return r.json(); })
      .then(boot)
      .catch(function () {
        document.getElementById("view-browse").innerHTML =
          "<div class='empty'>Could not load <code>data.json</code>. Run <code>python3 tools/build.py</code>, " +
          "then serve this folder (<code>python3 -m http.server</code>) - or open " +
          "<code>dist/upsc-mains-explorer.html</code>, which needs no server.</div>";
      });
  }
})();
