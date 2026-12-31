'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const P = require('../pozhen-engine.js');
const html = fs.readFileSync(path.join(__dirname, '..', 'pozhen.html'), 'utf8');

// 用指定的磚塊排出一場戰鬥，方便精準測試
function battleWith(cells, opts = {}) {
  const run = P.newRun({ seed: opts.seed || 5, difficulty: opts.difficulty ?? 1 });
  Object.assign(run.relics, opts.relics || {});
  run.phase = 'battle'; run.pos = { floor: 0, lane: 1 }; run.pending = { kind: opts.kind || 'battle', battleSeed: 9 };
  const b = new P.Battle(run, { layout: { pattern: 'test', rows: 1, cells } });
  return { run, b };
}
const ballAt = (b, x, y, vx, vy) => { const ball = b.balls[0]; Object.assign(ball, { x, y, vx, vy, stuck: false }); return ball; };

test('page is local, full-screen 朱墨 and its module script compiles', () => {
  assert.match(html, /href="shared\/fu\.css"/);
  assert.match(html, /<body class="fu-app/);
  assert.match(html, /<main class="fu-stage"><canvas id="stage"/);
  assert.match(html, /"three":"\.\/vendor\/three\/three\.module\.min\.js"/);
  assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/);
  assert.doesNotMatch(html, /fetch\(|WebSocket/);
  const mod = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '');
  assert.doesNotThrow(() => new vm.Script(mod));
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), /href="pozhen\.html"/);
});

test('runs are reproducible from a seed', () => {
  const a = P.newRun({ seed: 42 }), b = P.newRun({ seed: 42 });
  assert.deepEqual(a.map, b.map);
  P.enterNode(a, 0); P.enterNode(b, 0);
  const ba = new P.Battle(a), bb = new P.Battle(b);
  for (let i = 0; i < 600; i++) { ba.step(P.autopilot(ba)); bb.step(P.autopilot(bb)); }
  assert.deepEqual(ba.snapshot(), bb.snapshot());
  assert.notDeepEqual(P.newRun({ seed: 43 }).map, a.map);
});

test('every act map is a 7-floor branching path with a shop on floor 4, a rest before the boss and a single boss', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const run = P.newRun({ seed });
    for (const act of [1, 2, 3]) {
      const map = P.genMap(run, act);
      assert.equal(map.floors.length, P.FLOORS);
      assert.ok(map.floors[0].every(n => n.type === 'battle'));
      assert.ok(map.floors[3].some(n => n.type === 'shop'));
      assert.ok(map.floors[5].some(n => n.type === 'rest'));
      assert.deepEqual(map.floors[6].map(n => n.type), ['boss']);
      assert.ok(map.floors[1].every(n => n.type !== 'elite'), 'no elite right after the first fight');
    }
  }
});

test('the player may only move to adjacent lanes, and every path reaches the boss', () => {
  const run = P.newRun({ seed: 7 });
  assert.equal(P.available(run).length, 3);
  run.map.floors[0].forEach(n => { n.type = 'rest'; });
  run.map.floors[1].forEach(n => { n.type = 'rest'; });
  assert.ok(P.enterNode(run, 0));
  assert.equal(run.phase, 'rest');
  assert.equal(P.available(run).length, 0, 'cannot move while resolving a node');
  P.restChoose(run, 'heal'); P.leaveNode(run);
  assert.deepEqual(P.available(run).map(n => n.lane), [0, 1]);
  assert.equal(P.enterNode(run, 2), false);
  run.pos = { floor: 5, lane: 0 }; run.phase = 'map';
  assert.deepEqual(P.available(run).map(n => n.type), ['boss']);
});

test('paddle bounce angle follows where the ball lands on the paddle', () => {
  const { b } = battleWith([{ c: 0, r: 0, type: 'iron' }, { c: 12, r: 0, type: 'ink' }]);
  const px = b.paddle.x, top = P.PADDLE_Y + P.PADDLE_H / 2;
  const centre = ballAt(b, px, top + P.BALL_R + 0.05, 0, -10);
  b.step({ x: px }); assert.ok(centre.vy > 0); assert.ok(Math.abs(centre.vx) < 0.5);
  const right = ballAt(b, px + b.paddle.w * 0.45, top + P.BALL_R + 0.05, 0, -10);
  b.step({ x: px }); assert.ok(right.vy > 0 && right.vx > 5, 'outer edge sends the ball sharply right');
  const left = ballAt(b, px - b.paddle.w * 0.45, top + P.BALL_R + 0.05, 0, -10);
  b.step({ x: px }); assert.ok(left.vx < -5);
  assert.ok(Math.abs(Math.hypot(left.vx, left.vy) - b.speed) < 1e-6, 'speed is preserved');
});

test('balls bounce off walls and bricks, and a broken brick pays its coins', () => {
  const { run, b } = battleWith([{ c: 6, r: 0, type: 'gold' }, { c: 0, r: 0, type: 'ink' }]);
  const gold = b.bricks.find(x => x.type === 'gold');
  const ball = ballAt(b, gold.x, gold.y - 1, 0, 10);
  for (let i = 0; i < 30 && gold.alive; i++) b.step({ x: 3 });
  assert.equal(gold.alive, false);
  assert.ok(ball.vy < 0, 'reflected downward');
  assert.equal(run.coins, 6);
  ballAt(b, 0.25, 8, -10, 3); b.step({ x: 3 }); assert.ok(b.balls[0].vx > 0);
});

test('vertical speed never collapses into a horizontal loop', () => {
  const { b } = battleWith([{ c: 6, r: 0, type: 'iron' }, { c: 0, r: 0, type: 'ink' }]);
  const ball = ballAt(b, 3, 8, 10, 0.1);
  b.normalize(ball);
  assert.ok(Math.abs(ball.vy) >= 0.28 * b.speed - 1e-9);
});

test('shield bricks ward their neighbours for one hit, then the ward recharges; seals and bombs ignore it', () => {
  const { b } = battleWith([{ c: 5, r: 0, type: 'shield' }, { c: 6, r: 0, type: 'ink' }, { c: 9, r: 0, type: 'ink' }]);
  const inner = b.bricks.find(x => x.c === 6);
  assert.equal(b.warded(inner), true);
  assert.equal(b.damageBrick(inner, 1, 'ball'), false);
  assert.ok(inner.alive && inner.ward > 0 && !b.warded(inner), 'ward is spent');
  for (let i = 0; i < Math.ceil(P.WARD_TIME / P.DT) + 2; i++) b.step({ x: 1 });
  assert.equal(b.warded(inner), true, 'ward recharged');
  b.damageBrick(inner, 3, 'seal');
  assert.equal(inner.alive, false);
});

test('bombs chain into neighbouring bombs', () => {
  const { b } = battleWith([{ c: 3, r: 0, type: 'bomb' }, { c: 4, r: 0, type: 'bomb' }, { c: 5, r: 0, type: 'stone' }, { c: 10, r: 0, type: 'ink' }]);
  b.damageBrick(b.bricks[0], 1, 'ball');
  assert.equal(b.bricks.filter(x => x.alive).length, 1, 'both bombs and the stone are gone');
  assert.equal(b.events.filter(e => e.type === 'boom').length, 2);
});

test('the formation descends on a timer and a breach costs two lives', () => {
  const { run, b } = battleWith([{ c: 6, r: 20, type: 'ink' }, { c: 0, r: 0, type: 'ink' }]);
  const hp = run.hp;
  const low = b.bricks[0];
  assert.ok(low.y - low.h / 2 >= P.BREACH_Y, 'starts above the line');
  const y0 = low.y;
  for (let i = 0; i < Math.ceil((b.descendEvery + 1) / P.DT); i++) { b.step({ x: 1 }); if (!low.alive) break; }
  assert.ok(!low.alive || low.y < y0);
  assert.equal(low.alive, false, 'the low brick breached');
  assert.equal(run.hp, hp - 2);
  assert.equal(run.tally.breaches, 1);
});

test('dropping every ball costs lives and re-serves; a barrier saves it first', () => {
  const { run, b } = battleWith([{ c: 6, r: 0, type: 'ink' }], { relics: { barrier: 1 } });
  b.barrier = P.stats(run).barrier;
  const hp = run.hp;
  ballAt(b, 10, 0.6, 0, -10); b.paddle.x = 2;
  for (let i = 0; i < 10; i++) b.step({ x: 2 });
  assert.equal(b.barrier, 0); assert.equal(run.hp, hp); assert.ok(b.balls[0].vy > 0);
  ballAt(b, 10, 0.6, 0, -10);
  for (let i = 0; i < 20; i++) b.step({ x: 2 });
  assert.equal(run.hp, hp - 2);
  assert.ok(b.balls.length === 1 && b.balls[0].stuck, 'a fresh ball waits on the paddle');
});

test('ink bullets hurt the paddle, but the mirror relic reflects them as shots', () => {
  const { run, b } = battleWith([{ c: 6, r: 0, type: 'ink' }]);
  const hp = run.hp;
  b.bullets.push({ x: b.paddle.x, y: P.PADDLE_Y + 0.3, vy: -5 });
  for (let i = 0; i < 20; i++) b.step({ x: b.paddle.x });
  assert.equal(run.hp, hp - 1);
  const m = battleWith([{ c: 6, r: 0, type: 'ink' }], { relics: { mirror: 1 } });
  const hp2 = m.run.hp;
  m.b.bullets.push({ x: m.b.paddle.x, y: P.PADDLE_Y + 0.3, vy: -5 });
  for (let i = 0; i < 20; i++) m.b.step({ x: m.b.paddle.x });
  assert.equal(m.run.hp, hp2);
  assert.equal(m.b.shots.length, 1);
});

test('the seal charges from hits and blasts its column (three with 三連印)', () => {
  const cells = [3, 4, 5, 6, 7].map(c => ({ c, r: 0, type: 'stone' }));
  const { b } = battleWith(cells);
  assert.equal(b.useSeal(), false, 'needs a full charge');
  b.seal = 1; b.paddle.x = 5.5;
  assert.equal(b.useSeal(), true);
  assert.deepEqual(b.bricks.filter(x => !x.alive).map(x => x.c), [5]);
  const t = battleWith(cells, { relics: { triple: 1 } });
  t.b.seal = 1; t.b.paddle.x = 5.5; t.b.useSeal();
  assert.deepEqual(t.b.bricks.filter(x => !x.alive).map(x => x.c).sort(), [4, 5, 6]);
  const c = battleWith([{ c: 6, r: 0, type: 'stone' }, { c: 1, r: 0, type: 'ink' }]);
  c.b.damageBrick(c.b.bricks[0], 1, 'ball');
  assert.ok(c.b.seal > 0);
});

test('relics change the derived stats they promise', () => {
  const base = P.stats(P.newRun({ seed: 1 }));
  const run = P.newRun({ seed: 1 });
  for (const id of ['wide', 'ember', 'weight', 'toad', 'greed', 'triple', 'c_crack']) P.addRelic(run, id);
  const s = P.stats(run);
  assert.ok(Math.abs(s.paddleW - base.paddleW * 1.2 * 0.85) < 1e-9);
  assert.equal(s.dmg, 2);
  assert.ok(Math.abs(s.descentMul - 1.2 * 0.85) < 1e-9);
  assert.ok(Math.abs(s.coinMul - 1.4 * 2) < 1e-9);
  assert.equal(s.sealCols, 3);
  const hp = run.maxHp; P.addRelic(run, 'ginseng'); assert.equal(run.maxHp, hp + 2);
  assert.equal(P.addRelic(run, 'greed'), false, 'max stacks respected');
});

test('pierce lets a killing ball pass through, split and twin add balls', () => {
  const { b } = battleWith([{ c: 6, r: 0, type: 'ink' }, { c: 0, r: 0, type: 'ink' }], { relics: { pierce: 1 } });
  const brick = b.bricks[0];
  const ball = ballAt(b, brick.x, brick.y - 0.6, 0, 10);
  for (let i = 0; i < 20 && brick.alive; i++) b.step({ x: 2 });
  assert.equal(brick.alive, false); assert.ok(ball.vy > 0, 'kept flying up'); assert.equal(ball.pierce, 1);
  const t = battleWith([{ c: 6, r: 0, type: 'ink' }], { relics: { twin: 1 } });
  t.b.launch(); assert.equal(t.b.balls.length, 2);
});

test('elite and boss fights bring a moving armoured leader; killing the boss routs the formation', () => {
  const run = P.newRun({ seed: 3 }); run.phase = 'battle'; run.pos = { floor: 6, lane: 1 }; run.pending = { kind: 'boss', battleSeed: 11 };
  const b = new P.Battle(run);
  assert.ok(b.boss && b.boss.name === P.BOSSES[1].name);
  const x0 = b.boss.x; for (let i = 0; i < 60; i++) b.step({ x: 3 }); assert.notEqual(b.boss.x, x0);
  b.damageBrick(b.boss, 999, 'seal');
  assert.equal(b.remaining(), 0);
  b.step({}); assert.equal(b.result, 'win');
});

test('shop, events and the rest spot change the run as described', () => {
  const run = P.newRun({ seed: 9 });
  run.map.floors[0][0].type = 'shop'; run.coins = 500; run.hp = 5;
  P.enterNode(run, 0);
  const items = run.pending.items;
  assert.equal(items.filter(i => i.kind === 'relic').length, 3);
  const heal = items.findIndex(i => i.kind === 'heal');
  assert.ok(P.shopBuy(run, heal)); assert.equal(run.hp, 8); assert.equal(P.shopBuy(run, heal), false, 'sold out');
  assert.ok(P.shopBuy(run, 0)); assert.equal(run.coins, 500 - 30 - items[0].price); assert.ok(run.relics[items[0].id]);
  P.leaveNode(run);
  run.phase = 'event'; run.pending = { kind: 'event', id: 'shrine', result: null };
  assert.ok(P.eventChoose(run, 1)); assert.equal(run.coins, 500 - 30 - items[0].price + 40);
  assert.equal(P.eventChoose(run, 0), false, 'one choice per event');
  run.phase = 'event'; run.pending = { kind: 'event', id: 'pact', result: null };
  P.eventChoose(run, 0);
  assert.ok(Object.keys(run.relics).some(P.isCurse)); assert.ok(Object.keys(run.relics).some(k => P.RELICS[k].rarity === 3));
  run.phase = 'rest'; run.pending = { kind: 'rest' }; run.hp = 1;
  assert.ok(P.restChoose(run, 'heal')); assert.equal(run.hp, 1 + Math.ceil(run.maxHp * 0.4));
});

test('winning a boss fight moves to the next act, and the third boss wins the run', () => {
  const run = P.newRun({ seed: 12 });
  for (const act of [1, 2, 3]) {
    assert.equal(run.act, act);
    run.pos = { floor: 5, lane: 1 }; run.phase = 'map';
    assert.ok(P.enterNode(run, 1)); assert.equal(run.pending.kind, 'boss');
    P.finishBattle(run, { result: 'win', kills: 10, bestCombo: 3, coinsEarned: 5 });
    assert.equal(run.phase, 'reward'); assert.ok(run.pending.offers.length >= 1);
    P.chooseReward(run, run.pending.offers[0]);
  }
  assert.equal(run.phase, 'won'); assert.equal(run.tally.bosses, 3);
  assert.ok(P.score(run) > 2000);
  const lost = P.newRun({ seed: 12 }); P.enterNode(lost, 1);
  P.finishBattle(lost, { result: 'lose', kills: 3, bestCombo: 0 });
  assert.equal(lost.phase, 'over');
});

test('a run survives a JSON round trip (save and continue)', () => {
  const run = P.newRun({ seed: 77 });
  P.enterNode(run, 1);
  const copy = JSON.parse(JSON.stringify(run));
  const a = new P.Battle(run), b = new P.Battle(copy);
  for (let i = 0; i < 300; i++) { a.step(P.autopilot(a)); b.step(P.autopilot(b)); }
  assert.deepEqual(a.snapshot(), b.snapshot());
});

test('balance: the reference autopilot clears every first-act fight type', () => {
  for (const kind of ['battle', 'elite', 'boss']) {
    for (const seed of [1, 2, 3]) {
      const run = P.newRun({ seed }); run.hp = run.maxHp = 99; run.phase = 'battle'; run.pos = { floor: 3, lane: 1 }; run.pending = { kind, battleSeed: seed * 101 };
      const b = P.simulateBattle(run, 400);
      assert.equal(b.result, 'win', `${kind} seed ${seed}`);
      assert.ok(b.time < 300, `${kind} seed ${seed} took ${b.time.toFixed(0)}s`);
    }
  }
});
