// Dante Canon (Anthony, 22/11/2026) : « quand j'étais jeune, je jouais aux Lego, les canons à billes, et je détruisais le
// château de mon frère en Playmobil… un jeu où tu équipes des canons, des tourelles, et au GO on lance l'attaque des deux
// camps ». Vue de côté, vraie physique (Planck.js) : les blocs tombent pour de vrai.
"use strict";
(() => {
  const pl = planck, V = pl.Vec2;
  const W = 64;                 // largeur du champ de bataille (mètres)
  const G = 10;                 // gravité
  const BUDGET = 100;
  const BATTLE_S = 90;

  // ── Matières ──
  const MAT = {
    bois:   { density: 0.9, hp: 60,  clip: 900,  friction: 0.7, top: "#B98552", bot: "#7A4E2A", edge: "#E0B07A" },
    pierre: { density: 2.6, hp: 150, clip: 1600, friction: 0.8, top: "#8D93A3", bot: "#565B68", edge: "#C3C8D4" },
    metal:  { density: 4.5, hp: 280, clip: 2600, friction: 0.5, top: "#7FA6C9", bot: "#3E5A78", edge: "#CFE3F5" },
  };
  // ── Armes ──
  const WEAPONS = {
    canon:    { name: "Canon",    icon: "🔵", cost: 20, every: 2.6, color: "#7FB4FF" },
    mortier:  { name: "Mortier",  icon: "🟠", cost: 30, every: 4.6, color: "#FFA94D" },
    tourelle: { name: "Tourelle", icon: "🟢", cost: 25, every: 3.0, color: "#C4E15C" },
    bouclier: { name: "Bouclier", icon: "🛡️", cost: 25, every: 0,   color: "#A78BFA", charges: 5, radius: 3.4 },
  };
  // Catégories de collision : les tirs d'un camp ne touchent pas son propre château.
  const C = { GROUND: 1, L: 2, R: 4, LP: 8, RP: 16 };

  // ── Les châteaux (coordonnées du camp de gauche, x de 0 à ~15 ; le camp de droite est le miroir) ──
  // floor(x0, x1, y, h, piliers, matière des piliers, matière de la dalle) : des piliers posés en y, une dalle dessus.
  const CASTLES = [
    { name: "Donjon", build(b) {
        let t = b.floor(1, 11, 0, 3, [1.5, 6, 10.5], "pierre", "pierre");
        t = b.floor(2.5, 9.5, t, 2.6, [3, 6, 9], "bois", "pierre");
        t = b.floor(4, 8, t, 2.2, [4.4, 7.6], "pierre", "metal");
        b.core(6, t);
        b.floor(12, 14.4, 0, 4.4, [12.3, 14.1], "bois", "bois");
        b.slots([[2.0, 3.4], [10.0, 3.4], [3.4, 6.4], [8.6, 6.4], [13.2, 4.8], [16, 0]]);
      } },
    { name: "Forteresse", build(b) {
        let t = b.floor(0.5, 14, 0, 2.6, [1, 4.6, 8.2, 11.8, 13.6], "pierre", "bois");
        t = b.floor(2.4, 11.6, t, 2.4, [2.8, 7, 11.2], "pierre", "pierre");
        b.box(5.4, t, 0.4, 1.4, "metal"); b.box(8.6, t, 0.4, 1.4, "metal");
        b.core(7, t);
        b.slots([[1.4, 3], [13.1, 3], [4.2, 5.8], [9.8, 5.8], [16, 0], [-1.5, 0]]);
      } },
    { name: "Bastion", build(b) {
        let t = b.floor(2, 10, 0, 3.2, [2.4, 6, 9.6], "metal", "metal");
        t = b.floor(3.4, 8.6, t, 2.4, [3.8, 8.2], "pierre", "metal");
        b.core(6, t);
        b.slots([[2.7, 3.6], [9.3, 3.6], [4.1, 6.4], [7.9, 6.4], [12.2, 0]]);
      } },
  ];

  // ── État ──
  const canvas = document.getElementById("c");
  const ctx = canvas.getContext("2d");
  let dpr = 1, vw = 0, vh = 0;
  let world = null;
  let mode = "solo";            // « solo » ou « duo »
  let phase = "menu";           // menu, build, battle, end
  let builder = "L";            // le camp qui construit
  const camp = { L: null, R: null };
  let selSlot = -1, selWeapon = "canon";
  let projectiles = [], particles = [], shields = [], doomed = new Set();
  let clips = [];               // les « clips » Lego entre deux blocs : { j, a, b, max }
  let battleT = 0, speed = 1, over = false, countdown = 0;
  let cam = { x: 0, y: 0, s: 20 }, camTarget = null;
  let sound = true;
  const stars = Array.from({ length: 160 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 1.4 + 0.2, a: Math.random() }));

  const $ = (id) => document.getElementById(id);
  const show = (id) => document.querySelectorAll(".layer").forEach((l) => l.classList.toggle("on", l.id === id));

  // ── Le monde ──
  function newWorld() {
    world = new pl.World({ gravity: V(0, -G) });
    const ground = world.createBody({ type: "static", userData: { kind: "ground" } });
    ground.createFixture(pl.Edge(V(-60, 0), V(W + 60, 0)), { friction: 0.9, filterCategoryBits: C.GROUND });
    world.on("post-solve", onImpact);
    world.on("begin-contact", onTouch);
    world.ground = ground;
    projectiles = []; particles = []; shields = []; doomed = new Set(); clips = [];
    camp.L = { side: "L", castle: 0, gold: BUDGET, bodies: [], slots: [], weapons: [], core: null, maxHp: 1 };
    camp.R = { side: "R", castle: 0, gold: BUDGET, bodies: [], slots: [], weapons: [], core: null, maxHp: 1 };
  }

  const X = (side, x) => side === "L" ? 4 + x : W - 4 - x;     // position dans le monde

  // Un clip Lego : les deux blocs restent soudés tant qu'on ne tire pas trop fort dessus.
  function clip(a, b, ax, ay, max) {
    const j = world.createJoint(pl.WeldJoint({}, a, b, V(ax, ay)));
    clips.push({ j, a, b, max });
  }
  const strength = (b) => { const u = b.getUserData(); return u && u.mat ? MAT[u.mat].clip : u && u.kind === "weapon" ? 1400 : 4000; };

  function buildCastle(c) {
    // On enlève l'ancien château de ce camp (changement de modèle pendant la construction).
    const gone = new Set([...c.bodies, ...c.weapons.map((w) => w.body)]);
    clips = clips.filter((k) => !gone.has(k.a) && !gone.has(k.b));
    c.bodies.forEach((b) => world.destroyBody(b));
    c.weapons.forEach((w) => world.destroyBody(w.body));
    c.bodies = []; c.weapons = []; c.slots = []; c.slabs = []; c.core = null; c.gold = BUDGET;
    const cat = c.side === "L" ? C.L : C.R;
    const mask = C.GROUND | C.L | C.R | (c.side === "L" ? C.RP : C.LP);
    const make = (cx, cy, w, h, mat) => {
      const m = MAT[mat];
      const b = world.createBody({ type: "dynamic", position: V(X(c.side, cx), cy), userData: { kind: "block", camp: c.side, mat, w, h, hp: m.hp, maxHp: m.hp } });
      b.createFixture(pl.Box(w / 2, h / 2), { density: m.density, friction: m.friction, restitution: 0.05, filterCategoryBits: cat, filterMaskBits: mask });
      c.bodies.push(b);
      return b;
    };
    // Ce qui est sous un bloc posé en y : le sol, ou la dernière dalle dont le dessus est à cette hauteur.
    let lastSlab = null, lastTop = 0;
    const below = (y) => (y <= 0.01 || !lastSlab || Math.abs(lastTop - y) > 0.05) ? world.ground : lastSlab;
    const api = {
      box: (x, y, w, h, mat) => {
        const b = make(x, y + h / 2, w, h, mat), under = below(y);
        clip(b, under, X(c.side, x), y, Math.min(strength(b), strength(under)));
        return b;
      },
      floor(x0, x1, y, h, pillars, pmat, smat) {
        const under = below(y);
        const ps = pillars.map((px) => { const p = make(px, y + h / 2, 0.6, h, pmat); clip(p, under, X(c.side, px), y, Math.min(strength(p), strength(under))); return p; });
        const slab = make((x0 + x1) / 2, y + h + 0.2, x1 - x0, 0.4, smat);
        ps.forEach((p, i) => clip(p, slab, X(c.side, pillars[i]), y + h, Math.min(strength(p), strength(slab))));
        lastSlab = slab; lastTop = y + h + 0.4; c.slabs = (c.slabs || []).concat([{ body: slab, x0: X(c.side, x0), x1: X(c.side, x1), top: lastTop }]);
        return lastTop;
      },
      core(x, y) {
        const r = 0.8, verts = [];
        for (let i = 0; i < 6; i++) verts.push(V(Math.cos(i * Math.PI / 3) * r, Math.sin(i * Math.PI / 3) * r));
        const b = world.createBody({ type: "dynamic", position: V(X(c.side, x), y + r * 0.866), userData: { kind: "core", camp: c.side, r, hp: 350, maxHp: 350 } });
        b.createFixture(pl.Polygon(verts), { density: 1.2, friction: 0.8, filterCategoryBits: cat, filterMaskBits: mask });
        c.core = b; c.bodies.push(b);
        clip(b, below(y), X(c.side, x), y, 1300);
      },
      slots(list) { c.slots = list.map(([x, y]) => ({ x: X(c.side, x), y, weapon: null })); },
    };
    CASTLES[c.castle].build(api);
    c.maxHp = c.bodies.reduce((s, b) => s + b.getUserData().maxHp, 0);
  }

  function placeWeapon(c, slotIdx, type) {
    const s = c.slots[slotIdx], def = WEAPONS[type];
    if (!s || s.weapon || c.gold < def.cost) return false;
    const cat = c.side === "L" ? C.L : C.R;
    const mask = C.GROUND | C.L | C.R | (c.side === "L" ? C.RP : C.LP);
    const b = world.createBody({ type: "dynamic", position: V(s.x, s.y + 0.35), userData: { kind: "weapon", camp: c.side, type, w: 1.3, h: 0.7, hp: 90, maxHp: 90 } });
    b.createFixture(pl.Box(0.65, 0.35), { density: 2.5, friction: 0.9, filterCategoryBits: cat, filterMaskBits: mask });
    // err : l'écart du tir en mètres ; il fond à chaque coup (l'arme « se règle » comme un vrai canon).
    const w = { body: b, type, slot: slotIdx, cd: 1 + Math.random() * def.every, aim: c.side === "L" ? 0.5 : Math.PI - 0.5, charges: def.charges || 0, flash: 0, err: 3.5 + Math.random() * 2, bias: Math.random() < 0.5 ? -1 : 1 };
    c.weapons.push(w); s.weapon = w; c.gold -= def.cost;
    // L'arme est clipsée sur la dalle qui la porte (ou au sol).
    const slab = s.y <= 0.01 ? null : (c.slabs || []).find((k) => Math.abs(k.top - s.y) < 0.05 && s.x >= Math.min(k.x0, k.x1) && s.x <= Math.max(k.x0, k.x1));
    const under = slab ? slab.body : world.ground;
    clip(b, under, s.x, s.y, Math.min(1400, strength(under)));
    return true;
  }

  function removeWeapon(c, slotIdx) {
    const s = c.slots[slotIdx]; if (!s || !s.weapon) return;
    clips = clips.filter((k) => k.a !== s.weapon.body && k.b !== s.weapon.body);
    world.destroyBody(s.weapon.body);
    c.weapons = c.weapons.filter((w) => w !== s.weapon);
    c.gold += WEAPONS[s.weapon.type].cost; s.weapon = null;
  }

  // L'ordinateur construit : un peu de tout, le bouclier près du cœur.
  function aiBuild(c) {
    c.castle = Math.floor(Math.random() * CASTLES.length);
    buildCastle(c);
    const free = c.slots.map((_, i) => i).sort(() => Math.random() - 0.5);
    const core = c.core.getPosition();
    let shields = 0;
    for (const i of free) {
      const near = Math.abs(c.slots[i].x - core.x) < 4 && c.slots[i].y > 2;
      let pick = near && shields < 1 && Math.random() < 0.6 ? "bouclier" : ["canon", "canon", "mortier", "tourelle"][Math.floor(Math.random() * 4)];
      if (c.gold < WEAPONS[pick].cost) pick = ["canon", "tourelle", "mortier"].find((t) => c.gold >= WEAPONS[t].cost);
      if (!pick) break;
      if (placeWeapon(c, i, pick) && pick === "bouclier") shields++;
    }
  }

  // ── Les tirs ──
  // L'angle pour toucher (dx, dy) à la vitesse v ; haut = tir en cloche. Trop loin : on tire plus fort.
  function aimAt(dx, dy, v, high) {
    const ax = Math.abs(dx);
    let v2 = v * v, disc = v2 * v2 - G * (G * ax * ax + 2 * dy * v2);
    if (disc < 0) { v = Math.sqrt(G * (dy + Math.hypot(ax, dy))) * 1.02; v2 = v * v; disc = Math.max(0, v2 * v2 - G * (G * ax * ax + 2 * dy * v2)); }
    const th = Math.atan((v2 + (high ? 1 : -1) * Math.sqrt(disc)) / (G * ax));
    return { th, v };
  }

  function fire(c, w) {
    const foe = camp[c.side === "L" ? "R" : "L"];
    if (!foe.core) return;
    const p = w.body.getPosition(), dir = c.side === "L" ? 1 : -1;
    // Chaque arme a son rôle : le canon démolit les murs, la tourelle vise les armes, le mortier pilonne le cœur.
    const pick = (list) => list[Math.floor(Math.random() * list.length)];
    const walls = foe.bodies.filter((b) => b !== foe.core), guns = foe.weapons.map((x) => x.body);
    let tgt = foe.core;
    const r = Math.random();
    if (w.type === "canon" && r < 0.6 && walls.length) tgt = pick(walls);
    else if (w.type === "tourelle" && r < 0.7) tgt = guns.length && Math.random() < 0.6 ? pick(guns) : walls.length ? pick(walls) : tgt;
    else if (w.type === "mortier" && r < 0.25 && guns.length) tgt = pick(guns);
    const t = tgt.getPosition();
    const def = WEAPONS[w.type];
    const shots = w.type === "tourelle" ? 3 : 1;
    for (let k = 0; k < shots; k++) {
      setTimeout(() => {
        if (over || doomed.has(w.body) || !c.weapons.includes(w)) return;
        const pos = w.body.getPosition();
        const ox = pos.x + dir * 0.7, oy = pos.y + 0.45;
        const noise = w.type === "mortier" ? 1.6 : w.type === "tourelle" ? 1.3 : 1.0;
        // Les premiers tirs tombent court ou long, puis l'arme corrige.
        const miss = w.bias * w.err * (0.6 + Math.random() * 0.4);
        const tx = t.x + miss + (Math.random() - 0.5) * 2 * noise, ty = t.y + (Math.random() - 0.3) * noise;
        if (k === shots - 1) { w.err = Math.max(0.4, w.err * 0.72); if (Math.random() < 0.35) w.bias = -w.bias; }
        const sp = w.type === "mortier" ? 19 : w.type === "tourelle" ? 25 : 23;
        const { th, v } = aimAt(tx - ox, ty - oy, sp, w.type === "mortier");
        const vx = Math.cos(th) * v * dir, vy = Math.sin(th) * v;
        w.aim = Math.atan2(vy, vx); w.flash = 1;
        const r = w.type === "mortier" ? 0.55 : w.type === "tourelle" ? 0.2 : 0.34;
        // Légers mais qui font mal : ils cassent plus qu'ils ne renversent.
        const dens = w.type === "mortier" ? 2.5 : w.type === "tourelle" ? 2.5 : 3.2;
        const b = world.createBody({ type: "dynamic", position: V(ox, oy), bullet: true,
          userData: { kind: "proj", camp: c.side, type: w.type, r, born: battleT, trail: [], boom: w.type === "mortier", color: def.color } });
        b.createFixture(pl.Circle(r), { density: dens, friction: 0.3, restitution: 0.25,
          filterCategoryBits: c.side === "L" ? C.LP : C.RP, filterMaskBits: C.GROUND | (c.side === "L" ? C.R | C.RP : C.L | C.LP) });
        b.setLinearVelocity(V(vx, vy));
        projectiles.push(b);
        sfx.shot(w.type);
        puff(ox, oy, 6, def.color, 3);
      }, k * 140 / speed);
    }
  }

  // ── Les chocs : ce qui tape fort abîme ──
  function hurt(b, dmg) {
    const u = b.getUserData();
    if (!u || u.hp == null || doomed.has(b)) return;
    u.hp -= dmg;
    u.hit = 1;
    if (u.hp <= 0) doomed.add(b);
  }
  function onImpact(contact, impulse) {
    const a = contact.getFixtureA().getBody(), b = contact.getFixtureB().getBody();
    const ua = a.getUserData() || {}, ub = b.getUserData() || {};
    let imp = 0;
    for (let i = 0; i < impulse.normalImpulses.length; i++) imp += impulse.normalImpulses[i];
    if (imp < 1) return;
    const projA = ua.kind === "proj", projB = ub.kind === "proj";
    if (projA || projB) {
      const p = projA ? ua : ub, other = projA ? b : a;
      const k = p.type === "tourelle" ? 1.7 : p.type === "mortier" ? 0.8 : 1.2;
      hurt(other, imp * k);
      if (imp > 12) { const pos = (projA ? a : b).getPosition(); puff(pos.x, pos.y, Math.min(14, imp / 4), "#FFD27A", 5); sfx.hit(imp); }
    } else if (imp > 10) {
      // Les blocs qui s'écrasent les uns sur les autres s'abîment aussi.
      hurt(a, (imp - 10) * 0.4); hurt(b, (imp - 10) * 0.4);
    }
  }
  function onTouch(contact) {
    const a = contact.getFixtureA().getBody(), b = contact.getFixtureB().getBody();
    [a, b].forEach((x) => { const u = x.getUserData(); if (u && u.kind === "proj" && u.boom && !u.exploded) { u.exploded = true; u.explodeAt = true; } });
  }

  function explode(b) {
    const p = b.getPosition(), R = 2.8;
    for (let o = world.getBodyList(); o; o = o.getNext()) {
      const u = o.getUserData();
      if (!u || o === b || u.kind === "ground" || (u.camp === b.getUserData().camp && u.kind !== "proj")) continue;
      const q = o.getPosition(), dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d > R) continue;
      const f = 1 - d / R;
      o.applyLinearImpulse(V(dx / (d || 1) * 18 * f, dy / (d || 1) * 18 * f + 4 * f), q, true);
      if (u.kind !== "proj") hurt(o, 60 * f);
    }
    puff(p.x, p.y, 34, "#FFA94D", 9); puff(p.x, p.y, 16, "#FFF1C1", 5);
    shake = Math.min(1, shake + 0.6); sfx.boom();
    doomed.add(b);
  }

  // ── Particules (débris, étincelles) ──
  function puff(x, y, n, color, sp) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = Math.random() * sp;
      particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s + sp * 0.3, life: 0.5 + Math.random() * 0.6, max: 1.1, color, size: 0.08 + Math.random() * 0.12 });
    }
  }
  function shatter(b) {
    const u = b.getUserData(), p = b.getPosition();
    const col = u.kind === "core" ? "#C9B6FF" : u.mat ? MAT[u.mat].top : "#BBB";
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 5;
      particles.push({ x: p.x + (Math.random() - 0.5) * (u.w || 1), y: p.y + (Math.random() - 0.5) * (u.h || 1), vx: Math.cos(a) * s, vy: Math.sin(a) * s + 2,
        life: 0.8 + Math.random() * 0.8, max: 1.6, color: col, size: 0.12 + Math.random() * 0.22, rot: Math.random() * 6, square: true });
    }
    if (u.kind === "core") { puff(p.x, p.y, 40, "#A78BFA", 10); puff(p.x, p.y, 20, "#C4E15C", 7); shake = 1; sfx.boom(true); }
  }

  // ── Une image de bataille ──
  let shake = 0;
  function battleStep(dt) {
    for (let i = 0; i < speed; i++) {
      if (countdown > 0) { countdown -= dt; world.step(dt, 8, 3); continue; }
      battleT += dt;
      // Les armes tirent (sauf renversées ou détruites).
      ["L", "R"].forEach((s) => camp[s].weapons.forEach((w) => {
        if (doomed.has(w.body)) return;
        const ang = Math.abs(((w.body.getAngle() + Math.PI) % (2 * Math.PI)) - Math.PI);
        w.down = ang > 0.9;
        w.flash = Math.max(0, w.flash - dt * 3);
        if (w.down || w.type === "bouclier") return;
        w.cd -= dt;
        if (w.cd <= 0) { w.cd = WEAPONS[w.type].every * (0.85 + Math.random() * 0.3); fire(camp[s], w); }
      }));
      world.step(dt, 8, 3);
      breakClips(dt);
      // Les boucliers arrêtent les tirs ennemis qui entrent dans leur bulle.
      ["L", "R"].forEach((s) => camp[s].weapons.forEach((w) => {
        if (w.type !== "bouclier" || w.charges <= 0 || w.down || doomed.has(w.body)) return;
        const p = w.body.getPosition();
        projectiles.forEach((pb) => {
          const u = pb.getUserData();
          if (u.camp === s || doomed.has(pb) || w.charges <= 0) return;
          const q = pb.getPosition();
          if (Math.hypot(q.x - p.x, q.y - p.y) < WEAPONS.bouclier.radius) { doomed.add(pb); w.charges--; w.flash = 1; puff(q.x, q.y, 12, "#A78BFA", 4); sfx.zap(); }
        });
      }));
      // Les obus de mortier explosent au premier contact ; les vieux tirs disparaissent.
      projectiles.forEach((pb) => {
        const u = pb.getUserData(), q = pb.getPosition();
        if (u.explodeAt) { u.explodeAt = false; explode(pb); }
        u.trail.push([q.x, q.y]); if (u.trail.length > 10) u.trail.shift();
        if (battleT - u.born > 7 || q.y < -5 || q.x < -20 || q.x > W + 20) doomed.add(pb);
      });
      // Ce qui est cassé disparaît en morceaux.
      if (doomed.size) clips = clips.filter((k) => !doomed.has(k.a) && !doomed.has(k.b));
      doomed.forEach((b) => {
        const u = b.getUserData();
        if (u && u.kind !== "proj") shatter(b);
        world.destroyBody(b);
        projectiles = projectiles.filter((p) => p !== b);
        ["L", "R"].forEach((s) => {
          const c = camp[s];
          c.bodies = c.bodies.filter((x) => x !== b);
          c.weapons = c.weapons.filter((w) => w.body !== b);
          if (c.core === b) c.core = null;
        });
      });
      doomed.clear();
      checkEnd();
    }
  }

  function breakClips(dt) {
    const inv = 1 / dt;
    clips = clips.filter((k) => {
      const f = k.j.getReactionForce(inv).length(), t = Math.abs(k.j.getReactionTorque(inv));
      if (f < k.max && t < k.max * 0.9) return true;
      const p = k.j.getAnchorA();
      world.destroyJoint(k.j);
      puff(p.x, p.y, 6, "#FFE29A", 4);
      sfx.clack();
      return false;
    });
  }

  function integrity(c) { return c.bodies.reduce((s, b) => s + Math.max(0, b.getUserData().hp), 0) / c.maxHp; }
  function coreDown(c) { if (!c.core) return true; const p = c.core.getPosition(); return p.y < 1.25 || p.x < -10 || p.x > W + 10; }

  function checkEnd() {
    if (over || countdown > 0) return;
    const l = coreDown(camp.L), r = coreDown(camp.R);
    if (l || r || battleT >= BATTLE_S) {
      over = true;
      let winner;
      if (l && r) winner = null;
      else if (l) winner = "R"; else if (r) winner = "L";
      else { const a = integrity(camp.L), b = integrity(camp.R); winner = Math.abs(a - b) < 0.01 ? null : a > b ? "L" : "R"; }
      setTimeout(() => endScreen(winner, l || r), 1600);
    }
  }

  // ── Dessin ──
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    vw = window.innerWidth; vh = window.innerHeight;
    canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
  }
  // La caméra cadre un rectangle du monde (x0..x1, y0..y1) en laissant de la place à l'interface.
  function frame(x0, x1, y0, y1, padTop, padBottom) {
    const s = Math.min(vw / (x1 - x0), (vh - padTop - padBottom) / (y1 - y0));
    return { s, x: (x0 + x1) / 2, y: y0 + (y1 - y0) / 2, padTop, padBottom };
  }
  function camFor() {
    if (phase === "build") {
      const c = camp[builder];
      const x0 = c.side === "L" ? X("L", -3) : X("R", 18), x1 = c.side === "L" ? X("L", 18) : X("R", -3);
      return frame(x0, x1, -0.4, 11.8, 58, 92);
    }
    return frame(0.5, W - 0.5, -0.6, 15, 54, 8);
  }
  const sx = (x) => vw / 2 + (x - cam.x) * cam.s;
  const sy = (y) => (vh + cam.padTop - cam.padBottom) / 2 - (y - cam.y) * cam.s;
  const wx = (px) => cam.x + (px - vw / 2) / cam.s;
  const wy = (py) => cam.y - (py - (vh + cam.padTop - cam.padBottom) / 2) / cam.s;

  function drawBackground(t) {
    const g = ctx.createLinearGradient(0, 0, 0, vh);
    g.addColorStop(0, "#07060C"); g.addColorStop(0.55, "#120E24"); g.addColorStop(1, "#1C1433");
    ctx.fillStyle = g; ctx.fillRect(0, 0, vw, vh);
    stars.forEach((s) => {
      ctx.globalAlpha = 0.35 + 0.45 * Math.abs(Math.sin(t * 0.0006 + s.a * 6));
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(s.x * vw, s.y * vh * 0.75, s.r, 0, 7); ctx.fill();
    });
    ctx.globalAlpha = 1;
    // Saturne au loin.
    const px = vw * 0.78, py = vh * 0.2, pr = Math.min(vw, vh) * 0.07;
    const pg = ctx.createRadialGradient(px - pr * 0.4, py - pr * 0.4, pr * 0.2, px, py, pr);
    pg.addColorStop(0, "#F2D7A6"); pg.addColorStop(1, "#8A6A3E");
    ctx.save(); ctx.globalAlpha = 0.85;
    ctx.strokeStyle = "rgba(232,200,150,.55)"; ctx.lineWidth = pr * 0.12;
    ctx.beginPath(); ctx.ellipse(px, py, pr * 2, pr * 0.5, -0.35, Math.PI * 0.05, Math.PI * 0.95, true); ctx.stroke();
    ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(px, py, pr, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(px, py, pr * 2, pr * 0.5, -0.35, Math.PI * 0.05, Math.PI * 0.95, false); ctx.stroke();
    ctx.restore();
  }

  function drawGround() {
    const y = sy(0);
    const g = ctx.createLinearGradient(0, y, 0, vh);
    g.addColorStop(0, "#1A1626"); g.addColorStop(1, "#0B0A12");
    ctx.fillStyle = g; ctx.fillRect(0, y, vw, vh - y);
    ctx.strokeStyle = "rgba(196,225,92,.65)"; ctx.lineWidth = 2;
    ctx.shadowColor = "rgba(196,225,92,.6)"; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(vw, y); ctx.stroke();
    ctx.shadowBlur = 0;
  }

  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }

  function drawBlock(b) {
    const u = b.getUserData(), p = b.getPosition(), a = b.getAngle(), m = MAT[u.mat];
    const w = u.w * cam.s, h = u.h * cam.s;
    ctx.save(); ctx.translate(sx(p.x), sy(p.y)); ctx.rotate(-a);
    const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, m.top); g.addColorStop(1, m.bot);
    ctx.fillStyle = g; rr(-w / 2, -h / 2, w, h, Math.min(4, w * 0.15)); ctx.fill();
    ctx.strokeStyle = m.edge; ctx.globalAlpha = 0.5; ctx.lineWidth = 1; ctx.stroke(); ctx.globalAlpha = 1;
    // Fissures quand il est abîmé.
    const k = 1 - u.hp / u.maxHp;
    if (k > 0.35) {
      ctx.strokeStyle = "rgba(0,0,0,.55)"; ctx.lineWidth = 1.2; ctx.beginPath();
      ctx.moveTo(-w * 0.3, -h * 0.4); ctx.lineTo(-w * 0.05, 0); ctx.lineTo(-w * 0.2, h * 0.35);
      if (k > 0.65) { ctx.moveTo(w * 0.25, -h * 0.35); ctx.lineTo(w * 0.05, h * 0.05); ctx.lineTo(w * 0.3, h * 0.4); }
      ctx.stroke();
    }
    if (u.hit) { ctx.fillStyle = `rgba(255,255,255,${u.hit * 0.5})`; rr(-w / 2, -h / 2, w, h, 3); ctx.fill(); u.hit = Math.max(0, u.hit - 0.15); }
    ctx.restore();
  }

  function drawCore(b, t) {
    const u = b.getUserData(), p = b.getPosition(), a = b.getAngle(), r = u.r * cam.s;
    ctx.save(); ctx.translate(sx(p.x), sy(p.y)); ctx.rotate(-a);
    const pulse = 0.6 + 0.4 * Math.sin(t * 0.004);
    ctx.shadowColor = "rgba(167,139,250,.95)"; ctx.shadowBlur = 18 + 14 * pulse;
    const g = ctx.createLinearGradient(-r, -r, r, r);
    g.addColorStop(0, "#E9DFFF"); g.addColorStop(0.5, "#A78BFA"); g.addColorStop(1, "#4B2FB0");
    ctx.fillStyle = g; ctx.beginPath();
    for (let i = 0; i < 6; i++) { const an = i * Math.PI / 3; ctx[i ? "lineTo" : "moveTo"](Math.cos(an) * r, -Math.sin(an) * r); }
    ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0;
    // L'éclair de Dante au centre.
    ctx.fillStyle = "#C4E15C"; ctx.beginPath();
    ctx.moveTo(r * 0.1, -r * 0.55); ctx.lineTo(-r * 0.25, r * 0.08); ctx.lineTo(0, r * 0.08); ctx.lineTo(-r * 0.1, r * 0.55); ctx.lineTo(r * 0.25, -r * 0.08); ctx.lineTo(0, -r * 0.08);
    ctx.closePath(); ctx.fill();
    if (u.hit) { ctx.globalAlpha = u.hit; ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill(); u.hit = Math.max(0, u.hit - 0.1); }
    ctx.restore();
    // Sa vie, en anneau au-dessus.
    ctx.strokeStyle = "rgba(255,255,255,.15)"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), r * 1.45, 0, 7); ctx.stroke();
    ctx.strokeStyle = u.camp === "L" ? "#A78BFA" : "#FF8A5B";
    ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), r * 1.45, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * Math.max(0, u.hp) / u.maxHp); ctx.stroke();
  }

  function drawWeapon(w, side, t) {
    const b = w.body, u = b.getUserData(), p = b.getPosition(), a = b.getAngle(), def = WEAPONS[w.type];
    const s = cam.s, x = sx(p.x), y = sy(p.y);
    ctx.save(); ctx.translate(x, y); ctx.rotate(-a);
    // Le socle.
    ctx.fillStyle = w.down ? "#3A3846" : "#2A2740"; rr(-0.65 * s, -0.35 * s, 1.3 * s, 0.7 * s, 4); ctx.fill();
    ctx.strokeStyle = def.color; ctx.globalAlpha = w.down ? 0.3 : 0.8; ctx.lineWidth = 1.5; ctx.stroke(); ctx.globalAlpha = 1;
    if (w.type === "bouclier") {
      ctx.fillStyle = def.color; ctx.beginPath(); ctx.arc(0, -0.35 * s, 0.32 * s, Math.PI, 0); ctx.fill();
    } else {
      // Le canon, tourné vers sa cible (l'angle du dernier tir).
      const aim = phase === "battle" ? w.aim : (side === "L" ? 0.5 : Math.PI - 0.5);
      ctx.rotate(a); ctx.translate(0, -0.3 * s); ctx.rotate(-aim);
      const len = (w.type === "mortier" ? 0.8 : 1.15) * s * (1 - w.flash * 0.15), th = (w.type === "mortier" ? 0.55 : w.type === "tourelle" ? 0.22 : 0.32) * s;
      ctx.fillStyle = def.color;
      if (w.type === "tourelle") { rr(0, -th * 1.5, len, th, 2); ctx.fill(); rr(0, th * 0.5, len, th, 2); ctx.fill(); }
      else { rr(0, -th / 2, len, th, 3); ctx.fill(); }
      ctx.fillStyle = "#1A1826"; ctx.beginPath(); ctx.arc(0, 0, 0.28 * s, 0, 7); ctx.fill();
      if (w.flash > 0.5) { ctx.fillStyle = `rgba(255,230,160,${w.flash})`; ctx.beginPath(); ctx.arc(len, 0, th * 1.2, 0, 7); ctx.fill(); }
    }
    ctx.restore();
    // La bulle du bouclier.
    if (w.type === "bouclier" && w.charges > 0 && !w.down) {
      const R = def.radius * s;
      ctx.save();
      ctx.globalAlpha = 0.12 + w.flash * 0.35 + 0.05 * Math.sin(t * 0.005);
      const g = ctx.createRadialGradient(x, y, R * 0.6, x, y, R);
      g.addColorStop(0, "rgba(167,139,250,0)"); g.addColorStop(1, "rgba(167,139,250,1)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.fill();
      ctx.globalAlpha = 0.6; ctx.strokeStyle = "#C9B6FF"; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.globalAlpha = 1; ctx.fillStyle = "#ECE9F5"; ctx.font = `700 ${Math.max(10, s * 0.45)}px "Dante Grotesk", sans-serif`; ctx.textAlign = "center";
      ctx.fillText("×" + w.charges, x, y - R - 4);
      ctx.restore();
      w.flash = Math.max(0, w.flash - 0.03);
    }
  }

  function drawSlots(t) {
    if (phase !== "build") return;
    const c = camp[builder];
    c.slots.forEach((sl, i) => {
      if (sl.weapon) return;
      const x = sx(sl.x), y = sy(sl.y + 0.35), r = 0.6 * cam.s;
      const pulse = 0.5 + 0.5 * Math.sin(t * 0.006 + i);
      ctx.save();
      ctx.strokeStyle = i === selSlot ? "#C4E15C" : "rgba(196,225,92,.75)";
      ctx.fillStyle = i === selSlot ? "rgba(196,225,92,.28)" : `rgba(196,225,92,${0.08 + pulse * 0.12})`;
      ctx.lineWidth = i === selSlot ? 3 : 2; ctx.setLineDash(i === selSlot ? [] : [5, 4]);
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
      ctx.setLineDash([]); ctx.fillStyle = "#C4E15C"; ctx.font = `700 ${r}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("+", x, y + 1);
      ctx.restore();
    });
  }

  function drawProjectiles() {
    projectiles.forEach((b) => {
      const u = b.getUserData(), p = b.getPosition();
      ctx.strokeStyle = u.color; ctx.lineCap = "round";
      for (let i = 1; i < u.trail.length; i++) {
        ctx.globalAlpha = i / u.trail.length * 0.5; ctx.lineWidth = u.r * cam.s * 1.4 * (i / u.trail.length);
        ctx.beginPath(); ctx.moveTo(sx(u.trail[i - 1][0]), sy(u.trail[i - 1][1])); ctx.lineTo(sx(u.trail[i][0]), sy(u.trail[i][1])); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      const g = ctx.createRadialGradient(sx(p.x) - u.r * cam.s * 0.3, sy(p.y) - u.r * cam.s * 0.3, 1, sx(p.x), sy(p.y), u.r * cam.s);
      g.addColorStop(0, "#fff"); g.addColorStop(1, u.color);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), Math.max(2, u.r * cam.s), 0, 7); ctx.fill();
    });
  }

  function drawParticles(dt) {
    particles = particles.filter((q) => (q.life -= dt) > 0);
    particles.forEach((q) => {
      q.vy -= G * 0.6 * dt; q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.y < 0) { q.y = 0; q.vy *= -0.3; q.vx *= 0.7; }
      ctx.globalAlpha = Math.min(1, q.life / q.max * 1.5);
      ctx.fillStyle = q.color;
      const s = q.size * cam.s;
      if (q.square) { ctx.save(); ctx.translate(sx(q.x), sy(q.y)); ctx.rotate(q.rot += dt * 4); ctx.fillRect(-s / 2, -s / 2, s, s); ctx.restore(); }
      else { ctx.beginPath(); ctx.arc(sx(q.x), sy(q.y), Math.max(1, s), 0, 7); ctx.fill(); }
    });
    ctx.globalAlpha = 1;
  }

  // ── La boucle ──
  let last = performance.now(), acc = 0;
  function loop(t) {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    if (phase === "battle" && !over) {
      acc += dt;
      while (acc >= 1 / 60) { battleStep(1 / 60); acc -= 1 / 60; }
      updateHud();
    } else if (phase === "battle" && over) {
      // Après la fin, on laisse tomber les derniers blocs.
      acc += dt; while (acc >= 1 / 60) { world.step(1 / 60, 8, 3); acc -= 1 / 60; }
    }
    // La caméra glisse vers son cadre.
    const target = camFor();
    if (!camTarget) cam = { ...target }; else { const k = Math.min(1, dt * 4); cam.s += (target.s - cam.s) * k; cam.x += (target.x - cam.x) * k; cam.y += (target.y - cam.y) * k; cam.padTop = target.padTop; cam.padBottom = target.padBottom; }
    camTarget = target;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBackground(t);
    ctx.save();
    if (shake > 0) { ctx.translate((Math.random() - 0.5) * 12 * shake, (Math.random() - 0.5) * 12 * shake); shake = Math.max(0, shake - dt * 2); }
    drawGround();
    if (world) {
      for (let b = world.getBodyList(); b; b = b.getNext()) { const u = b.getUserData(); if (u && u.kind === "block") drawBlock(b); }
      ["L", "R"].forEach((s) => camp[s] && camp[s].weapons.forEach((w) => drawWeapon(w, s, t)));
      ["L", "R"].forEach((s) => camp[s] && camp[s].core && drawCore(camp[s].core, t));
      drawSlots(t);
      drawProjectiles();
      drawParticles(dt);
    }
    ctx.restore();
    requestAnimationFrame(loop);
  }

  // ── Interface ──
  function buildShop() {
    const shop = $("shop"); shop.textContent = "";
    const c = camp[builder];
    Object.entries(WEAPONS).forEach(([id, d]) => {
      const el = document.createElement("div");
      el.className = "card" + (id === selWeapon ? " sel" : "") + (c.gold < d.cost ? " off" : "");
      el.innerHTML = `<div class="ic">${d.icon}</div><div class="nm">${d.name}</div><div class="pr">${d.cost} 💰</div>`;
      el.addEventListener("click", () => {
        selWeapon = id;
        if (selSlot >= 0 && !c.slots[selSlot].weapon) { if (placeWeapon(c, selSlot, id)) { sfx.place(); selSlot = nextFree(c); } }
        refreshBuild();
      });
      shop.appendChild(el);
    });
  }
  function nextFree(c) { const i = c.slots.findIndex((s) => !s.weapon); return i; }
  function refreshBuild() {
    const c = camp[builder];
    $("gold").textContent = c.gold;
    $("castleName").textContent = CASTLES[c.castle].name;
    $("who").textContent = mode === "solo" ? "Ton château" : builder === "L" ? "Joueur 1" : "Joueur 2";
    $("hint").textContent = c.gold < 20 ? "Plus assez de pièces : touche « Prêt ! »" : selSlot >= 0 ? "Choisis une arme pour l'emplacement en vert." : "Touche un emplacement lumineux, ou une arme posée pour la reprendre.";
    buildShop();
  }

  function startBuild(side) {
    phase = "build"; builder = side; camTarget = null;
    const c = camp[side];
    buildCastle(c);
    selSlot = nextFree(c);
    show("build"); refreshBuild();
  }

  canvas.addEventListener("pointerdown", (e) => {
    sfx.unlock();
    if (phase !== "build") return;
    const c = camp[builder], x = wx(e.clientX), y = wy(e.clientY);
    let best = -1, bd = 1.2;
    c.slots.forEach((sl, i) => { const d = Math.hypot(sl.x - x, sl.y + 0.35 - y); if (d < bd) { bd = d; best = i; } });
    if (best < 0) return;
    if (c.slots[best].weapon) { removeWeapon(c, best); sfx.place(); selSlot = best; }
    else if (selSlot === best && c.gold >= WEAPONS[selWeapon].cost) { placeWeapon(c, best, selWeapon); sfx.place(); selSlot = nextFree(c); }
    else selSlot = best;
    refreshBuild();
  });

  function startBattle() {
    phase = "battle"; over = false; battleT = 0; countdown = 2.45; speed = 1; camTarget = null;
    $("speedBtn").textContent = "×1";
    $("nameL").textContent = mode === "solo" ? "Toi" : "Joueur 1";
    $("nameR").textContent = mode === "solo" ? "Ordi" : "Joueur 2";
    show("hud");
    ["3", "2", "1", "GO !"].forEach((txt, i) => setTimeout(() => bigText(txt, i === 3), i * 800));
  }
  function bigText(txt, go) {
    const el = $("big"); el.textContent = txt;
    el.style.color = go ? "#C4E15C" : "#fff";
    el.animate([{ opacity: 0, transform: "scale(1.6)" }, { opacity: 1, transform: "scale(1)", offset: 0.25 }, { opacity: 0, transform: "scale(.9)" }], { duration: 760, easing: "ease-out" });
    go ? sfx.go() : sfx.tick();
  }
  function updateHud() {
    const l = camp.L.core ? camp.L.core.getUserData().hp : 0, r = camp.R.core ? camp.R.core.getUserData().hp : 0;
    // La barre mélange la vie du cœur et l'état du château.
    $("hpL").style.width = Math.max(0, Math.min(100, l * 0.6 + integrity(camp.L) * 40)) + "%";
    $("hpR").style.width = Math.max(0, Math.min(100, r * 0.6 + integrity(camp.R) * 40)) + "%";
    $("timer").textContent = countdown > 0 ? "⏳" : Math.max(0, Math.ceil(BATTLE_S - battleT));
  }
  function endScreen(winner, byCore) {
    phase = "battle"; // le champ reste visible derrière
    const solo = mode === "solo";
    let title, sub;
    if (!winner) { title = "ÉGALITÉ"; sub = "Les deux cœurs sont tombés en même temps !"; }
    else if (solo) { title = winner === "L" ? "VICTOIRE" : "DÉFAITE"; sub = winner === "L" ? (byCore ? "Le cœur de l'ordi est tombé. Comme le château de ton frère 😄" : "Temps écoulé : ton château tient mieux.") : (byCore ? "Ton cœur est tombé… Revanche ?" : "Temps écoulé : le château de l'ordi tient mieux."); }
    else { title = (winner === "L" ? "JOUEUR 1" : "JOUEUR 2") + " GAGNE"; sub = byCore ? "Le cœur adverse est tombé !" : "Temps écoulé : son château tient mieux."; }
    $("endTitle").textContent = title; $("endSub").textContent = sub;
    show("end");
    winner === "L" || !solo ? sfx.win() : sfx.lose();
  }

  function newMatch(m) {
    mode = m; newWorld();
    if (mode === "solo") { aiBuild(camp.R); startBuild("L"); }
    else startBuild("L");
  }

  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]"); if (!el) return;
    sfx.unlock();
    const act = el.dataset.act;
    if (act === "solo" || act === "duo") newMatch(act);
    else if (act === "rules") show("rules");
    else if (act === "menu") { phase = "menu"; show("menu"); }
    else if (act === "prevCastle" || act === "nextCastle") {
      const c = camp[builder]; c.castle = (c.castle + (act === "nextCastle" ? 1 : CASTLES.length - 1)) % CASTLES.length;
      buildCastle(c); selSlot = nextFree(c); refreshBuild();
    } else if (act === "ready") {
      if (mode === "duo" && builder === "L") {
        $("passTitle").textContent = "Joueur 2"; $("passSub").textContent = "Passe le téléphone. Joueur 1, ne regarde pas !";
        phase = "pass"; show("pass");
      } else startBattle();
    } else if (act === "passok") startBuild("R");
    else if (act === "speed") { speed = speed === 1 ? 2 : 1; el.textContent = "×" + speed; }
    else if (act === "sound") { sound = !sound; el.textContent = sound ? "🔊" : "🔇"; }
    else if (act === "again") newMatch(mode);
  });

  // ── Les sons, fabriqués sur place (aucun fichier) ──
  const sfx = (() => {
    let ac = null;
    const unlock = () => { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (ac && ac.state === "suspended") ac.resume(); };
    const tone = (f0, f1, dur, type = "sine", vol = 0.15) => {
      if (!ac || !sound) return;
      const o = ac.createOscillator(), g = ac.createGain(), n = ac.currentTime;
      o.type = type; o.frequency.setValueAtTime(f0, n); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), n + dur);
      g.gain.setValueAtTime(vol, n); g.gain.exponentialRampToValueAtTime(0.001, n + dur);
      o.connect(g).connect(ac.destination); o.start(n); o.stop(n + dur);
    };
    const noise = (dur, vol, freq) => {
      if (!ac || !sound) return;
      const len = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
      const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
      s.buffer = buf; f.type = "lowpass"; f.frequency.value = freq; g.gain.value = vol;
      s.connect(f).connect(g).connect(ac.destination); s.start();
    };
    let lastHit = 0;
    return {
      unlock,
      shot: (type) => type === "mortier" ? (noise(0.35, 0.35, 500), tone(120, 50, 0.3, "sine", 0.25)) : type === "tourelle" ? tone(700, 200, 0.08, "square", 0.04) : (noise(0.18, 0.25, 1200), tone(200, 70, 0.15, "sine", 0.2)),
      hit: (imp) => { const n = performance.now(); if (n - lastHit < 60) return; lastHit = n; noise(0.12, Math.min(0.3, imp / 120), 2200); },
      boom: (big) => { noise(big ? 1.2 : 0.7, big ? 0.6 : 0.45, big ? 700 : 900); tone(90, 30, big ? 1 : 0.5, "sine", 0.35); },
      zap: () => tone(1400, 300, 0.15, "sawtooth", 0.06),
      clack: () => { const n = performance.now(); if (n - lastHit < 40) return; lastHit = n; tone(1800, 900, 0.05, "square", 0.05); },
      place: () => tone(500, 900, 0.08, "triangle", 0.1),
      tick: () => tone(660, 660, 0.12, "triangle", 0.12),
      go: () => { tone(520, 1040, 0.35, "triangle", 0.18); noise(0.3, 0.15, 3000); },
      win: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, f, 0.25, "triangle", 0.15), i * 130)),
      lose: () => [392, 330, 262].forEach((f, i) => setTimeout(() => tone(f, f * 0.98, 0.35, "triangle", 0.13), i * 180)),
    };
  })();

  // Pour les essais : l'état du jeu, en lecture (console).
  window.__dc = { camp, get world() { return world; }, get phase() { return phase; }, get t() { return battleT; }, get cd() { return countdown; } };
  window.addEventListener("resize", resize);
  resize();
  newWorld();
  // Fond du menu : les deux châteaux posés, sans bataille.
  aiBuild(camp.L); aiBuild(camp.R);
  phase = "menu";
  requestAnimationFrame(loop);
})();
