/* 破陣：打磚塊肉鴿的規則核心。
   純邏輯、可重現（種子亂數），不依賴 DOM，瀏覽器與 Node 共用。
   一局 = 三章 × 七層分岔地圖；每場戰鬥是一面會開火、會下壓、會互相掩護的墨陣。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PoZhen = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- 場地 ----------
  const W = 13, H = 18, PITCH = 0.62, BRICK_W = 0.94, BRICK_H = 0.5, TOP = 15.8;
  const PADDLE_Y = 1.3, PADDLE_H = 0.34, BREACH_Y = 2.4, BALL_R = 0.2;
  const BASE_SPEED = 12, DT = 1 / 120, MAX_BALLS = 6, WARD_TIME = 4;
  const FLOORS = 7, LANES = 3, ACTS = 3;

  // ---------- 亂數（mulberry32，狀態是一個整數，可存進 JSON） ----------
  function next(o) {
    o.rs = (o.rs + 0x6D2B79F5) >>> 0;
    let t = o.rs;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const pick = (o, arr) => arr[Math.floor(next(o) * arr.length)];
  function weighted(o, table) {
    let sum = 0; for (const k in table) sum += table[k];
    let x = next(o) * sum;
    for (const k in table) { x -= table[k]; if (x < 0) return k; }
    return Object.keys(table)[0];
  }
  function hashSeed(text) {
    let h = 2166136261 >>> 0;
    for (const ch of String(text)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
    return h || 1;
  }

  // ---------- 法寶 ----------
  // rarity: 1 普通、2 稀有、3 傳說、0 詛咒（只能從事件得到）
  const RELICS = {
    wide:    { name: '寬板', rarity: 1, max: 3, glyph: '寬', desc: '板子加寬 20%。' },
    split:   { name: '分身符', rarity: 1, max: 3, glyph: '分', desc: '球碰板時有 15% 機率分出一顆新球。' },
    shrapnel:{ name: '碎片', rarity: 1, max: 3, glyph: '碎', desc: '擊碎磚塊時向上射出 1 枚碎片（1 傷害）。' },
    barrier: { name: '護欄', rarity: 1, max: 3, glyph: '欄', desc: '每場戰鬥多 1 次底線護欄，接住掉落的球。' },
    weight:  { name: '鎮石', rarity: 1, max: 2, glyph: '鎮', desc: '墨陣下壓的間隔延長 20%。' },
    toad:    { name: '金蟾', rarity: 1, max: 2, glyph: '蟾', desc: '獲得的銀兩 +40%。' },
    ginseng: { name: '參丸', rarity: 1, max: 3, glyph: '參', desc: '命上限 +2，並立即回復 2 命。' },
    magnet:  { name: '磁石', rarity: 1, max: 1, glyph: '磁', desc: '球落到板上會吸住，移動板子瞄準後再發射。' },
    ember:   { name: '朱火', rarity: 2, max: 2, glyph: '火', desc: '球的傷害 +1。' },
    pierce:  { name: '穿雲', rarity: 2, max: 2, glyph: '穿', desc: '每次觸板後，球擊碎磚塊時不反彈、直接穿過（2 次）。' },
    chain:   { name: '雷鏈', rarity: 2, max: 3, glyph: '雷', desc: '球擊中時有 25% 機率電到附近另一塊磚（1 傷害）。' },
    combo:   { name: '連擊譜', rarity: 2, max: 2, glyph: '譜', desc: '不碰板連續擊中時，每 6 下球傷害 +1（最多 +3）。' },
    mirror:  { name: '鏡板', rarity: 2, max: 1, glyph: '鏡', desc: '墨彈打到板子不扣命，改反射回去造成 2 傷害。' },
    vamp:    { name: '吸墨', rarity: 2, max: 2, glyph: '吸', desc: '每擊碎 30 塊磚回復 1 命。' },
    cinnabar:{ name: '印泥', rarity: 2, max: 2, glyph: '泥', desc: '朱印的蓄力速度 +50%。' },
    triple:  { name: '三連印', rarity: 3, max: 1, glyph: '叁', desc: '朱印改為橫掃三列，傷害 +2。' },
    twin:    { name: '雙生', rarity: 3, max: 1, glyph: '雙', desc: '每次發球都同時發出兩顆。' },
    quake:   { name: '震陣', rarity: 3, max: 1, glyph: '震', desc: '每次觸板，墨陣最下面一排每塊磚受 1 傷害。' },
    greed:   { name: '貪狼', rarity: 3, max: 1, glyph: '狼', desc: '銀兩加倍，但墨陣下壓快 15%。' },
    phoenix: { name: '不滅', rarity: 3, max: 1, glyph: '凰', desc: '命歸零時復活一次並回復 5 命（用掉就消失）。' },
    c_rot:   { name: '墨蝕', rarity: 0, max: 1, glyph: '蝕', desc: '詛咒：墨陣下壓快 20%。' },
    c_crack: { name: '裂板', rarity: 0, max: 1, glyph: '裂', desc: '詛咒：板子縮短 15%。' },
    c_burden:{ name: '重負', rarity: 0, max: 1, glyph: '負', desc: '詛咒：掉球多扣 1 命。' }
  };
  const PRICE = { 1: 45, 2: 75, 3: 120 };
  const isCurse = id => RELICS[id] && RELICS[id].rarity === 0;

  // ---------- 磚塊 ----------
  const BRICKS = {
    ink:    { name: '墨磚', hp: 1, coin: 1 },
    stone:  { name: '石磚', hp: 2, coin: 1 },
    gold:   { name: '金磚', hp: 1, coin: 6 },
    gun:    { name: '炮磚', hp: 2, coin: 2, desc: '定時向下發射墨彈。' },
    shield: { name: '盾磚', hp: 2, coin: 2, desc: '上下左右相鄰的磚塊有護罩，擋下一次傷害後 4 秒才重新張開。朱印與爆炸無視護罩。' },
    regen:  { name: '生磚', hp: 2, coin: 2, desc: '每 6 秒讓身邊一個被打掉的空位長回墨磚。' },
    bomb:   { name: '爆磚', hp: 1, coin: 1, desc: '碎掉時炸傷周圍八格（2 傷害），可以連鎖。' },
    iron:   { name: '鐵磚', hp: Infinity, coin: 0, desc: '打不壞，不算在勝利條件內。' },
    boss:   { name: '首領', hp: 40, coin: 0 }
  };
  const MIX = [
    null,
    { ink: 66, stone: 15, gold: 6, gun: 4, bomb: 7, shield: 2 },
    { ink: 44, stone: 20, gold: 5, gun: 10, bomb: 6, shield: 7, regen: 5, iron: 3 },
    { ink: 34, stone: 22, gold: 5, gun: 12, bomb: 6, shield: 9, regen: 7, iron: 5 }
  ];
  const BOSSES = [
    null,
    { name: '墨鎧將', hp: 24, w: 3.4, speed: 2.0, shootEvery: 3.8, spread: 1, summonEvery: 0 },
    { name: '千面陣', hp: 46, w: 3.4, speed: 2.5, shootEvery: 3.4, spread: 2, summonEvery: 11 },
    { name: '朱眼', hp: 64, w: 3.6, speed: 3.0, shootEvery: 3.0, spread: 2, summonEvery: 10 }
  ];
  const ELITES = [null, { name: '守陣卒', hp: 10 }, { name: '鐵衛', hp: 16 }, { name: '影將', hp: 22 }];
  const DIFFICULTY = [
    { name: '從容', hp: 12, descent: 1.25, gun: 0.75 },
    { name: '標準', hp: 10, descent: 1, gun: 1 },
    { name: '破釜', hp: 8, descent: 0.85, gun: 1.25 }
  ];

  // ---------- 由法寶推出的數值 ----------
  function stats(run) {
    const n = id => (run.relics && run.relics[id]) || 0;
    const d = DIFFICULTY[run.difficulty] || DIFFICULTY[1];
    return {
      paddleW: 2.4 * (1 + 0.2 * n('wide')) * (1 - 0.15 * n('c_crack')),
      splitP: 0.15 * n('split'),
      shrapnel: n('shrapnel'),
      barrier: n('barrier'),
      descentMul: d.descent * (1 + 0.2 * n('weight')) * (1 - 0.2 * n('c_rot')) * (n('greed') ? 0.85 : 1),
      coinMul: (1 + 0.4 * n('toad')) * (n('greed') ? 2 : 1),
      magnet: n('magnet') > 0,
      dmg: 1 + n('ember'),
      pierce: 2 * n('pierce'),
      chainP: 0.25 * n('chain'),
      comboEvery: n('combo') ? (n('combo') > 1 ? 4 : 6) : 0,
      mirror: n('mirror') > 0,
      vampEvery: n('vamp') ? (n('vamp') > 1 ? 20 : 30) : 0,
      sealRate: 1 + 0.5 * n('cinnabar'),
      sealCols: n('triple') ? 3 : 1,
      sealDmg: n('triple') ? 5 : 3,
      twin: n('twin') > 0,
      quake: n('quake') > 0,
      dropCost: 2 + n('c_burden'),
      gunMul: d.gun
    };
  }

  // ---------- 地圖 ----------
  const NODE_NAMES = { battle: '戰', elite: '精', shop: '市', event: '奇', rest: '泉', boss: '首' };
  function genMap(o, act) {
    const floors = [];
    for (let f = 0; f < FLOORS; f++) {
      if (f === FLOORS - 1) { floors.push([{ floor: f, lane: 1, type: 'boss' }]); continue; }
      const row = [];
      for (let l = 0; l < LANES; l++) {
        let type = 'battle';
        if (f > 0) type = weighted(o, f === 1 ? { battle: 60, event: 25, shop: 15 } : { battle: 40, elite: act === 1 && f === 2 ? 8 : 18, event: 18, shop: 12, rest: 12 });
        row.push({ floor: f, lane: l, type });
      }
      floors.push(row);
    }
    // 第 3 層保證有市集，第 5 層（首領前）保證有泉，且同層不全是精英。
    const f3 = floors[3], f5 = floors[5];
    if (!f3.some(n => n.type === 'shop')) f3[Math.floor(next(o) * LANES)].type = 'shop';
    if (!f5.some(n => n.type === 'rest')) f5[Math.floor(next(o) * LANES)].type = 'rest';
    for (const row of floors) if (row.length === LANES && row.every(n => n.type === 'elite')) row[1].type = 'battle';
    return { act, floors };
  }
  function available(run) {
    if (run.phase !== 'map') return [];
    const f = run.pos.floor + 1;
    if (f >= FLOORS) return [];
    const row = run.map.floors[f];
    if (row.length === 1 || run.pos.floor < 0) return row.slice();
    return row.filter(n => Math.abs(n.lane - run.pos.lane) <= 1);
  }

  // ---------- 一局 ----------
  function newRun(opts = {}) {
    const seed = (opts.seed >>> 0) || hashSeed(Date.now() + ':' + Math.random());
    const difficulty = Math.max(0, Math.min(2, opts.difficulty ?? 1));
    const run = {
      v: 1, seed, rs: seed, difficulty, daily: !!opts.daily,
      act: 1, pos: { floor: -1, lane: 1 }, hp: DIFFICULTY[difficulty].hp, maxHp: DIFFICULTY[difficulty].hp,
      coins: 0, relics: {}, phase: 'map', pending: null, log: [], path: [],
      tally: { kills: 0, coins: 0, floors: 0, elites: 0, bosses: 0, hurt: 0, breaches: 0, drops: 0, bestCombo: 0 }
    };
    run.map = genMap(run, 1);
    return run;
  }

  function addRelic(run, id) {
    const r = RELICS[id]; if (!r) return false;
    const have = run.relics[id] || 0; if (have >= r.max) return false;
    run.relics[id] = have + 1;
    if (id === 'ginseng') { run.maxHp += 2; run.hp = Math.min(run.maxHp, run.hp + 2); }
    run.log.push({ act: run.act, floor: run.pos.floor, relic: id });
    return true;
  }
  function removeRelic(run, id) { if (!run.relics[id]) return; run.relics[id]--; if (!run.relics[id]) delete run.relics[id]; }
  function heal(run, n) { const before = run.hp; run.hp = Math.min(run.maxHp, run.hp + n); return run.hp - before; }

  function offerRelics(run, count, table, exclude = []) {
    const out = [];
    for (let tries = 0; out.length < count && tries < 200; tries++) {
      const rarity = Number(weighted(run, table));
      const pool = Object.keys(RELICS).filter(id => RELICS[id].rarity === rarity && (run.relics[id] || 0) < RELICS[id].max && !out.includes(id) && !exclude.includes(id));
      if (pool.length) out.push(pick(run, pool));
    }
    return out;
  }
  const TABLE = { battle: { 1: 70, 2: 27, 3: 3 }, elite: { 1: 30, 2: 55, 3: 15 }, boss: { 2: 60, 3: 40 }, shop: { 1: 55, 2: 35, 3: 10 }, rare: { 2: 80, 3: 20 }, legend: { 3: 1 } };

  // ---------- 事件 ----------
  const EVENTS = {
    pool: { title: '墨池', text: '池底沉著一件法寶，伸手下去會被墨蝕傷。', choices: [
      { label: '伸手去撈', hint: '失去 3 命，得到一件稀有以上的法寶', can: r => r.hp > 3, apply: r => { r.hp -= 3; r.tally.hurt += 3; const id = offerRelics(r, 1, TABLE.rare)[0]; if (id) addRelic(r, id); return id ? `撈到了「${RELICS[id].name}」。` : '池底空空如也。'; } },
      { label: '離開', hint: '什麼也不做', apply: () => '你沒有冒險。' }] },
    stall: { title: '舊攤', text: '路邊的老人攤著一塊布，布下蓋著一件看不見的東西。', choices: [
      { label: '付 35 銀', hint: '隨機得到一件法寶', can: r => r.coins >= 35, apply: r => { r.coins -= 35; const id = offerRelics(r, 1, TABLE.shop)[0]; if (id) addRelic(r, id); return id ? `布下是「${RELICS[id].name}」。` : '布下什麼也沒有。'; } },
      { label: '離開', hint: '省下銀兩', apply: () => '你繼續趕路。' }] },
    shrine: { title: '小祠', text: '一座無名小祠，香爐還溫著。', choices: [
      { label: '祈求平安', hint: '回復 4 命', apply: r => `回復 ${heal(r, 4)} 命。` },
      { label: '祈求財運', hint: '得到 40 銀', apply: r => { r.coins += 40; r.tally.coins += 40; return '得到 40 銀。'; } }] },
    pact: { title: '血契', text: '一紙契約浮在空中：給你一件傳說法寶，代價是一個詛咒。', choices: [
      { label: '簽下', hint: '得到傳說法寶＋隨機詛咒', can: r => offerRelics(Object.assign({}, r, { rs: r.rs }), 1, TABLE.legend).length > 0, apply: r => { const id = offerRelics(r, 1, TABLE.legend)[0]; addRelic(r, id); const curses = Object.keys(RELICS).filter(k => isCurse(k) && !r.relics[k]); const c = curses.length ? pick(r, curses) : null; if (c) addRelic(r, c); return `得到「${RELICS[id].name}」${c ? `，也背上「${RELICS[c].name}」` : ''}。`; } },
      { label: '撕掉', hint: '不冒險', apply: () => '契約化成了灰。' }] },
    dice: { title: '骰局', text: '賭徒推來兩顆骰子：「單數你拿錢，雙數我拿你的命。」', choices: [
      { label: '擲骰', hint: '一半機率得 60 銀，一半失去 3 命', can: r => r.hp > 3, apply: r => { if (next(r) < 0.5) { r.coins += 60; r.tally.coins += 60; return '單數！得到 60 銀。'; } r.hp -= 3; r.tally.hurt += 3; return '雙數，失去 3 命。'; } },
      { label: '不賭', hint: '離開', apply: () => '你搖搖頭走開。' }] },
    forge: { title: '熔爐', text: '鐵匠說可以把一件普通法寶熔掉，重鑄成更好的東西。', choices: [
      { label: '熔一件普通法寶', hint: '隨機失去一件普通法寶，換一件稀有法寶', can: r => Object.keys(r.relics).some(k => RELICS[k].rarity === 1), apply: r => { const mine = Object.keys(r.relics).filter(k => RELICS[k].rarity === 1).sort(); const lost = pick(r, mine); removeRelic(r, lost); const id = offerRelics(r, 1, { 2: 1 })[0]; if (id) addRelic(r, id); return `熔掉「${RELICS[lost].name}」，鑄成「${id ? RELICS[id].name : '一堆廢鐵'}」。`; } },
      { label: '不必了', hint: '離開', apply: () => '鐵匠聳聳肩。' }] }
  };

  // ---------- 進入節點 ----------
  function enterNode(run, lane) {
    const node = available(run).find(n => n.lane === lane);
    if (!node) return false;
    run.pos = { floor: node.floor, lane: node.lane };
    run.path.push({ act: run.act, floor: node.floor, lane: node.lane });
    const t = node.type;
    if (t === 'battle' || t === 'elite' || t === 'boss') {
      run.phase = 'battle';
      run.pending = { kind: t, battleSeed: Math.floor(next(run) * 4294967296) >>> 0 };
    } else if (t === 'shop') {
      const ids = offerRelics(run, 3, TABLE.shop);
      const items = ids.map(id => ({ kind: 'relic', id, price: Math.round(PRICE[RELICS[id].rarity] * (0.9 + next(run) * 0.2)), sold: false }));
      items.push({ kind: 'heal', price: 30, amount: 3, sold: false });
      if (Object.keys(run.relics).some(isCurse)) items.push({ kind: 'purge', price: 50, sold: false });
      run.phase = 'shop'; run.pending = { kind: 'shop', items };
    } else if (t === 'event') {
      const keys = Object.keys(EVENTS);
      run.phase = 'event'; run.pending = { kind: 'event', id: pick(run, keys), result: null };
    } else if (t === 'rest') {
      run.phase = 'rest'; run.pending = { kind: 'rest' };
    }
    return true;
  }
  function leaveNode(run) {
    run.tally.floors++;
    run.pending = null;
    run.phase = 'map';
  }
  function shopBuy(run, i) {
    if (run.phase !== 'shop') return false;
    const it = run.pending.items[i];
    if (!it || it.sold || run.coins < it.price) return false;
    if (it.kind === 'relic' && !addRelic(run, it.id)) return false;
    if (it.kind === 'heal') { if (run.hp >= run.maxHp) return false; heal(run, it.amount); }
    if (it.kind === 'purge') { const c = Object.keys(run.relics).filter(isCurse); if (!c.length) return false; removeRelic(run, c[0]); }
    run.coins -= it.price; it.sold = true;
    return true;
  }
  function eventChoices(run) {
    if (run.phase !== 'event') return [];
    return EVENTS[run.pending.id].choices.map(c => ({ label: c.label, hint: c.hint, ok: !c.can || c.can(run) }));
  }
  function eventChoose(run, i) {
    if (run.phase !== 'event' || run.pending.result) return false;
    const c = EVENTS[run.pending.id].choices[i];
    if (!c || (c.can && !c.can(run))) return false;
    run.pending.result = c.apply(run);
    if (run.hp <= 0) { run.hp = 0; run.phase = 'over'; }
    return true;
  }
  function restOptions(run) {
    const upgradable = Object.keys(run.relics).filter(k => !isCurse(k) && run.relics[k] < RELICS[k].max && k !== 'ginseng');
    return { heal: Math.ceil(run.maxHp * 0.4), temper: upgradable.length > 0 };
  }
  function restChoose(run, choice) {
    if (run.phase !== 'rest' || run.pending.result) return false;
    if (choice === 'heal') { run.pending.result = `回復 ${heal(run, restOptions(run).heal)} 命。`; return true; }
    if (choice === 'temper') {
      const ups = Object.keys(run.relics).filter(k => !isCurse(k) && run.relics[k] < RELICS[k].max && k !== 'ginseng').sort();
      if (!ups.length) return false;
      const id = pick(run, ups); addRelic(run, id);
      run.pending.result = `「${RELICS[id].name}」升到第 ${run.relics[id]} 層。`;
      return true;
    }
    return false;
  }

  // ---------- 戰鬥結束 ----------
  function finishBattle(run, battle) {
    run.tally.kills += battle.kills;
    run.tally.bestCombo = Math.max(run.tally.bestCombo, battle.bestCombo);
    if (battle.result !== 'win') { run.phase = 'over'; run.hp = Math.max(0, run.hp); run.pending = null; return; }
    const kind = run.pending.kind;
    const bonus = kind === 'boss' ? 40 : kind === 'elite' ? 20 : 10;
    const gain = Math.round(bonus * stats(run).coinMul);
    run.coins += gain; run.tally.coins += gain;
    if (kind === 'elite') run.tally.elites++;
    if (kind === 'boss') run.tally.bosses++;
    run.phase = 'reward';
    run.pending = { kind: 'reward', from: kind, bonus: gain, earned: battle.coinsEarned, offers: offerRelics(run, 3, TABLE[kind] || TABLE.battle), skipCoins: 15 };
  }
  function chooseReward(run, id) {
    if (run.phase !== 'reward') return false;
    const p = run.pending;
    if (id == null) { run.coins += p.skipCoins; run.tally.coins += p.skipCoins; }
    else { if (!p.offers.includes(id) || !addRelic(run, id)) return false; }
    const boss = p.from === 'boss';
    leaveNode(run);
    if (boss) {
      if (run.act >= ACTS) { run.phase = 'won'; return true; }
      run.act++;
      run.pos = { floor: -1, lane: 1 };
      run.map = genMap(run, run.act);
      heal(run, Math.ceil(run.maxHp * 0.3));
    }
    return true;
  }
  function score(run) {
    const t = run.tally;
    return t.floors * 100 + t.kills * 2 + t.elites * 150 + t.bosses * 500 + t.bestCombo * 5 + (run.phase === 'won' ? 2000 + run.hp * 50 : 0) + run.difficulty * t.floors * 40;
  }

  // ---------- 戰鬥 ----------
  const PATTERNS = {
    full: () => true,
    checker: (c, r) => (c + r) % 2 === 0,
    pyramid: (c, r, rows) => Math.abs(c - 6) <= r + 6 - rows + 1,
    vee: (c, r, rows) => Math.abs(c - 6) >= rows - 1 - r - 1,
    stripes: (c, r) => r % 2 === 0 || c % 3 === 0,
    diamond: (c, r, rows) => Math.abs(c - 6) + Math.abs(r - (rows - 1) / 2) <= 6.5,
    pillars: c => c % 4 !== 3,
    gate: (c, r, rows) => c < 4 || c > 8 || r < 2 || r === rows - 1
  };

  function genLayout(o, act, floor, kind) {
    const rows = Math.min(8, 3 + Math.floor(floor / 2) + act + (kind === 'elite' ? 1 : 0) - (kind === 'boss' ? 1 : 0));
    const patName = pick(o, Object.keys(PATTERNS));
    const pat = PATTERNS[patName];
    const mix = Object.assign({}, MIX[act]);
    if (kind === 'elite') { mix.gun = (mix.gun || 0) + 6; mix.shield = (mix.shield || 0) + 4; mix.stone += 6; }
    const offset = kind === 'boss' ? 3 : kind === 'elite' ? 2 : 0;
    const cells = [];
    let guns = 0;
    const gunCap = 1 + act * 2 + (kind === 'elite' ? 2 : 0);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c <= 6; c++) {
        if (!pat(c, r, rows)) continue;
        let type = weighted(o, mix);
        if (type === 'gun' && (guns >= gunCap || r < rows - 3)) type = r < rows - 3 && guns < gunCap && next(o) < 0.3 ? 'gun' : 'ink';
        if (type === 'gun') guns += c === 6 ? 1 : 2;
        cells.push({ c, r: r + offset, type });
        if (c !== 6) cells.push({ c: 12 - c, r: r + offset, type });
      }
    }
    // 至少要有能打的磚塊；鐵磚不超過四分之一
    const iron = cells.filter(b => b.type === 'iron');
    if (iron.length > cells.length / 4) iron.forEach(b => { b.type = 'stone'; });
    if (!cells.some(b => b.type !== 'iron')) cells.push({ c: 6, r: offset, type: 'ink' });
    return { pattern: patName, rows, cells };
  }

  class Battle {
    constructor(run, opts = {}) {
      const p = run.pending || { kind: 'battle', battleSeed: 1 };
      this.run = run; this.kind = p.kind; this.act = run.act; this.floor = Math.max(0, run.pos.floor);
      this.rs = p.battleSeed >>> 0 || 1;
      this.s = stats(run);
      const layout = opts.layout || genLayout(this, this.act, this.floor, this.kind);
      this.pattern = layout.pattern;
      this.time = 0; this.tick = 0; this.events = []; this.result = null;
      this.kills = 0; this.coinsEarned = 0; this.coinFrac = 0; this.bestCombo = 0; this.damage = 0;
      this.offset = 0; this.offsetTarget = 0;
      this.descendEvery = (13 - 1.6 * (this.act - 1) - 0.25 * this.floor) * this.s.descentMul;
      this.descendTimer = this.descendEvery;
      this.barrier = this.s.barrier;
      this.seal = 0; this.vampCount = 0; this.nextId = 1;
      this.paddle = { x: W / 2, w: this.s.paddleW, vx: 0 };
      this.balls = []; this.shots = []; this.bullets = [];
      this.bricks = []; this.grid = new Map(); this.slots = new Set();
      const stoneHp = this.act === 3 ? 3 : 2;
      for (const cell of layout.cells) {
        const def = BRICKS[cell.type];
        const hp = cell.type === 'stone' ? stoneHp : def.hp;
        this.addBrick(cell.c, cell.r, cell.type, hp);
        this.slots.add(cell.r * 100 + cell.c);
      }
      this.boss = null;
      if (this.kind === 'boss' || this.kind === 'elite') {
        const def = this.kind === 'boss' ? BOSSES[this.act] : Object.assign({ w: 2.4, speed: 1.4, shootEvery: 4.2, spread: 1, summonEvery: 0 }, ELITES[this.act]);
        const hpMul = [0.85, 1, 1.15][run.difficulty] || 1;
        const hp = Math.round(def.hp * hpMul);
        this.boss = { id: this.nextId++, type: 'boss', name: def.name, x: W / 2, y: TOP - 0.55, w: def.w, h: 1.1, hp, max: hp, dir: 1, speed: def.speed, shootEvery: def.shootEvery, spread: def.spread, summonEvery: def.summonEvery, shootT: def.shootEvery, summonT: def.summonEvery || 0, alive: true, flash: 0, elite: this.kind === 'elite' };
        this.bricks.push(this.boss);
      }
      this.layoutBricks();
      this.startCount = this.remaining();
      this.serve();
    }
    rand() { return next(this); }
    addBrick(c, r, type, hp) {
      const b = { id: this.nextId++, type, c, r, hp, max: hp, x: c + 0.5, y: 0, w: BRICK_W, h: BRICK_H, t: 0, ward: 0, alive: true, flash: 0 };
      if (type === 'gun') b.t = 2.5 + this.rand() * 4;
      if (type === 'regen') b.t = 6;
      this.bricks.push(b); this.grid.set(r * 100 + c, b);
      return b;
    }
    layoutBricks() { for (const b of this.bricks) if (b.type !== 'boss') b.y = TOP - b.r * PITCH - PITCH / 2 - this.offset; }
    emit(type, data) { this.events.push(Object.assign({ type }, data)); }
    serve() {
      this.balls.push({ x: this.paddle.x, y: PADDLE_Y + PADDLE_H / 2 + BALL_R, vx: 0, vy: 0, stuck: true, off: 0, combo: 0, pierce: this.s.pierce, id: this.nextId++ });
    }
    get speed() { return BASE_SPEED * (1 + Math.min(0.25, this.time / 120)); }
    alive() { return this.bricks.filter(b => b.alive); }
    remaining() { return this.bricks.filter(b => b.alive && b.type !== 'iron').length; }
    shielded(b) {
      if (b.type === 'shield' || b.type === 'boss') return false;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = this.grid.get((b.r + dr) * 100 + b.c + dc);
        if (n && n.alive && n.type === 'shield') return true;
      }
      return false;
    }
    // 盾磚給鄰居一層護罩：擋下一次傷害，WARD_TIME 秒後才會重新張開
    warded(b) { return b.ward <= 0 && this.shielded(b); }
    hurtPlayer(n, why) {
      this.run.hp -= n; this.run.tally.hurt += n; this.emit('hurt', { n, why });
      if (why === 'breach') this.run.tally.breaches++;
      if (this.run.hp <= 0) {
        if (this.run.relics.phoenix) { removeRelic(this.run, 'phoenix'); this.run.hp = Math.min(this.run.maxHp, 5); this.emit('phoenix', {}); }
        else { this.run.hp = 0; this.result = 'lose'; this.emit('lose', {}); }
      }
    }
    gainCoins(n, x, y) {
      this.coinFrac += n * this.s.coinMul;
      const whole = Math.floor(this.coinFrac);
      if (whole > 0) { this.coinFrac -= whole; this.run.coins += whole; this.run.tally.coins += whole; this.coinsEarned += whole; this.emit('coin', { n: whole, x, y }); }
    }
    damageBrick(b, dmg, source, ball) {
      if (!b.alive || b.type === 'iron') { if (b.alive) this.emit('clink', { x: b.x, y: b.y }); return false; }
      if ((source === 'ball' || source === 'chain' || source === 'shot' || source === 'quake') && this.warded(b)) { b.ward = WARD_TIME; this.emit('blocked', { id: b.id, x: b.x, y: b.y }); return false; }
      const dealt = Math.min(b.hp, dmg);
      b.hp -= dmg; b.flash = 1; this.damage += dealt;
      if (source === 'ball' || source === 'shot' || source === 'chain') this.seal = Math.min(1, this.seal + 0.045 * dealt * this.s.sealRate);
      this.emit('hit', { id: b.id, x: b.x, y: b.y, dmg, source });
      if (b.hp <= 0) { this.kill(b, source); return true; }
      return false;
    }
    kill(b, source) {
      b.alive = false; b.hp = 0;
      if (b.type !== 'boss') this.grid.delete(b.r * 100 + b.c);
      this.kills++;
      this.emit('kill', { id: b.id, x: b.x, y: b.y, kind: b.type, source });
      if (b.type !== 'boss') this.gainCoins(BRICKS[b.type].coin, b.x, b.y);
      if (this.s.vampEvery) { this.vampCount++; if (this.vampCount >= this.s.vampEvery) { this.vampCount = 0; if (heal(this.run, 1)) this.emit('heal', { n: 1 }); } }
      for (let i = 0; i < this.s.shrapnel; i++) this.shots.push({ x: b.x + (i - (this.s.shrapnel - 1) / 2) * 0.25, y: b.y, vy: 13, dmg: 1, kind: 'shrapnel' });
      if (b.type === 'bomb') {
        this.emit('boom', { x: b.x, y: b.y });
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          const n = this.grid.get((b.r + dr) * 100 + b.c + dc);
          if (n && n.alive) this.damageBrick(n, 2, 'bomb');
        }
      }
      if (b.type === 'boss') {
        this.emit('bossDown', { x: b.x, y: b.y, name: b.name });
        // 首領倒下，殘陣潰散
        if (!b.elite) for (const o of this.bricks) if (o.alive) { o.alive = false; if (o.type !== 'boss') this.grid.delete(o.r * 100 + o.c); this.emit('kill', { id: o.id, x: o.x, y: o.y, kind: o.type, source: 'rout' }); }
      }
    }
    useSeal() {
      if (this.seal < 1 || this.result) return false;
      this.seal = 0;
      const center = Math.max(0, Math.min(W - 1, Math.floor(this.paddle.x)));
      const half = (this.s.sealCols - 1) / 2;
      const lo = center - half, hi = center + half + 1;
      this.emit('seal', { lo, hi });
      const targets = this.bricks.filter(b => b.alive && b.x + b.w / 2 > lo && b.x - b.w / 2 < hi).sort((a, b) => a.y - b.y);
      for (const b of targets) this.damageBrick(b, this.s.sealDmg, 'seal');
      this.bullets = this.bullets.filter(u => !(u.x > lo && u.x < hi));
      return true;
    }
    launch() {
      let launched = false;
      for (const b of this.balls) {
        if (!b.stuck) continue;
        const off = b.off / (this.paddle.w / 2);
        const ang = (Math.abs(off) < 0.05 ? 0.18 : off * 1.0);
        this.setDir(b, ang);
        b.stuck = false; launched = true;
        if (this.s.twin && this.balls.length < MAX_BALLS) {
          const t = { x: b.x, y: b.y, vx: 0, vy: 0, stuck: false, off: 0, combo: 0, pierce: this.s.pierce, id: this.nextId++ };
          this.setDir(t, -ang); this.balls.push(t);
        }
      }
      if (launched) this.emit('launch', {});
      return launched;
    }
    setDir(b, ang) { const s = this.speed; b.vx = Math.sin(ang) * s; b.vy = Math.cos(ang) * s; }
    normalize(b) {
      const s = this.speed;
      let m = Math.hypot(b.vx, b.vy) || 1;
      b.vx = b.vx / m * s; b.vy = b.vy / m * s;
      const minVy = 0.28 * s;
      if (Math.abs(b.vy) < minVy) { b.vy = (b.vy < 0 ? -1 : 1) * minVy; b.vx = Math.sign(b.vx || 1) * Math.sqrt(s * s - minVy * minVy); }
    }
    step(input = {}) {
      this.events = [];
      if (this.result) return;
      const dt = DT;
      this.tick++; this.time += dt;
      // 板子
      const p = this.paddle, half = p.w / 2;
      const prevX = p.x;
      if (typeof input.x === 'number' && isFinite(input.x)) {
        const d = input.x - p.x, maxStep = 34 * dt;
        p.x += Math.max(-maxStep, Math.min(maxStep, d));
      } else if (input.dir) p.x += Math.sign(input.dir) * 17 * dt;
      p.x = Math.max(half, Math.min(W - half, p.x));
      p.vx = (p.x - prevX) / dt;
      if (input.launch) this.launch();
      if (input.seal) this.useSeal();
      // 墨陣下壓
      this.descendTimer -= dt;
      // 殘陣：剩下不到兩成時，墨陣加速壓下來，免得最後幾塊磚拖太久
      if (this.remaining() <= Math.max(4, this.startCount * 0.2)) this.descendTimer -= dt;
      if (this.descendTimer <= 0) { this.descendTimer += this.descendEvery; this.offsetTarget += PITCH; this.emit('descend', {}); }
      if (this.offset < this.offsetTarget) { this.offset = Math.min(this.offsetTarget, this.offset + 1.6 * dt); this.layoutBricks(); }
      const breached = this.bricks.filter(b => b.alive && b.type !== 'boss' && b.y - b.h / 2 < BREACH_Y);
      if (breached.length) {
        for (const b of breached) { b.alive = false; this.grid.delete(b.r * 100 + b.c); this.emit('breachBrick', { id: b.id, x: b.x, y: b.y }); }
        this.hurtPlayer(2, 'breach');
        if (this.result) return;
      }
      // 磚塊的行為
      for (const b of this.bricks) {
        if (!b.alive) continue;
        if (b.flash > 0) b.flash = Math.max(0, b.flash - dt * 5);
        if (b.ward > 0) b.ward -= dt;
        if (b.type === 'gun') {
          b.t -= dt;
          if (b.t <= 0) { b.t = (5.5 + this.rand() * 3) / this.s.gunMul; this.bullets.push({ x: b.x, y: b.y - b.h / 2, vy: -5.2 }); this.emit('fire', { id: b.id, x: b.x, y: b.y }); }
        } else if (b.type === 'regen') {
          b.t -= dt;
          if (b.t <= 0) {
            b.t = 6;
            const empty = [];
            for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
              const k = (b.r + dr) * 100 + b.c + dc;
              if ((dr || dc) && this.slots.has(k) && !this.grid.has(k)) empty.push(k);
            }
            if (empty.length) {
              const k = empty[Math.floor(this.rand() * empty.length)];
              const nb = this.addBrick(k % 100, Math.floor(k / 100), 'ink', 1); this.layoutBricks();
              if (nb.y - nb.h / 2 < BREACH_Y + 0.3) { nb.alive = false; this.grid.delete(k); }
              else this.emit('regen', { id: nb.id, x: nb.x, y: nb.y, from: b.id });
            }
          }
        } else if (b.type === 'boss') this.stepBoss(b, dt);
      }
      // 球
      const hits = [];
      for (const ball of this.balls) this.stepBall(ball, dt);
      this.balls = this.balls.filter(b => !b.lost);
      if (!this.balls.length && !this.result) {
        this.run.tally.drops++;
        this.emit('drop', {});
        this.hurtPlayer(this.s.dropCost, 'drop');
        if (this.result) return;
        this.serve();
      }
      // 玩家射擊（碎片、反射）
      for (const s of this.shots) {
        s.y += s.vy * dt;
        if (s.y > H) { s.dead = true; continue; }
        for (const b of this.bricks) {
          if (!b.alive) continue;
          if (Math.abs(s.x - b.x) < b.w / 2 + 0.08 && Math.abs(s.y - b.y) < b.h / 2 + 0.08) { this.damageBrick(b, s.dmg, 'shot'); s.dead = true; break; }
        }
      }
      this.shots = this.shots.filter(s => !s.dead);
      // 墨彈
      for (const u of this.bullets) {
        u.y += u.vy * dt;
        if (u.y < -0.5) { u.dead = true; continue; }
        if (Math.abs(u.y - PADDLE_Y) < PADDLE_H / 2 + 0.12 && Math.abs(u.x - p.x) < half + 0.12) {
          u.dead = true;
          if (this.s.mirror) { this.shots.push({ x: u.x, y: PADDLE_Y + 0.4, vy: 14, dmg: 2, kind: 'mirror' }); this.emit('reflect', { x: u.x }); }
          else { this.hurtPlayer(1, 'bullet'); if (this.result) return; }
        }
      }
      this.bullets = this.bullets.filter(u => !u.dead);
      // 勝利
      if (this.remaining() === 0) { this.result = 'win'; this.emit('win', {}); }
      void hits;
    }
    stepBoss(b, dt) {
      const phase2 = b.hp < b.max / 2;
      const sp = b.speed * (phase2 ? 1.45 : 1);
      b.x += b.dir * sp * dt;
      if (b.x + b.w / 2 > W - 0.2) { b.x = W - 0.2 - b.w / 2; b.dir = -1; }
      if (b.x - b.w / 2 < 0.2) { b.x = 0.2 + b.w / 2; b.dir = 1; }
      b.shootT -= dt;
      if (b.shootT <= 0) {
        b.shootT = b.shootEvery * (phase2 ? 0.8 : 1) / this.s.gunMul;
        const n = b.spread + (phase2 && !b.elite ? 1 : 0);
        for (let i = 0; i < n; i++) this.bullets.push({ x: b.x + (i - (n - 1) / 2) * 0.9, y: b.y - b.h / 2, vy: -5.6 - (i % 2) * 0.6 });
        this.emit('fire', { id: b.id, x: b.x, y: b.y, boss: true });
      }
      if (b.summonEvery) {
        b.summonT -= dt;
        if (b.summonT <= 0) {
          b.summonT = b.summonEvery * (phase2 ? 0.7 : 1);
          const free = [...this.slots].filter(k => !this.grid.has(k));
          const made = [];
          for (let i = 0; i < 5 && free.length; i++) {
            const k = free.splice(Math.floor(this.rand() * free.length), 1)[0];
            const nb = this.addBrick(k % 100, Math.floor(k / 100), this.act >= 3 && this.rand() < 0.35 ? 'shield' : 'ink', this.act >= 3 ? 2 : 1);
            made.push(nb);
          }
          this.layoutBricks();
          for (const nb of made) { if (nb.y - nb.h / 2 < BREACH_Y + 0.3) { nb.alive = false; this.grid.delete(nb.r * 100 + nb.c); } else this.emit('regen', { id: nb.id, x: nb.x, y: nb.y, from: b.id }); }
          this.emit('summon', { n: made.length });
        }
      }
    }
    stepBall(ball, dt) {
      const p = this.paddle, half = p.w / 2;
      if (ball.stuck) { ball.off = Math.max(-half * 0.9, Math.min(half * 0.9, ball.off)); ball.x = p.x + ball.off; ball.y = PADDLE_Y + PADDLE_H / 2 + BALL_R; return; }
      // 分兩半步移動，避免穿牆
      for (let k = 0; k < 2; k++) {
        ball.x += ball.vx * dt / 2; ball.y += ball.vy * dt / 2;
        if (ball.x < BALL_R) { ball.x = BALL_R; ball.vx = Math.abs(ball.vx); this.emit('wall', {}); }
        if (ball.x > W - BALL_R) { ball.x = W - BALL_R; ball.vx = -Math.abs(ball.vx); this.emit('wall', {}); }
        if (ball.y > H - BALL_R) { ball.y = H - BALL_R; ball.vy = -Math.abs(ball.vy); this.emit('wall', {}); }
        // 板子
        const top = PADDLE_Y + PADDLE_H / 2;
        if (ball.vy < 0 && ball.y - BALL_R <= top && ball.y >= PADDLE_Y - PADDLE_H && Math.abs(ball.x - p.x) <= half + BALL_R) {
          this.paddleHit(ball);
          if (ball.stuck) return;
          continue;
        }
        // 底線
        if (ball.y < 0.45 && ball.vy < 0 && this.barrier > 0) { this.barrier--; ball.y = 0.45; ball.vy = Math.abs(ball.vy); this.emit('barrier', { x: ball.x, left: this.barrier }); }
        if (ball.y < -BALL_R) { ball.lost = true; return; }
        // 磚塊：找重疊最深的一塊
        let best = null, bestPen = 0, bestNx = 0, bestNy = 0;
        for (const b of this.bricks) {
          if (!b.alive) continue;
          const hw = b.w / 2, hh = b.h / 2;
          const dx = ball.x - b.x, dy = ball.y - b.y;
          if (Math.abs(dx) > hw + BALL_R || Math.abs(dy) > hh + BALL_R) continue;
          const cx = Math.max(-hw, Math.min(hw, dx)), cy = Math.max(-hh, Math.min(hh, dy));
          const ex = dx - cx, ey = dy - cy, d2 = ex * ex + ey * ey;
          if (d2 > BALL_R * BALL_R) continue;
          let nx, ny, pen;
          if (d2 > 1e-9) { const d = Math.sqrt(d2); nx = ex / d; ny = ey / d; pen = BALL_R - d; }
          else { // 球心在磚內：取最近的邊
            const px = hw - Math.abs(dx), py = hh - Math.abs(dy);
            if (px < py) { nx = Math.sign(dx) || 1; ny = 0; pen = px + BALL_R; } else { nx = 0; ny = Math.sign(dy) || 1; pen = py + BALL_R; }
          }
          if (!best || pen > bestPen) { best = b; bestPen = pen; bestNx = nx; bestNy = ny; }
        }
        if (best) this.brickHit(ball, best, bestNx, bestNy, bestPen);
      }
    }
    paddleHit(ball) {
      const p = this.paddle, half = p.w / 2;
      const top = PADDLE_Y + PADDLE_H / 2;
      const off = Math.max(-1, Math.min(1, (ball.x - p.x) / half));
      ball.y = top + BALL_R;
      this.bestCombo = Math.max(this.bestCombo, ball.combo);
      ball.combo = 0; ball.pierce = this.s.pierce;
      this.emit('paddle', { x: ball.x, off });
      if (this.s.magnet) { ball.stuck = true; ball.off = ball.x - p.x; ball.vx = ball.vy = 0; }
      else this.setDir(ball, off * 1.05 + p.vx * 0.004);
      if (!ball.stuck) this.normalize(ball);
      if (this.s.splitP && this.balls.length < MAX_BALLS && this.rand() < this.s.splitP) {
        const nb = { x: ball.x, y: ball.y, vx: 0, vy: 0, stuck: false, off: 0, combo: 0, pierce: this.s.pierce, id: this.nextId++ };
        this.setDir(nb, -off * 0.8 + (off >= 0 ? -0.35 : 0.35)); this.balls.push(nb);
        this.emit('split', { x: ball.x });
      }
      if (this.s.quake) {
        let lowest = -1;
        for (const b of this.bricks) if (b.alive && b.type !== 'boss' && b.type !== 'iron') lowest = Math.max(lowest, b.r);
        if (lowest >= 0) { this.emit('quake', { row: lowest }); for (const b of this.bricks.slice()) if (b.alive && b.type !== 'boss' && b.r === lowest) this.damageBrick(b, 1, 'quake'); }
      }
    }
    brickHit(ball, b, nx, ny, pen) {
      const comboBonus = this.s.comboEvery ? Math.min(3, Math.floor(ball.combo / this.s.comboEvery)) : 0;
      const dmg = this.s.dmg + comboBonus;
      const passive = b.type === 'iron' || this.warded(b);
      const willKill = !passive && b.hp <= dmg;
      if (willKill && ball.pierce > 0 && b.type !== 'boss') ball.pierce--;
      else {
        ball.x += nx * pen; ball.y += ny * pen;
        if (Math.abs(nx) > Math.abs(ny)) ball.vx = Math.abs(ball.vx) * Math.sign(nx);
        else ball.vy = Math.abs(ball.vy) * Math.sign(ny);
        // 首領會移動：把它的速度帶給球
        if (b.type === 'boss') ball.vx += b.dir * b.speed * 0.3;
        this.normalize(ball);
      }
      if (b.type === 'iron') { this.emit('clink', { x: b.x, y: b.y }); return; }
      ball.combo++;
      if (ball.combo > 0 && ball.combo % 10 === 0) { this.gainCoins(1, b.x, b.y); this.emit('combo', { n: ball.combo, x: b.x, y: b.y }); }
      this.bestCombo = Math.max(this.bestCombo, ball.combo);
      this.damageBrick(b, dmg, 'ball', ball);
      if (this.s.chainP && !passive && this.rand() < this.s.chainP) {
        const near = this.bricks.filter(o => o.alive && o !== b && o.type !== 'iron' && Math.hypot(o.x - b.x, o.y - b.y) < 2.6);
        if (near.length) { const t = near[Math.floor(this.rand() * near.length)]; this.emit('chain', { x1: b.x, y1: b.y, x2: t.x, y2: t.y }); this.damageBrick(t, 1, 'chain'); }
      }
    }
    snapshot() {
      return { time: this.time, offset: this.offset, seal: this.seal, barrier: this.barrier, paddle: { ...this.paddle }, balls: this.balls.map(b => ({ ...b })), bricks: this.bricks.filter(b => b.alive).map(b => ({ id: b.id, type: b.type, x: b.x, y: b.y, w: b.w, h: b.h, hp: b.hp, max: b.max })), bullets: this.bullets.length, result: this.result };
    }
  }

  // ---------- 自動玩家（測試與平衡模擬用） ----------
  function autopilot(battle) {
    const p = battle.paddle;
    let target = null, best = Infinity;
    for (const b of battle.balls) {
      if (b.stuck) continue;
      if (b.vy < 0) { const t = (b.y - PADDLE_Y) / -b.vy; if (t < best) { best = t; target = b; } }
    }
    let x = W / 2;
    const threat = battle.bullets.filter(u => u.y < 4.5 && u.y > PADDLE_Y - 0.3 && Math.abs(u.x - p.x) < p.w / 2 + 0.4)[0];
    if (threat && (!target || best > 0.9)) {
      x = threat.x < p.x ? threat.x + p.w / 2 + 0.7 : threat.x - p.w / 2 - 0.7;
    } else if (target) {
      // 預測落點（含牆面反彈）
      let px = target.x + target.vx * best;
      const span = W - 2 * BALL_R;
      px -= BALL_R; px = ((px % (2 * span)) + 2 * span) % (2 * span); if (px > span) px = 2 * span - px; px += BALL_R;
      // 瞄準：挑一塊最低、沒有護罩的磚，算出需要的反彈角，再把板子偏過去
      const alive = battle.bricks.filter(b => b.alive && b.type !== 'iron' && !battle.warded(b));
      let aim = 0;
      if (alive.length) {
        const goal = alive.reduce((g, b) => (b.type === 'boss' ? 1 : 0) + b.y + Math.abs(b.x - px) * 0.35 < (g.type === 'boss' ? 1 : 0) + g.y + Math.abs(g.x - px) * 0.35 ? b : g);
        aim = Math.max(-0.85, Math.min(0.85, Math.atan2(goal.x - px, goal.y - PADDLE_Y) / 1.05));
      }
      x = px - aim * (p.w / 2) * 0.9;
    } else x = p.x;
    const stuck = battle.balls.some(b => b.stuck);
    return { x, launch: stuck && battle.tick % 40 === 0, seal: battle.seal >= 1 };
  }
  function simulateBattle(run, maxSeconds = 300, pilot = autopilot) {
    const b = new Battle(run);
    const limit = Math.round(maxSeconds / DT);
    for (let i = 0; i < limit && !b.result; i++) b.step(pilot(b));
    if (!b.result) { b.result = 'lose'; run.hp = 0; }
    finishBattle(run, b);
    return b;
  }

  return {
    W, H, PITCH, WARD_TIME, TOP, PADDLE_Y, PADDLE_H, BREACH_Y, BALL_R, BRICK_W, BRICK_H, DT, FLOORS, LANES, ACTS, MAX_BALLS,
    RELICS, BRICKS, BOSSES, ELITES, EVENTS, DIFFICULTY, NODE_NAMES, PATTERNS, PRICE,
    next, hashSeed, stats, genMap, genLayout, available, newRun, addRelic, removeRelic, offerRelics,
    enterNode, leaveNode, shopBuy, eventChoices, eventChoose, restOptions, restChoose,
    finishBattle, chooseReward, score, isCurse, Battle, autopilot, simulateBattle
  };
});
