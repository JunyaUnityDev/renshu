/* 毎日の3つ — 練習・シャドーイング・プッシュアップの記録と、英語・技名の音声。
 *
 * 記録はGAS（スプレッドシート）に送る。電波が無い時は端末に溜めておき、つながった時にまとめて送る。
 * 1日の区切りは朝4時（夜中の練習を前の日に数えるため）。日付は端末の時刻で決める（ドイツにいる間はドイツ時間）。
 */
(function () {
  "use strict";

  var GAS_URL = "https://script.google.com/macros/s/AKfycbzRPhcbKPmhvuP-G_ZnpmiEgMNYOUR5a1KIenkgWxC7eGyVpvEcbp6ps2qJjqnmtjNtvA/exec";
  var DAY_START_HOUR = 4;
  var ITEMS = [
    { key: "renshu", name: "練習", sub: "自主練。少しでも動いたら" },
    { key: "shadow", name: "シャドーイング", sub: "英語を1周。聞き終えると自動で付きます" },
    { key: "pu", name: "プッシュアップ", sub: "10回" },
  ];
  var RESTART_GAP = 3;   // 何日空いたら「再開」と数えるか（間に2日以上の空白）

  var D = window.RENSHU_DATA;
  var $ = function (id) { return document.getElementById(id); };
  var LS = window.localStorage;

  /* ---------- 合言葉：URLの #k=... を受け取って端末に保存 ---------- */
  // ホーム画面に追加したアイコンはSafariと保存場所が別になるので、URLから消さずに残す（アイコンにも合言葉が付く）
  var m = (location.search + location.hash).match(/[?&#]k=([\w-]+)/);
  if (m) LS.setItem("renshu_token", m[1]);
  var TOKEN = LS.getItem("renshu_token") || "";

  /* ---------- 日付 ---------- */
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ymd(dt) { return dt.getFullYear() + "-" + pad(dt.getMonth() + 1) + "-" + pad(dt.getDate()); }
  function today() { var t = new Date(Date.now() - DAY_START_HOUR * 3600e3); return ymd(t); }
  function parse(s) { var p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(s, n) { var t = parse(s); t.setDate(t.getDate() + n); return ymd(t); }
  function diffDays(a, b) { return Math.round((parse(b) - parse(a)) / 86400e3); }
  var WD = ["日", "月", "火", "水", "木", "金", "土"];

  /* ---------- 状態 ---------- */
  var server = JSON.parse(LS.getItem("renshu_cache") || '{"history":[],"records":[]}');
  var queue = JSON.parse(LS.getItem("renshu_queue") || "[]");

  function allRecords() { return server.records.concat(queue); }

  function derive() {
    var days = {};                         // 日付 → {renshu:1, ...}
    server.history.forEach(function (h) {
      days[h.d] = days[h.d] || {};
      h.items.forEach(function (it) { days[h.d][it] = 1; });
    });
    var listenSec = 0, listenByTrack = {}, waza = {};
    allRecords().forEach(function (r) {
      if (r.item === "renshu" || r.item === "shadow" || r.item === "pu") {
        days[r.d] = days[r.d] || {};
        if (r.v) days[r.d][r.item] = 1; else delete days[r.d][r.item];
      } else if (r.item === "listen") {
        listenSec += r.v; listenByTrack[r.x] = (listenByTrack[r.x] || 0) + r.v;
      } else if (r.item === "waza") {
        var p = String(r.x).split(":"), w = waza[p[0]] = waza[p[0]] || { st: "", n: 0 };
        if (p[1] === "review") w.n += 1; else w.st = p[1];
      }
    });
    var tot = { renshu: 0, shadow: 0, pu: 0 };
    var active = Object.keys(days).filter(function (d) {
      var o = days[d], any = false;
      ITEMS.forEach(function (it) { if (o[it.key]) { tot[it.key]++; any = true; } });
      return any;
    }).sort();
    var restarts = {};
    for (var i = 1; i < active.length; i++) {
      if (diffDays(active[i - 1], active[i]) >= RESTART_GAP) restarts[active[i]] = diffDays(active[i - 1], active[i]);
    }
    return { days: days, tot: tot, active: active, restarts: restarts, listenSec: listenSec,
             listenByTrack: listenByTrack, waza: waza };
  }

  /* ---------- 送信 ---------- */
  var syncing = false;
  function push(item, v, x) {
    var now = new Date();
    queue.push({ at: now.getFullYear() + "/" + pad(now.getMonth() + 1) + "/" + pad(now.getDate()) + " " +
                 pad(now.getHours()) + ":" + pad(now.getMinutes()) + ":" + pad(now.getSeconds()),
                 d: today(), item: item, v: v, x: x || "" });
    LS.setItem("renshu_queue", JSON.stringify(queue));
    flush();
  }
  function flush() {
    if (syncing || !queue.length || !TOKEN || GAS_URL.indexOf("http") !== 0) { setSync(); return; }
    syncing = true; setSync();
    var batch = queue.slice();
    fetch(GAS_URL, { method: "POST", credentials: "omit", redirect: "follow",
                     headers: { "Content-Type": "text/plain;charset=utf-8" },
                     body: JSON.stringify({ token: TOKEN, recs: batch }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j.ok) throw new Error(j.error);
        server.records = server.records.concat(batch);
        queue = queue.slice(batch.length);
        LS.setItem("renshu_queue", JSON.stringify(queue));
        LS.setItem("renshu_cache", JSON.stringify(server));
      })
      .catch(function () {})
      .then(function () { syncing = false; setSync(); if (queue.length) setTimeout(flush, 5000); });
  }
  function load(tries) {
    tries = tries || 0;
    if (!TOKEN || GAS_URL.indexOf("http") !== 0) { renderAll(); return; }
    fetch(GAS_URL + "?token=" + encodeURIComponent(TOKEN), { credentials: "omit", redirect: "follow" })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j.ok) throw new Error(j.error);
        server = { history: j.history, records: j.records, ss: j.ss };
        LS.setItem("renshu_cache", JSON.stringify(server));
        renderAll(); flush();
      })
      .catch(function () {
        // GASはときどき失敗する。数秒おいて読み直す（4回まで）。その間も手元の記録で表示はできている
        if (tries < 4) setTimeout(function () { load(tries + 1); }, 2500 * (tries + 1));
        else setSync("つながっていません");
      });
  }
  function setSync(msg) {
    var el = $("sync-label");
    if (msg) { el.textContent = msg; el.className = "top-sync warn"; return; }
    if (queue.length) { el.textContent = "未送信 " + queue.length; el.className = "top-sync warn"; }
    else { el.textContent = syncing ? "送信中" : ""; el.className = "top-sync"; }
  }

  /* ---------- 表示ヘルパー ---------- */
  function h(tag, attrs, html) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) {
      if (k === "class") e.className = attrs[k];
      else if (k.indexOf("on") === 0) e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    }
    if (html != null) e.innerHTML = html;
    return e;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function num(n) { return n.toLocaleString("ja-JP"); }
  function mmss(sec) { sec = Math.round(sec); return Math.floor(sec / 60) + ":" + pad(sec % 60); }
  var toastTimer;
  function toast(msg) {
    var t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 3200);
  }
  function level(o) {
    var n = 0; ITEMS.forEach(function (it) { if (o && o[it.key]) n++; }); return n;
  }

  /* ---------- 今日 ---------- */
  function renderToday(S) {
    var t = today(), td = parse(t);
    $("today-label").textContent = (td.getMonth() + 1) + "月" + td.getDate() + "日（" + WD[td.getDay()] + "）";
    var o = S.days[t] || {};
    var box = $("tiles"); box.innerHTML = "";
    ITEMS.forEach(function (it) {
      var done = !!o[it.key];
      box.appendChild(h("button", { class: "tile" + (done ? " done" : ""), onclick: function () { toggle(it.key, !done); } },
        '<div><div class="t-name">' + it.name + '</div><div class="t-sub">' + it.sub + '</div></div>' +
        '<div class="t-mark">' + (done ? "✓" : "") + "</div>"));
    });
    var rn = $("restart-note");
    if (S.restarts[t]) { rn.hidden = false; rn.textContent = S.restarts[t] + "日ぶりの記録。今日は「再開した日」として残ります。"; }
    else rn.hidden = true;

    var weekAgo = addDays(t, -6), wk = { renshu: 0, shadow: 0, pu: 0 };
    Object.keys(S.days).forEach(function (d) {
      if (d >= weekAgo && d <= t) ITEMS.forEach(function (it) { if (S.days[d][it.key]) wk[it.key]++; });
    });
    var stats = [
      { v: S.tot.renshu, u: "日", l: "練習した日", w: wk.renshu },
      { v: S.tot.pu * 10, u: "回", l: "プッシュアップ", w: wk.pu * 10 },
      { v: S.tot.shadow, u: "日", l: "シャドーイングした日", w: wk.shadow },
      { v: Math.floor(S.listenSec / 60), u: "分", l: "聞いた時間（このアプリで）", w: null },
    ];
    $("stats").innerHTML = stats.map(function (s) {
      return '<div class="stat"><b>' + num(s.v) + "<small>" + s.u + "</small></b><span>" + s.l +
        (s.w ? "<em>+" + num(s.w) + " 今週</em>" : "") + "</span></div>";
    }).join("");

    var mg = $("mini-grass"); mg.innerHTML = "";
    var start = addDays(t, -27);
    for (var k = 0; k < 7; k++) mg.appendChild(h("span", { class: "wd" }, WD[parse(addDays(start, k)).getDay()]));
    for (var j = 0; j < 28; j++) {
      var d = addDays(start, j);
      mg.appendChild(h("i", { class: "g" + level(S.days[d]) + (S.restarts[d] ? " restart" : "") + (d === t ? " today-cell" : "") }));
    }
  }
  function toggle(key, on) {
    var before = derive();
    push(key, on ? 1 : 0);
    var after = derive();
    renderAll();
    var t = today();
    if (on && after.restarts[t] && !before.restarts[t]) toast(after.restarts[t] + "日ぶり。再開した日として残しました");
    else if (on) {
      var n = level(after.days[t]);
      toast(n === 3 ? "今日の3つ、そろいました" : ITEMS.filter(function (i) { return i.key === key; })[0].name + "を付けました");
    }
  }

  /* ---------- 聞く ---------- */
  var MODE_LABEL = { toshi: "通し", repeat: "リピート", omoidasu: "思い出す", nagashi: "聞き流し", imatore: "イメトレ" };
  function renderListen(S) {
    var el = $("en-list"); el.innerHTML = "";
    D.english.forEach(function (s) {
      var c = h("div", { class: "card" });
      c.appendChild(h("div", { class: "card-h" }, "<b>" + esc(s.title) + "</b><span>" + s.count + "文</span>"));
      var row = h("div", { class: "modes" });
      Object.keys(s.tracks).forEach(function (md) {
        var tid = "en:" + s.id + ":" + md;
        row.appendChild(h("button", { class: "mode" + (cur && cur.tid === tid ? " playing" : ""), onclick: function () { play({ kind: "en", set: s, mode: md, tid: tid }); } },
          MODE_LABEL[md] + "<small>" + mmss(s.tracks[md]) + "</small>"));
      });
      c.appendChild(row);
      var heard = 0; Object.keys(S.listenByTrack).forEach(function (k) { if (k.indexOf("en:" + s.id + ":") === 0) heard += S.listenByTrack[k]; });
      if (heard) c.appendChild(h("div", { class: "heard" }, "これまで " + Math.round(heard / 60) + "分"));
      el.appendChild(c);
    });
    var wl = $("waza-list"); wl.innerHTML = "";
    D.waza_tracks.forEach(function (w) {
      var c = h("div", { class: "card" });
      c.appendChild(h("div", { class: "card-h" }, "<b>" + esc(w.cat) + "</b><span>" + w.count + "個</span>"));
      var row = h("div", { class: "modes" });
      Object.keys(w.tracks).forEach(function (md) {
        var tid = "waza:" + w.id + ":" + md;
        row.appendChild(h("button", { class: "mode" + (cur && cur.tid === tid ? " playing" : ""), onclick: function () { play({ kind: "waza", set: w, mode: md, tid: tid }); } },
          MODE_LABEL[md] + "<small>" + mmss(w.tracks[md]) + "</small>"));
      });
      c.appendChild(row);
      wl.appendChild(c);
    });
    (D.missing || []).forEach(function (cat) {
      var c = h("div", { class: "card" });
      c.appendChild(h("div", { class: "card-h" }, "<b>" + esc(cat) + "</b><span>準備中</span>"));
      c.appendChild(h("div", { class: "heard" }, "音声はこれから追加します"));
      wl.appendChild(c);
    });
  }
  function hasVoice(w) { return (D.missing || []).indexOf(w.cat) < 0; }

  /* ---------- プレーヤー ---------- */
  var audio = $("audio"), cur = null, heardSec = 0, lastT = 0, rates = [1, 0.85, 1.15], rateI = 0;
  var wazaName = {};
  D.waza.forEach(function (w) {
    wazaName[w.id] = w.name;
    w.ders.forEach(function (d, j) { wazaName[w.id + "-" + (j + 1)] = d.name; });
  });
  function src(c) { return c.kind === "en" ? "audio/en/" + c.set.id + "_" + c.mode + ".mp3" : "audio/waza/" + c.set.id + "_" + c.mode + ".mp3"; }
  function play(c) {
    if (cur && cur.tid === c.tid) { audio.paused ? audio.play() : audio.pause(); return; }
    saveHeard();
    cur = c; heardSec = 0; lastT = 0; cur.marked = false;
    audio.src = src(c); audio.playbackRate = rates[rateI];
    audio.play().catch(function () {});
    $("player").hidden = false; document.body.classList.add("playing");
    $("pl-title").textContent = (c.kind === "en" ? "英語　" : "技名　") + (c.set.title || c.set.cat) + "　" + MODE_LABEL[c.mode];
    $("pl-line").textContent = ""; $("pl-sub").textContent = "";
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: (c.set.title || c.set.cat) + " " + MODE_LABEL[c.mode], artist: "毎日の3つ" });
    }
    renderListen(derive());
  }
  function marksOf(c) { return (c.set.marks || {})[c.mode] || []; }
  function showLine() {
    if (!cur) return;
    var t = audio.currentTime, mk = marksOf(cur), hit = null;
    for (var i = 0; i < mk.length; i++) { if (mk[i][0] <= t + 0.05) hit = mk[i]; else break; }
    var line = "", sub = "";
    if (hit && cur.kind === "en") {
      var ln = cur.set.lines[hit[1]];
      if (cur.mode === "omoidasu" && hit[2] === 1) { line = ln.ja; sub = "英語で言ってみる"; }
      else { line = (ln.speaker && cur.set.id !== "e1" ? ln.speaker + "　" : "") + ln.en; sub = ln.ja; }
    } else if (hit) {
      line = wazaName[hit[1]] || ""; sub = cur.mode === "imatore" ? "頭の中で1回通す" : "";
    }
    if ($("pl-line").textContent !== line) { $("pl-line").textContent = line; $("pl-sub").textContent = sub; }
  }
  audio.addEventListener("timeupdate", function () {
    var t = audio.currentTime, dt = t - lastT;
    if (!audio.paused && dt > 0 && dt < 2) heardSec += dt;     // 実際に流れた分だけ数える（飛ばした分は数えない）
    lastT = t;
    $("pl-fill").style.width = (audio.duration ? (t / audio.duration * 100) : 0) + "%";
    showLine();
    // 英語を8割以上聞いたら、その日のシャドーイングに印を付ける
    if (cur && cur.kind === "en" && !cur.marked && audio.duration && heardSec >= audio.duration * 0.8) {
      cur.marked = true;
      var S = derive();
      if (!(S.days[today()] || {}).shadow) { push("shadow", 1, cur.tid); renderAll(); toast("シャドーイングに印を付けました"); }
    }
  });
  audio.addEventListener("play", function () { $("pl-play").textContent = "❚❚"; });
  audio.addEventListener("pause", function () { $("pl-play").textContent = "▶"; saveHeard(); });
  audio.addEventListener("ended", function () { $("pl-play").textContent = "▶"; saveHeard(); });
  function saveHeard() {
    if (cur && heardSec >= 10) { push("listen", Math.round(heardSec), cur.tid); heardSec = 0; renderAll(); }
  }
  document.addEventListener("visibilitychange", function () { if (document.hidden) saveHeard(); });
  $("pl-play").onclick = function () { audio.paused ? audio.play() : audio.pause(); };
  $("pl-back").onclick = function () { audio.currentTime = Math.max(0, audio.currentTime - 10); lastT = audio.currentTime; };
  $("pl-fwd").onclick = function () { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 10); lastT = audio.currentTime; };
  $("pl-rate").onclick = function () { rateI = (rateI + 1) % rates.length; audio.playbackRate = rates[rateI]; this.textContent = rates[rateI].toFixed(2).replace(/0$/, "") + "×"; };
  $("pl-close").onclick = function () { audio.pause(); saveHeard(); cur = null; $("player").hidden = true; document.body.classList.remove("playing"); renderListen(derive()); };
  if ("mediaSession" in navigator) {
    navigator.mediaSession.setActionHandler("seekbackward", function () { $("pl-back").onclick(); });
    navigator.mediaSession.setActionHandler("seekforward", function () { $("pl-fwd").onclick(); });
  }

  /* ---------- 技 ---------- */
  var filter = "all";
  var ST = { now: "今覚える", later: "いつか", neta: "ネタ帳" };
  function rClass(n) { return n >= 6 ? " r3" : n >= 3 ? " r2" : n >= 1 ? " r1" : ""; }
  function renderWaza(S) {
    var all = D.waza, sorted = 0, lit = 0, nowN = 0;
    all.forEach(function (w) {
      var s = S.waza[w.id] || {};
      if (s.st) sorted++; if (s.st === "now") nowN++; if ((s.n || 0) >= 1) lit++;
    });
    $("waza-head").innerHTML = "<span><b>" + lit + "</b>明るくなった技</span><span><b>" + nowN + "</b>今覚える</span><span><b>" + (all.length - sorted) + "</b>まだ振り分けていない</span>";
    var fl = $("waza-filter"); fl.innerHTML = "";
    [["all", "すべて"], ["now", "今覚える"], ["later", "いつか"], ["neta", "ネタ帳"], ["none", "未分類"]].forEach(function (f) {
      fl.appendChild(h("button", { class: filter === f[0] ? "on" : "", onclick: function () { filter = f[0]; renderWaza(derive()); } }, f[1]));
    });
    $("sort-start").hidden = all.length === sorted;
    var map = $("waza-map"); map.innerHTML = "";
    var cats = [];
    all.forEach(function (w) { if (cats.indexOf(w.cat) < 0) cats.push(w.cat); });
    cats.forEach(function (cat) {
      var list = all.filter(function (w) {
        var st = (S.waza[w.id] || {}).st || "";
        return w.cat === cat && (filter === "all" || (filter === "none" ? !st : st === filter));
      });
      if (!list.length) return;
      var sec = h("div", { class: "cat" });
      sec.appendChild(h("div", { class: "cat-h" }, esc(cat) + "<span>" + list.length + "</span>"));
      var chips = h("div", { class: "chips" });
      list.forEach(function (w) {
        var s = S.waza[w.id] || {};
        chips.appendChild(h("button", { class: "chip" + rClass(s.n || 0) + (s.st ? " st-" + s.st : ""), onclick: function () { openWaza(w); } },
          esc(w.name) + (w.ders.length ? "<small>+" + w.ders.length + "</small>" : "")));
      });
      sec.appendChild(chips); map.appendChild(sec);
    });
  }
  var clip = new Audio();
  function say(id) { clip.src = "audio/waza/clips/" + id + ".mp3"; clip.play().catch(function () {}); }
  function closeSheet() { $("sheet").hidden = true; $("sheet-bg").hidden = true; }
  $("sheet-bg").onclick = closeSheet;
  function openWaza(w) {
    var S = derive(), s = S.waza[w.id] || {}, el = $("sheet");
    el.innerHTML = "";
    el.appendChild(h("div", { class: "sh-cat" }, esc(w.cat) + (w.alsoIn.length ? "　（" + esc(w.alsoIn.join("・")) + "にもあり）" : "")));
    el.appendChild(h("div", { class: "sh-name" }, esc(w.name)));
    if (w.full !== w.name) el.appendChild(h("div", { class: "sh-full" }, esc(w.full)));
    var row = h("div", { class: "sh-row" });
    if (hasVoice(w)) row.appendChild(h("button", { onclick: function () { say(w.id); } }, "▶ 名前"));
    Object.keys(ST).forEach(function (k) {
      row.appendChild(h("button", { class: s.st === k ? "on" : "", onclick: function () { push("waza", 1, w.id + ":" + k); renderAll(); openWaza(w); } }, ST[k]));
    });
    el.appendChild(row);
    el.appendChild(h("button", { class: "sh-review", onclick: function () { push("waza", 1, w.id + ":review"); renderAll(); openWaza(w); toast(w.name + "　" + ((s.n || 0) + 1) + "回目"); } },
      "復習した<small>" + (s.n || 0) + "回</small>"));
    if (w.ders.length) {
      el.appendChild(h("div", { class: "sh-sec" }, "派生"));
      var ul = h("ul", { class: "sh-list" });
      w.ders.forEach(function (d, j) {
        var id = w.id + "-" + (j + 1), ds = S.waza[id] || {};
        var li = h("li", {}, "<span>" + esc(d.name) + (d.note ? '<br><small style="color:var(--mute)">' + esc(d.note) + "</small>" : "") + "</span>");
        var btns = h("span");
        if (hasVoice(w)) btns.appendChild(h("button", { onclick: function () { say(id); } }, "▶"));
        btns.appendChild(h("button", { onclick: function () { push("waza", 1, id + ":review"); renderAll(); openWaza(w); } }, "復習 " + (ds.n || 0)));
        d.links.forEach(function (u) { var a = h("button", { onclick: function () { window.open(u, "_blank"); } }, "動画"); btns.appendChild(a); });
        li.appendChild(btns); ul.appendChild(li);
      });
      el.appendChild(ul);
    }
    if (w.notes.length) {
      el.appendChild(h("div", { class: "sh-sec" }, "メモ"));
      el.appendChild(h("div", { class: "sh-notes" }, esc(w.notes.join("\n"))));
    }
    if (w.links.length) {
      el.appendChild(h("div", { class: "sh-sec" }, "動画"));
      var lk = h("div", { class: "sh-links" });
      w.links.forEach(function (u, i) { lk.appendChild(h("a", { href: u, target: "_blank", rel: "noopener" }, "動画" + (w.links.length > 1 ? i + 1 : "") + "を開く")); });
      el.appendChild(lk);
    }
    el.hidden = false; $("sheet-bg").hidden = false;
  }
  // 振り分け：まだ振り分けていない技を1つずつ出す
  $("sort-start").onclick = function () { sortNext(); };
  function sortNext() {
    var S = derive();
    var rest = D.waza.filter(function (w) { return !(S.waza[w.id] || {}).st; });
    if (!rest.length) { closeSheet(); toast("全部振り分けました"); return; }
    var w = rest[0], el = $("sheet");
    el.innerHTML = "";
    el.appendChild(h("div", { class: "sort-count" }, "のこり " + rest.length + "　／　" + esc(w.cat)));
    el.appendChild(h("div", { class: "sort-name" }, esc(w.name)));
    if (w.ders.length) el.appendChild(h("div", { class: "sh-full" }, "派生：" + esc(w.ders.map(function (d) { return d.name; }).join("、"))));
    var b = h("div", { class: "sort-btns" });
    [["now", "今覚える", "毎日の復習と技名の音声に入れる"], ["later", "いつか", "今は置いておく"], ["neta", "ネタ帳", "使うかもしれない引き出し"]].forEach(function (o) {
      b.appendChild(h("button", { onclick: function () { push("waza", 1, w.id + ":" + o[0]); renderAll(); sortNext(); } }, o[1] + "<small>" + o[2] + "</small>"));
    });
    el.appendChild(b);
    var row = h("div", { class: "sh-row" });
    if (hasVoice(w)) row.appendChild(h("button", { onclick: function () { say(w.id); } }, "▶ 名前を聞く"));
    row.appendChild(h("button", { onclick: closeSheet }, "やめる"));
    el.appendChild(row);
    el.hidden = false; $("sheet-bg").hidden = false;
    if (hasVoice(w)) say(w.id);
  }

  /* ---------- 記録 ---------- */
  function renderLog(S) {
    var t = today();
    var first = S.active[0] || t;
    var start = parse(first); start.setDate(start.getDate() - start.getDay());   // 日曜はじまり
    var g = $("grass"); g.innerHTML = "";
    var d = ymd(start), lastMonth = -1;
    while (d <= t) {
      var mo = parse(d).getMonth();
      g.appendChild(h("i", { class: "mlab" }, mo !== lastMonth ? (mo + 1) + "月" : ""));
      lastMonth = mo;
      for (var k = 0; k < 7; k++) {
        var x = addDays(d, k);
        if (x > t || x < first) g.appendChild(h("i", { class: "blank" }));
        else g.appendChild(h("i", { class: "g" + level(S.days[x]) + (S.restarts[x] ? " restart" : "") + (x === t ? " today-cell" : ""), title: x }));
      }
      d = addDays(d, 7);
    }
    var wrap = g.parentNode; requestAnimationFrame(function () { wrap.scrollLeft = wrap.scrollWidth; });
    var rc = Object.keys(S.restarts).length;
    $("restart-big").innerHTML = "<b>" + rc + "<small>回</small></b><p>休んだあと、また始めた回数。途切れた回数ではなく、戻ってきた回数として数えています。</p>";
    var months = {};
    Object.keys(S.days).forEach(function (d) {
      var k = d.slice(0, 7), o = S.days[d];
      months[k] = months[k] || { renshu: 0, shadow: 0, pu: 0 };
      ITEMS.forEach(function (it) { if (o[it.key]) months[k][it.key]++; });
    });
    // 記録の無い月も0として並べる（抜けると、いつ休んでいたかが分からなくなる）
    var keys = [], mk = first.slice(0, 7);
    while (mk <= t.slice(0, 7)) {
      keys.push(mk); months[mk] = months[mk] || { renshu: 0, shadow: 0, pu: 0 };
      var yy = +mk.slice(0, 4), mm = +mk.slice(5, 7) + 1; if (mm > 12) { mm = 1; yy++; }
      mk = yy + "-" + pad(mm);
    }
    keys.reverse();
    $("months").innerHTML = "<tr><th>月</th><th>練習</th><th>シャドー</th><th>PU</th></tr>" + keys.map(function (k) {
      var o = months[k];
      function td(v, mul) { return '<td class="' + (v ? "" : "z") + '">' + (v ? num(v * (mul || 1)) : "0") + "</td>"; }
      return "<tr><td>" + k.replace("-", "/") + "</td>" + td(o.renshu) + td(o.shadow) + td(o.pu, 10) + "</tr>";
    }).join("");
    $("foot").innerHTML = "2025/07〜2026/11 は固定タスクのシートから引き継いだ記録です（練習・PUは前日の分を翌日の行に付けていたので、1日前にずらしています）。1日の区切りは朝4時。" +
      (server.ss ? '<br><a href="' + server.ss + '" target="_blank" rel="noopener">記録のシートを開く</a>' : "");
  }

  /* ---------- タブ ---------- */
  var view = "today";
  document.querySelectorAll(".tabs button").forEach(function (b) {
    b.onclick = function () {
      view = b.getAttribute("data-v");
      document.querySelectorAll(".tabs button").forEach(function (x) { x.classList.toggle("on", x === b); });
      document.querySelectorAll(".view").forEach(function (v) { v.hidden = v.id !== "v-" + view; });
      window.scrollTo(0, 0);
      renderAll();
    };
  });

  function renderAll() {
    var S = derive();
    renderToday(S);
    if (view === "listen") renderListen(S);
    if (view === "waza") renderWaza(S);
    if (view === "log") renderLog(S);
    setSync();
  }

  if (!TOKEN) {
    document.querySelector(".tiles").innerHTML = '<div class="gate">送られてきたURLから開いてください。<br>（URLの最後に合言葉が付いています）</div>';
  }
  renderAll();
  load();
  window.addEventListener("online", flush);
  // 日付が変わったら描き直す（開きっぱなしで朝4時を越えた時）
  var lastDay = today();
  setInterval(function () { if (today() !== lastDay) { lastDay = today(); renderAll(); } }, 60000);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
})();
