(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Siege = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ================= 世界配置 ================= */
  const WORLD = { w: 5600, h: 4000 };

  const FACTIONS = {
    red: {
      id: 'red', name: '赤狮', color: '#b23a48', dark: '#6d1f2b', light: '#e8a0ab',
      motto: '铁血荣光', castle: { x: 520, y: 820 }
    },
    blue: {
      id: 'blue', name: '苍鹰', color: '#3f6fb5', dark: '#233f6b', light: '#a8c4e8',
      motto: '长风破浪', castle: { x: 5080, y: 820 }
    },
    gold: {
      id: 'gold', name: '金鹿', color: '#c1913f', dark: '#7a5620', light: '#ecd29a',
      motto: '沃野千里', castle: { x: 2800, y: 3280 }
    }
  };

  const CLASSES = {
    knight: {
      id: 'knight', name: '剑士', hp: 160, speed: 215, dmg: 38, range: 78,
      cd: 0.65, dashCd: 2.4, style: 'cleave', aiRange: 58, desc: '近战重击 · 扇形破阵'
    },
    archer: {
      id: 'archer', name: '弓手', hp: 125, speed: 205, dmg: 27, range: 620,
      cd: 0.95, dashCd: 2.0, style: 'ranged', aiRange: 360, desc: '长弓压制 · 远程支援'
    },
    lancer: {
      id: 'lancer', name: '长枪兵', hp: 150, speed: 220, dmg: 30, range: 150,
      cd: 0.85, dashCd: 2.2, style: 'melee', aiRange: 105, desc: '长枪突刺 · 中距离克敌'
    },
    crossbow: {
      id: 'crossbow', name: '弩手', hp: 135, speed: 180, dmg: 48, range: 690,
      cd: 1.6, dashCd: 2.5, style: 'ranged', aiRange: 430, desc: '重弩狙击 · 慢速高伤'
    },
    rogue: {
      id: 'rogue', name: '游侠', hp: 125, speed: 275, dmg: 24, range: 68,
      cd: 0.48, dashCd: 1.5, style: 'melee', aiRange: 52, desc: '迅捷连击 · 高速突袭'
    },
    medic: {
      id: 'medic', name: '医师', hp: 145, speed: 200, dmg: 20, range: 220,
      cd: 1.1, dashCd: 2.2, style: 'support', aiRange: 170, heal: 40, desc: '治疗友军 · 法杖还击'
    }
  };

  const OUTPOSTS = [
    { x: 2800, y: 1260, name: '中央哨站' },
    { x: 1166, y: 2000, name: '西林哨站' },
    { x: 4434, y: 2000, name: '东岗哨站' },
    { x: 1866, y: 1520, name: '磨坊哨站' },
    { x: 3734, y: 1520, name: '石桥哨站' },
    { x: 2800, y: 2470, name: '南野哨站' },
    { x: 933, y: 1176, name: '远古哨站' },
    { x: 4667, y: 1176, name: '先锋哨站' },
    { x: 1633, y: 2350, name: '荒原哨站' },
    { x: 3967, y: 2350, name: '边境哨站' },
    { x: 2800, y: 706, name: '北境哨站' },
    { x: 700, y: 2920, name: '西域哨站' },
    { x: 4900, y: 2920, name: '东域哨站' },
    { x: 2800, y: 2880, name: '王路哨站' }
  ];

  const OUTPOST_R = 108;
  const CASTLE_HP = 2200;
  const CASTLE_RESPAWN = 26;
  const PLAYER_RESPAWN = 6;
  const BOT_RESPAWN = 7;
  const WORLD_PAD = 46;

  /* ================= 主宰者 ================= */
  const OVERLORD_POWERS = {
    warcry: { cd: 26, name: '战吼', radius: 560, dur: 7, dmgMul: 1.5, spdMul: 1.2 },
    strike: { cd: 34, name: '投石齐射', radius: 150, dmg: 120, castleDmg: 90, delay: 1.1 },
    reinforce: { cd: 55, name: '援军', count: 3, maxArmy: 11 },
    repair: { cd: 60, name: '修城', heal: 700 },
    build: { cd: 20, name: '建造建筑', maxPerFaction: 4 }
  };
  const BUILDING_TYPES = {
    tower: { name: '箭塔', hp: 700, range: 420, dmg: 24, cd: 1.2, desc: '自动攻击敌军' },
    bastion: { name: '堡垒', hp: 1100, range: 0, dmg: 0, cd: 0, desc: '坚固据点与阻挡' },
    camp: { name: '兵营', hp: 650, range: 0, dmg: 0, cd: 28, desc: '每隔一段时间召来士兵' }
  };
  const ORDER_TTL = 24;
  const ORDER_LABEL = { attack: '进攻', hold: '驻守', retreat: '回城' };

  /* ================= 工具 ================= */
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const angleDiff = (a, b) => {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return Math.abs(d);
  };
  const allEntities = (world) => {
    const out = [];
    for (const p of world.players.values()) out.push(p);
    for (const b of world.bots) out.push(b);
    return out;
  };

  function addEvent(world, ev) {
    ev.id = world.eventSeq++;
    ev.ttl = 9;
    world.events.push(ev);
    if (world.events.length > 40) world.events.shift();
  }
  function addScore(world, faction, n) {
    if (!FACTIONS[faction]) return;
    world.scores[faction] = (world.scores[faction] || 0) + n;
  }

  /* ================= 世界创建 ================= */
  function createWorld() {
    const world = {
      time: 0,
      players: new Map(),
      overlords: new Map(),
      bots: [],
      outposts: OUTPOSTS.map((o, i) => ({
        id: i, x: o.x, y: o.y, r: OUTPOST_R, name: o.name,
        owner: null, progress: 0, progressFaction: null
      })),
      castles: Object.keys(FACTIONS).map((f) => ({
        faction: f, x: FACTIONS[f].castle.x, y: FACTIONS[f].castle.y,
        hp: CASTLE_HP, maxHp: CASTLE_HP, alive: true, respawnT: 0
      })),
      scores: { red: 0, blue: 0, gold: 0 },
      siegeT: { red: 62, blue: 84, gold: 103 },
      siegeActive: { red: 0, blue: 0, gold: 0 },
      siegeTarget: { red: null, blue: null, gold: null },
      lastSiegeTarget: { red: null, blue: null, gold: null },
      orders: { red: null, blue: null, gold: null },
      strikes: [],
      strikeSeq: 1,
      buildings: [],
      buildingSeq: 1,
      projectiles: [],
      projectileSeq: 1,
      events: [],
      eventSeq: 1,
      botSeq: 1,
      seed: 20260601
    };
    return world;
  }

  /* ================= 玩家 ================= */
  function addPlayer(world, id, opts) {
    opts = opts || {};
    const faction = FACTIONS[opts.faction] ? opts.faction : 'red';
    const cls = CLASSES[opts.cls] ? opts.cls : 'knight';
    const c = CLASSES[cls];
    const f = FACTIONS[faction];
    const p = {
      id, name: String(opts.name || '无名骑士').slice(0, 12),
      faction, cls, isBot: false, role: 'player',
      x: f.castle.x + rnd(-70, 70),
      y: f.castle.y + rnd(120, 170),
      hp: c.hp, maxHp: c.hp,
      aim: Math.PI / 2, moving: false, swing: 0, shoot: 0,
      atkCd: 0, dashCd: 0, dashT: 0, dashX: 0, dashY: 1,
      dead: false, respawnT: 0, kills: 0, deaths: 0,
      input: { mx: 0, my: 0, aim: Math.PI / 2, atk: false, dash: false }
    };
    world.players.set(id, p);
    addEvent(world, {
      type: 'join', text: `${p.name} 加入了 ${f.name} 阵营`,
      color: f.color, x: p.x, y: p.y
    });
    return p;
  }

  function removePlayer(world, id) {
    const p = world.players.get(id);
    if (!p) return;
    world.players.delete(id);
    addEvent(world, {
      type: 'leave', text: `${p.name} 离开了战场`,
      color: FACTIONS[p.faction].color, x: p.x, y: p.y
    });
  }

  function setInput(world, id, input) {
    const p = world.players.get(id);
    if (!p) return;
    if (typeof input.mx === 'number') p.input.mx = clamp(input.mx, -1, 1);
    if (typeof input.my === 'number') p.input.my = clamp(input.my, -1, 1);
    if (typeof input.aim === 'number') p.input.aim = input.aim;
    p.input.atk = !!input.atk;
    if (input.dash) p.input.dash = true;
  }

  /* ================= 主宰者 ================= */
  function addOverlord(world, id, opts) {
    opts = opts || {};
    const faction = FACTIONS[opts.faction] ? opts.faction : 'red';
    const f = FACTIONS[faction];
    const ov = {
      id, role: 'overlord',
      name: String(opts.name || '无名主宰').slice(0, 12),
      faction,
      cd: { warcry: 0, strike: 0, reinforce: 0, repair: 0, build: 0 },
      orders: 0,
      powers: 0,
      ai: !!opts.ai,
      aiT: opts.ai ? rnd(5, 10) : 0
    };
    world.overlords.set(id, ov);
    addEvent(world, {
      type: 'join',
      text: `${ov.name} 成为${f.name}的主宰者`,
      color: f.color, x: f.castle.x, y: f.castle.y
    });
    return ov;
  }

  function removeOverlord(world, id) {
    const ov = world.overlords.get(id);
    if (!ov) return;
    world.overlords.delete(id);
    addEvent(world, {
      type: 'leave', text: `${ov.name} 离开了战场`,
      color: FACTIONS[ov.faction].color,
      x: FACTIONS[ov.faction].castle.x, y: FACTIONS[ov.faction].castle.y
    });
  }

  function setOrder(world, id, kind, x, y) {
    const ov = world.overlords.get(id);
    if (!ov) return { ok: false, reason: 'not-overlord' };
    if (!ORDER_LABEL[kind]) return { ok: false, reason: 'bad-order' };
    const f = FACTIONS[ov.faction];
    let tx = clamp(Number(x) || 0, WORLD_PAD, WORLD.w - WORLD_PAD);
    let ty = clamp(Number(y) || 0, WORLD_PAD, WORLD.h - WORLD_PAD);
    if (kind === 'retreat') {
      tx = f.castle.x;
      ty = f.castle.y + 150;
    }
    world.orders[ov.faction] = {
      kind, x: tx, y: ty, ttl: ORDER_TTL, by: ov.id
    };
    ov.orders++;
    addEvent(world, {
      type: 'order',
      text: `${ov.name} 下令「${ORDER_LABEL[kind]}」`,
      color: f.color, x: tx, y: ty
    });
    return { ok: true, kind, x: tx, y: ty, ttl: ORDER_TTL };
  }

  function summonReinforcements(world, ov, count) {
    const f = FACTIONS[ov.faction];
    const cap = OVERLORD_POWERS.reinforce.maxArmy;
    let army = 0;
    for (const b of world.bots) {
      if (b.faction === ov.faction && !b.dead) army++;
    }
    const room = Math.max(0, cap - army);
    const n = Math.min(count, room);
    const spawned = [];
    for (let i = 0; i < n; i++) {
      const roster = ['knight', 'archer', 'lancer', 'crossbow', 'rogue', 'medic'];
      const cls = roster[(ov.powers + i) % roster.length];
      const b = spawnBot(world, ov.faction, 'field', cls);
      b.x = f.castle.x + rnd(-90, 90);
      b.y = f.castle.y + rnd(120, 190);
      b.homeX = b.x;
      b.homeY = b.y;
      spawned.push(b);
    }
    if (n > 0) {
      addEvent(world, {
        type: 'power',
        text: `${ov.name} 召来 ${n} 名援军`,
        color: f.color, x: f.castle.x, y: f.castle.y + 130
      });
    }
    return { spawned: n, room };
  }

  function usePower(world, id, key, x, y, buildingType) {
    const ov = world.overlords.get(id);
    if (!ov) return { ok: false, reason: 'not-overlord' };
    const p = OVERLORD_POWERS[key];
    if (!p) return { ok: false, reason: 'bad-power' };
    if (ov.cd[key] > 0) return { ok: false, reason: 'cooldown', cd: ov.cd[key] };

    const f = FACTIONS[ov.faction];
    const cx = Number.isFinite(Number(x)) ? Number(x) : f.castle.x;
    const cy = Number.isFinite(Number(y)) ? Number(y) : f.castle.y;
    const tx = clamp(cx, 0, WORLD.w);
    const ty = clamp(cy, 0, WORLD.h);

    if (key === 'warcry') {
      let n = 0;
      for (const e of allEntities(world)) {
        if (e.dead || e.faction !== ov.faction) continue;
        if (Math.hypot(e.x - tx, e.y - ty) > p.radius) continue;
        e.buffT = p.dur;
        n++;
      }
      addEvent(world, {
        type: 'power',
        text: `${ov.name} 发出战吼，${n} 名将士士气高涨`,
        color: f.color, x: tx, y: ty
      });
      ov.cd[key] = p.cd;
      ov.powers++;
      return { ok: true, key, x: tx, y: ty, buffed: n, r: p.radius };
    }

    if (key === 'strike') {
      world.strikes.push({
        id: world.strikeSeq++, x: tx, y: ty, r: p.radius,
        delay: p.delay, dmg: p.dmg, castleDmg: p.castleDmg, faction: ov.faction
      });
      addEvent(world, {
        type: 'incoming',
        text: `${ov.name} 呼叫投石齐射`,
        color: f.color, x: tx, y: ty
      });
      ov.cd[key] = p.cd;
      ov.powers++;
      return { ok: true, key, x: tx, y: ty, delay: p.delay, r: p.radius };
    }

    if (key === 'reinforce') {
      const r = summonReinforcements(world, ov, p.count);
      if (r.spawned <= 0) return { ok: false, reason: 'army-full' };
      ov.cd[key] = p.cd;
      ov.powers++;
      return { ok: true, key, spawned: r.spawned };
    }

    if (key === 'repair') {
      const cs = world.castles.find((c) => c.faction === ov.faction);
      if (!cs || !cs.alive || cs.hp >= cs.maxHp) return { ok: false, reason: 'castle-full' };
      const before = cs.hp;
      cs.hp = Math.min(cs.maxHp, cs.hp + p.heal);
      addEvent(world, {
        type: 'power',
        text: `${ov.name} 修缮城堡，恢复 ${Math.round(cs.hp - before)} 耐久`,
        color: f.color, x: cs.x, y: cs.y
      });
      ov.cd[key] = p.cd;
      ov.powers++;
      return { ok: true, key, healed: Math.round(cs.hp - before) };
    }
    if (key === 'build') {
      const type = BUILDING_TYPES[buildingType] ? buildingType : 'tower';
      const def = BUILDING_TYPES[type];
      const count = world.buildings.filter((b) => b.faction === ov.faction && b.hp > 0).length;
      if (count >= p.maxPerFaction) return { ok: false, reason: 'building-limit' };
      for (const b of world.buildings) {
        if (b.hp <= 0 || Math.hypot(b.x - tx, b.y - ty) >= 90) continue;
        return { ok: false, reason: 'building-too-close' };
      }
      const castle = FACTIONS[ov.faction].castle;
      if (Math.hypot(castle.x - tx, castle.y - ty) < 170) {
        return { ok: false, reason: 'building-castle' };
      }
      const building = {
        id: 'bld' + (world.buildingSeq++),
        faction: ov.faction,
        type,
        x: tx,
        y: ty,
        hp: def.hp,
        maxHp: def.hp,
        atkCd: rnd(0, def.cd),
        spawnT: def.cd || 28
      };
      world.buildings.push(building);
      ov.cd[key] = p.cd;
      ov.powers++;
      addEvent(world, {
        type: 'power',
        text: `${ov.name} 建造了${def.name}`,
        color: f.color, x: tx, y: ty
      });
      return { ok: true, key, building: building.id, type };
    }
    return { ok: false, reason: 'bad-power' };
  }

  /* ================= 复活 ================= */
  function respawn(world, e) {
    const c = CLASSES[e.cls];
    e.hp = e.maxHp;
    e.dead = false;
    e.respawnT = 0;
    e.atkCd = 0;
    e.dashT = 0;
    e.swing = 0;
    e.shoot = 0;
    e.moving = false;
    if (e.isBot) {
      e.x = e.homeX + rnd(-40, 40);
      e.y = e.homeY + rnd(-40, 40);
      e.aim = rnd(0, Math.PI * 2);
      e.thinkT = 0;
      e.targetEnt = null;
      e.targetObj = null;
    } else {
      const f = FACTIONS[e.faction];
      e.x = f.castle.x + rnd(-80, 80);
      e.y = f.castle.y + rnd(110, 160);
      e.aim = Math.PI / 2;
    }
    e.x = clamp(e.x, WORLD_PAD, WORLD.w - WORLD_PAD);
    e.y = clamp(e.y, WORLD_PAD, WORLD.h - WORLD_PAD);
    void c;
  }

  /* ================= 战斗 ================= */
  function damageEntity(world, attacker, target, amount) {
    if (!target || target.dead) return;
    target.hp -= amount;
    if (target.hp <= 0) {
      target.hp = 0;
      target.dead = true;
      target.respawnT = target.isBot ? BOT_RESPAWN : PLAYER_RESPAWN;
      target.deaths++;
      if (attacker && attacker !== target && attacker.faction !== target.faction) {
        attacker.kills++;
        addScore(world, attacker.faction, 1);
        addEvent(world, {
          type: 'kill',
          text: `${attacker.name} 击败了 ${target.name}`,
          color: FACTIONS[attacker.faction].color,
          x: target.x, y: target.y
        });
      } else {
        addEvent(world, {
          type: 'kill', text: `${target.name} 阵亡`,
          color: FACTIONS[target.faction].color, x: target.x, y: target.y
        });
      }
    }
  }

  function damageBuilding(world, attacker, building, amount) {
    if (!building || building.hp <= 0) return;
    building.hp = Math.max(0, building.hp - amount);
    if (building.hp === 0) {
      addEvent(world, {
        type: 'building',
        text: `${attacker.name} 摧毁了${BUILDING_TYPES[building.type].name}`,
        color: FACTIONS[attacker.faction].color,
        x: building.x, y: building.y
      });
    }
  }

  function damageCastle(world, attacker, castle, amount) {
    if (!castle.alive) return;
    castle.hp -= amount;
    if (castle.hp <= 0) {
      castle.hp = 0;
      castle.alive = false;
      castle.respawnT = CASTLE_RESPAWN;
      addScore(world, attacker.faction, 8);
      addEvent(world, {
        type: 'castle',
        text: `${FACTIONS[attacker.faction].name} 攻陷了 ${FACTIONS[castle.faction].name} 城堡！`,
        color: FACTIONS[attacker.faction].color,
        x: castle.x, y: castle.y
      });
    }
  }

  function enemyBuildingInAim(world, e, range, cone) {
    let best = null, bestD = Infinity;
    for (const building of world.buildings) {
      if (building.hp <= 0 || building.faction === e.faction) continue;
      const d = dist(e, building);
      if (d > range + 30) continue;
      const ang = Math.atan2(building.y - e.y, building.x - e.x);
      if (angleDiff(ang, e.aim) > cone) continue;
      if (d < bestD) { best = building; bestD = d; }
    }
    return best;
  }

  function enemyCastleInAim(world, e, range, cone) {
    let best = null, bestD = Infinity;
    for (const cs of world.castles) {
      if (cs.faction === e.faction || !cs.alive) continue;
      const d = dist(e, cs);
      if (d > range + 70) continue;
      const ang = Math.atan2(cs.y - e.y, cs.x - e.x);
      if (angleDiff(ang, e.aim) > cone) continue;
      if (d < bestD) { bestD = d; best = cs; }
    }
    return best;
  }

  function doAttack(world, e) {
    if (e.dead || e.atkCd > 0) return false;
    const c = CLASSES[e.cls];
    e.atkCd = c.cd;
    const targets = allEntities(world);
    const mul = e.buffT > 0 ? OVERLORD_POWERS.warcry.dmgMul : 1;

    if (c.style === 'support') {
      let ally = null, missing = 0;
      for (const t of targets) {
        if (t === e || t.dead || t.faction !== e.faction) continue;
        const d = dist(e, t);
        const need = t.maxHp - t.hp;
        if (d <= c.range && need > missing) { ally = t; missing = need; }
      }
      if (ally) {
        ally.hp = Math.min(ally.maxHp, ally.hp + c.heal);
        e.shoot = 0.3;
        return true;
      }
      let best = null, bestD = c.range;
      for (const t of targets) {
        if (t.dead || t.faction === e.faction) continue;
        const d = dist(e, t);
        const ang = Math.atan2(t.y - e.y, t.x - e.x);
        if (d <= bestD && angleDiff(ang, e.aim) <= 0.4) { best = t; bestD = d; }
      }
      if (best) {
        e.shoot = 0.3;
        damageEntity(world, e, best, c.dmg * mul);
      }
      return true;
    }

    if (c.style === 'cleave' || c.style === 'melee') {
      e.swing = 0.26;
      let best = null, bestD = Infinity;
      for (const t of targets) {
        if (t === e || t.dead || t.faction === e.faction) continue;
        const d = dist(e, t);
        if (d > c.range + 12) continue;
        const ang = Math.atan2(t.y - e.y, t.x - e.x);
        if (angleDiff(ang, e.aim) > (c.style === 'cleave' ? 1.2 : 0.48)) continue;
        if (c.style === 'cleave') damageEntity(world, e, t, c.dmg * mul);
        else if (d < bestD) { best = t; bestD = d; }
      }
      if (best) damageEntity(world, e, best, c.dmg * mul);
      const cone = c.style === 'cleave' ? 1.1 : 0.48;
      const building = enemyBuildingInAim(world, e, c.range, cone);
      if (building) damageBuilding(world, e, building, c.dmg * mul);
      const cs = enemyCastleInAim(world, e, c.range, cone);
      if (cs) damageCastle(world, e, cs, c.dmg * mul);
      return true;
    }

    // 远程兵种：瞄准锥内最近目标
    e.shoot = 0.3;
    let best = null, bestD = Infinity;
    for (const t of targets) {
      if (t === e || t.dead || t.faction === e.faction) continue;
      const d = dist(e, t);
      if (d > c.range) continue;
      const ang = Math.atan2(t.y - e.y, t.x - e.x);
      if (angleDiff(ang, e.aim) > (e.cls === 'crossbow' ? 0.2 : 0.3)) continue;
      if (d < bestD) { bestD = d; best = t; }
    }
    if (best) {
      damageEntity(world, e, best, c.dmg * mul);
      return true;
    }
    const cone = e.cls === 'crossbow' ? 0.23 : 0.34;
    const building = enemyBuildingInAim(world, e, c.range, cone);
    if (building) {
      damageBuilding(world, e, building, c.dmg * mul);
      return true;
    }
    const cs = enemyCastleInAim(world, e, c.range, cone);
    if (cs) damageCastle(world, e, cs, c.dmg * 0.6 * mul);
    return true;
  }

  function moveBy(e, mx, my, speed, dt) {
    const len = Math.hypot(mx, my);
    if (len > 0.02) {
      e.x += (mx / len) * speed * dt;
      e.y += (my / len) * speed * dt;
      e.moving = true;
    } else {
      e.moving = false;
    }
    e.x = clamp(e.x, WORLD_PAD, WORLD.w - WORLD_PAD);
    e.y = clamp(e.y, WORLD_PAD, WORLD.h - WORLD_PAD);
  }
  function moveToward(e, x, y, speed, dt) {
    const dx = x - e.x, dy = y - e.y;
    const d = Math.hypot(dx, dy);
    if (d < 1) { e.moving = false; return; }
    e.x += (dx / d) * speed * dt;
    e.y += (dy / d) * speed * dt;
    e.x = clamp(e.x, WORLD_PAD, WORLD.w - WORLD_PAD);
    e.y = clamp(e.y, WORLD_PAD, WORLD.h - WORLD_PAD);
    e.moving = true;
    e.aim = Math.atan2(dy, dx);
  }
  function moveAway(e, x, y, speed, dt) {
    const dx = e.x - x, dy = e.y - y;
    const d = Math.hypot(dx, dy) || 1;
    e.x += (dx / d) * speed * dt;
    e.y += (dy / d) * speed * dt;
    e.x = clamp(e.x, WORLD_PAD, WORLD.w - WORLD_PAD);
    e.y = clamp(e.y, WORLD_PAD, WORLD.h - WORLD_PAD);
    e.moving = true;
  }
  /* ================= AI 军队 ================= */
  const BOT_NAMES = ['阿尔文', '贝恩', '卡德', '多恩', '埃德', '弗林', '格雷', '哈罗德',
    '伊恩', '贾斯珀', '凯尔', '莱恩', '马洛', '奈德', '奥斯本', '派克',
    '罗伊', '塞德', '托马', '瓦伦', '威尔', '亚瑟', '泽恩', '布兰'];

  function spawnBot(world, faction, role, cls) {
    const f = FACTIONS[faction];
    const c = CLASSES[cls];
    const angle = rnd(0, Math.PI * 2);
    const homeX = f.castle.x + (role === 'guard' ? Math.cos(angle) * 120 : rnd(-90, 90));
    const homeY = f.castle.y + (role === 'guard' ? Math.sin(angle) * 90 + 40 : rnd(110, 180));
    const b = {
      id: 'b' + (world.botSeq++),
      name: BOT_NAMES[(world.botSeq * 7 + 3) % BOT_NAMES.length],
      faction, cls, isBot: true, role,
      x: homeX, y: homeY,
      hp: c.hp, maxHp: c.hp,
      aim: rnd(0, Math.PI * 2), moving: false, swing: 0, shoot: 0,
      atkCd: rnd(0, 0.8), dashCd: 0, dashT: 0, dashX: 0, dashY: 1,
      dead: false, respawnT: 0, kills: 0, deaths: 0,
      homeX, homeY,
      thinkT: rnd(0, 0.6),
      targetEnt: null, targetObj: null
    };
    world.bots.push(b);
    return b;
  }

  function populate(world) {
    for (const f of Object.keys(FACTIONS)) {
      const fieldClasses = ['archer', 'knight', 'lancer'];
      const guardClasses = ['crossbow', 'knight'];
      for (let i = 0; i < fieldClasses.length; i++) spawnBot(world, f, 'field', fieldClasses[i]);
      for (let i = 0; i < guardClasses.length; i++) spawnBot(world, f, 'guard', guardClasses[i]);
    }
  }

  function pickBotAction(world, b) {
    const sieging = world.siegeActive[b.faction] > 0;
    const detect = sieging ? 230 : b.role === 'guard' ? 500 : 390;
    let best = null, bestD = Infinity;
    for (const e of allEntities(world)) {
      if (e === b || e.dead || e.faction === b.faction) continue;
      if (!sieging && b.role === 'guard' && Math.hypot(e.x - b.homeX, e.y - b.homeY) > 620) continue;
      const d = dist(b, e);
      if (d < detect && d < bestD) { best = e; bestD = d; }
    }
    b.targetEnt = best;
    if (best || (b.role === 'guard' && !sieging)) { b.targetObj = null; return; }

    // 主宰者军令：野战兵优先执行
    const ord = world.orders[b.faction];
    if (ord && b.role === 'field') {
      if (ord.kind === 'retreat') {
        b.targetObj = { kind: 'point', x: ord.x, y: ord.y };
        return;
      }
      if (ord.kind === 'hold') {
        const d = Math.hypot(b.x - ord.x, b.y - ord.y);
        b.targetObj = d > 42 ? { kind: 'point', x: ord.x, y: ord.y } : null;
        return;
      }
      // attack：优先攻打军令点附近的敌方哨站/城堡
      let target = null, td = Infinity;
      for (const o of world.outposts) {
        if (o.owner === b.faction) continue;
        const d = Math.hypot(o.x - ord.x, o.y - ord.y) + dist(b, o) * 0.25;
        if (d < td) { td = d; target = { kind: 'outpost', ref: o, x: o.x, y: o.y }; }
      }
      for (const cs of world.castles) {
        if (cs.faction === b.faction || !cs.alive) continue;
        const d = Math.hypot(cs.x - ord.x, cs.y - ord.y) + dist(b, cs) * 0.25 - 40;
        if (d < td) { td = d; target = { kind: 'castle', ref: cs, x: cs.x, y: cs.y }; }
      }
      b.targetObj = target || { kind: 'point', x: ord.x, y: ord.y };
      return;
    }

    // 战时征召：本方战团正在攻城，野战兵直取敌方城堡
    if (world.siegeActive[b.faction] > 0 && world.siegeTarget[b.faction]) {
      const cs = world.castles.find((c) => c.faction === world.siegeTarget[b.faction]);
      if (cs && cs.alive) {
        b.targetObj = { kind: 'castle', ref: cs, x: cs.x, y: cs.y };
        return;
      }
    }

    let obj = null, od = Infinity;
    for (const o of world.outposts) {
      if (o.owner === b.faction) continue;
      const d = dist(b, o);
      if (d < od) { od = d; obj = { kind: 'outpost', ref: o, x: o.x, y: o.y }; }
    }
    if (!obj) {
      for (const cs of world.castles) {
        if (cs.faction === b.faction || !cs.alive) continue;
        const d = dist(b, cs);
        if (d < od) { od = d; obj = { kind: 'castle', ref: cs, x: cs.x, y: cs.y }; }
      }
    }
    b.targetObj = obj;
  }

  function stepSieges(world, dt) {
    for (const f of Object.keys(FACTIONS)) {
      if (world.siegeActive[f] > 0) {
        world.siegeActive[f] -= dt;
        continue;
      }
      world.siegeT[f] -= dt;
      if (world.siegeT[f] > 0) continue;

      // 集结战团：轮换目标，优先攻打血量较低的敌方城堡
      let target = null;
      for (const cs of world.castles) {
        if (cs.faction === f || !cs.alive) continue;
        if (cs.faction === world.lastSiegeTarget[f] && target) continue;
        if (!target || cs.hp < target.hp) target = cs;
      }
      if (!target) { world.siegeT[f] = 20; continue; }

      world.siegeTarget[f] = target.faction;
      world.lastSiegeTarget[f] = target.faction;
      world.siegeActive[f] = 120;
      world.siegeT[f] = 100 + Math.random() * 60;
      addEvent(world, {
        type: 'siege',
        text: `${FACTIONS[f].name} 战团出征，直取${FACTIONS[target.faction].name}城堡`,
        color: FACTIONS[f].color, x: target.x, y: target.y
      });
    }
  }

  function runBotAction(world, b, dt) {
    const c = CLASSES[b.cls];
    const speed = c.speed * 0.68 * (b.buffT > 0 ? OVERLORD_POWERS.warcry.spdMul : 1);
    const enemy = b.targetEnt;

    if (c.style === 'support') {
      let ally = null, need = 0;
      for (const e of allEntities(world)) {
        if (e === b || e.dead || e.faction !== b.faction) continue;
        const missing = e.maxHp - e.hp;
        if (missing > need) { ally = e; need = missing; }
      }
      if (ally) {
        const d = dist(b, ally);
        b.aim = Math.atan2(ally.y - b.y, ally.x - b.x);
        if (d > c.range * 0.75) moveToward(b, ally.x, ally.y, speed, dt);
        else { b.moving = false; doAttack(world, b); }
        return;
      }
    }

    if (enemy && !enemy.dead) {
      const d = dist(b, enemy);
      b.aim = Math.atan2(enemy.y - b.y, enemy.x - b.x);
      if (c.style === 'melee' || c.style === 'cleave') {
        if (d > c.aiRange) moveToward(b, enemy.x, enemy.y, speed, dt);
        else b.moving = false;
        if (d < c.range + 10) doAttack(world, b);
      } else {
        if (d > c.aiRange) moveToward(b, enemy.x, enemy.y, speed, dt);
        else if (d < c.aiRange * 0.4) moveAway(b, enemy.x, enemy.y, speed * 0.9, dt);
        else b.moving = false;
        if (d < c.range) doAttack(world, b);
      }
      return;
    }

    const obj = b.targetObj;
    if (obj) {
      const d = dist(b, obj);
      if (obj.kind === 'outpost' || obj.kind === 'point') {
        if (d > 64) moveToward(b, obj.x, obj.y, speed, dt);
        else { b.moving = false; b.aim = rnd(0, Math.PI * 2); }
      } else {
        const stay = c.style === 'melee' || c.style === 'cleave' ? c.range + 28 : c.aiRange;
        if (d > stay) moveToward(b, obj.x, obj.y, speed, dt);
        else {
          b.moving = false;
          b.aim = Math.atan2(obj.y - b.y, obj.x - b.x);
          doAttack(world, b);
        }
      }
      return;
    }

    if (b.role === 'guard') {
      const d = Math.hypot(b.x - b.homeX, b.y - b.homeY);
      if (d > 46) moveToward(b, b.homeX, b.homeY, speed, dt);
      else b.moving = false;
    } else {
      b.moving = false;
    }
  }

  function stepBots(world, dt) {
    for (const b of world.bots) {
      b.atkCd = Math.max(0, b.atkCd - dt);
      b.swing = Math.max(0, b.swing - dt);
      b.shoot = Math.max(0, b.shoot - dt);
      b.buffT = Math.max(0, (b.buffT || 0) - dt);
      if (b.dead) {
        b.respawnT -= dt;
        if (b.respawnT <= 0) respawn(world, b);
        continue;
      }
      b.thinkT -= dt;
      if (b.thinkT <= 0) {
        b.thinkT = 0.4 + Math.random() * 0.55;
        pickBotAction(world, b);
      }
      runBotAction(world, b, dt);
    }
  }

  /* ================= 玩家更新 ================= */
  function stepPlayers(world, dt) {
    for (const p of world.players.values()) {
      p.atkCd = Math.max(0, p.atkCd - dt);
      p.dashCd = Math.max(0, p.dashCd - dt);
      p.swing = Math.max(0, p.swing - dt);
      p.shoot = Math.max(0, p.shoot - dt);
      p.buffT = Math.max(0, (p.buffT || 0) - dt);

      if (p.dead) {
        p.respawnT -= dt;
        if (p.respawnT <= 0) respawn(world, p);
        continue;
      }

      if (p.input.dash && p.dashCd <= 0) {
        const len = Math.hypot(p.input.mx, p.input.my);
        const ax = len > 0.1 ? p.input.mx / len : Math.cos(p.aim);
        const ay = len > 0.1 ? p.input.my / len : Math.sin(p.aim);
        p.dashT = 0.2;
        p.dashX = ax;
        p.dashY = ay;
        p.dashCd = CLASSES[p.cls].dashCd;
        p.input.dash = false;
      }

      if (p.dashT > 0) {
        p.dashT -= dt;
        p.x += p.dashX * 620 * dt;
        p.y += p.dashY * 620 * dt;
        p.x = clamp(p.x, WORLD_PAD, WORLD.w - WORLD_PAD);
        p.y = clamp(p.y, WORLD_PAD, WORLD.h - WORLD_PAD);
        p.moving = true;
      } else {
        const spd = CLASSES[p.cls].speed * (p.buffT > 0 ? OVERLORD_POWERS.warcry.spdMul : 1);
        moveBy(p, p.input.mx, p.input.my, spd, dt);
      }

      p.aim = p.input.aim;
      if (p.input.atk) doAttack(world, p);
    }
  }

  /* ================= 哨站 / 城堡 ================= */
  function stepOutposts(world, dt) {
    const ents = allEntities(world);
    for (const o of world.outposts) {
      const counts = { red: 0, blue: 0, gold: 0 };
      for (const e of ents) {
        if (e.dead) continue;
        if (Math.hypot(e.x - o.x, e.y - o.y) <= o.r) counts[e.faction]++;
      }
      const present = Object.keys(counts).filter((f) => counts[f] > 0);

      if (present.length === 1) {
        const f = present[0];
        if (o.owner !== f) {
          if (o.progressFaction !== f) {
            o.progressFaction = f;
            o.progress = 0;
          }
          o.progress += dt * (11 + Math.min(counts[f], 4) * 4);
          if (o.progress >= 100) {
            o.owner = f;
            o.progress = 0;
            o.progressFaction = null;
            addScore(world, f, 3);
            addEvent(world, {
              type: 'capture',
              text: `${FACTIONS[f].name} 占领了${o.name}`,
              color: FACTIONS[f].color, x: o.x, y: o.y
            });
          }
        } else {
          o.progress = Math.max(0, o.progress - dt * 10);
          if (o.progress === 0) o.progressFaction = null;
        }
      } else if (present.length === 0) {
        o.progress = Math.max(0, o.progress - dt * 5);
        if (o.progress === 0) o.progressFaction = null;
      }
      // 两方以上争夺时进度冻结
    }
  }

  function stepCastles(world, dt) {
    for (const cs of world.castles) {
      if (!cs.alive) {
        cs.respawnT -= dt;
        if (cs.respawnT <= 0) {
          cs.alive = true;
          cs.hp = cs.maxHp;
          cs.respawnT = 0;
          addEvent(world, {
            type: 'castle',
            text: `${FACTIONS[cs.faction].name} 城堡重建完成`,
            color: FACTIONS[cs.faction].color, x: cs.x, y: cs.y
          });
        }
      }
    }
  }

  /* ================= 主循环 ================= */
  /* ================= 主宰者系统 ================= */
  function stepOverlords(world, dt) {
    for (const ov of world.overlords.values()) {
      for (const k of Object.keys(ov.cd)) ov.cd[k] = Math.max(0, ov.cd[k] - dt);
      if (!ov.ai) continue;
      ov.aiT -= dt;
      if (ov.aiT > 0) continue;
      ov.aiT = rnd(8, 16);

      let target = null, td = Infinity;
      for (const cs of world.castles) {
        if (cs.faction === ov.faction || !cs.alive) continue;
        const d = Math.hypot(cs.x - FACTIONS[ov.faction].castle.x, cs.y - FACTIONS[ov.faction].castle.y);
        if (d < td) { td = d; target = cs; }
      }
      if (target) setOrder(world, ov.id, 'attack', target.x + rnd(-160, 160), target.y + rnd(-160, 160));

      if (ov.cd.warcry <= 0) {
        let allies = 0;
        for (const e of allEntities(world)) {
          if (!e.dead && e.faction === ov.faction && Math.hypot(e.x - FACTIONS[ov.faction].castle.x, e.y - FACTIONS[ov.faction].castle.y) < 760) allies++;
        }
        if (allies >= 3) usePower(world, ov.id, 'warcry', FACTIONS[ov.faction].castle.x, FACTIONS[ov.faction].castle.y + 180);
      }
      if (ov.cd.strike <= 0 && target && Math.random() < 0.45) {
        usePower(world, ov.id, 'strike', target.x, target.y);
      }
      if (ov.cd.repair <= 0) {
        const cs = world.castles.find((c) => c.faction === ov.faction);
        if (cs && cs.alive && cs.hp < cs.maxHp * 0.75) usePower(world, ov.id, 'repair');
      }
      if (ov.cd.build <= 0 && world.buildings.filter((b) => b.faction === ov.faction && b.hp > 0).length < OVERLORD_POWERS.build.maxPerFaction) {
        const f = FACTIONS[ov.faction];
        const angle = rnd(0, Math.PI * 2);
        usePower(world, ov.id, 'build', f.castle.x + Math.cos(angle) * 260, f.castle.y + Math.sin(angle) * 260, Math.random() < 0.25 ? 'bastion' : 'tower');
      }
    }
  }

  function stepOrders(world, dt) {
    for (const f of Object.keys(world.orders)) {
      const ord = world.orders[f];
      if (!ord) continue;
      ord.ttl -= dt;
      if (ord.ttl <= 0) world.orders[f] = null;
    }
  }

  function stepBuildings(world, dt) {
    for (let i = world.buildings.length - 1; i >= 0; i--) {
      const building = world.buildings[i];
      if (building.hp <= 0) {
        world.buildings.splice(i, 1);
        continue;
      }
      const def = BUILDING_TYPES[building.type];
      if (building.type === 'tower') {
        building.atkCd -= dt;
        if (building.atkCd <= 0) {
          building.atkCd = def.cd;
          let best = null, bestD = def.range;
          for (const e of allEntities(world)) {
            if (e.dead || e.faction === building.faction) continue;
            const d = dist(building, e);
            if (d < bestD) { best = e; bestD = d; }
          }
          if (best) {
            world.projectiles.push({
              id: world.projectileSeq++,
              type: 'tower',
              faction: building.faction,
              x: building.x,
              y: building.y - 36,
              tx: best.x,
              ty: best.y - 8,
              age: 0,
              duration: 0.38
            });
            damageEntity(world, { name: def.name, faction: building.faction, kills: 0 }, best, def.dmg);
          }
        }
      } else if (building.type === 'camp') {
        building.spawnT -= dt;
        if (building.spawnT <= 0) {
          building.spawnT = def.cd;
          const army = world.bots.filter((b) => b.faction === building.faction && !b.dead).length;
          if (army < OVERLORD_POWERS.reinforce.maxArmy) {
            const roster = ['knight', 'archer', 'lancer', 'crossbow', 'rogue', 'medic'];
            const b = spawnBot(world, building.faction, 'field', roster[Math.floor(Math.random() * roster.length)]);
            b.x = building.x + rnd(-55, 55);
            b.y = building.y + rnd(-55, 55);
            b.homeX = b.x;
            b.homeY = b.y;
          }
        }
      }
    }
    for (const shot of world.projectiles) shot.age += dt;
    world.projectiles = world.projectiles.filter((shot) => shot.age < shot.duration);
  }

  function stepStrikes(world, dt) {
    for (let i = world.strikes.length - 1; i >= 0; i--) {
      const s = world.strikes[i];
      s.delay -= dt;
      if (s.delay > 0) continue;
      world.strikes.splice(i, 1);

      const attacker = { name: '投石齐射', faction: s.faction, kills: 0 };
      let hits = 0;
      for (const e of allEntities(world)) {
        if (e.dead || e.faction === s.faction) continue;
        const d = Math.hypot(e.x - s.x, e.y - s.y);
        if (d > s.r) continue;
        damageEntity(world, attacker, e, s.dmg * (1 - (d / s.r) * 0.45));
        hits++;
      }
      for (const cs of world.castles) {
        if (!cs.alive || cs.faction === s.faction) continue;
        if (Math.hypot(cs.x - s.x, cs.y - s.y) > s.r + 110) continue;
        damageCastle(world, attacker, cs, s.castleDmg);
        hits++;
      }
      addEvent(world, {
        type: 'strike',
        text: `投石齐射命中 ${hits} 个目标`,
        color: FACTIONS[s.faction].color, x: s.x, y: s.y
      });
    }
  }

  function step(world, dt) {
    world.time += dt;
    stepPlayers(world, dt);
    stepBots(world, dt);
    stepSieges(world, dt);
    stepOrders(world, dt);
    stepStrikes(world, dt);
    stepOverlords(world, dt);
    stepBuildings(world, dt);
    stepOutposts(world, dt);
    stepCastles(world, dt);
    for (const ev of world.events) ev.ttl -= dt;
    world.events = world.events.filter((ev) => ev.ttl > 0);
  }

  function packEntity(e, isBot) {
    const c = CLASSES[e.cls];
    return {
      id: e.id, n: e.name, f: e.faction, c: e.cls, b: isBot ? 1 : 0,
      x: Math.round(e.x * 10) / 10, y: Math.round(e.y * 10) / 10,
      a: Math.round(e.aim * 100) / 100,
      hp: Math.round(e.hp), mhp: e.maxHp,
      s: e.swing > 0 ? 1 : 0, sh: e.shoot > 0 ? 1 : 0,
      mv: e.moving ? 1 : 0, dd: e.dead ? 1 : 0,
      rt: Math.ceil(e.respawnT),
      k: e.kills, dth: e.deaths,
      ac: Math.round((1 - clamp(e.atkCd / c.cd, 0, 1)) * 100) / 100,
      dc: Math.round((1 - clamp(e.dashCd / c.dashCd, 0, 1)) * 100) / 100,
      bf: e.buffT > 0 ? 1 : 0
    };
  }

  function snapshot(world) {
    const ents = [];
    for (const p of world.players.values()) ents.push(packEntity(p, false));
    for (const b of world.bots) ents.push(packEntity(b, true));
    return {
      t: 'snap',
      time: Math.round(world.time * 100) / 100,
      ents,
      outposts: world.outposts.map((o) => ({
        i: o.id, o: o.owner, p: Math.round(o.progress), pf: o.progressFaction
      })),
      castles: world.castles.map((cs) => ({
        f: cs.faction, hp: Math.round(cs.hp), mhp: cs.maxHp,
        a: cs.alive ? 1 : 0, rt: cs.alive ? 0 : Math.ceil(cs.respawnT)
      })),
      buildings: world.buildings.map((b) => ({
        id: b.id, f: b.faction, type: b.type,
        x: Math.round(b.x), y: Math.round(b.y),
        hp: Math.round(b.hp), mhp: b.maxHp,
        cd: Math.max(0, Math.round((b.type === 'tower' ? b.atkCd : b.type === 'camp' ? b.spawnT : 0) * 10) / 10)
      })),
      projectiles: world.projectiles.map((shot) => ({
        id: shot.id, type: shot.type, f: shot.faction,
        x: Math.round(shot.x), y: Math.round(shot.y),
        tx: Math.round(shot.tx), ty: Math.round(shot.ty),
        age: Math.round(shot.age * 100) / 100, duration: shot.duration
      })),
      scores: { red: world.scores.red, blue: world.scores.blue, gold: world.scores.gold },
      orders: {
        red: packOrder(world.orders.red),
        blue: packOrder(world.orders.blue),
        gold: packOrder(world.orders.gold)
      },
      strikes: world.strikes.map((st) => ({
        id: st.id, x: Math.round(st.x), y: Math.round(st.y),
        r: st.r, d: Math.round(st.delay * 100) / 100, f: st.faction
      })),
      army: {
        red: countBots(world, 'red'),
        blue: countBots(world, 'blue'),
        gold: countBots(world, 'gold')
      },
      ovs: [...world.overlords.values()].map((ov) => ({
        id: ov.id, n: ov.name, f: ov.faction,
        cd: {
          wc: Math.ceil(ov.cd.warcry), st: Math.ceil(ov.cd.strike),
          rf: Math.ceil(ov.cd.reinforce), rp: Math.ceil(ov.cd.repair),
          bl: Math.ceil(ov.cd.build || 0)
        }
      })),
      events: world.events.map((ev) => ({
        id: ev.id, ty: ev.type, tx: ev.text, c: ev.color, x: Math.round(ev.x), y: Math.round(ev.y)
      }))
    };
  }

  function packOrder(ord) {
    if (!ord) return null;
    return { k: ord.kind, x: Math.round(ord.x), y: Math.round(ord.y), t: Math.ceil(ord.ttl) };
  }

  function countBots(world, faction) {
    let n = 0;
    for (const b of world.bots) if (b.faction === faction && !b.dead) n++;
    return n;
  }

  return {
    WORLD, FACTIONS, CLASSES, OUTPOSTS,
    OUTPOST_R, CASTLE_HP, PLAYER_RESPAWN,
    OVERLORD_POWERS, BUILDING_TYPES, ORDER_LABEL, ORDER_TTL,
    createWorld, populate, addPlayer, removePlayer, setInput,
    addOverlord, removeOverlord, setOrder, usePower,
    step, snapshot, doAttack
  };
});
