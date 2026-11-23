/* Writer portal: sign in by email, see queue, tick letters off. */
(function () {
  "use strict";
  const { Backend, METHODS, stepsFor, subjectFor, fmtDay, dueInfo, esc, safeUrl, copyText, mailto, letterLabel, delegateHow } = LP;
  const $ = (id) => document.getElementById(id);
  const ME_KEY = "letterPortal.me";
  const CHECK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.2 4.2L19 7"/></svg>';

  let current = null;           // writer object
  const openHow = new Set();    // app ids whose instructions are expanded

  if (Backend.mode === "test") $("testbanner").hidden = false;

  function remember(email) { try { email ? localStorage.setItem(ME_KEY, email) : localStorage.removeItem(ME_KEY); } catch (e) {} }
  function remembered() { try { return localStorage.getItem(ME_KEY) || ""; } catch (e) { return ""; } }

  async function signIn(email, quiet) {
    let w = null;
    try { w = await Backend.findWriter(email); }
    catch (e) { $("signinErr").textContent = e.message; showSignin(email); return; }
    if (!w) {
      if (!quiet) $("signinErr").textContent = "I don't have that address on my list. Try the address I usually email you at, or write to me.";
      showSignin(email);
      return;
    }
    current = w; remember(w.email);
    $("signin").hidden = true; $("queue").hidden = false;
    await render();
  }

  function showSignin(prefill) {
    current = null;
    $("queue").hidden = true; $("signin").hidden = false;
    if (prefill) $("emailInput").value = prefill;
    $("emailInput").focus();
  }

  $("signinForm").addEventListener("submit", (e) => { e.preventDefault(); $("signinErr").textContent = ""; signIn($("emailInput").value); });
  $("signout").addEventListener("click", () => { remember(""); history.replaceState(null, "", location.pathname); showSignin(""); });

  /* ---------- rendering ---------------------------------------- */

  const byDate = (a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999") || a.institution.localeCompare(b.institution);

  function dueBlock(app) {
    const d = dueInfo(app.deadline);
    return '<div class="due ' + d.cls + '"><span class="d">' + (app.deadline ? esc(fmtDay(app.deadline)) : "—") + '</span><span class="r">' + esc(d.text) + "</span></div>";
  }

  function checkBtn(on, label, attrs) {
    return '<button type="button" class="check' + (on ? " on" : "") + '" aria-pressed="' + on + '" ' + attrs + '><span class="box">' + CHECK_SVG + "</span>" + label + "</button>";
  }

  function howPanel(app, me) {
    const { steps } = stepsFor(app, me);
    let h = '<div class="how" id="how-' + esc(app.id) + '"' + (openHow.has(app.id) ? "" : " hidden") + ">";
    if (app.note) h += '<div class="note"><b>Note from Blaize</b>' + esc(app.note) + "</div>";
    h += "<ol>" + steps.map((s) => "<li>" + s + "</li>").join("");
    if (app.instructions) h += "<li>" + esc(app.instructions) + "</li>";
    h += "</ol>";

    const btns = [];
    const url = safeUrl(app.url);
    if (app.method === "email" && app.email) {
      const body = "Please find attached my letter of recommendation for " + me + ", who has applied for the " + app.title + " position at " + app.institution + ".";
      btns.push('<a class="btn" href="' + esc(mailto(app.email, subjectFor(app, me), body)) + '">Compose email</a>');
      btns.push('<button class="btn ghost small" type="button" data-copy="' + esc(app.email) + '">Copy address</button>');
      btns.push('<button class="btn ghost small" type="button" data-copy="' + esc(subjectFor(app, me)) + '">Copy subject</button>');
    } else if (METHODS[app.method] && METHODS[app.method].kind === "once" && METHODS[app.method].home) {
      btns.push('<a class="btn ghost" href="' + esc(METHODS[app.method].home) + '" target="_blank" rel="noopener">Open ' + esc(METHODS[app.method].label) + " ↗</a>");
    }
    if (url && (METHODS[app.method] || {}).kind !== "once") {
      btns.push('<a class="btn ghost" href="' + esc(url) + '" target="_blank" rel="noopener">' + (app.method === "portal" || app.method === "later" || app.method === "email" ? "Job posting ↗" : "Upload page ↗") + "</a>");
    }
    if (btns.length) h += '<div class="btns">' + btns.join("") + "</div>";

    const facts = [];
    if (app.department) facts.push(esc(app.department));
    if (app.location) facts.push(esc(app.location));
    if (app.letters) facts.push(app.letters + " letter" + (app.letters > 1 ? "s" : "") + " requested");
    if (app.deadlineNote) facts.push(esc(app.deadlineNote));
    if (facts.length) h += '<p class="kv">' + facts.join(" · ") + "</p>";
    if (app.adText) h += "<details><summary>What the job ad says about letters</summary><blockquote>" + esc(app.adText) + "</blockquote></details>";
    h += "</div>";
    return h;
  }

  function rowHtml(app, me, opts) {
    const M = METHODS[app.method] || METHODS.other;
    let right = "";
    if (opts.check) right = checkBtn(!!opts.done, opts.done ? "Sent" : "Sent?", 'data-done="' + esc(app.id) + '"');
    return '<li data-app="' + esc(app.id) + '"><div class="row">' + dueBlock(app) +
      '<div class="what"><p class="inst">' + esc(app.institution) + '</p><p class="ttl">' + esc(app.title) + "</p>" +
      '<div class="meta"><span class="tag' + (M.kind === "once" ? " gold" : "") + '">' + esc(M.label) + "</span>" +
      '<button class="toggle-how" type="button" data-how="' + esc(app.id) + '" aria-expanded="' + openHow.has(app.id) + '" aria-controls="how-' + esc(app.id) + '">' +
      (opts.done ? "Details" : "How to submit") + "</button></div></div>" + right + "</div>" + howPanel(app, me) + "</li>";
  }

  async function render() {
    if (!current) return;
    let q;
    try { q = await Backend.getQueue(current); }
    catch (e) { $("todo").innerHTML = '<li class="empty">' + esc(e.message) + "</li>"; return; }
    current = q.writer || current;
    const me = q.settings.me || "Blaize Giangiulio";
    if (q.settings.myEmail) {
      ["contactLink", "footMail"].forEach((id) => { $(id).href = "mailto:" + q.settings.myEmail; $(id).textContent = q.settings.myEmail; });
    }
    $("hello").textContent = "Welcome, " + (current.first || current.name);
    $("whoEmail").textContent = current.email;
    renderAll(q.allApps);
    if (q.delegate) { renderDelegate(q, me); return; }
    $("introText").textContent = "Everything that needs your letter, soonest first. Tick each one once it's sent and it moves out of the way.";

    const apps = q.apps.slice().sort(byDate);
    const kind = (a) => (METHODS[a.method] || METHODS.other).kind;
    const todo = [], done = [], later = [];
    const platformApps = {};
    apps.forEach((a) => {
      const k = kind(a);
      if (k === "once") (platformApps[a.method] = platformApps[a.method] || []).push(a);
      else if (k === "later") later.push(a);
      else if (k === "none") {}
      else if (q.done[a.id]) done.push(a);
      else todo.push(a);
    });

    // platform cards
    let ph = "", openPlatforms = 0, covered = 0;
    Object.keys(platformApps).sort((x, y) => (!!q.platforms[x]) - (!!q.platforms[y])).forEach((m) => {
      const list = platformApps[m], M = METHODS[m];
      const isDone = !!q.platforms[m];
      const listHtml = "<ul>" + list.map((a) => "<li>" + esc(a.institution) + " — " + esc(a.title) + (a.deadline ? " (" + esc(fmtDay(a.deadline)) + ")" : "") + "</li>").join("") + "</ul>";
      if (isDone) {
        covered += list.length;
        ph += '<div class="platform done"><div class="ptitle"><div><span class="k">' + esc(M.label) + ' · uploaded</span>' +
          "<p>Your letter " + (m === "interfolio" ? "in " : "on ") + esc(M.platform) + " covers " + list.length + " application" + (list.length > 1 ? "s" : "") + ". Nothing else to do for these, including any I add later.</p></div>" +
          checkBtn(true, "Done", 'data-platform="' + m + '"') + "</div><details><summary>Show the " + list.length + " application" + (list.length > 1 ? "s" : "") + "</summary>" + listHtml + "</details></div>";
      } else {
        openPlatforms++;
        const first = list.find((a) => a.deadline && dueInfo(a.deadline).n >= 0) || list[0];
        const steps = M.onceText || "";
        ph += '<div class="platform"><div class="ptitle"><div><span class="k">Upload once</span><strong>' + esc(M.label) + " — covers " + list.length + " application" + (list.length > 1 ? "s" : "") + "</strong></div>" +
          checkBtn(false, "Uploaded?", 'data-platform="' + m + '"') + "</div>" +
          "<p>" + esc(steps) + (first && first.deadline ? " Earliest deadline: <strong>" + esc(fmtDay(first.deadline)) + "</strong>." : "") + "</p>" +
          '<div class="btns"><a class="btn ghost small" href="' + esc(M.home) + '" target="_blank" rel="noopener">Open ' + esc(M.label) + ' ↗</a></div>' +
          '<details style="margin-top:0.6rem"><summary>Show the ' + list.length + " application" + (list.length > 1 ? "s" : "") + "</summary>" + listHtml + "</details></div>";
      }
    });
    $("platforms").innerHTML = ph;

    // stats
    const toDo = todo.length + openPlatforms;
    const upcoming = todo.concat(...Object.keys(platformApps).filter((m) => !q.platforms[m]).map((m) => platformApps[m]))
      .filter((a) => a.deadline && dueInfo(a.deadline).n >= 0).sort(byDate)[0];
    const overdue = todo.filter((a) => a.deadline && dueInfo(a.deadline).n < 0).length;
    $("stats").innerHTML =
      '<div><div class="n' + (overdue ? " alert" : "") + '">' + toDo + '</div><div class="l">To do' + (overdue ? " · " + overdue + " past due" : "") + "</div></div>" +
      '<div><div class="n">' + (upcoming ? esc(fmtDay(upcoming.deadline)) : "—") + '</div><div class="l">Next deadline</div></div>' +
      '<div><div class="n">' + (done.length + covered) + '</div><div class="l">Done</div></div>';

    // to-do list
    $("todoAside").textContent = todo.length ? todo.length + " application" + (todo.length > 1 ? "s" : "") : "";
    $("todo").innerHTML = todo.length
      ? todo.map((a) => rowHtml(a, me, { check: true })).join("")
      : '<li class="allclear">' + (apps.length ? "All caught up — nothing left to send" + (openPlatforms ? " apart from the upload above." : ". Thank you!") : "Nothing yet. I'll email you when I submit an application that uses your letter.") + "</li>";

    // groups
    let gh = "";
    if (later.length) {
      gh += '<details class="group"><summary>Nothing to send yet — only if I\'m shortlisted · <b>' + later.length + "</b></summary>" +
        '<ul class="queue">' + later.map((a) => rowHtml(a, me, {})).join("") + "</ul></details>";
    }
    if (done.length) {
      gh += '<details class="group"><summary>Sent · <b>' + done.length + "</b></summary>" +
        '<ul class="queue">' + done.slice().sort(byDate).map((a) => rowHtml(a, me, { check: true, done: true })).join("") + "</ul></details>";
    }
    $("groups").innerHTML = gh;
  }

  /* ---------- "All applications" tab (writers allowed to see everything, e.g. Yoto) ---- */

  let allApps = null, wtab = "mine";
  function showTab(t) {
    wtab = t;
    document.querySelectorAll("[data-wtab]").forEach((b) => b.classList.toggle("current", b.dataset.wtab === t));
    $("mineView").hidden = t !== "mine"; $("allView").hidden = t !== "all";
    $("introText").hidden = t !== "mine";
  }
  function renderAll(list) {
    allApps = list || null;
    $("wtabs").hidden = !allApps;
    if (!allApps) { showTab("mine"); return; }
    $("allCount").textContent = "(" + allApps.length + ")";
    const needs = allApps.filter((a) => a.mine).length, sent = allApps.filter((a) => a.sent).length;
    $("allSummary").textContent = allApps.length + " applications so far · " + needs + " use your letter" + (needs ? " (" + sent + " sent)" : "") +
      " · " + (allApps.length - needs) + " don't";
    drawAll();
    showTab(wtab);
  }
  function drawAll() {
    if (!allApps) return;
    const q = $("allSearch").value.trim().toLowerCase(), sort = $("allSort").value;
    let rows = allApps.filter((a) => !q || [a.institution, a.title, a.location].join(" ").toLowerCase().includes(q));
    const cmp = {
      applied: (a, b) => (b.appliedOn || "").localeCompare(a.appliedOn || "") || a.institution.localeCompare(b.institution),
      deadline: (a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999") || a.institution.localeCompare(b.institution),
      name: (a, b) => a.institution.localeCompare(b.institution),
    }[sort];
    rows.sort(cmp);
    $("allList").innerHTML = rows.length ? rows.map((a) => {
      const tag = !a.mine ? '<span class="yl none">' + (a.letters ? "Other writers" : "No letters") + "</span>"
        : a.sent ? '<span class="yl sent">Your letter · sent</span>' : '<span class="yl pending">Your letter · to send</span>';
      const facts = [a.location, a.letters ? a.letters + " letter" + (a.letters > 1 ? "s" : "") + " requested" : "No letters requested"].filter(Boolean).map(esc).join(" · ");
      return '<li><div class="allrow"><div class="applied">Applied<b>' + (a.appliedOn ? esc(fmtDay(a.appliedOn)) : "—") + "</b></div>" +
        '<div class="what"><p class="inst">' + esc(a.institution) + '</p><p class="ttl">' + esc(a.title) + '</p><div class="meta">' + facts + "</div></div>" +
        '<div class="right">' + tag + '<span class="d">' + (a.deadline ? "Deadline " + esc(fmtDay(a.deadline, true)) : "No deadline listed") + "</span></div></div></li>";
    }).join("") : '<li class="empty">No applications match.</li>';
  }
  document.addEventListener("click", (e) => { const t = e.target.closest("[data-wtab]"); if (t) showTab(t.dataset.wtab); });
  $("allSearch").addEventListener("input", drawAll);
  $("allSort").addEventListener("change", drawAll);

  /* ---------- assistant view (submits letters for several writers) ---- */

  function delegateHowPanel(app, ws, me) {
    let h = '<div class="how" id="how-' + esc(app.id) + '"' + (openHow.has(app.id) ? "" : " hidden") + ">";
    if (app.note) h += '<div class="note"><b>Note from Blaize</b>' + esc(app.note) + "</div>";
    const m = app.method;
    h += "<ol>";
    if (m === "email") {
      h += "<li>Email each letter below as a PDF attachment to <strong>" + esc(app.email || "(address missing — ask me)") + "</strong> (one email per letter is safest):<ul>" +
        ws.map((w) => "<li>" + esc(letterLabel(app, w)) + "</li>").join("") + "</ul></li>";
      h += "<li>Subject line: <em>" + esc(subjectFor(app, me)) + "</em></li>";
    } else if (m === "portal" || m === "ajo") {
      h += "<li>" + esc(m === "ajo" ? "AcademicJobsOnline" : app.institution + "'s application system") + " sends an upload link to each writer's email. Ask the writer to forward it to you (or use it directly if it came to you).</li>";
      h += "<li>Upload these letters as PDFs through those links:<ul>" + ws.map((w) => "<li>" + esc(letterLabel(app, w)) + "</li>").join("") + "</ul></li>";
    } else {
      const how = delegateHow(app, me);
      if (how) h += "<li>" + esc(how.charAt(0).toUpperCase() + how.slice(1)) + ".</li>";
      h += "<li>Letters:<ul>" + ws.map((w) => "<li>" + esc(letterLabel(app, w)) + "</li>").join("") + "</ul></li>";
    }
    if (app.instructions) h += "<li>" + esc(app.instructions) + "</li>";
    h += "</ol>";
    const btns = [];
    if (m === "email" && app.email) {
      btns.push('<a class="btn" href="' + esc(mailto(app.email, subjectFor(app, me), "Please find attached a letter of recommendation for " + me + ", who has applied for the " + app.title + " position at " + app.institution + ".")) + '">Compose email</a>');
      btns.push('<button class="btn ghost small" type="button" data-copy="' + esc(app.email) + '">Copy address</button>');
      btns.push('<button class="btn ghost small" type="button" data-copy="' + esc(subjectFor(app, me)) + '">Copy subject</button>');
    }
    const url = safeUrl(app.url);
    if (url && (METHODS[m] || {}).kind !== "once") btns.push('<a class="btn ghost" href="' + esc(url) + '" target="_blank" rel="noopener">Job posting ↗</a>');
    if (btns.length) h += '<div class="btns">' + btns.join("") + "</div>";
    const facts = [app.department, app.location, app.deadlineNote].filter(Boolean).map(esc);
    if (facts.length) h += '<p class="kv">' + facts.join(" · ") + "</p>";
    if (app.adText) h += "<details><summary>What the job ad says about letters</summary><blockquote>" + esc(app.adText) + "</blockquote></details>";
    return h + "</div>";
  }

  function delegateRow(app, ws, doneMap, me, opts) {
    const M = METHODS[app.method] || METHODS.other;
    const checks = opts.check ? '<div class="checks">' + ws.map((w) => {
      const on = !!doneMap[app.id + "|" + w.id];
      return checkBtn(on, esc(w.first || w.name), 'data-done="' + esc(app.id) + '" data-for="' + esc(w.id) + '" title="' + esc(letterLabel(app, w)) + (on ? " — sent" : " — tick once sent") + '"');
    }).join("") + "</div>" : "";
    return '<li data-app="' + esc(app.id) + '"><div class="row">' + dueBlock(app) +
      '<div class="what"><p class="inst">' + esc(app.institution) + '</p><p class="ttl">' + esc(app.title) + "</p>" +
      '<p class="letters">' + ws.map((w) => esc(letterLabel(app, w))).join(" · ") + "</p>" +
      '<div class="meta"><span class="tag' + (M.kind === "once" ? " gold" : "") + '">' + esc(M.label) + "</span>" +
      '<button class="toggle-how" type="button" data-how="' + esc(app.id) + '" aria-expanded="' + openHow.has(app.id) + '">' + (opts.done ? "Details" : "How to submit") + "</button></div></div>" +
      checks + "</div>" + delegateHowPanel(app, ws, me) + "</li>";
  }

  function renderDelegate(q, me) {
    $("introText").textContent = "Every letter you're submitting for me, soonest first. Tick each writer's box once their letter is sent; their own pages update too.";
    const handled = q.handled || [];
    const wsFor = (a) => handled.filter((w) => (a.writers || []).includes(w.id));
    const kind = (a) => (METHODS[a.method] || METHODS.other).kind;
    const apps = q.apps.slice().sort(byDate);
    const todo = [], done = [], later = [], plat = {};
    let lettersOpen = 0, lettersDone = 0;
    apps.forEach((a) => {
      const ws = wsFor(a); if (!ws.length) return;
      const k = kind(a);
      if (k === "once") { (plat[a.method] = plat[a.method] || []).push(a); return; }
      if (k === "later") { later.push(a); return; }
      if (k === "none") return;
      const open = ws.filter((w) => !q.done[a.id + "|" + w.id]).length;
      lettersOpen += open; lettersDone += ws.length - open;
      (open ? todo : done).push(a);
    });

    // one-time platform uploads: one tick per writer
    let ph = "", platOpen = 0;
    Object.keys(plat).forEach((m) => {
      const list = plat[m], M = METHODS[m];
      const ws = handled.filter((w) => list.some((a) => (a.writers || []).includes(w.id)));
      const allDone = ws.every((w) => q.platforms[w.id + "|" + m]);
      platOpen += ws.filter((w) => !q.platforms[w.id + "|" + m]).length;
      const listHtml = "<ul>" + list.map((a) => "<li>" + esc(a.institution) + " — " + esc(a.title) + (a.deadline ? " (" + esc(fmtDay(a.deadline)) + ")" : "") +
        ": " + wsFor(a).map((w) => esc(letterLabel(a, w))).join(", ") + "</li>").join("") + "</ul>";
      ph += '<div class="platform' + (allDone ? " done" : "") + '"><div class="ptitle"><div><span class="k">' + (allDone ? esc(M.label) + " · all uploaded" : "Upload once per writer") + "</span>" +
        "<strong>" + esc(M.label) + " — covers " + list.length + " application" + (list.length > 1 ? "s" : "") + "</strong></div>" +
        '<div class="checks">' + ws.map((w) => checkBtn(!!q.platforms[w.id + "|" + m], esc(w.first || w.name), 'data-platform="' + m + '" data-for="' + esc(w.id) + '"')).join("") + "</div></div>" +
        (allDone ? "" : "<p>One upload of each writer's letter to " + esc(M.platform) + " covers every application there, including any I add later. Tick a writer once theirs is uploaded.</p>" +
          '<div class="btns"><a class="btn ghost small" href="' + esc(M.home) + '" target="_blank" rel="noopener">Open ' + esc(M.label) + " ↗</a></div>") +
        '<details style="margin-top:0.6rem"><summary>Show the ' + list.length + " application" + (list.length > 1 ? "s" : "") + "</summary>" + listHtml + "</details></div>";
    });
    $("platforms").innerHTML = ph;

    const upcoming = todo.filter((a) => a.deadline && dueInfo(a.deadline).n >= 0)[0];
    const overdue = todo.filter((a) => a.deadline && dueInfo(a.deadline).n < 0).length;
    $("stats").innerHTML =
      '<div><div class="n' + (overdue ? " alert" : "") + '">' + (lettersOpen + platOpen) + '</div><div class="l">Letters to send' + (overdue ? " · " + overdue + " past due" : "") + "</div></div>" +
      '<div><div class="n">' + (upcoming ? esc(fmtDay(upcoming.deadline)) : "—") + '</div><div class="l">Next deadline</div></div>' +
      '<div><div class="n">' + lettersDone + '</div><div class="l">Sent</div></div>';

    $("todoAside").textContent = todo.length ? todo.length + " application" + (todo.length > 1 ? "s" : "") : "";
    $("todo").innerHTML = todo.length
      ? todo.map((a) => delegateRow(a, wsFor(a), q.done, me, { check: true })).join("")
      : '<li class="allclear">' + (apps.length ? "All caught up. Thank you!" : "Nothing yet. I'll email you when I submit an application that needs letters.") + "</li>";

    let gh = "";
    if (later.length) gh += '<details class="group"><summary>Nothing to send yet — only if I\'m shortlisted · <b>' + later.length + "</b></summary>" +
      '<ul class="queue">' + later.map((a) => delegateRow(a, wsFor(a), q.done, me, {})).join("") + "</ul></details>";
    if (done.length) gh += '<details class="group"><summary>All letters sent · <b>' + done.length + "</b></summary>" +
      '<ul class="queue">' + done.map((a) => delegateRow(a, wsFor(a), q.done, me, { check: true, done: true })).join("") + "</ul></details>";
    $("groups").innerHTML = gh;
  }

  /* ---------- events ------------------------------------------- */

  document.addEventListener("click", async (e) => {
    const how = e.target.closest("[data-how]");
    if (how) {
      const id = how.dataset.how, panel = document.getElementById("how-" + id);
      const open = panel.hidden;
      panel.hidden = !open; how.setAttribute("aria-expanded", String(open));
      open ? openHow.add(id) : openHow.delete(id);
      return;
    }
    const cp = e.target.closest("[data-copy]");
    if (cp) { copyText(cp.dataset.copy, cp); return; }
    const d = e.target.closest("[data-done]");
    if (d && current) {
      const on = d.getAttribute("aria-pressed") !== "true";
      d.disabled = true; d.style.opacity = "0.5";
      try { await Backend.setDone(d.dataset.done, current, on, d.dataset.for); }
      catch (err) { alert(err.message); }
      openHow.delete(d.dataset.done);
      await render();
      return;
    }
    const p = e.target.closest("[data-platform]");
    if (p && current) {
      const on = p.getAttribute("aria-pressed") !== "true";
      p.disabled = true; p.style.opacity = "0.5";
      try { await Backend.setPlatformDone(current, p.dataset.platform, on, p.dataset.for); }
      catch (err) { alert(err.message); }
      await render();
    }
  });

  Backend.onChange(() => render());

  /* ---------- start -------------------------------------------- */
  function begin(qp) { const start = qp || remembered(); if (start) signIn(start, !qp); else showSignin(""); }
  if (window.google && google.script && google.script.url) google.script.url.getLocation((loc) => begin((loc.parameter || {}).u));
  else begin(new URLSearchParams(location.search).get("u"));
})();
