// Dante OS — le site : ciel étoilé, menu, recherche dans l'encyclopédie. Rien n'est envoyé nulle part.
(function () {
  "use strict";
  var root = document.documentElement.getAttribute("data-root") || "";

  // Œuf de Pâques (Anthony, 09/12/2026) : 5 appuis rapides sur le téléphone de l'accueil lancent Dante Canon.
  var hp = document.querySelector(".hero-phone");
  // Le jeu est à la racine du site (canon/), à côté de static/ : chemin pris depuis ce script, valable en /en/ aussi.
  var canonUrl = document.currentScript ? new URL("../canon/", document.currentScript.src).href : "/canon/";
  // Le jeu apparaît lentement (09/12/2026) : le téléphone grossit et s'illumine, l'écran plonge dans le noir, puis le jeu
  // sort du noir de son côté (canon/index.html).
  var launching = false;
  function launchCanon() {
    if (launching) return;
    launching = true;
    var slow = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var ms = slow ? 1600 : 300;
    hp.style.transition = "transform " + ms + "ms ease-in, filter " + ms + "ms ease-in";
    var base = getComputedStyle(hp).transform;
    hp.style.transform = (base && base !== "none" ? base + " " : "") + "scale(1.25)";
    hp.style.filter = "brightness(1.8) drop-shadow(0 0 40px #b69cff)";
    var veil = document.createElement("div");
    veil.style.cssText = "position:fixed;inset:0;background:#07060C;opacity:0;z-index:2147483647;pointer-events:none;transition:opacity " + ms + "ms ease-in";
    document.body.appendChild(veil);
    requestAnimationFrame(function () { requestAnimationFrame(function () { veil.style.opacity = "1"; }); });
    setTimeout(function () { window.location.href = canonUrl; }, ms + 100);
  }
  if (hp) {
    var taps = [];
    hp.addEventListener("click", function () {
      var now = Date.now();
      taps = taps.filter(function (t) { return now - t < 2500; });
      taps.push(now);
      if (taps.length >= 5) { taps = []; launchCanon(); }
    });
  }

  // Dans le Guide de l'appli Dante OS (hors ligne) : pas de barre « Télécharger », et chaque fiche de module a un bouton
  // qui ouvre ce module dans Dante (lien dante://open/…, compris seulement par l'appli).
  if (/DanteOSGuide/.test(navigator.userAgent)) {
    document.documentElement.classList.add("in-app");
    var fiche = document.querySelector("article.fiche[data-route]");
    var route = fiche && fiche.getAttribute("data-route");
    var h1 = fiche && fiche.querySelector("h1");
    if (route && route !== "guide" && /^[a-z][a-z0-9_]{1,40}$/.test(route) && h1) {
      var en = document.documentElement.lang === "en";
      var b = document.createElement("a");
      b.className = "btn main app-open";
      b.href = "dante://open/" + route;
      b.textContent = en ? "Open in Dante" : "Ouvrir dans Dante";
      h1.insertAdjacentElement("afterend", b);
    }
  }

  // Ciel : quelques centaines d'étoiles qui scintillent doucement, 20 images par seconde au plus, arrêté si l'onglet
  // est caché, immobile si le visiteur a demandé moins d'animations.
  var c = document.getElementById("stars");
  if (c && c.getContext) {
    var ctx = c.getContext("2d"), stars = [], w = 0, h = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var size = function () {
      w = c.clientWidth; h = c.clientHeight;
      c.width = w * dpr; c.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.round(w * h / 5200); stars = [];
      for (var i = 0; i < n; i++) stars.push({ x: Math.random() * w, y: Math.random() * h, r: Math.random() * 1.1 + 0.2, p: Math.random() * 6.28, s: 0.4 + Math.random() * 1.4, warm: Math.random() < 0.12 });
      draw(0);
    };
    var draw = function (t) {
      ctx.clearRect(0, 0, w, h);
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i], a = still ? 0.7 : 0.45 + 0.4 * Math.sin(s.p + t * 0.001 * s.s);
        ctx.fillStyle = s.warm ? "rgba(255,205,150," + a + ")" : "rgba(225,228,255," + a + ")";
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fill();
      }
    };
    var last = 0;
    var loop = function (t) {
      if (!document.hidden && t - last > 50) { last = t; draw(t); }
      requestAnimationFrame(loop);
    };
    size();
    window.addEventListener("resize", size);
    if (!still) requestAnimationFrame(loop);
  }

  // Une vidéo YouTube : une image de chez nous. YouTube n'est appelé que si le visiteur appuie (sans JavaScript, ou dans l'appli : le lien s'ouvre).
  document.querySelectorAll("a[data-yt]").forEach(function (b) {
    b.addEventListener("click", function (e) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || document.documentElement.classList.contains("in-app")) return;
      e.preventDefault();
      var en = document.documentElement.lang === "en", f = document.createElement("iframe");
      f.src = "https://www.youtube-nocookie.com/embed/" + b.getAttribute("data-yt") + "?autoplay=1&rel=0&playsinline=1" + (en ? "&hl=en&cc_lang_pref=en&cc_load_policy=1" : "&hl=fr&enablejsapi=1");
      f.title = b.getAttribute("aria-label"); f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen"; f.allowFullscreen = true;
      f.referrerPolicy = "strict-origin-when-cross-origin"; f.className = "yt";
      // Les sous-titres sont en anglais, et YouTube les montre à tout le monde : sur la page française, on lui demande de les ranger.
      if (!en) {
        var yt = "https://www.youtube-nocookie.com", dis = function (o) { if (f.contentWindow) f.contentWindow.postMessage(JSON.stringify(o), yt); }, fait = 0;
        f.addEventListener("load", function () { dis({ event: "listening", id: 1 }); });
        window.addEventListener("message", function (m) {
          if (m.origin !== yt || m.source !== f.contentWindow || fait > 2 || !/"playerState":1\b/.test(String(m.data))) return;
          fait++; dis({ event: "command", func: "unloadModule", args: ["captions"] });
        });
      }
      b.replaceWith(f); f.focus();
    });
  });

  // Les vidéos muettes jouent seulement quand elles sont à l'écran (la batterie et la carte graphique du visiteur aussi comptent).
  var autos = document.querySelectorAll("video[data-auto]");
  var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Mode « économie de données » du téléphone, ou connexion lente : les vidéos ne partent pas toutes seules, un toucher suffit.
  var conn = navigator.connection || {};
  if (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || "")) calm = true;
  if (autos.length && "IntersectionObserver" in window && !calm) {
    // Les images d'attente arrivent un peu avant que la vidéo n'entre à l'écran (rien n'est chargé pour ce qu'on ne regarde pas).
    var near = new IntersectionObserver(function (list) {
      list.forEach(function (en) {
        if (!en.isIntersecting) return;
        var v = en.target, p = v.getAttribute("data-poster");
        if (p) { v.poster = p; v.removeAttribute("data-poster"); }
        near.unobserve(v);
      });
    }, { rootMargin: "800px 0px" });
    document.querySelectorAll("video[data-poster]").forEach(function (v) { near.observe(v); });
    var io = new IntersectionObserver(function (list) {
      list.forEach(function (en) {
        var v = en.target;
        if (en.isIntersecting) { if (v.preload === "none") v.preload = "auto"; var p = v.play(); if (p && p.catch) p.catch(function () {}); }
        else v.pause();
      });
    }, { threshold: 0.35 });
    autos.forEach(function (v) { io.observe(v); });
  } else autos.forEach(function (v) { v.controls = true; var p = v.getAttribute("data-poster"); if (p) v.poster = p; });

  // Sur téléphone, une fois l'accueil dépassé, un bouton « Télécharger » reste en bas de l'écran.
  var bar = document.querySelector(".dl-bar"), hero = document.querySelector(".hero2, .hero");
  if (bar && hero && "IntersectionObserver" in window) {
    bar.hidden = false;
    new IntersectionObserver(function (l) { bar.classList.toggle("show", !l[0].isIntersecting); }).observe(hero);
  }

  // Générique : la galaxie se met à tourner une fois la page prête (jamais en économie de données ni si moins d'animations).
  var hv = document.querySelector("video[data-hero]");
  if (hv && !calm) {
    var startHero = function () {
      hv.src = window.matchMedia("(max-width: 860px)").matches ? hv.getAttribute("data-mob") : hv.getAttribute("data-desk");
      hv.addEventListener("playing", function () { hv.classList.add("on"); }, { once: true });
      var p = hv.play(); if (p && p.catch) p.catch(function () {});
    };
    if (document.readyState === "complete") setTimeout(startHero, 300); else window.addEventListener("load", function () { setTimeout(startHero, 300); });
    document.addEventListener("visibilitychange", function () { if (document.hidden) hv.pause(); else if (hv.src) hv.play().catch(function () {}); });
  }

  // Menu du téléphone
  var mb = document.querySelector(".menu-btn"), nav = document.querySelector(".nav");
  if (mb && nav) mb.addEventListener("click", function () { nav.classList.toggle("open"); mb.setAttribute("aria-expanded", nav.classList.contains("open")); });
  var tb = document.querySelector(".tree-btn"), side = document.querySelector(".side");
  if (tb && side) tb.addEventListener("click", function () { side.classList.toggle("open"); });

  // Recherche : même logique que le Guide de l'appli (sans accents, sans majuscules, tous les mots).
  var input = document.getElementById("q"), out = document.getElementById("results");
  if (!input || !out) return;
  var fold = function (s) { return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""); };
  var index = null, hl = -1;
  var load = function () {
    if (index) return Promise.resolve(index);
    return fetch(root + "index.json").then(function (r) { return r.json(); }).then(function (d) {
      index = d.map(function (e) { e.hay = fold(e.t + " " + e.s + " " + e.k + " " + e.x); e.ht = fold(e.t); e.hs = fold(e.s + " " + e.k); return e; });
      return index;
    });
  };
  var render = function () {
    var q = fold(input.value.trim());
    if (!q) { out.innerHTML = ""; return; }
    var words = q.split(/\s+/);
    load().then(function (idx) {
      var hits = idx.filter(function (e) { return words.every(function (w) { return e.hay.indexOf(w) >= 0; }); });
      // Le titre compte plus que le résumé et les mots-clés, qui comptent plus que le texte.
      var score = function (e) { return words.reduce(function (n, w) { return n + (e.ht.indexOf(w) >= 0 ? 4 : e.hs.indexOf(w) >= 0 ? 2 : 1); }, 0); };
      hits.sort(function (a, b) { return score(b) - score(a); });
      hl = -1;
      if (!hits.length) { out.innerHTML = '<div class="none">' + input.getAttribute("data-none") + "</div>"; return; }
      out.innerHTML = hits.slice(0, 12).map(function (e) {
        return '<a href="' + root + e.u + '">' + e.t.replace(/</g, "&lt;") + "<small>" + e.sec.replace(/</g, "&lt;") + "</small></a>";
      }).join("");
    });
  };
  input.addEventListener("input", render);
  input.addEventListener("focus", load);
  input.addEventListener("keydown", function (ev) {
    var links = out.querySelectorAll("a");
    if (!links.length) return;
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      hl = (hl + (ev.key === "ArrowDown" ? 1 : -1) + links.length) % links.length;
      links.forEach(function (a, i) { a.classList.toggle("hl", i === hl); });
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      window.location.href = links[Math.max(hl, 0)].href;
    }
  });
  if (window.location.hash === "#chercher") input.focus();
})();

/* Formulaire de contact : envoi en JSON vers la fonction Supabase « dante-contact » (pas de cookie, pas de compte). */
(function () {
  var f = document.getElementById("contact");
  if (!f) return;
  var opened = Date.now(), st = f.querySelector(".contact-state"), btn = f.querySelector("button");
  function say(k, cls) { st.textContent = st.dataset[k] + (k === "err" ? "." : ""); st.className = "contact-state " + (cls || ""); }
  f.addEventListener("submit", function (e) {
    e.preventDefault();
    var el = f.elements;
    var d = { kind: el.kind.value, name: el.namedItem("name").value, email: el.email.value.trim(), message: el.message.value.trim(),
              site: el.site.value, t: Date.now() - opened, lang: document.documentElement.lang, page: location.pathname };
    if (d.message.length < 5) return say("short", "err");
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) return say("mail", "err");
    btn.disabled = true; say("wait");
    fetch(f.dataset.fn, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(d) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return [r.status, j]; }); })
      .then(function (x) {
        if (x[1] && x[1].ok) { say("ok", "ok"); f.reset(); opened = Date.now(); }
        else say(x[0] === 429 ? "rate" : x[1] && x[1].error === "email" ? "mail" : "err", "err");
      })
      .catch(function () { say("err", "err"); })
      .then(function () { btn.disabled = false; });
  });
})();

// Nouveautés : un spoiler se dévoile au toucher (ou avec Entrée au clavier)
(function () {
  document.querySelectorAll('.spoil').forEach(function (el) {
    var open = function () { el.classList.add('open'); };
    el.addEventListener('click', open);
    el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });
})();

/* Notes ⭐ (06/12/2026) : la moyenne se charge seulement quand le bloc arrive à l'écran ; un vote = un appel à la fonction
   SQL « site_note_voter » du Supabase d'Anthony. Le navigateur ne garde que son numéro tiré au hasard et sa note (localStorage),
   écrits seulement quand on vote : pas de cookie, rien à la simple visite. */
(function () {
  var box = document.getElementById("note");
  if (!box || /DanteOSGuide/.test(navigator.userAgent)) return;
  var d = box.dataset, btns = box.querySelectorAll(".stars button");
  var sum = box.querySelector(".note-sum"), st = box.querySelector(".note-state");
  var KC = "dante-note-client", KS = "dante-note-stars";
  function mine() { try { return parseInt(localStorage.getItem(KS) || "0", 10) || 0; } catch (e) { return 0; } }
  function paint(n) { btns.forEach(function (b) { b.classList.toggle("on", +b.dataset.s <= n); }); }
  function call(fn, body) {
    return fetch(d.api + "/" + fn, { method: "POST", headers: { "apikey": d.key, "content-type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  }
  function showSum() {
    call("site_note_resume").then(function (j) {
      var n = j.count || 0;
      if (n === 0) sum.textContent = d.none;
      else if (n < 5) sum.textContent = d.few;
      else sum.textContent = d.sum.replace("{avg}", String(j.avg).replace(".", d.lang === "fr" ? "," : ".")).replace("{n}", n);
    }).catch(function () { sum.textContent = ""; });
  }
  function showMine() { var m = mine(); paint(m); st.textContent = m ? d.mine.replace("{s}", m) : ""; st.className = "note-state"; }
  showMine();
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); showSum(); } });
    io.observe(box);
  } else showSum();
  btns.forEach(function (b) {
    b.addEventListener("mouseenter", function () { paint(+b.dataset.s); });
    b.addEventListener("focus", function () { paint(+b.dataset.s); });
    b.addEventListener("click", function () {
      var s = +b.dataset.s, c;
      try {
        c = localStorage.getItem(KC);
        if (!c) { c = (crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, function (x) { return (x ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> x / 4).toString(16); })); localStorage.setItem(KC, c); }
      } catch (e) { c = crypto.randomUUID(); }
      box.classList.add("busy");
      call("site_note_voter", { p_client: c, p_stars: s, p_lang: d.lang }).then(function (j) {
        if (j.ok) {
          try { localStorage.setItem(KS, String(s)); } catch (e) {}
          paint(s); st.textContent = (j.changed ? d.changed : d.ok) + " " + d.mine.replace("{s}", s).split(".")[0] + "."; st.className = "note-state ok";
          showSum();
        } else { showMine(); st.textContent = j.error === "rate" ? d.rate : d.err; st.className = "note-state err"; }
      }).catch(function () { showMine(); st.textContent = d.err; st.className = "note-state err"; })
        .then(function () { box.classList.remove("busy"); });
    });
  });
  box.querySelector(".stars").addEventListener("mouseleave", function () { paint(mine()); });
})();
