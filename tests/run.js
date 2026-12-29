'use strict';
/*
 * 옵시디언 없이 로직을 검사한다.   node tests/run.js
 *  - core/usage: 글자·링크 세기, 최고 기록(농사 방지), 세션, 폴더
 *  - 성장·코인 공식
 *  - plugin/host: 데스크톱판 main.js 의 IPC 흐름(설정·상점·밥·놀이·퀘스트)이 옵시디언판에서도 도는지
 *  - i18n: 새 업적·퀘스트·옵시디언판 글이 다 있는지
 */
const Module = require('module');
const path = require('path');
const assert = require('assert');

// require('obsidian') 는 가짜를 돌려준다
class FakeMenu {
  constructor() {
    this.items = [];
  }
  addItem(fn) {
    const mi = { title: '', setTitle(t) { this.title = t; return this; }, setIcon() { return this; }, setDisabled(v) { this.disabled = v; return this; }, onClick(f) { this.click = f; return this; }, setSubmenu() { this.sub = new FakeMenu(); return this.sub; } };
    fn(mi);
    this.items.push(mi);
    return this;
  }
  addSeparator() {
    return this;
  }
  showAtPosition() {}
  showAtMouseEvent() {}
}
const fakeObsidian = { Menu: FakeMenu, Notice: class {}, setIcon() {}, Plugin: class {}, ItemView: class {}, Modal: class {}, PluginSettingTab: class {}, Setting: class {}, TFile: class {}, TFolder: class {}, addIcon() {} };
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'obsidian') return fakeObsidian;
  if (request.endsWith('kit-assets')) return { petCss: '', houseCss: '', frameCss: '', petBody: '', houseBody: '', commonScript: '', petScript: '', houseScript: '' };
  return origLoad.call(this, request, parent, isMain);
};

const src = path.join(__dirname, '..', 'src');
const { UsageTracker, measure, SESSION_GAP } = require(path.join(src, 'core/usage'));
const growth = require(path.join(src, 'core/growth'));
const { coinsForDay } = require(path.join(src, 'core/shop'));
const { ACHIEVEMENTS, CATS } = require(path.join(src, 'core/achievements'));
const { Store, DEFAULT_SETTINGS } = require(path.join(src, 'plugin/store'));
const { KitHost, STATE_DEFAULTS } = require(path.join(src, 'plugin/host'));
const I18N = require(path.join(src, 'kit/i18n'));
globalThis.I18N = I18N;
require(path.join(src, 'kit/i18n-obsidian'));
require(path.join(src, 'kit/i18n-goals'));
require(path.join(src, 'kit/i18n-v2'));
require(path.join(src, 'kit/i18n-lp'));
require(path.join(src, 'kit/i18n-news'));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

/* ── 세기 ── */

test('measure: 글자·링크·옵시디언 기능을 센다', () => {
  const m = measure('---\ntags: [x]\n---\n# 제목\n\n안녕 [[노트]] #태그 ![[그림.png]]\n- [ ] 할 일\n- [x] 끝\n> [!note] 콜아웃\n```js\nconst a = "[[가짜]]";\n```');
  assert.strictEqual(m.links, 2);
  assert.strictEqual(m.tag, 1);
  assert.strictEqual(m.task, 2);
  assert.strictEqual(m.done, 1);
  assert.strictEqual(m.head, 1);
  assert.strictEqual(m.embed, 1);
  assert.strictEqual(m.callout, 1);
  assert.ok(m.chars > 10);
  assert.deepStrictEqual(measure(''), { chars: 0, words: 0, links: 0, tag: 0, task: 0, done: 0, head: 0, embed: 0, callout: 0, prop: 0, tn: 0 });
  assert.strictEqual(m.prop, 1, '앞머리 속성 tags (2.0.0)');
});

test('measure: TaskNotes 로 끝낸 작업을 앞머리에서 센다 (2.12.0, 이슈 #25)', () => {
  const tn = (front) => measure('---\n' + front + '\n---\n작업 설명').tn;
  assert.strictEqual(tn('title: 장보기\nstatus: done\ncompletedDate: 2026-12-01\ntags:\n  - task'), 1);
  assert.strictEqual(tn('status: open\ntags:\n  - task'), 0, '아직 안 끝냄');
  assert.strictEqual(tn('completedDate:'), 0, '빈 값');
  assert.strictEqual(tn('completedDate: null'), 0);
  assert.strictEqual(tn('completedDate: ""'), 0);
  assert.strictEqual(tn('recurrence: FREQ=DAILY\ncomplete_instances:\n  - "2026-11-29"\n  - "2026-11-30"\ntags:\n  - task'), 2, '반복 작업: 블록 목록');
  assert.strictEqual(tn('complete_instances: ["2026-11-29", "2026-11-30", "2026-12-01"]'), 3, '반복 작업: 한 줄 목록');
  assert.strictEqual(tn('complete_instances: []'), 0);
  assert.strictEqual(measure('completedDate: 2026-12-01\n본문').tn, 0, '앞머리가 아닌 본문은 안 센다');
});

test('usage: TaskNotes 작업은 끝낸 할 일로 한 번만 세고, 2.12.0 전 기록은 기준만 잡는다 (이슈 #25)', () => {
  const doneOf = (u) => {
    let d = 0;
    for (const [, b] of u.eachBucket()) d += (b.t && b.t.done) || 0;
    return d;
  };
  const note = (front) => measure('---\ntags:\n  - task\n' + front + '\n---\n작업 설명');
  const u = new UsageTracker();
  u.observe('작업/장보기.md', note('status: open'), new Date(), { baseline: true });
  u.observe('작업/장보기.md', note('status: done\ncompletedDate: 2026-12-01'), new Date());
  assert.strictEqual(doneOf(u), 1, '끝내면 1');
  u.observe('작업/장보기.md', note('status: open'), new Date());
  u.observe('작업/장보기.md', note('status: done\ncompletedDate: 2026-12-02'), new Date());
  assert.strictEqual(doneOf(u), 1, '다시 열었다 끝내도 1');
  // 보관(다른 폴더로 옮김)해도 다시 세지 않는다
  u.rename('작업/장보기.md', '보관/장보기.md');
  u.observe('보관/장보기.md', note('status: done\ncompletedDate: 2026-12-02'), new Date());
  assert.strictEqual(doneOf(u), 1, '옮겨도 1');
  // 반복 작업은 끝낸 날마다 하나
  u.observe('작업/운동.md', note('complete_instances: []'), new Date(), { baseline: true });
  u.observe('작업/운동.md', note('complete_instances: ["2026-12-01"]'), new Date());
  u.observe('작업/운동.md', note('complete_instances: ["2026-12-01", "2026-12-02"]'), new Date());
  assert.strictEqual(doneOf(u), 3);
  // 2.12.0 전 기록(TaskNotes 칸이 없음): 이미 끝내 둔 작업은 기준만 잡는다
  const old = new UsageTracker();
  old.observe('작업/옛것.md', note('status: done\ncompletedDate: 2026-10-01'), new Date(), { baseline: true });
  const rec = Object.values(old.data.files)[0];
  rec.length -= 1; // TaskNotes 칸을 떼어 2.11 기록처럼
  old.observe('작업/옛것.md', note('status: done\ncompletedDate: 2026-10-01\npriority: high'), new Date());
  assert.strictEqual(doneOf(old), 0, '업데이트 뒤 처음 고친 옛 작업은 안 센다');
});

test('usage: 처음 본 노트는 기준만 잡고, 늘어난 만큼만 센다 (지웠다 다시 쓰기는 0)', () => {
  const u = new UsageTracker();
  u.observe('a/노트.md', measure('가나다라마바사'), new Date(), { baseline: true });
  assert.strictEqual(u.totals().c, 0);
  u.observe('a/노트.md', measure('가나다라마바사아자차'), new Date());
  assert.strictEqual(u.totals().c, 3);
  u.observe('a/노트.md', measure('가나'), new Date());
  u.observe('a/노트.md', measure('가나다라마바사아자차'), new Date());
  assert.strictEqual(u.totals().c, 3, '되돌리기·다시 쓰기는 안 센다');
});

test('usage: 새 노트는 10자 넘으면 한 번만, 붙여넣기는 상한까지만', () => {
  const u = new UsageTracker();
  u.observe('n.md', measure('짧다'), new Date(), { cap: 3000 });
  assert.strictEqual(u.totals().n, 0);
  u.observe('n.md', measure('가'.repeat(5000)), new Date(), { cap: 3000 });
  assert.strictEqual(u.totals().n, 1);
  assert.strictEqual(u.totals().c, 2 + 3000, '짧은 두 글자 + 붙여넣기 상한 3,000');
  u.observe('n.md', measure('가'.repeat(5100)), new Date(), { cap: 3000 });
  assert.strictEqual(u.totals().n, 1);
});

test('canvas: 텍스트 카드의 글만 재고, 새 캔버스는 첫 저장부터 단어를 센다 (2.2.0, 이슈 #8)', () => {
  const { measureCanvas } = require(path.join(src, 'core/usage'));
  const board = (...texts) => JSON.stringify({ nodes: [
    ...texts.map((text, i) => ({ id: 't' + i, type: 'text', text, x: 0, y: 0, width: 200, height: 60 })),
    { id: 'f', type: 'file', file: '긴 노트.md' }, { id: 'l', type: 'link', url: 'https://example.com' }, { id: 'g', type: 'group', label: '그룹 이름' },
  ], edges: [] });
  const m = measureCanvas(board('hello brave world', '# 제목 [[노트]] #태그'));
  assert.strictEqual(m.words, 3 + 3, '카드 두 장의 단어 (끼워 넣은 노트 · 링크 · 그룹 이름은 빼고)');
  assert.strictEqual(m.links, 1);
  assert.strictEqual(m.head, 1);
  assert.strictEqual(m.tag, 1);
  assert.strictEqual(measureCanvas(board('---\ntitle: x\n---')).prop, 0, '카드 첫 줄의 --- 는 앞머리(속성)가 아니다');
  assert.deepStrictEqual(measureCanvas('{ 깨진'), measure(''));
  assert.deepStrictEqual(measureCanvas(''), measure(''));
  // 새 캔버스: 새 노트 수에는 안 들어가고, 첫 저장의 단어도 센다
  const u = new UsageTracker();
  u.canvas('보드.canvas');
  u.observe('보드.canvas', measureCanvas(board('one two three four five six seven eight')), new Date());
  assert.strictEqual(u.totals().w, 8);
  assert.strictEqual(u.totals().n, 0, '캔버스는 노트가 아니다');
  u.observe('보드.canvas', measureCanvas(board('one two three four five six seven eight', 'nine ten')), new Date());
  assert.strictEqual(u.totals().w, 10, '늘어난 만큼만');
});

test('canvas: 2.2.0 으로 올린 첫 실행은 카드에 이미 있던 글을 기준으로만 잡는다 (이슈 #8)', async () => {
  const KitCommitPlugin = require(path.join(src, 'plugin/main'));
  const { measureCanvas } = require(path.join(src, 'core/usage'));
  const card = (text) => JSON.stringify({ nodes: [{ id: 'a', type: 'text', text }] });
  const f = Object.assign(new fakeObsidian.TFile(), { path: '보드.canvas', extension: 'canvas', stat: { mtime: 5000 } });
  const content = { '보드.canvas': card('이미 써 둔 카드 글이 꽤 길게 있다') };
  const self = Object.assign(Object.create(KitCommitPlugin.prototype), {
    app: { vault: { getMarkdownFiles: () => [], getFiles: () => [f], cachedRead: async (x) => content[x.path] } },
    usage: new UsageTracker(), meta: { scanned: true }, prevSeen: 0,
    isExcludedPath: () => false, setLoading() {}, saveSoon() {},
  });
  // 2.1.0 까지의 기록: 캔버스는 내용을 안 재고 0 으로 기준만 잡았다
  self.usage.observe(f.path, { chars: 0, links: 0 }, new Date(), { baseline: true, mtime: 1000 });
  self.queue(f);
  assert.ok(!self.pending, '기준을 잡기 전에는 캔버스 변화를 받지 않는다');
  await self.scan();
  assert.strictEqual(self.meta.canvasText, true);
  assert.strictEqual(self.usage.totals().c, 0, '업데이트하자마자 예전 카드 글이 한꺼번에 세지지 않는다');
  content[f.path] = card('이미 써 둔 카드 글이 꽤 길게 있다 그리고 새로 쓴 말');
  self.usage.observe(f.path, self.measureOf(f, content[f.path]), new Date());
  assert.strictEqual(self.usage.totals().w, 4, '그 뒤에 쓴 단어만');
  assert.deepStrictEqual(self.measureOf({ extension: 'md' }, '# 노트'), measure('# 노트'));
  assert.deepStrictEqual(self.measureOf(f, content[f.path]), measureCanvas(content[f.path]));
});

test('usage: 30분 넘게 쉬면 글쓰기 세션이 하나 늘고 알린다', () => {
  const u = new UsageTracker();
  let sessions = 0;
  u.on('session', () => sessions++);
  const t0 = new Date(2026, 8, 26, 10, 0);
  u.observe('s.md', measure('가'.repeat(20)), t0);
  u.observe('s.md', measure('가'.repeat(40)), new Date(t0.getTime() + 5 * 60_000));
  u.observe('s.md', measure('가'.repeat(60)), new Date(t0.getTime() + 5 * 60_000 + SESSION_GAP + 1000));
  assert.strictEqual(sessions, 2);
  assert.strictEqual(u.totals().s, 2);
  // 옵시디언이 꺼져 있던 동안 바뀐 건 세션이 아니다
  u.observe('s.md', measure('가'.repeat(80)), new Date(t0.getTime() + 10 * 3600_000), { offline: true });
  assert.strictEqual(u.totals().s, 2);
});

test('usage: 폴더별로 모이고, 뺀 폴더는 합계에서 빠진다. 경로는 해시로만 남는다', () => {
  const u = new UsageTracker();
  u.observe('일기/오늘.md', measure('가'.repeat(30)), new Date());
  u.observe('업무/회의.md', measure('나'.repeat(50)), new Date());
  u.observe('맨위.md', measure('다'.repeat(20)), new Date());
  const list = u.projects(['일기', '업무']);
  assert.strictEqual(list.length, 3);
  assert.ok(list.find((p) => p.label === '일기').chars === 30);
  assert.ok(list.find((p) => p.root).chars === 20);
  u.setExcluded([list.find((p) => p.label === '업무').id]);
  assert.strictEqual(u.totals().c, 50);
  const raw = JSON.stringify(u.data);
  assert.ok(!raw.includes('일기') && !raw.includes('회의'), '폴더·노트 이름이 저장되면 안 된다');
});

test('usage: 이름 바꾸기·지우기가 최고 기록을 따라간다', () => {
  const u = new UsageTracker();
  u.observe('a/x.md', measure('가'.repeat(30)), new Date());
  u.rename('a', 'b');
  u.observe('b/x.md', measure('가'.repeat(30)), new Date());
  assert.strictEqual(u.totals().c, 30, '옮긴 뒤에도 같은 글은 다시 안 센다');
  u.removeUnder('b');
  assert.strictEqual(u.has('b/x.md'), false);
});

/* ── 성장·코인 ── */

test('growth: 글자 ÷ 10 + 링크 × 10 + 새 노트 × 20 + 세션 × 30', () => {
  assert.strictEqual(growth.xpOf({ c: 1234, l: 3, n: 2, s: 1 }), 123 + 30 + 40 + 30);
  assert.strictEqual(growth.levelOf(0), 1);
  assert.strictEqual(growth.levelOf(25), 2);
});

test('coins: 하루 5,000자까지 5자 = 1코인, 그 뒤로 25자 = 1코인', () => {
  assert.strictEqual(coinsForDay(0), 0);
  assert.strictEqual(coinsForDay(5000), 1000);
  assert.strictEqual(coinsForDay(5250), 1010);
});

/* ── 업적·글 ── */

test('achievements: 아이디가 겹치지 않고, 이름·설명·묶음 이름이 두 언어 다 있다', () => {
  const ids = new Set();
  for (const a of ACHIEVEMENTS) {
    assert.ok(!ids.has(a.id), 'dup ' + a.id);
    ids.add(a.id);
    for (const lang of I18N.LANGS) {
      assert.ok(I18N.UI[lang][`ach.${a.id}.name`], `${lang} ach.${a.id}.name`);
      assert.ok(I18N.UI[lang][`ach.${a.id}.desc`], `${lang} ach.${a.id}.desc`);
    }
  }
  for (const c of CATS) for (const lang of I18N.LANGS) assert.ok(I18N.UI[lang]['ach.cat.' + c], `${lang} ach.cat.${c}`);
});

test('i18n: 퀘스트·홈·설정 글에 Claude·토큰 이야기가 안 남았다', () => {
  const keys = ['quest.chars', 'quest.links', 'quest.notes', 'quest.tags', 'quest.daily', 'quest.orphans', 'home.todayChars', 'shop.sub', 'shop.rate', 'dash.sub', 'mood.thinking', 'mood.waiting', 'slot.workSub', 'slot.doneSub', 'set.projectsSub', 'w.body1', 'w.privacy', 'card.headline', 'card.shareText', 'tray.today'];
  for (const lang of I18N.LANGS) {
    for (const k of keys) {
      const v = I18N.UI[lang][k];
      assert.ok(v, `${lang} ${k}`);
      assert.ok(!/claude|토큰|token/i.test(v.replace(/\{\w+\}/g, '')), `${lang} ${k}: ${v}`);
    }
    for (const kind of ['session', 'stop', 'stopLong', 'notifyIdle', 'notifyAgain', 'tip', 'chatter']) {
      for (const s of I18N.LINE[lang][kind].angel) assert.ok(!/claude|토큰|token|커밋/i.test(s), `${lang} ${kind}: ${s}`);
    }
  }
});

/* ── 호스트 (데스크톱판 main.js 흐름) ── */

function makeHost(pre = {}) {
  const saves = [];
  const settings = new Store(pre.settings || {}, DEFAULT_SETTINGS, () => saves.push(1));
  const state = new Store(pre.state || {}, STATE_DEFAULTS, () => saves.push(1));
  const usage = new UsageTracker();
  const sent = [];
  const plugin = {
    linkStats: () => ({ max: 3, total: 10 }),
    idleSeconds: () => 0,
    topFolders: () => ['일기'],
    vaultNumbers: () => ({ notes: 5, chars: 1234, links: 10 }),
    baselineTotals: () => ({ c: 50000, l: 100, n: 30, s: 0 }),
    updateStatus() {},
    relabel() {},
    openHouse(tab) {
      sent.push(['openHouse', tab]);
    },
    pixelIcon: () => null,
    mountStage() {},
    unmountStage() {},
  };
  const host = new KitHost(plugin, { settings, state, usage });
  host.init();
  const pet = { emit: (ch, p) => sent.push([ch, p]) };
  host.attachPet(pet);
  host.stage = { setInteractive() {}, visible: () => true, setHidden() {}, lastMouse: () => ({ x: 1, y: 1 }) };
  host.ready();
  return { host, settings, state, usage, sent, plugin };
}

test('host: 켜지면 성장·퀘스트가 잡히고 house:get 이 하우스에 필요한 걸 다 준다', async () => {
  const { host } = makeHost();
  const d = await host.onInvoke('house:get');
  for (const k of ['settings', 'growth', 'today', 'game', 'shop', 'stats', 'vault', 'motion', 'gauge', 'todos', 'home', 'skills', 'projects', 'formula', 'treasures', 'workshop', 'friends']) assert.ok(d[k] !== undefined, k);
  // 2.0.0 에 없앤 것은 하우스에 안 간다 (친구 · 보물 · 공방은 2.2.0 에 돌아왔다)
  for (const k of ['craving', 'news', 'temper']) assert.strictEqual(d[k], undefined, k);
  assert.strictEqual(d.game.quests.length, 3);
  assert.ok(d.shop.wallet.balance >= 1000, '환영 용돈');
  assert.strictEqual(d.pastLevel, growth.levelOf(growth.xpOf({ c: 50000, l: 100, n: 30, s: 0 })));
  assert.ok(JSON.stringify(d).length > 1000);
});

test('host: 글을 쓰면 XP·코인이 오르고 레벨 업 말풍선이 나간다', () => {
  const { host, usage, sent } = makeHost();
  const before = host.growth.xp;
  usage.observe('일기/a.md', measure('가'.repeat(2500)), new Date(), { cap: 3000 });
  host.onUsage();
  assert.ok(host.growth.xp > before);
  assert.ok(host.shop.wallet().balance >= 1000 + 500);
  assert.ok(sent.some(([ch]) => ch === 'pet:bubble'));
});

test('host: 상점에서 사고 입고, 밥을 사서 먹인다', async () => {
  const { host, settings, sent } = makeHost();
  let r = await host.onInvoke('shop:buy', null, 'sprout');
  assert.ok(r.ok, r.reason);
  const p = await host.onInvoke('house:set', null, { outfit: { head: 'sprout' } });
  assert.strictEqual(p.settings.outfit.head, 'sprout');
  assert.ok(settings.get('accessory').includes('sprout'));
  r = await host.onInvoke('pet:feed');
  assert.strictEqual(r.ok, false, '밥이 없으면 못 준다');
  const meal = host.shop.summary().food.find((x) => x.group === 'meal' && !x.locked);
  await host.onInvoke('shop:buy', null, meal.key);
  r = await host.onInvoke('pet:feed');
  assert.ok(r.ok);
  assert.ok(sent.some(([ch, x]) => ch === 'pet:treat' && x.key === meal.key));
  host.onSend('pet:treat-eaten', null, meal.key);
  assert.ok(host.gamify.st.cnt.fed >= 1);
});

test('host: 프리미엄 음식 — 고정·코인·업적 횟수, 먹이에 쓴 코인 (공방을 끄면 2.x 효과)', async () => {
  const { host } = makeHost({ settings: { workshopOn: false } });
  host.shop.state.set({ walletBonus: 100000 });
  for (const key of ['royalTable', 'goldMouseChoco', 'mysteryBox']) assert.ok((await host.onInvoke('shop:buy', null, key)).ok, key);
  assert.ok(host.gamify.st.cnt.foodSpent > 0);
  // 꺼내 준(바닥에 떨군) 먹이만 먹은 걸로 친다
  host.onSend('pet:treat-eaten', null, 'royalTable');
  assert.ok(!host.gauge.locked(), '안 꺼낸 먹이는 못 먹는다');
  for (const key of ['royalTable', 'goldMouseChoco', 'mysteryBox']) assert.ok((await host.onInvoke('shop:use', null, key)).ok, key);
  host.onSend('pet:treat-eaten', null, 'royalTable');
  assert.ok(host.gauge.locked(), '수라상은 배부름 8시간 고정');
  // 공방을 껐으면 황금 쥐 초콜릿은 보물 대신 코인 40~120 (2.0.0 효과)
  const before = host.shop.wallet().balance;
  host.onSend('pet:treat-eaten', null, 'goldMouseChoco');
  const got = host.shop.wallet().balance - before;
  assert.ok(got >= 40 && got <= 120, String(got));
  host.onSend('pet:treat-eaten', null, 'mysteryBox');
  assert.strictEqual(host.gamify.st.cnt.premium, 3);
  assert.strictEqual(host.gamify.st.cnt.pf_royalTable, 1);
});

test('host: 배가 든든하면 밥때 알림이 와도 배고프지 않다 — 용왕님 생일상 고정 (2.4.1, 이슈 #16)', () => {
  const { host } = makeHost();
  const { brain, gauge } = host;
  const now = Date.now();
  // 생일상을 먹고 배부름 100, 24시간 고정
  gauge.g = { food: 100, at: now, foodLockUntil: 0 };
  gauge.lockFood(24 * HOUR_MS, now);
  brain.getHungry(now); // 점심 알림
  assert.ok(!brain.hungry(now), '고정 중에는 배고프지 않다');
  // 2.4.0 에서 이미 저장된 배고픔도 가려진다 (재시작해도 배고프다던 것)
  brain.life = { hungrySince: now - HOUR_MS, fedAt: now - 2 * HOUR_MS };
  assert.ok(!brain.hungry(now));
  brain.tick(now);
  assert.notStrictEqual(brain.mood, 'hungry');
  // 고정이 없어도 배부름 50 이상이면 밥때에 배고파하지 않는다
  gauge.g = { food: 80, at: now, foodLockUntil: 0 };
  brain.life = { hungrySince: 0, fedAt: 0 };
  brain.getHungry(now);
  assert.ok(!brain.hungry(now));
  // 배가 정말 고프면 그대로 배고프다
  gauge.g = { food: 10, at: now, foodLockUntil: 0 };
  brain.getHungry(now);
  assert.ok(brain.hungry(now));
});

test('host: 배고파도 놀고, 한참 쓰다 쉬는 틈에 권한 장난감을 누르면 「기다림의 달인」 횟수가 오른다', async () => {
  const { host, sent, plugin } = makeHost();
  const toy = host.shop.summary().toy.find((x) => !x.locked);
  host.shop.state.set({ walletBonus: 100000 });
  assert.ok((await host.onInvoke('shop:buy', null, toy.key)).ok);
  host.gauge.g.food = 0;
  assert.ok((await host.onInvoke('house:play', null, toy.key)).on, '배고파도 논다 (기운 · 놀이 거부는 없어졌다)');
  host.onSend('pet:caught');
  host.onSend('pet:caught');
  assert.ok(host.playing && !host.playing.ending);
  host.stopPlay();
  // 15분 쭉 쓰고 2분째 손을 놓았다
  host.brain.streakMs = () => 15 * 60e3;
  host.brain.mood = 'active';
  plugin.idleSeconds = () => 120;
  host.toyOfferTick();
  const ask = sent.filter(([ch, x]) => ch === 'pet:bubble' && x.kind === 'toyAsk').pop();
  assert.ok(ask && ask[1].link === 'play:' + toy.key, '장난감을 물고 와서 권한다');
  assert.ok((await host.onInvoke('house:play', null, toy.key)).on);
  assert.strictEqual(host.gamify.st.cnt.bored, 1);
  host.toyOfferTick();
  assert.strictEqual(sent.filter(([ch, x]) => ch === 'pet:bubble' && x.kind === 'toyAsk').length, 1, '노는 중 · 60분 안에는 또 안 권한다');
});

test('host: 쓰다듬기·들기·장난감 놀이 흐름', async () => {
  const { host, sent } = makeHost();
  host.onSend('pet:poke');
  assert.ok(host.gamify.st.pokes >= 1);
  host.onSend('pet:drag', null, 'start');
  host.onSend('pet:drag', null, 'end', { x: 321 });
  assert.deepStrictEqual(host.settings.get('position'), { x: 321, v: 3 });
  // 자는 고양이를 들어 올리면 깬다 (2.2.0, 이슈 #10). 내려놓아도 5분은 다시 자지 않는다
  host.brain.mood = 'sleeping';
  sent.length = 0;
  host.onSend('pet:drag', null, 'start');
  assert.ok(!['sleeping', 'sleepy'].includes(host.brain.mood), host.brain.mood);
  assert.ok(host.brain.wokenUntil > Date.now() + 4 * 60e3, '5분은 깨어 있는다');
  host.onSend('pet:drag', null, 'end', { x: 321 });
  host.brain.tick();
  assert.ok(!['sleeping', 'sleepy'].includes(host.brain.mood), '내려놓아도 바로 다시 자지 않는다');
  assert.strictEqual(host.petConfig().startX, 321);
  const toy = host.shop.summary().toy.find((x) => !x.locked);
  host.shop.state.set({ walletBonus: 100000 });
  assert.ok((await host.onInvoke('shop:buy', null, toy.key)).ok);
  const r = await host.onInvoke('house:play', null, toy.key);
  assert.ok(r.on);
  assert.ok(sent.some(([ch, x]) => ch === 'pet:play' && x.on));
  host.onSend('pet:caught');
  host.onSend('pet:play-stop');
  assert.strictEqual(host.playing, null);
});

test('host: 우클릭 재우기 — 다시 쓰거나 들어 올릴 때까지 잔다 (이슈 #11)', () => {
  const { host } = makeHost();
  const b = host.brain;
  b.activity(Date.now() - 1000);
  b.tick();
  assert.notStrictEqual(b.mood, 'sleeping');
  host.tuckIn();
  assert.strictEqual(b.mood, 'sleeping', '재우면 바로 잔다');
  b.tick();
  assert.strictEqual(b.mood, 'sleeping', '그냥 두면 계속 잔다');
  // 들어 올리면 깬다
  host.onSend('pet:drag', null, 'start');
  host.onSend('pet:drag', null, 'end', { x: 100 });
  assert.notStrictEqual(b.mood, 'sleeping');
  assert.ok(!b.napping());
  // 다시 재운 뒤 글을 쓰기 시작하면 깬다
  host.tuckIn();
  assert.strictEqual(b.mood, 'sleeping');
  b.hook({ name: 'UserPromptSubmit', at: Date.now() + 1, sessionId: 'obsidian' });
  assert.notStrictEqual(b.mood, 'sleeping', '쓰기 시작하면 깬다');
  assert.ok(!b.napping());
});

test('host: 타이핑 hook 흉내 — 쓰는 동안 thinking, 빈 노트는 waiting', () => {
  const { host } = makeHost();
  const b = host.brain;
  b.hook({ name: 'UserPromptSubmit', at: Date.now(), sessionId: 'obsidian' });
  assert.strictEqual(b.mood, 'thinking');
  b.hook({ name: 'Stop', at: Date.now(), sessionId: 'obsidian' });
  assert.notStrictEqual(b.mood, 'thinking');
  b.hook({ name: 'Notification', at: Date.now(), sessionId: 'obsidian', notificationType: 'idle_prompt', message: '' });
  assert.strictEqual(b.mood, 'waiting');
  b.answered();
  b.tick();
  assert.notStrictEqual(b.mood, 'waiting');
});

test('plugin: 짧게 쓰고 손을 떼면 타이핑을 멈춘다 (이슈 #4)', () => {
  const KitCommitPlugin = require(path.join(src, 'plugin/main'));
  const { host } = makeHost();
  const b = host.brain;
  const now = Date.now();
  b.hook({ name: 'UserPromptSubmit', at: now - 25_000, sessionId: 'obsidian' });
  assert.strictEqual(b.mood, 'thinking');
  // 5초 쓰고 20초 쉼 → typeStop 의 짧은 쓰기 갈래 (Stop hook 없이 끝낸다)
  const self = { host, typing: true, typeStart: now - 25_000, lastType: now - 20_000 };
  KitCommitPlugin.prototype.typeStop.call(self);
  assert.strictEqual(self.typing, false);
  assert.strictEqual(b.gen.size, 0);
  assert.notStrictEqual(b.mood, 'thinking');
});

test('host: 트레이·우클릭 메뉴가 만들어진다', () => {
  const { host } = makeHost();
  const m = host.trayMenu();
  assert.ok(m.items.length >= 8);
  host.petContextMenu({ x: 5, y: 5 });
});

test('host: 뺀 폴더는 성장에서 빠진다', async () => {
  const { host, usage } = makeHost();
  usage.observe('일기/a.md', measure('가'.repeat(1000)), new Date());
  host.onUsage();
  const xp = host.growth.xp;
  const id = usage.projects(['일기']).find((p) => p.label === '일기').id;
  await host.onInvoke('house:set', null, { excludedProjects: [id] });
  assert.ok(host.growth.xp < xp);
});

test('host: 폴더를 빼도 이미 번 코인은 남고, 다시 넣으면 두 번 세지 않는다 (#14)', async () => {
  const { host, usage } = makeHost();
  usage.observe('일기/a.md', measure('가'.repeat(1000)), new Date());
  host.onUsage();
  const before = host.shop.wallet().earned;
  const id = usage.projects(['일기']).find((p) => p.label === '일기').id;
  await host.onInvoke('house:set', null, { excludedProjects: [id] });
  assert.ok(host.shop.writtenCoins() < before - 1000, '뺀 폴더의 글은 더 세지 않는다');
  assert.strictEqual(host.shop.wallet().earned, before);
  await host.onInvoke('house:set', null, { excludedProjects: [] });
  assert.strictEqual(host.shop.wallet().earned, before);
  assert.strictEqual(host.state.get('walletKept'), 0);
});

test('host: 자동 급식은 켰을 때만, 창고의 밥으로 배고픈 고양이를 먹인다 (#13)', async () => {
  const { host } = makeHost();
  const meal = host.shop.summary().food.find((x) => x.group === 'meal' && !x.premium).key;
  host.state.set({ pantry: { [meal]: 2 } });
  host.pet = null; // 고양이 판이 없어도 먹는다
  host.gauge.g.food = 10;
  assert.strictEqual(host.autoFeed(), false, '꺼져 있으면 안 준다');
  await host.onInvoke('house:set', null, { autoFeed: true });
  assert.strictEqual(host.autoFeed(), true);
  assert.ok(host.gauge.get().food > 25);
  assert.strictEqual(host.shop.stock(meal), 1);
  assert.strictEqual(host.autoFeed(), false, '배부르면 안 준다');
  host.gauge.g.food = 10;
  host.state.set({ pantry: {} });
  assert.strictEqual(host.autoFeed(), false, '창고가 비면 안 준다');
});

/* ── Vault Pet 0.x 에서 넘어오기 ── */

const legacyMod = require(path.join(src, 'plugin/legacy'));
const DAY_MS = 86_400_000;
function oldData(now) {
  // 0.4.0 의 data.json 모양 (schema 4, 파트너 잉키 + 쉬는 친구 하나)
  return {
    schema: 4,
    settings: { language: 'en', soundEnabled: false, chatter: false, lunchTime: '12:10', excludedFolders: ['Templates', 'Journal/Private'], theme: 'system', showWidget: true },
    state: {
      partner: 'inky',
      party: { inky: { name: 'Mochi', frozen: 0, startXp: 0, base: { c: 1000, l: 10, n: 2 }, since: now - 5 * DAY_MS }, pip: { name: 'Pip', frozen: 1200, startXp: 0, base: null, since: 0 } },
      bonus: [{ at: now - 20 * DAY_MS, xp: 999, why: ['attend', 0] }, { at: now - 2 * DAY_MS, xp: 100, why: ['badge', 'x'] }],
      achievements: { first_note: now - 30 * DAY_MS },
    },
    ledger: { tot: { c: 21000, l: 110, n: 12 }, files: {}, days: {} },
  };
}

test('legacy: 0.x data.json 만 알아보고, 경험치·레벨·함께한 날·이름을 뽑는다', () => {
  const now = Date.UTC(2026, 8, 26);
  assert.ok(legacyMod.isLegacy(oldData(now)));
  assert.ok(legacyMod.isLegacy({ settings: {}, state: { pokes: 3 } })); // 0.1.x (schema 없음)
  assert.ok(!legacyMod.isLegacy({}));
  assert.ok(!legacyMod.isLegacy({ version: 1, settings: {}, state: {}, usage: {}, meta: {} }));
  const L = legacyMod.legacySummary(oldData(now), now);
  // 잉키: (20000/20) + 100×5 + 10×15 + 최근 보너스 100 = 1750, 쉬는 핍 1200
  assert.strictEqual(L.xp, 2950);
  assert.strictEqual(L.level, Math.floor(Math.sqrt(1750 / 25)) + 1);
  assert.strictEqual(L.days, 30);
  assert.strictEqual(L.petName, 'Mochi');
  assert.strictEqual(L.coins, 1980);
  assert.strictEqual(legacyMod.coinsFor(1e9), 30000);
  assert.strictEqual(legacyMod.coinsFor(0), 500);
});

test('usage: 하위 폴더만 뺄 수 있다 (1.6.0, 이슈 #5)', () => {
  const { inFolders, pathKey, folderKey, ROOT } = require(path.join(src, 'core/usage'));
  const ids = new Set([pathKey('Story/Planning')]);
  assert.ok(inFolders('Story/Planning/outline.md', ids));
  assert.ok(inFolders('Story/Planning/Old/a.md', ids), '더 아래 폴더도 빠진다');
  assert.ok(!inFolders('Story/Chapters/ch1.md', ids), '옆 폴더는 그대로 센다');
  assert.ok(!inFolders('Story/plan.md', ids), '위 폴더에 바로 있는 노트도 센다');
  assert.ok(!inFolders('Story/Planning.md', ids), '이름만 같은 노트는 폴더가 아니다');
  assert.ok(!inFolders('Planning/a.md', ids), '다른 맨 윗단 폴더의 같은 이름');
  // 예전 설정(맨 윗단 해시)과 볼트 맨 위도 그대로
  assert.strictEqual(folderKey('Story'), pathKey('Story'));
  assert.ok(inFolders('Story/Chapters/ch1.md', new Set([folderKey('Story')])));
  assert.ok(inFolders('a.md', new Set([ROOT])) && !inFolders('Story/a.md', new Set([ROOT])));
  assert.ok(!inFolders('Story/a.md', new Set()));
});

test('plugin: 뺀 하위 폴더의 노트는 읽지도 세지도 않고, 설정에는 하위 폴더가 차례로 보인다 (1.6.0, 이슈 #5)', () => {
  const KitCommitPlugin = require(path.join(src, 'plugin/main'));
  const { pathKey, folderKey } = require(path.join(src, 'core/usage'));
  const P = KitCommitPlugin.prototype;
  let ex = [pathKey('Story/Planning')];
  const self = { settings: { get: () => ex } };
  assert.ok(P.isExcludedPath.call(self, 'Story/Planning/outline.md'));
  assert.ok(!P.isExcludedPath.call(self, 'Story/Chapters/ch1.md'));
  assert.ok(P.isExcludedPath.call(self, '.trash/a.md'));
  ex = [folderKey('Story')]; // 설정이 바뀌면 바로 따른다
  assert.ok(P.isExcludedPath.call(self, 'Story/Chapters/ch1.md'));
  const dir = (name, p, children = []) => Object.assign(new fakeObsidian.TFolder(), { name, path: p, children });
  const root = dir('', '/', [dir('Story', 'Story', [dir('Planning', 'Story/Planning'), dir('Chapters', 'Story/Chapters', [dir('Part 1', 'Story/Chapters/Part 1')])]), dir('Inbox', 'Inbox'), dir('.obsidian', '.obsidian', [dir('x', '.obsidian/x')])]);
  const subs = P.subFolders.call({ app: { vault: { getRoot: () => root } } });
  assert.deepStrictEqual(Object.keys(subs), [folderKey('Story')], '하위 폴더 없는 폴더 · 숨김 폴더는 빠진다');
  assert.deepStrictEqual(subs[folderKey('Story')].map((f) => [f.name, f.depth]), [['Chapters', 0], ['Part 1', 1], ['Planning', 0]]);
  assert.strictEqual(subs[folderKey('Story')][1].id, pathKey('Story/Chapters/Part 1'));
});

test('host: 설정 화면에 하위 폴더 목록이 간다 (1.6.0)', () => {
  const { host } = makeHost();
  host.plugin.subFolders = () => ({ x: [{ id: 'x/y', name: 'Chapters', depth: 0 }] });
  assert.deepStrictEqual(host.housePayload().subfolders, { x: [{ id: 'x/y', name: 'Chapters', depth: 0 }] });
  for (const lang of I18N.LANGS) assert.ok(I18N.UI[lang]['set.subMore'].includes('{n}') && I18N.UI[lang]['set.subLess'], lang);
});

test('legacy: 뜻이 같은 설정만 옮기고, 뺀 폴더는 경로 해시로', () => {
  const s = legacyMod.legacySettings(oldData(Date.now()));
  assert.strictEqual(s.language, 'en');
  assert.strictEqual(s.soundEnabled, false);
  assert.strictEqual(s.lunchTime, '12:10');
  assert.ok(!('theme' in s) && !('showWidget' in s));
  const { pathKey } = require(path.join(src, 'core/usage'));
  const u = new UsageTracker();
  const ids = [...u.projects(['Templates']).map((p) => p.id), pathKey('Journal/Private')];
  assert.deepStrictEqual([...s.excludedProjects].sort(), [...ids].sort(), '하위 폴더(Journal/Private)는 그 폴더만 (1.6.0)');
  assert.ok(!('language' in legacyMod.legacySettings({ settings: { language: 'auto' }, state: {} })));
});

test('legacy: 기념 코스튬은 상점에서 못 사고, 받은 사람에게만 보인다', () => {
  const { host } = makeHost();
  const has = () => host.shop.summary().acc.some((x) => x.key === legacyMod.LEGACY_COSTUME);
  assert.ok(!has());
  assert.strictEqual(host.shop.blocker(legacyMod.LEGACY_COSTUME), 'exclusive');
  assert.ok(!host.shop.buy(legacyMod.LEGACY_COSTUME).ok);
  host.shop.give({ item: legacyMod.LEGACY_COSTUME });
  assert.ok(has());
  assert.strictEqual(host.shop.blocker(legacyMod.LEGACY_COSTUME), 'owned');
  for (const lang of I18N.LANGS) {
    assert.ok(I18N.UI[lang]['item.' + legacyMod.LEGACY_COSTUME], lang + ' item name');
    for (const k of ['title', 'thanks', 'body', 'coins', 'costume', 'note', 'ok', 'wear']) assert.ok(I18N.UI[lang]['legacy.' + k], `${lang} legacy.${k}`);
  }
});

test('host: 그날의 기분이 없다 — 쓰다듬으면 늘 고른 모션 (2.0.0, 이슈 #7)', () => {
  const { host, sent } = makeHost({ state: { temper: { day: new Date().toDateString(), key: 'grumpy', said: true } } });
  assert.strictEqual(host.temper, undefined);
  assert.strictEqual(host.petConfig().temper, undefined);
  assert.strictEqual(host.state.get('temper'), undefined, '옮길 때 지운다');
  sent.length = 0;
  host.poke();
  const acts = sent.filter(([ch]) => ch === 'pet:action').map(([, a]) => a);
  assert.ok(acts.length && !acts.includes('swat') && !acts.includes('perk'), acts.join());
});
test('stage: 떠 있는 작은 상태 표시줄 위가 아니라 작업 영역 맨 아래가 바닥이다', () => {
  const { PetStage } = require(path.join(src, 'plugin/stage'));
  const box = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
  const prev = globalThis.document;
  const run = (sb) => {
    globalThis.document = { querySelector: (q) => (q === '.workspace' ? { getBoundingClientRect: () => box(0, 0, 1024, 800) } : q === '.status-bar' ? { offsetParent: {}, getBoundingClientRect: () => sb } : null) };
    return new PetStage({}, {}).rect().bottom;
  };
  try {
    assert.strictEqual(run(box(685, 771, 1024, 800)), 800); // 1.14 기본: 오른쪽 아래 알약
    assert.strictEqual(run(box(0, 771, 1024, 800)), 771);   // 가로로 꽉 찬 상태 표시줄 (테마)
  } finally {
    globalThis.document = prev;
  }
});
// 폰인 척하고 fn 을 부른다
async function asPhone(fn) {
  fakeObsidian.Platform = { isMobile: true, isPhone: true };
  try {
    return await fn();
  } finally {
    delete fakeObsidian.Platform;
  }
}
test('mobile: 바닥은 아래쪽 막대 · 편집 도구 막대 · 키보드 중 가장 위에 있는 것이다', () => asPhone(() => {
  const { PetStage } = require(path.join(src, 'plugin/stage'));
  const box = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
  const prev = [globalThis.document, globalThis.window];
  const run = (bars, vv, safe = 0) => {
    globalThis.window = { innerWidth: 412, innerHeight: 900, visualViewport: vv };
    globalThis.document = {
      querySelector: (q) => (q === '.workspace' ? { getBoundingClientRect: () => box(0, 0, 412, 900) } : null),
      querySelectorAll: () => bars.map((b) => ({ getBoundingClientRect: () => b })),
    };
    const st = new PetStage({}, {});
    st.safeBottom = safe;
    return st.rect().bottom;
  };
  const full = { offsetTop: 0, height: 900 };
  try {
    assert.strictEqual(run([box(48, 816, 364, 868)], full), 816); // 떠 있는 내비게이션 막대
    assert.strictEqual(run([box(48, 902, 364, 954)], full, 34), 866); // 스크롤로 숨으면 홈 표시줄 위
    assert.strictEqual(run([box(0, 540, 412, 584)], full), 540); // 편집 도구 막대
    assert.strictEqual(run([], { offsetTop: 0, height: 560 }), 560); // 키보드가 화면만 덮을 때
  } finally {
    [globalThis.document, globalThis.window] = prev;
  }
}));
test('mobile: 터치 다리가 톡 · 두 번 톡 · 길게 · 끌기를 마우스 사건으로 옮기고, 빗나간 터치는 건드리지 않는다', async () => {
  const { TouchBridge, LONG_MS, SLOP } = require(path.join(src, 'plugin/touch'));
  const prev = globalThis.window;
  globalThis.window = { setTimeout, clearTimeout };
  const got = [];
  const el = { tagName: 'CANVAS', id: 'pet', dispatchEvent: (e) => got.push(e.type + (e.button ? e.button : '')) };
  const doc = { elementFromPoint: () => el, getElementById: () => el, dispatchEvent: el.dispatchEvent };
  const W = { document: doc, __kcHit: (x, y) => (x < 50 ? { x, y } : null), MouseEvent: class { constructor(type, o) { Object.assign(this, o, { type }); } } };
  let left = 0;
  const b = new TouchBridge({ frame: { win: W }, hidden: false, rect: () => ({ left: 0, top: 0, right: 400, bottom: 800 }), leave: () => left++ });
  let kept = 0;
  const ev = (x, y, on = true, target = null) => {
    const t = { identifier: 1, clientX: x, clientY: y };
    return { touches: on ? [t] : [], changedTouches: [t], target, cancelable: true, preventDefault: () => kept++, stopImmediatePropagation() {} };
  };
  const take = () => got.splice(0).join(' ');
  try {
    b.start(ev(10, 10));
    b.end(ev(10, 10, false), false);
    assert.strictEqual(take(), 'mousemove mousedown mouseup click');
    b.start(ev(12, 10));
    b.end(ev(12, 10, false), false);
    assert.ok(take().endsWith('click dblclick'));
    b.start(ev(10, 10));
    b.move(ev(10 + SLOP + 5, 10));
    b.end(ev(10 + SLOP + 5, 10, false), false);
    assert.strictEqual(take(), 'mousemove mousedown mousemove mouseup');
    b.start(ev(10, 10));
    await new Promise((r) => setTimeout(r, LONG_MS + 60));
    b.end(ev(10, 10, false), false);
    assert.strictEqual(take(), 'mousemove mousedown contextmenu2 mouseup2 mousemove'); // 쓰다듬기로 세지 않는다
    // 떼는 사건을 놓쳤어도 다음 터치는 산다
    b.start(ev(10, 10));
    b.start(ev(10, 10));
    assert.ok(take().endsWith('mousemove mousedown'));
    b.end(ev(10, 10, false), true);
    take();
    kept = 0;
    b.start(ev(300, 300));
    b.start(ev(10, 10, true, { closest: () => ({}) })); // 서랍 · 메뉴 위
    assert.deepStrictEqual([take(), kept, left], ['', 0, 2]);
  } finally {
    globalThis.window = prev;
  }
});
test('mobile: 커서 장난감 목록이 실제 장난감과 맞고, 폰에서는 안 꺼내진다', () => {
  const fs = require('fs');
  const { CURSOR_TOYS } = require(path.join(src, 'plugin/mobile'));
  const real = new Set();
  for (const f of fs.readdirSync(path.join(src, 'kit')).filter((x) => /^toyplay\d*\.js$/.test(x))) {
    let key = null;
    for (const line of fs.readFileSync(path.join(src, 'kit', f), 'utf8').split('\n')) {
      const m = line.match(/^\s*C\.(\w+) = \{/);
      if (m) key = m[1];
      if (/^\s+cursor: true/.test(line)) real.add(key);
    }
  }
  const pet = fs.readFileSync(path.join(src, 'kit/pet.js'), 'utf8');
  const modes = [...pet.match(/CURSOR_MODES = new Set\(\[(.+?)\]/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  for (const t of require(path.join(src, 'core/shop')).TOYS) {
    const d = pet.match(new RegExp('^  ' + t.key + ": \\{.*mode: '(\\w+)'", 'm'));
    if (d && modes.includes(d[1])) real.add(t.key);
  }
  assert.deepStrictEqual([...CURSOR_TOYS].sort(), [...real].sort());
  const { host } = makeHost();
  assert.ok(host.toyWorks('laser'));
  return asPhone(() => assert.ok(!host.toyWorks('laser') && host.toyWorks('ball')));
});
test('mobile: 폰의 자리 · 보이기 · 저전력은 data.json 의 PC 값을 안 덮는다', () => {
  const P = Object.create(require(path.join(src, 'plugin/main')).prototype);
  const kept = {};
  P.app = { loadLocalStorage: (k) => kept[k] || null, saveLocalStorage: (k, v) => (kept[k] = v) };
  const disk = { showPet: true, lowPower: false, position: { x: 900, v: 3 }, petName: '모찌' };
  P.settings = { data: { ...disk } };
  P.useLocalSettings(disk);
  assert.strictEqual(P.settings.data.lowPower, true, '폰은 저전력이 기본');
  assert.strictEqual(P.settings.data.position, null);
  P.settings.data.showPet = false;
  P.settings.data.petName = '나비';
  const out = P.settingsForDisk();
  assert.deepStrictEqual([out.showPet, out.lowPower, out.position.x, out.petName], [true, false, 900, '나비']);
});
test('host: 설정 화면에서 고양이를 껐다 켜면 무대가 다시 생긴다 (3.1.0)', () => {
  const { host, plugin } = makeHost();
  let n = 0;
  const p = plugin || host.plugin;
  p.mountStage = () => n++;
  p.updateStatus = p.updateStatus || (() => {});
  host.setSettings({ showPet: false });
  host.setSettings({ showPet: true });
  assert.strictEqual(n, 1);
});
test('stage: 고양이는 가운데 편집 영역만 걷고, 사이드바와 오른쪽 아래 알약은 비켜 선다 (2.8.0, 이슈 #22)', () => {
  const { PetStage } = require(path.join(src, 'plugin/stage'));
  const box = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
  const prev = globalThis.document;
  const run = (root, sb) => {
    const els = {
      '.workspace': { getBoundingClientRect: () => box(0, 0, 1400, 800) },
      '.workspace-split.mod-root': root && { getBoundingClientRect: () => root },
      '.status-bar': sb && { offsetParent: {}, getBoundingClientRect: () => sb },
    };
    globalThis.document = { querySelector: (q) => els[q] || null };
    const r = new PetStage({}, {}).rect();
    return [r.left, r.right, r.bottom];
  };
  try {
    // 리본 + 왼쪽 사이드바(0~300), 오른쪽 사이드바(1100~1400): 그 사이만, 알약(900~1100) 앞에서 멈춘다
    assert.deepStrictEqual(run(box(300, 0, 1100, 800), box(900, 771, 1100, 800)), [300, 896, 800]);
    // 알약이 없으면 편집 영역 오른쪽 끝까지
    assert.deepStrictEqual(run(box(300, 0, 1100, 800), null), [300, 1100, 800]);
    // 편집 영역이 너무 좁으면 예전처럼 작업 영역 전체
    assert.deepStrictEqual(run(box(600, 0, 800, 800), null), [0, 1400, 800]);
    // 가로로 꽉 찬 상태 표시줄(테마)은 바닥만 올리고 오른쪽은 줄이지 않는다
    assert.deepStrictEqual(run(box(300, 0, 1100, 800), box(0, 771, 1400, 800)), [300, 1100, 771]);
    // 루트 분할을 못 찾으면(옛 구조) 예전 그대로
    assert.deepStrictEqual(run(null, null), [0, 1400, 800]);
  } finally {
    globalThis.document = prev;
  }
});

/* ── 저장 파일 ── */

const safe = require(path.join(src, 'plugin/safedata'));
const fakeAdapter = (files) => ({
  files,
  exists: async (f) => f in files,
  read: async (f) => files[f],
  write: async (f, text) => void (files[f] = text),
});

test('safedata: 멀쩡한 파일·처음 설치는 그대로 읽는다', async () => {
  const good = { settings: { petName: 'Mochi' }, state: {} };
  const a = fakeAdapter({ 'p/data.json': JSON.stringify(good) });
  assert.deepStrictEqual(await safe.loadSafe(a, 'p'), { raw: good, source: 'data' });
  assert.deepStrictEqual(await safe.loadSafe(fakeAdapter({}), 'p'), { raw: null, source: 'none' });
  assert.deepStrictEqual(Object.keys(a.files), ['p/data.json']);
});

test('safedata: 깨진 파일은 백업으로 되살리고, 깨진 원본을 남긴다', async () => {
  const good = { settings: { petName: 'Mochi' }, state: { coins: 5 } };
  for (const broken of ['', '   ', '{"settings":{"petN', 'null', '[1,2]']) {
    const a = fakeAdapter({ 'p/data.json': broken, 'p/data.backup.json': JSON.stringify(good) });
    const r = await safe.loadSafe(a, 'p', 123);
    assert.strictEqual(r.source, 'backup', JSON.stringify(broken));
    assert.deepStrictEqual(r.raw, good);
    assert.strictEqual(a.files['p/data.broken-123.json'], broken);
  }
  // 백업도 없거나 백업도 깨졌으면 처음부터
  const b = fakeAdapter({ 'p/data.json': '{oops', 'p/data.backup.json': '{oops too' });
  assert.deepStrictEqual(await safe.loadSafe(b, 'p', 7), { raw: null, source: 'lost' });
  assert.strictEqual(b.files['p/data.broken-7.json'], '{oops');
});

test('safedata: 파일을 못 읽으면 던진다 (새 고양이로 덮어쓰지 않게)', async () => {
  const a = fakeAdapter({ 'p/data.json': '{}' });
  a.read = async () => {
    throw new Error('EBUSY');
  };
  await assert.rejects(() => safe.loadSafe(a, 'p'), /EBUSY/);
  // 깨진 원본을 남기지 못해도 던진다
  const b = fakeAdapter({ 'p/data.json': '{oops' });
  b.write = async () => {
    throw new Error('EACCES');
  };
  await assert.rejects(() => safe.loadSafe(b, 'p'), /EACCES/);
});

test('safedata: 백업은 하루에 한 번, 고양이가 있는 자료만', async () => {
  const a = fakeAdapter({});
  const good = { settings: { petName: 'Mochi' } };
  assert.strictEqual(await safe.backupDaily(a, 'p', good, undefined, '2026-9-30'), true);
  assert.deepStrictEqual(JSON.parse(a.files['p/data.backup.json']), good);
  assert.strictEqual(await safe.backupDaily(a, 'p', { settings: { petName: 'X' } }, '2026-9-30', '2026-9-30'), false);
  assert.strictEqual(await safe.backupDaily(a, 'p', null, undefined, '2026-10-1'), false);
  assert.strictEqual(await safe.backupDaily(a, 'p', {}, undefined, '2026-10-1'), false);
  assert.deepStrictEqual(JSON.parse(a.files['p/data.backup.json']), good);
});

test('코스튬 제안하기: 하우스 버튼 → 호스트 → 양식이 채워진 GitHub 새 이슈 (2.7.0, 이슈 #20)', () => {
  const fs = require('fs');
  const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.ok(rd('src/plugin/frame.js').includes("['costumeIdea', 'invoke', 'app:costume-idea']"));
  assert.ok(/case 'app:costume-idea':\s*this\.plugin\.openCostumeIdea\(\)/.test(rd('src/plugin/host.js')));
  const url = (rd('src/plugin/main.js').match(/const COSTUME_URL = '([^']+)'/) || [])[1];
  assert.ok(url && url.endsWith('/issues/new?template=costume.yml'), url);
  const form = rd('.github/ISSUE_TEMPLATE/costume.yml');
  assert.ok(/^name: Costume idea/m.test(form) && /^title: "Costume idea: "/m.test(form));
  const house = rd('src/kit/house.js');
  assert.ok(house.includes("case 'costumeIdea'") && house.includes('pet.costumeIdea()'));
  // 별 안내 창(모달)의 단추는 view 의 [data-act] 묶음에 안 들어가니 showStarAsk 안에서 따로 잇는다 (실제 옵시디언에서 잡음)
  const star = house.slice(house.indexOf('function showStarAsk'), house.indexOf('// ---------- 시작 ----------'));
  assert.ok(/\[data-act="costumeIdea"\][\s\S]*?addEventListener\('click', \(\) => pet\.costumeIdea\(\)\)/.test(star), '별 안내 창의 코스튬 제안하기 단추가 이어져 있다');
});

test('꿈틀 문어 모자: 상점 세트(머리·목·등), 네 언어 이름, 그림이 있다 (2.7.0, 이슈 #20)', () => {
  const fs = require('fs');
  const shop = require('../src/core/shop.js');
  const it = shop.ACCESSORIES.find((x) => x.key === 'octopushat');
  assert.ok(it && it.slot === 'set' && !it.stars, '코인으로 사는 세트');
  assert.deepStrictEqual(it.covers, ['head', 'neck', 'back']);
  for (const lang of I18N.LANGS) assert.ok(I18N.UI[lang]['item.octopushat'], lang + ' item.octopushat');
  const kit = fs.readFileSync(path.join(__dirname, '..', 'src/kit/accessories-7.js'), 'utf8');
  assert.ok(/octopushat: \{[\s\S]*?back\(g, a, c, t\)[\s\S]*?front\(g, a, c, t\)/.test(kit));
});

test('크리스마스 코스튬 9벌: 상점 값, 칸, 네 언어 이름, 그림이 있고 빌드 목록에 들어간다', () => {
  const fs = require('fs');
  const shop = require('../src/core/shop.js');
  const kit = fs.readFileSync(path.join(__dirname, '..', 'src/kit/accessories-xmas.js'), 'utf8');
  const want = { snowmanset: 'set', snowglobe: 'head', treeglasses: 'face', uglysweater: 'neck', giftsack: 'back', fireplace: 'back', candycane: 'hand', charitybell: 'hand', moonsleigh: 'effect' };
  for (const [k, slot] of Object.entries(want)) {
    const it = shop.ACCESSORIES.filter((x) => x.key === k);
    assert.strictEqual(it.length, 1, k);
    assert.ok(it[0].slot === slot && it[0].price > 0 && it[0].level > 0 && !it[0].stars, k);
    for (const lang of I18N.LANGS) assert.ok(I18N.UI[lang]['item.' + k], lang + ' item.' + k);
    assert.ok(new RegExp('^    ' + k + ': \\{', 'm').test(kit), k + ' 그림');
  }
  assert.deepStrictEqual(shop.ACCESSORIES.find((x) => x.key === 'snowmanset').covers, ['head', 'face', 'neck']);
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'scripts/build.js'), 'utf8').includes("'kit/accessories-xmas.js'"));
});

test('2차 시안 코스튬 10벌: 상점 값, 칸, 네 언어 이름, 그림이 있고 빌드 목록에 들어간다', () => {
  const fs = require('fs');
  const shop = require('../src/core/shop.js');
  const kit = fs.readFileSync(path.join(__dirname, '..', 'src/kit/accessories-10.js'), 'utf8');
  const want = { cupnoodle: ['set', 1300], vendingcat: ['set', 1700], astrocat: ['set', 2400], birthdaycake: ['head', 800], hamsterwheel: ['head', 900], dimsum: ['head', 700], blanketroll: ['neck', 700], ducklings: ['back', 1100], goldfishbag: ['hand', 600], happypainter: ['hand', 1500] };
  for (const [k, [slot, price]] of Object.entries(want)) {
    const it = shop.ACCESSORIES.filter((x) => x.key === k);
    assert.strictEqual(it.length, 1, k);
    assert.ok(it[0].slot === slot && it[0].price === price && it[0].level > 0 && !it[0].stars, k);
    for (const lang of I18N.LANGS) assert.ok(I18N.UI[lang]['item.' + k], lang + ' item.' + k);
    assert.ok(new RegExp('^    ' + k + ': \\{', 'm').test(kit), k + ' 그림');
  }
  assert.deepStrictEqual(shop.ACCESSORIES.find((x) => x.key === 'cupnoodle').covers, ['head', 'neck']);
  for (const k of ['vendingcat', 'astrocat']) assert.deepStrictEqual(shop.ACCESSORIES.find((x) => x.key === k).covers, ['head', 'face', 'neck'], k);
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'scripts/build.js'), 'utf8').includes("'kit/accessories-10.js'"));
});

test('홈 타일 (3.0): 아는 타일마다 타일과 시트가 있고, 할 일 입력칸은 폼에 이어진다', () => {
  const house = require('fs').readFileSync(path.join(__dirname, '..', 'src/kit/house.js'), 'utf8');
  const tiles = house.match(/const TILES = \{([^}]*)\}/)[1];
  const sheets = house.match(/const SHEETS = \{(.*)\};/)[1];
  const ids = JSON.parse(house.match(/const HOME_SECTIONS = (\[[^\]]*\]);/)[1].replace(/'/g, '"'));
  for (const id of ids) {
    assert.ok(new RegExp('\\b' + id + ': ').test(tiles), '타일 ' + id);
    if (id !== 'focus' && id !== 'map') assert.ok(new RegExp('\\b' + id + ': ').test(sheets), '시트 ' + id); // 집중과 노트 지도는 타일에서 다 한다
  }
  // 빈 자리(div.todo-add)를 폼으로 잘못 잡으면 시트에서 Enter 를 눌렀을 때 하우스가 통째로 새로 읽힌다
  assert.ok(house.includes("$('form.todo-add', view)"));
  for (const lang of I18N.LANGS) for (const k of ['focusGo', 'focusOn', 'breakOn', 'pet', 'more', 'quests', 'questsAll', 'notes', 'links']) assert.ok(I18N.UI[lang]['tile.' + k], lang + ' tile.' + k);
});

test('i18n: 의견 보내기·저장 파일 안내·자랑 카드에 플러그인 이름', () => {
  for (const lang of I18N.LANGS) {
    for (const k of ['obs.feedback', 'obs.feedbackDesc', 'obs.feedbackBtn', 'obs.dataRestored', 'obs.dataLost', 'obs.costumeIdea', 'obs.costumeIdeaBtn']) assert.ok(I18N.UI[lang][k], lang + ' ' + k);
    for (const k of ['card.footer', 'card.shareText']) assert.ok(I18N.UI[lang][k].includes('Vault Pet'), lang + ' ' + k);
  }
});

/* ── 1.2.3 ── */

test('usage: 노트를 지웠다 다시 만들어도(휴지통 복원·동기화·git) 같은 글은 다시 안 센다', () => {
  const u = new UsageTracker();
  u.observe('a/x.md', measure('가'.repeat(500)), new Date());
  assert.strictEqual(u.totals().c, 500);
  assert.strictEqual(u.totals().n, 1);
  u.remove('a/x.md');
  assert.strictEqual(u.has('a/x.md'), false);
  assert.strictEqual(u.known('a/x.md'), true, '지운 노트의 기록은 남겨 둔다');
  u.observe('a/x.md', measure('가'.repeat(500)), new Date(), { cap: 3000 });
  assert.strictEqual(u.totals().c, 500, '되살린 노트는 다시 안 센다');
  assert.strictEqual(u.totals().n, 1, '새 노트로도 다시 안 센다');
  u.keepOnly([]);
  u.observe('a/x.md', measure('가'.repeat(600)), new Date(), { cap: 3000 });
  assert.strictEqual(u.totals().c, 600, '꺼진 동안 지워졌다 돌아와도 늘어난 만큼만');
  u.canvas('c.canvas');
  u.remove('c.canvas');
  u.canvas('c.canvas');
  let cv = 0;
  for (const [, b] of u.eachBucket()) cv += (b.t && b.t.canvas) || 0;
  assert.strictEqual(cv, 1, '캔버스를 지웠다 만들어도 한 번');
});

test('usage: 붙여넣기·끌어다 놓기로 들어온 글은 세지 않는다', () => {
  const u = new UsageTracker();
  u.observe('n.md', measure('가'.repeat(20)), new Date());
  const skip = { c: 1000, l: 2 };
  const m = measure('가'.repeat(1050) + ' [[a]] [[b]] [[c]]');
  const r = u.observe('n.md', m, new Date(), { cap: 3000, linkCap: 30, skip });
  assert.strictEqual(r.dc, m.chars - 20 - 1000, '늘어난 글자에서 붙여 넣은 1,000자를 뺀 만큼만');
  assert.strictEqual(r.skipped.c, 1000);
  assert.strictEqual(r.skipped.l, 2);
  assert.strictEqual(r.dl, 1, '붙여 넣지 않은 링크만');
  assert.strictEqual(u.totals().c, 20 + r.dc);
});

test('host: 비눗방울 — 장난감과 모션이 키를 나눠 쓴다 (예전 보유자는 모션도 그대로)', async () => {
  const shop = require(path.join(src, 'core/shop'));
  assert.strictEqual(shop.find('bubbles').kind, 'toy');
  assert.strictEqual(shop.find('bubbleplay').kind, 'motion');
  const keys = [...shop.ACCESSORIES, ...shop.FOODS, ...shop.TOYS, ...shop.MOTIONS].map((x) => x.key);
  assert.strictEqual(new Set(keys).size, keys.length, '상점 키가 겹치지 않는다');
  for (const lang of I18N.LANGS) assert.ok(I18N.UI[lang]['motion.bubbleplay'], lang);
  // 예전 저장: 장난감 'bubbles' 를 샀고 모션 자리에 'bubbles' 를 끼워 뒀다
  const { host, settings, state } = makeHost({ state: { items: ['bubbles'] }, settings: { idleMotions: ['bubbles', 'loaf'], motions: { done: ['bubbles'] } } });
  assert.ok(state.get('items').includes('bubbleplay'));
  assert.deepStrictEqual(settings.get('idleMotions').slice(0, 1), ['bubbleplay']);
  assert.deepStrictEqual(settings.get('motions').done, ['bubbleplay']);
  // 2.0.0: 모션은 사지 않는다 (처음부터 다 열려 있다). 장난감이 따라 생기지도 않는다
  const fresh = makeHost();
  fresh.host.shop.state.set({ walletBonus: 100000 });
  assert.strictEqual(fresh.host.shop.blocker('bubbleplay'), 'motion');
  assert.ok(!(await fresh.host.onInvoke('shop:buy', null, 'bubbleplay')).ok);
  assert.ok(fresh.host.shop.canUseMotion('idle', 'bubbleplay'));
  assert.strictEqual(fresh.host.shop.owned('bubbles'), false);
  assert.ok(host);
});

/* ── 1.2.4 ── */

test('gauge: 고정 음식을 먹고 오래 꺼 둬도, 고정이 끝난 뒤의 시간만큼은 준다 (24시간 상한)', () => {
  const { Gauge } = require(path.join(src, 'core/gauge'));
  const HOUR = 3600e3;
  const t0 = Date.UTC(2026, 9, 1);
  // 1.3.0: 기운 게이지는 없어졌다 (예전 저장의 energy 값은 무시한다). tick(now)
  const st = new Store({ gauge: { food: 100, energy: 100, at: t0, foodLockUntil: t0 + 24 * HOUR, energyLockUntil: t0 + 24 * HOUR } }, {}, () => {});
  const g = new Gauge(st);
  g.tick(t0 + 48 * HOUR);
  assert.ok(g.get().food < 100, '고정이 끝난 24시간 동안은 줄어야 한다');
  assert.strictEqual(g.get().energy, undefined, '기운은 없다');
  const free = new Gauge(new Store({ gauge: { food: 100, at: t0 } }, {}, () => {}));
  free.tick(t0 + 24 * HOUR);
  assert.strictEqual(g.get().food, free.get().food, '고정 뒤 24시간 = 고정 없이 24시간');
  const locked = new Gauge(new Store({ gauge: { food: 100, at: t0, foodLockUntil: t0 + 24 * HOUR } }, {}, () => {}));
  locked.tick(t0 + 10 * HOUR);
  assert.strictEqual(locked.get().food, 100, '고정 동안은 그대로');
  assert.ok(locked.get().full, '고정 중이면 든든');
});

test('achievements: 보상 코스튬이 두 업적에 겹치지 않는다', () => {
  const items = ACHIEVEMENTS.map((a) => a.reward && a.reward.item).filter(Boolean);
  assert.strictEqual(new Set(items).size, items.length, items.filter((x, i) => items.indexOf(x) !== i).join(','));
});

/* ── 1.2.5 ── */

test('styles: 테마가 iframe 에 칠하는 배경·테두리·그림자를 펫 iframe 이 이긴다 (Retroma, 이슈 #3)', () => {
  const css = require('fs').readFileSync(path.join(src, 'plugin/styles.css'), 'utf8');
  const m = css.match(/iframe\.kitcommit-frame:not\(#[\w-]+\)\s*\{([^}]*)\}/);
  assert.ok(m, 'iframe.kitcommit-frame:not(#…) 규칙이 있어야 한다 (ID 우선순위로 테마 규칙을 이긴다)');
  for (const p of ['background: transparent', 'border: 0', 'border-radius: 0', 'box-shadow: none']) {
    assert.ok(m[1].includes(p), p);
  }
  assert.ok(!css.includes('!important'), '!important 없이 (옵시디언 자동 리뷰 CSS lint)');
});

/* ── 1.3.0 (킷커밋 데스크톱 0.3.0 ~ 0.4.0 반영) ── */

test('growth: 레벨은 80에서 멈추고, 그 뒤 2,000 XP 마다 별 하나 (별마다 500코인은 한 번만)', () => {
  assert.strictEqual(growth.levelOf(growth.XP_AT_MAX + 999999), 80);
  assert.strictEqual(growth.STAR_XP, 2000);
  const s = growth.starsOf(growth.XP_AT_MAX + 4500);
  assert.strictEqual(s.stars, 2);
  assert.strictEqual(s.starNext, 1500);
  const { host } = makeHost();
  const before = host.shop.wallet().balance;
  const g = { ...host.growth, xp: growth.XP_AT_MAX + 4500, stars: 2, maxed: true };
  assert.strictEqual(host.gamify.payStars(g), 2);
  assert.strictEqual(host.gamify.payStars(g), 0, '이미 준 별은 다시 안 준다');
  assert.strictEqual(host.shop.wallet().balance - before, 1000);
});

test('star shop: 별 코스튬 · 별 털색은 별로만 사고, 코스튬 개수 업적에는 안 들어간다', async () => {
  const shop = require(path.join(src, 'core/shop'));
  const stars = shop.ACCESSORIES.filter((x) => x.stars);
  assert.strictEqual(stars.length, 56);
  for (const lang of I18N.LANGS) for (const it of stars) assert.ok(I18N.UI[lang]['item.' + it.key], `${lang} item.${it.key}`);
  const { host } = makeHost();
  const sum = host.shop.summary();
  assert.ok(sum.star.length === 59 && !sum.acc.some((x) => x.stars), '별 물건은 코인 상점에 없다');
  host.shop.state.set({ walletBonus: 1e6 });
  const cheap = sum.star[0];
  assert.strictEqual((await host.onInvoke('shop:buy', null, cheap.key)).reason, 'stars', 'Lv80 전에는 별이 없다');
  // 별 5개를 땄다고 치고 털색(오로라, 별 3)을 산다
  host.growth = { ...host.growth, stars: 5, maxed: true };
  const r = await host.onInvoke('shop:buy', null, 'fur_aurora');
  assert.ok(r.ok, r.reason);
  assert.strictEqual(host.shop.starWallet().balance, 2);
  assert.strictEqual((await host.onInvoke('house:set', null, { fur: 'aurora' })).settings.fur, 'aurora');
  assert.strictEqual((await host.onInvoke('house:set', null, { fur: 'neon' })).settings.fur, 'aurora', '안 산 별 털색은 못 입는다');
  assert.ok(!(host.state.get('purchases') || []).some((p) => p.key === 'fur_aurora'), '별 물건은 코인 장부에 안 적는다');
  assert.ok(host.gamify.extra().totalAcc < shop.ACCESSORIES.length - 56);
});

test('star shop: 상점의 입기 버튼이 별 코스튬도 찾아서 산 세트를 입힌다 (#12)', async () => {
  const house = require('fs').readFileSync(path.join(src, 'kit/house.js'), 'utf8');
  const m = house.match(/const it = (.+?)\.find\(\(x\) => x\.key === el\.dataset\.shopWear\);/);
  assert.ok(m, '입기 버튼의 물건 찾기 줄이 있다');
  const { host } = makeHost();
  host.growth = { ...host.growth, stars: 6, maxed: true };
  const r = await host.onInvoke('shop:buy', null, 'xcelestialemperor');
  assert.ok(r.ok, r.reason);
  const list = new Function('D', `return ${m[1]};`)({ shop: host.shop.summary() });
  const it = list.find((x) => x.key === 'xcelestialemperor');
  assert.ok(it && it.slot === 'set', '버튼이 산 별 세트를 찾는다');
  const p = await host.onInvoke('house:set', null, { outfit: { [it.slot]: it.key } });
  assert.strictEqual(p.settings.outfit.set, 'xcelestialemperor');
});

test('ears: 귀 모양은 정해진 13가지만, 고르면 펫 판에 바로 간다', async () => {
  const { host, sent } = makeHost();
  assert.strictEqual(growth.EAR_SHAPES.length, 13);
  for (const lang of I18N.LANGS) for (const k of growth.EAR_SHAPES) assert.ok(I18N.UI[lang]['ear.' + k], `${lang} ear.${k}`);
  assert.strictEqual((await host.onInvoke('house:set', null, { ears: 'fox' })).settings.ears, 'fox');
  assert.strictEqual((await host.onInvoke('house:set', null, { ears: 'wings' })).settings.ears, 'fox');
  assert.ok(sent.some(([ch, x]) => ch === 'pet:config' && x.ears === 'fox'));
});

test('tail: 꼬리 모양은 긴 꼬리 · 짧은 꼬리만, 고르면 펫 판에 바로 간다 (#23)', async () => {
  const { host, sent } = makeHost();
  assert.deepStrictEqual(growth.TAIL_SHAPES, ['long', 'bob']);
  for (const lang of I18N.LANGS) for (const k of growth.TAIL_SHAPES) assert.ok(I18N.UI[lang]['tail.' + k], `${lang} tail.${k}`);
  assert.strictEqual((await host.onInvoke('house:get')).settings.tail, 'long');
  assert.strictEqual((await host.onInvoke('house:set', null, { tail: 'bob' })).settings.tail, 'bob');
  assert.strictEqual((await host.onInvoke('house:set', null, { tail: 'none' })).settings.tail, 'bob');
  assert.ok(sent.some(([ch, x]) => ch === 'pet:config' && x.tail === 'bob'));
});

test('house:set: 켜고 끄기는 true/false 만, 시각은 HH:MM 만, 테마 · 카드 설정은 아는 값만', async () => {
  const { host } = makeHost();
  let p = await host.onInvoke('house:set', null, { chatter: 'yes', lunchTime: '25:99', theme: 'neon', sleepyAfterMin: 999 });
  assert.strictEqual(p.settings.chatter, true);
  assert.strictEqual(p.settings.lunchTime, '11:50');
  assert.strictEqual(p.settings.theme, 'auto');
  assert.ok(p.settings.sleepyAfterMin <= p.settings.sleepAfterMin, '졸기 시작은 잠들기보다 늦을 수 없다');
  p = await host.onInvoke('house:set', null, { theme: 'mint', cardPrefs: { period: 'last', cells: ['written', 'tokens', 'links', 'written'], theme: 'night', caption: 'a'.repeat(80), x: 1 } });
  assert.strictEqual(p.settings.theme, 'mint');
  assert.deepStrictEqual(p.settings.cardPrefs, { period: 'last', cells: ['written', 'links'], theme: 'night', caption: 'a'.repeat(40) });
});

test('recap: 이번 달 · 지난달 · 처음부터 글쓰기 카드 숫자 (뺀 폴더는 빼고)', () => {
  const { recap, longestStreak } = require(path.join(src, 'core/recap'));
  const usage = new UsageTracker();
  const day = (d, h) => new Date(2026, 9, d, h);
  usage.add('일기/a.md', day(1, 9), 1000, 3, 1, {});
  usage.add('일기/a.md', day(2, 21), 300, 1, 0, {});
  usage.add('일기/b.md', day(3, 21), 2500, 0, 1, {});
  usage.add('비밀/c.md', day(3, 22), 9000, 9, 1, {});
  usage.add('일기/a.md', new Date(2026, 8, 20, 10), 700, 0, 0, {});
  usage.setExcluded([require(path.join(src, 'core/usage')).folderKey('비밀')]);
  const now = new Date(2026, 9, 10, 12).getTime();
  const R = recap(usage, 'month', { now, folderName: () => '일기' });
  assert.strictEqual(R.written, 3800);
  assert.strictEqual(R.links, 4);
  assert.strictEqual(R.notes, 2);
  assert.strictEqual(R.activeDays, 3);
  assert.strictEqual(R.streak, 3);
  assert.strictEqual(R.busiest.day, '2026-10-03');
  assert.strictEqual(R.peakHour, 21);
  assert.strictEqual(R.favFolder, '일기');
  assert.strictEqual(R.folders, 1);
  assert.strictEqual(recap(usage, 'last', { now }).written, 700);
  assert.strictEqual(recap(usage, 'all', { now }).written, 4500);
  assert.strictEqual(longestStreak(['2026-10-01', '2026-10-03', '2026-10-04']), 2);
});

test('host: 리캡 카드 숫자는 card:recap 으로, 카드에 Claude · 토큰 이야기는 없다', async () => {
  const { host } = makeHost();
  const r = await host.onInvoke('card:recap', null, 'all');
  for (const k of ['written', 'links', 'notes', 'sessions', 'activeDays', 'streak', 'coins', 'daily', 'levelTo']) assert.ok(r[k] !== undefined, k);
  for (const lang of I18N.LANGS) {
    for (const k of ['rc.headline', 'rc.shareText', 'rc.notes', 'rc.folders', 'card.headline', 'card.shareText', 'mgroup.claude', 'mgroup.sub.claude', 'set.themeSub', 'shop.starRoad', 'ach.bored_10.desc', 'wn.bubble.d', 'wn.streak.t', 'wn.streak.d']) {
      const v = I18N.UI[lang][k];
      assert.ok(v, `${lang} ${k}`);
      assert.ok(!/claude|토큰|token|윈도우|windows|8,000|kitcommit/i.test(v.replace(/[{][a-zA-Z]+[}]/g, '')), `${lang} ${k}: ${v}`);
    }
    for (const kind of ['memory', 'toyOffer']) for (const s of I18N.LINE[lang][kind].angel) assert.ok(!/claude|메시지|message/i.test(s), `${lang} ${kind}: ${s}`);
  }
});

test('bubbles: 수다는 한 시간에 한 번, 업적 · 보상은 한 말풍선 (오늘의 소식은 2.0.0 에 없앴다)', async () => {
  const { host, sent } = makeHost();
  const n0 = sent.filter(([ch]) => ch === 'pet:bubble').length;
  host.bubble('수다 하나', 'chatter');
  host.bubble('수다 둘', 'chatter');
  assert.strictEqual(sent.filter(([ch]) => ch === 'pet:bubble').length - n0, 1);
  host.queueNews({ achievement: { id: 'write_1', xp: 50 }, reward: { coins: 250 } });
  host.queueNews({ achievement: { id: 'link_1', xp: 50 }, reward: { food: { churu: 2 } } });
  host.flushNews();
  const last = sent.filter(([ch]) => ch === 'pet:bubble').pop()[1];
  assert.strictEqual(last.kind, 'achieve');
  assert.ok(/2/.test(last.text) && last.text.includes('250'), last.text);
  assert.strictEqual(host.state.get('news'), undefined);
});

/* ── 2.0.0: 모션 · 퀘스트 · 할 일 · 홈 · 옮기기 ── */

test('motions: 모두 처음부터 열려 있고 상점에 안 나오며, 지운 모션을 산 값은 한 번만 돌려준다', async () => {
  const shop = require(path.join(src, 'core/shop'));
  const { host, state, settings } = makeHost({ state: { items: ['none', 'soju', 'trophy'], walletSpent: 2000 }, settings: { motions: { rest: ['soju', 'cafe'] } } });
  assert.strictEqual(shop.MOTIONS.length, 44);
  for (const m of shop.MOTIONS) for (const slot of m.rec) assert.ok(host.shop.canUseMotion(slot, m.key), m.key);
  assert.ok(!shop.MOTIONS.some((m) => 'price' in m || 'level' in m), '값 · 레벨이 없다');
  // 지운 모션(소주 850)은 돌려주고 옷장에서 뺀다. 남은 모션(트로피)은 공짜가 됐으니 안 돌려준다
  assert.ok(!state.get('items').includes('soju'));
  assert.strictEqual(state.get('walletSpent'), 2000 - 850);
  assert.ok(state.get('retiredPaid').includes('soju'));
  assert.deepStrictEqual(host.motionList('rest'), ['cafe'], '지운 모션은 상황 칸에서도 빠진다');
  // 다른 기기(옛 버전)의 옷장이 합쳐져 되살아나도 두 번 돌려주지 않는다
  state.set({ items: [...state.get('items'), 'soju'] });
  host.migrateShop();
  assert.strictEqual(state.get('walletSpent'), 2000 - 850);
  assert.ok(!state.get('items').includes('soju'));
  assert.ok(!(await host.onInvoke('shop:buy', null, 'trophy')).ok, '모션은 살 수 없다');
  assert.ok(settings);
});

test('motions: 상황마다 끌 수 있다 — 잠깐 하는 상황은 모션 없이, 머무는 상황은 기본 자세로', async () => {
  const { host, sent } = makeHost();
  await host.onInvoke('house:set', null, { motionsOff: ['levelup', 'work', 'nope', 'poke'] });
  assert.deepStrictEqual(host.settings.get('motionsOff'), ['levelup', 'work', 'poke'], '모르는 상황 키는 버린다');
  assert.strictEqual(host.motionFor('levelup'), null);
  assert.deepStrictEqual(host.motionList('work'), ['type']);
  sent.length = 0;
  host.act('levelup');
  assert.ok(!sent.some(([ch]) => ch === 'pet:action'), '끈 상황은 아무 모션도 안 보낸다');
  host.brain.mood = 'active';
  host.poke();
  assert.ok(sent.some(([ch, a]) => ch === 'pet:action' && a === 'purr'), '쓰다듬기를 꺼도 가르릉은 한다');
  const p = host.housePayload();
  assert.deepStrictEqual(p.motion.off.sort(), ['levelup', 'poke', 'work']);
  // 세트 옷 전용 모션 섞기 끄기
  host.cleanOutfit = () => ({ set: 'ninjaset' });
  assert.ok(host.setMotions().length > 0);
  await host.onInvoke('house:set', null, { setMotionsOn: false });
  assert.deepStrictEqual(host.setMotions(), []);
});

test('quests: 옵시디언 습관만 — 고양이 돌보기 퀘스트가 없고, 종류마다 글 · 안내가 세 언어로 있다', () => {
  const { QUEST_POOL } = require(path.join(src, 'core/gamify'));
  const types = QUEST_POOL.map((q) => q.type);
  for (const gone of ['poke', 'lift', 'fed', 'snack', 'catch', 'rest', 'spend', 'xp', 'opens', 'sessions']) assert.ok(!types.includes(gone), gone);
  for (const want of ['tags', 'daily', 'props', 'organize', 'orphans', 'todos', 'graph']) assert.ok(types.includes(want), want);
  for (const lang of I18N.LANGS) {
    for (const q of QUEST_POOL) {
      assert.ok(I18N.UI[lang]['quest.' + q.type], `${lang} quest.${q.type}`);
      assert.ok(I18N.UI[lang]['skill.' + q.skill + '.how'], `${lang} skill.${q.skill}.how`);
    }
  }
});

test('quests: 예전 퀘스트 묶음(쓰다듬기 등)은 새로 뽑고, 태그 퀘스트는 단 태그만큼 오른다', () => {
  const { host, state, usage } = makeHost({ state: { questSet: { id: 'old', at: Date.now(), list: [{ type: 'poke', tier: 'easy', target: 3, xp: 25, base: 0 }], claimed: [] } } });
  let q = host.gamify.quests();
  assert.ok(q.length === 3 && !q.some((x) => x.type === 'poke'));
  // 태그 퀘스트 하나로 바꿔 놓고 태그를 단다
  state.set({ questSet: { id: 'x', at: Date.now(), list: [{ type: 'tags', tier: 'easy', target: 2, xp: 30, base: 0 }], claimed: [] } });
  usage.observe('일기/t.md', measure('가'.repeat(20)), new Date(), { baseline: true });
  usage.observe('일기/t.md', measure('가'.repeat(20) + ' #하나 #둘'), new Date());
  q = host.gamify.quests();
  assert.strictEqual(q[0].value, 2);
  assert.ok(q[0].done && q[0].skill === 'tag');
  // 외톨이 노트가 없으면 외톨이 퀘스트는 안 뽑힌다
  for (let i = 0; i < 30; i++) assert.ok(!host.gamify.newQuestSet().list.some((x) => x.type === 'orphans'));
  host.plugin.orphanList = () => ['a.md'];
  let seen = false;
  for (let i = 0; i < 200 && !seen; i++) seen = host.gamify.newQuestSet().list.some((x) => x.type === 'orphans');
  assert.ok(seen);
});

test('quests: 외톨이가 1개면 목표가 1개보다 큰 외톨이 퀘스트는 안 나온다 (2.9.0)', () => {
  const { host } = makeHost();
  host.plugin.orphanList = () => ['a.md'];
  for (let i = 0; i < 200; i++) {
    const o = host.gamify.newQuestSet().list.find((x) => x.type === 'orphans');
    assert.ok(!o || o.target <= 1, '외톨이 1개인데 목표 ' + (o && o.target));
  }
});

test('quests: 3시간 전이라도 하루 한 번은 못 끝낸 퀘스트만 바꾼다 (2.9.0)', () => {
  const { host, state } = makeHost();
  const set = { id: 'q1', at: Date.now(), list: [
    { type: 'chars', tier: 'hard', target: 3000, xp: 120, base: 0 },
    { type: 'links', tier: 'normal', target: 5, xp: 60, base: 0 },
    { type: 'graph', tier: 'easy', target: 1, xp: 30, base: -1 }, // 이미 끝냄
  ], claimed: ['q1:graph'] };
  state.set({ questSet: set, questSwapDay: null });
  let qi = host.gamify.questInfo();
  assert.ok(qi.canRefresh && qi.free);
  assert.strictEqual(host.gamify.refreshQuests(), true);
  const after = host.gamify.st.questSet;
  assert.strictEqual(after.id, 'q1', '묶음과 3시간 시계는 그대로');
  assert.strictEqual(after.at, set.at);
  assert.ok(after.list.some((q) => q.type === 'graph'), '끝낸 퀘스트는 남는다');
  assert.ok(!after.list.some((q) => q.type === 'chars' || q.type === 'links'), '못 끝낸 것은 다른 종류로');
  assert.deepStrictEqual(after.list.map((q) => q.tier), ['hard', 'normal', 'easy']);
  qi = host.gamify.questInfo();
  assert.ok(!qi.canRefresh && !qi.free, '오늘은 한 번만');
  assert.strictEqual(host.gamify.refreshQuests(), false);
});

test('출석: 보너스를 받은 날은 연속 출석에 들어가고, 장부에도 1일째부터 적힌다 (2.9.0)', () => {
  const { host, state } = makeHost();
  state.set({ attendDay: null, bonus: [] });
  host.gamify.tick(Date.now(), 0);
  assert.strictEqual(host.gamify.streaks().current, 1);
  const b = host.gamify.st.bonus.find((x) => x.why && x.why.k === 'bonus.attend');
  assert.ok(b && b.why.v.d === 1 && b.xp === 20, JSON.stringify(b));
});

test('achievements: 모션 수집 · 먹고 싶은 것 · 초대장 업적이 없고, 정리 습관 묶음이 있다. 모션 보상은 코인으로. 보물 업적 셋은 돌아왔다 (2.2.0)', () => {
  const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
  for (const gone of ['motion_10', 'motion_30', 'craving_1', 'invite_ok', 'smoke_break']) assert.ok(!ids.has(gone), gone);
  for (const want of ['prop_1', 'move_1', 'orphan_1', 'graph_1', 'views_all', 'todo_1', 'dailyc_1k', 'treasure_1', 'treasure_10', 'treasure_all']) assert.ok(ids.has(want), want);
  assert.ok(CATS.includes('organize'));
  const shop = require(path.join(src, 'core/shop'));
  for (const a of ACHIEVEMENTS) if (a.reward && a.reward.item) assert.ok(!shop.find(a.reward.item, 'motion'), `${a.id}: 모션 보상`);
});

test('usage: 속성 · 데일리 노트 글자를 센다. 예전 기록은 속성 기준만 잡는다 (2.0.0)', () => {
  const u = new UsageTracker();
  u.observe('2026-10-28.md', { chars: 0, words: 0, links: 0, prop: 0 }, new Date(), { baseline: true });
  u.observe('2026-10-28.md', measure('---\nstatus: draft\ndate: x\n---\n' + '가'.repeat(30)), new Date());
  assert.strictEqual(u.totals().f.prop, 2);
  assert.strictEqual(u.totals().f.dailyc, 30);
  // 1.6.1 기록(속성 칸 없음)은 처음 볼 때 기준만
  const old = new UsageTracker({ files: {} });
  old.observe('a.md', measure('가'.repeat(20)), new Date(), { baseline: true });
  old.d.files[Object.keys(old.d.files)[0]].length = 11; // [.., 단어] 까지만
  old.observe('a.md', measure('---\na: 1\nb: 2\n---\n' + '가'.repeat(20)), new Date());
  assert.ok(!old.totals().f.prop, '이미 달아 둔 속성은 안 센다');
  // 플러그인이 데일리 노트 알아보기를 바꿔 끼운다 (코어 데일리 노트 설정)
  const d = new UsageTracker();
  d.dailyTest = (p) => p.startsWith('Journal/');
  d.observe('Journal/오늘.md', measure('가'.repeat(15)), new Date());
  d.observe('2026-10-28.md', measure('가'.repeat(15)), new Date());
  assert.strictEqual(d.totals().f.dailyc, 15);
});

test('todos: 플러그인 안에서만 만들고 고치고 지운다. 끝내면 한 번만 센다 (만든 지 1분 넘은 것만)', async () => {
  const { Todos, COUNT_AFTER_MS } = require(path.join(src, 'core/todos'));
  const { host, state } = makeHost();
  let r = await host.onInvoke('todo:add', null, '  보고서   초안  ');
  assert.ok(r.ok);
  assert.strictEqual(r.payload.todos.open[0].text, '보고서 초안');
  assert.ok(!(await host.onInvoke('todo:add', null, '   ')).ok, '빈 글은 안 된다');
  await host.onInvoke('todo:add', null, '둘째');
  const [a, b] = state.get('todos');
  await host.onInvoke('todo:move', null, b.id, 0);
  assert.deepStrictEqual(state.get('todos').map((x) => x.text), ['둘째', '보고서 초안']);
  await host.onInvoke('todo:edit', null, a.id, '보고서 끝내기');
  assert.strictEqual(state.get('todos').find((x) => x.id === a.id).text, '보고서 끝내기');
  // 만들자마자 끝내면 안 센다
  await host.onInvoke('todo:toggle', null, b.id);
  assert.ok(!(host.gamify.st.cnt || {}).todoDone);
  // 1분 지난 할 일은 한 번만
  state.set({ todos: state.get('todos').map((x) => ({ ...x, at: x.at - COUNT_AFTER_MS - 1 })) });
  await host.onInvoke('todo:toggle', null, a.id);
  await host.onInvoke('todo:toggle', null, a.id);
  await host.onInvoke('todo:toggle', null, a.id);
  assert.strictEqual(host.gamify.st.cnt.todoDone, 1);
  r = await host.onInvoke('todo:clear', null);
  assert.strictEqual(r.payload.todos.done.length, 0);
  assert.deepStrictEqual(state.get('todoTomb').sort(), [a.id, b.id].sort());
  // 100개까지
  const t = new Todos(new Store({}, {}, () => {}));
  for (let i = 0; i < 100; i++) t.add('x' + i);
  assert.strictEqual(t.add('넘침').reason, 'full');
  assert.strictEqual(t.add('가'.repeat(500)).reason, 'full');
  assert.strictEqual(new Todos(new Store({}, {}, () => {})).add('가'.repeat(500)).item.text.length, 200);
});

test('sync: 할 일은 id 로 합치고, 늦게 고친 쪽 · 어느 기기에서든 지운 건 빠진다', () => {
  const base = devData();
  base.state.todos = [{ id: 'a', text: 'A', done: false, at: 1, up: 1 }, { id: 'b', text: 'B', done: false, at: 1, up: 1 }];
  const mine = clone(base);
  const theirs = clone(base);
  mine.state.todos = [{ id: 'a', text: 'A2', done: false, at: 1, up: 5 }, { id: 'b', text: 'B', done: false, at: 1, up: 1 }, { id: 'c', text: 'C', done: false, at: 6, up: 6 }];
  theirs.state.todos = [{ id: 'a', text: 'A', done: true, at: 1, up: 9 }, { id: 'd', text: 'D', done: false, at: 7, up: 7 }];
  theirs.state.todoTomb = ['b'];
  const m = mergeData(sharedOf(base), mine, theirs, { now: SYNC_T0 });
  assert.deepStrictEqual(m.state.todos.map((x) => x.id), ['a', 'c', 'd']);
  assert.strictEqual(m.state.todos[0].done, true, '늦게 고친 쪽');
  assert.deepStrictEqual(m.state.todoTomb, ['b']);
});

test('migrate v2: 그날의 기분 · 먹고 싶은 것 · 소식만 지우고, 보물 · 친구 · 공방 기록은 그대로 둔다 (한 번만, 2.2.0)', () => {
  const { migrateV2 } = require(path.join(src, 'core/migrate2'));
  const keep = { treasures: { bottlecap: 3, worm: 1, oldkey: 1 }, treasureSeen: ['bottlecap', 'worm', 'oldkey', 'receipt'], eventLoot: [{ id: 'x', key: 'receipt', at: 1 }], eventLog: { day: 'd', n: 2, last: 1 }, workshopMade: [{ key: 'capcrown', at: 1 }, { key: 'gatekeeper', at: 2 }], friends: { list: { dust: { pts: 60, visits: 9, wear: { set: 'gatekeeper' } } }, migrated: true }, guests: { dust: { visits: 1 } } };
  const st = new Store({ ...clone(keep), items: ['none', 'capcrown'], craving: {}, temper: {}, news: {}, walletBonus: 10 }, {}, () => {});
  const r = migrateV2(st);
  assert.deepStrictEqual(r.removed.sort(), ['craving', 'news', 'temper']);
  for (const k of ['craving', 'temper', 'news']) assert.strictEqual(st.get(k), undefined, k);
  for (const [k, v] of Object.entries(keep)) assert.deepStrictEqual(st.get(k), v, k);
  assert.strictEqual(st.get('walletBonus'), 10, '보물을 코인으로 바꾸지 않는다');
  assert.deepStrictEqual(st.get('items'), ['none', 'capcrown'], '친구가 입은 옷은 친구에게 그대로');
  assert.strictEqual(migrateV2(st), null, '두 번은 안 한다');
  // 1.x 에서 바로 올라와도 보물 · 친구 · 바닥 보물이 남는다 (바닥 보물은 켤 때 상자로)
  const { host, state } = makeHost({ state: clone(keep) });
  assert.strictEqual(state.get('treasures').receipt, 1, '바닥 보물은 상자로');
  assert.strictEqual(state.get('treasures').bottlecap, 3);
  assert.strictEqual(host.friends.summary().list.find((f) => f.id === 'dust').level, 3);
  assert.ok(host.workshop.summary().recipes.find((x) => x.key === 'gatekeeper').made, '선물한 공방 코스튬도 만든 기록은 남는다');
  // 공방 코스튬은 상점에서도 판다 (2.0.0) · 공방에서도 만든다 (2.2.0)
  const shop = require(path.join(src, 'core/shop'));
  const gk = shop.find('gatekeeper');
  assert.ok(gk.price > 0 && gk.workshop);
  // 초대장 쿠키는 상점에서 빠지고 창고분은 돌려준다 (돌아오지 않았다)
  const inv = makeHost({ state: { pantry: { inviteCookie: 2 }, walletSpent: 5000 } });
  assert.ok(!inv.state.get('pantry').inviteCookie);
  assert.strictEqual(inv.state.get('walletSpent'), 4000);
  assert.ok(!shop.FOODS.some((x) => x.key === 'inviteCookie'));
});

test('focus: 마친 뒤 쉬는 시간을 켜고, 끝나면 다시 하자고 한다 (2.0.0)', async () => {
  const { host, sent } = makeHost();
  const t0 = Date.now();
  host.focusStart(25);
  assert.strictEqual(host.goals.breakStart(5, t0), null, '집중 중에는 쉬기를 못 켠다');
  host.focusTick(t0 + 25 * 60_000 + 1000);
  const p = await host.onInvoke('focus:break', null, 10);
  assert.strictEqual(p.focus.brk.min, 10);
  assert.strictEqual(p.focus.total.today, 1);
  sent.length = 0;
  assert.strictEqual(host.breakTick(Date.now() + 5 * 60_000), null, '아직');
  assert.strictEqual(host.breakTick(Date.now() + 10 * 60_000 + 1000).min, 10);
  assert.ok(sent.some(([ch, x]) => ch === 'pet:bubble' && x.kind === 'focus'));
  assert.strictEqual(host.goals.focusInfo().brk, null);
  // 쉬다가 다시 집중하면 쉬기는 끝난다
  host.breakStart(5);
  host.focusStart(15);
  assert.strictEqual(host.goals.focusInfo().brk, null);
});

test('focus: 포모도로 반복은 집중 → 5분 쉬기를 4판 잇고, 네 번째는 15분 쉰 뒤 멈춘다 (2.8.0, 이슈 #22)', () => {
  const { host, sent } = makeHost();
  host.setSettings({ focusCycle: true });
  assert.strictEqual(host.settings.get('focusCycle'), true);
  let now = new Date().setHours(9, 0, 0, 0); // 밤에 돌려도 네 판이 자정을 넘지 않게
  host.focusStart(25, 0, now);
  for (let n = 1; n <= 4; n++) {
    const f = host.goals.focusInfo(now);
    assert.ok(f.on && f.round === n && f.min === 25, `${n}번째 판 집중 중`);
    now = f.end + 1000;
    sent.length = 0;
    host.focusTick(now);
    const b = host.goals.focusInfo(now).brk;
    assert.ok(b && b.round === n && b.min === (n === 4 ? 15 : 5), `${n}번째 판 뒤 쉬기 ${b && b.min}`);
    assert.ok(sent.some(([ch, x]) => ch === 'pet:bubble' && x.kind === 'focus'));
    now = b.end + 1000;
    host.breakTick(now);
  }
  const end = host.goals.focusInfo(now);
  assert.ok(!end.on && !end.brk, '한 세트가 끝나면 멈춘다');
  assert.strictEqual(end.total.today, 4);
  // 쉬는 중에 '다시 집중'을 누르면 다음 판으로 이어진다
  now += 60_000;
  host.focusStart(15, 0, now);
  host.focusTick(now + 15 * 60_000 + 1000);
  host.focusStart(15, 0, now + 15 * 60_000 + 2000);
  assert.strictEqual(host.goals.focusInfo(now + 15 * 60_000 + 3000).round, 2);
  // 끄면 예전처럼 쉬기를 저절로 켜지 않는다
  host.focusStop(true);
  host.setSettings({ focusCycle: false });
  host.focusStart(25, 0, now);
  host.focusTick(now + 25 * 60_000 + 1000);
  assert.strictEqual(host.goals.focusInfo(now + 25 * 60_000 + 2000).brk, null);
});

test('vaultmap: 노트 지도 · 외톨이 노트 · 최근 노트는 읽기만 하고, 없는 노트는 열지(만들지) 않는다', async () => {
  const vm = require(path.join(src, 'plugin/vaultmap'));
  const KitCommitPlugin = require(path.join(src, 'plugin/main'));
  const mk = (p, mtime = 1) => Object.assign(new fakeObsidian.TFile(), { path: p, extension: p.split('.').pop(), stat: { mtime } });
  const files = ['a.md', 'b.md', 'c.md', 'lonely.md', 'x/d.md', 'secret/e.md'].map((p, i) => mk(p, i));
  const opened = [];
  const app = {
    vault: { getMarkdownFiles: () => files, getAbstractFileByPath: (p) => files.find((f) => f.path === p) || null, create: () => assert.fail('노트를 만들면 안 된다') },
    metadataCache: { resolvedLinks: { 'a.md': { 'b.md': 1 }, 'b.md': { 'c.md': 1, 'b.md': 1 }, 'c.md': {}, 'lonely.md': {}, 'x/d.md': { 'a.md': 2 }, 'secret/e.md': { 'a.md': 1 } } },
    workspace: { getLastOpenFiles: () => ['b.md', 'gone.md', 'secret/e.md', 'a.md'], getLeaf: () => ({ openFile: (f) => opened.push(f.path) }), openLinkText: () => assert.fail('openLinkText 는 없는 노트를 만든다') },
  };
  const ex = (p) => p.startsWith('secret/');
  const g = vm.localGraph(app, 'a.md', ex);
  assert.strictEqual(g.nodes[0].path, 'a.md');
  assert.deepStrictEqual(g.nodes.map((n) => n.path).sort(), ['a.md', 'b.md', 'c.md', 'x/d.md'], '두 걸음까지 · 뺀 폴더 빼고');
  assert.ok(g.edges.length >= 3);
  assert.strictEqual(vm.localGraph(app, 'nope.md'), null);
  // 3.0 홈 타일: 자리가 남으면 볼트의 다른 노트로 채운다. 두 걸음 안쪽은 그대로이고 뺀 폴더는 안 들어간다
  const all = app.vault.getMarkdownFiles().map((f) => f.path).filter((p) => !ex(p));
  const gf = vm.localGraph(app, 'a.md', ex, undefined, true);
  assert.deepStrictEqual(gf.nodes.slice(0, g.nodes.length), g.nodes);
  assert.deepStrictEqual(gf.nodes.map((n) => n.path).sort(), [...new Set([...all, 'a.md'])].sort());
  assert.strictEqual(vm.localGraph(app, 'a.md', ex, 3, true).nodes.length, 3, '넘치지 않는다');
  assert.ok(all.includes(vm.hubNote(app, ex)), '연 노트가 없을 때의 가운데');
  assert.deepStrictEqual(vm.orphanNotes(app, ex), ['lonely.md']);
  assert.deepStrictEqual(vm.recentNotes(app, ex).map((x) => x.path), ['b.md', 'a.md']);
  // 플러그인의 노트 열기: 있는 것만
  const self = { app };
  assert.strictEqual(await KitCommitPlugin.prototype.openNote.call(self, 'nope.md'), false);
  assert.strictEqual(await KitCommitPlugin.prototype.openNote.call(self, 'b.md'), true);
  assert.deepStrictEqual(opened, ['b.md']);
  // 코어 데일리 노트 설정으로 알아보기
  const prevMoment = globalThis.window && globalThis.window.moment;
  globalThis.window = globalThis.window || {};
  globalThis.window.moment = (s, f) => ({ isValid: () => f === 'YYYY-MM-DD' && /^\d{4}-\d{2}-\d{2}$/.test(s) });
  const dapp = { internalPlugins: { getPluginById: () => ({ enabled: true, instance: { options: { folder: 'Daily', format: 'YYYY-MM-DD' } } }) } };
  const isDaily = vm.dailyMatcher(dapp);
  assert.ok(isDaily('Daily/2026-10-28.md') && !isDaily('2026-10-28.md') && !isDaily('Daily/메모.md'));
  assert.strictEqual(vm.dailyMatcher({}), null);
  globalThis.window.moment = prevMoment;
});

test('plugin: 노트 옮기기 · 이름 바꾸기 · 화면 열어 보기 · 외톨이 이어 주기를 센다 (2.0.0)', () => {
  const KitCommitPlugin = require(path.join(src, 'plugin/main'));
  const P = KitCommitPlugin.prototype;
  const got = [];
  const host = { loading: false, noteSkill: (k, n = 1) => got.push([k, n]) };
  const mk = (p) => Object.assign(new fakeObsidian.TFile(), { path: p, extension: 'md' });
  const self = { host, isExcludedPath: (p) => p.startsWith('.') };
  P.noteRename.call(self, mk('정리/a.md'), 'a.md');
  P.noteRename.call(self, mk('정리/b2.md'), '정리/b.md');
  P.noteRename.call(self, mk('.trash/c.md'), 'c.md');
  assert.deepStrictEqual(got.splice(0), [['move', 1], ['retitle', 1]]);
  const leaf = (type) => ({ view: { getViewType: () => type } });
  P.noteView.call(self, leaf('graph'));
  P.noteView.call(self, leaf('graph'));
  P.noteView.call(self, leaf('markdown'));
  P.noteView.call(self, leaf('search'));
  assert.deepStrictEqual(got.splice(0), [['view_graph', 1], ['view_search', 1]]);
  // 외톨이: 링크를 얻은 노트만, 한 노트는 한 번만
  const data = {};
  let orphans = ['a.md', 'b.md'];
  const o = { host, state: { get: (k) => data[k], set: (p) => Object.assign(data, p) }, orphanList: () => orphans, app: { vault: { getAbstractFileByPath: (p) => (p === 'gone.md' ? null : {}) } } };
  P.orphanTick.call(o);
  orphans = ['b.md'];
  P.orphanTick.call(o);
  orphans = ['a.md', 'b.md'];
  P.orphanTick.call(o);
  orphans = ['b.md'];
  P.orphanTick.call(o);
  assert.deepStrictEqual(got, [['orphanFix', 1]]);
});

test('house · 펫 화면: 하우스가 부르는 pet.* 통로는 frame.js 에 다 있고, 없앤 기능(기분 · 먹고 싶은 것 · 소식)은 안 부른다', () => {
  const fs = require('fs');
  const house = fs.readFileSync(path.join(src, 'kit/house.js'), 'utf8');
  for (const n of ['D.craving', 'D.news', 'D.temper', 'data-crave']) assert.ok(!house.includes(n), 'house ' + n);
  // 2.2.0: 친구 · 공방 통로가 돌아왔다
  for (const n of ['pet.friendCall', 'pet.friendGift', 'pet.craft', 'pet.exchange', 'pet.fillRecipe', 'pet.devEvent', 'PetFriends', 'D.treasures', 'D.workshop', 'D.friends']) assert.ok(house.includes(n), 'house ' + n);
  const code = ['kit/pet.js', 'kit/toyplay.js', 'kit/toyplay2.js', 'kit/toyplay3.js', 'kit/toyplay4.js', 'kit/toyplay5.js'].map((f) => fs.readFileSync(path.join(src, f), 'utf8')).join('\n');
  assert.ok(!code.includes('temper'), 'temper');
  for (const n of ['pet.onEvent', 'pet.treasure', 'pet.eventSkip', 'pet.onFriend', 'pet.friendInfo', 'pet.onLootKeep', 'PetFriends']) assert.ok(code.includes(n), n);
  const frame = fs.readFileSync(path.join(src, 'plugin/frame.js'), 'utf8');
  const bridge = new Set([...frame.matchAll(/\['(\w+)', '(?:send|invoke|on)'/g)].map((m) => m[1]));
  for (const used of new Set([...house.matchAll(/\bpet\.(\w+)\(/g)].map((m) => m[1]))) assert.ok(bridge.has(used), 'bridge ' + used);
  for (const used of new Set([...code.matchAll(/\bpet\.(\w+)\(/g)].map((m) => m[1]))) assert.ok(bridge.has(used), 'pet bridge ' + used);
  for (const f of ['core/friends.js', 'core/treasure.js', 'core/workshop.js', 'kit/friends.js']) assert.ok(fs.existsSync(path.join(src, f)), f);
  assert.ok(!fs.existsSync(path.join(src, 'core/craving.js')), 'craving.js');
});

test('home: 칸 순서 · 보이기 설정은 아는 칸만 겹치지 않게, 기본 순서는 목표 · 집중 · 고양이 · 할 일 · 퀘스트 · LP · 노트 지도 (3.0)', async () => {
  const fs = require('fs');
  const house = fs.readFileSync(path.join(src, 'kit/house.js'), 'utf8');
  const order = (code) => JSON.parse(code.match(/const HOME_SECTIONS = (\[[^\]]*\]);/)[1].replace(/'/g, '"'));
  const want = ['goal', 'focus', 'cat', 'todo', 'quests', 'lp', 'map'];
  assert.deepStrictEqual(order(house), want);
  assert.deepStrictEqual(order(fs.readFileSync(path.join(src, 'plugin/host.js'), 'utf8')), want, '호스트와 같은 목록');
  const { host, settings } = makeHost();
  assert.strictEqual(settings.get('homeLayout'), null);
  await host.onInvoke('house:set', null, { homeLayout: [{ id: 'map', on: true }, { id: 'nope' }, { id: 'map', on: false }, { id: 'todo', on: false }, 'x'] });
  assert.deepStrictEqual(settings.get('homeLayout'), [{ id: 'map', on: true }, { id: 'todo', on: false }]);
  await host.onInvoke('house:set', null, { homeLayout: 'bad' });
  assert.deepStrictEqual(settings.get('homeLayout'), [{ id: 'map', on: true }, { id: 'todo', on: false }], '모양이 틀리면 그대로');
  await host.onInvoke('house:set', null, { homeLayout: null });
  assert.strictEqual(settings.get('homeLayout'), null, '기본으로 되돌리기');
  for (const lang of I18N.LANGS) for (const k of ['home.customize', 'home.layoutSub', 'home.secCat', 'home.goalSlashW', 'home.goalSlashC', 'home.focusLabel', 'home.breakAsk', 'todo.dragHint', 'map.hint']) assert.ok(I18N.UI[lang][k], `${lang} ${k}`);
});

test('shop: 장난감 36종 — 4차 6종까지 아이콘 · 이름 · 노는 법 · 반응 글이 다 있다', () => {
  const shop = require(path.join(src, 'core/shop'));
  const PixelArt = require(path.join(src, 'kit/pixelart'));
  assert.strictEqual(shop.TOYS.length, 36);
  for (const k of ['sunbeam', 'quilt', 'fishbowl', 'shellgame', 'volley', 'simon']) assert.ok(shop.TOYS.some((x) => x.key === k), k);
  for (const it of shop.TOYS) {
    assert.ok(PixelArt.has(it.key), 'icon ' + it.key);
    for (const lang of ['ko', 'en', 'zh', 'ru']) for (const p of ['item.', 'toyHow.', 'toyDo.']) assert.ok(I18N.UI[lang][p + it.key], `${lang} ${p}${it.key}`);
  }
  for (const lang of ['ko', 'en', 'zh', 'ru']) for (const k of ['whackcat', 'rps', 'trampoline', 'jumprope', 'quilt', 'shellgame', 'volley', 'simon']) assert.ok(I18N.UI[lang]['game.rec.' + k], `${lang} game.rec.${k}`);
});

test('host: 줄넘기 · 4차 장난감 최고 기록이 저장된다 (RECORD_KEYS)', () => {
  const { host, state } = makeHost();
  for (const k of ['jumprope', 'quilt', 'shellgame', 'volley', 'simon']) {
    host.onSend('pet:toy-record', null, k, 7);
    assert.strictEqual((state.get('toyRecords') || {})[k], 7, k);
  }
  host.onSend('pet:toy-record', null, 'nope', 7);
  assert.strictEqual((state.get('toyRecords') || {}).nope, undefined);
});

// 같은 창에 올라가는 스크립트들에 같은 맨 바깥 이름이 두 번 있으면 뒤의 것이 앞의 것을 소리 없이 덮어쓴다
// (Kit Commit 10-18: 장난감 쫓기 stepHunt 가 커서 사냥 stepHunt 에 덮여 레이저 · 비눗방울을 켜도 고양이가 거의 안 쫓았다)
test('펫 · 하우스 화면: 함께 올라가는 스크립트에 같은 맨 바깥 이름이 두 번 없다', () => {
  const fs = require('fs');
  const build = fs.readFileSync(path.join(__dirname, '..', 'scripts/build.js'), 'utf8');
  const list = (name) => new Function('return ' + build.match(new RegExp(`const ${name} = (\\[[\\s\\S]*?\\]);`))[1])();
  const COMMON = list('COMMON');
  const PET = list('PET');
  const HOUSE = list('HOUSE');
  assert.ok(PET.includes('kit/toyplay5.js'), 'toyplay5');
  assert.ok(!COMMON.some((f) => /i18n|pixelart/.test(f)), '문구 · 아이콘은 호스트 것을 같이 쓴다 (3.0)');
  assert.ok(COMMON.includes('kit/friends.js'), 'friends.js 가 돌아왔다 (2.2.0)');
  const NAME = /^(?:async\s+)?function\s+([A-Za-z0-9_$]+)|^(?:const|let|var|class)\s+([A-Za-z0-9_$]+)/gm;
  for (const [page, files] of [['pet', [...COMMON, ...PET]], ['house', [...COMMON, ...HOUSE]]]) {
    const seen = new Map();
    const dups = [];
    for (const f of files) {
      for (const m of fs.readFileSync(path.join(src, f), 'utf8').matchAll(NAME)) {
        const n = m[1] || m[2];
        if (seen.has(n)) dups.push(`${n} (${seen.get(n)} · ${f})`);
        else seen.set(n, f);
      }
    }
    assert.deepStrictEqual(dups, [], page);
  }
});

test('whats new: 버전별 목록 맨 위가 지금 버전이고, 최근 세 버전의 글이 네 말 모두 있다', () => {
  const manifest = JSON.parse(require('fs').readFileSync(path.join(src, '..', 'manifest.json'), 'utf8'));
  const news = I18N.NEWS;
  assert.ok(Array.isArray(news) && news.length >= 3, '세 버전 이상');
  assert.strictEqual(news[0].v, manifest.version, '릴리스할 때 i18n-news.js 맨 위에 그 버전을 넣는다');
  const num = (v) => v.split('.').reduce((a, x) => a * 1000 + Number(x), 0);
  for (let i = 1; i < news.length; i++) assert.ok(num(news[i - 1].v) > num(news[i].v), '새 버전이 위');
  for (const g of news.slice(0, 3)) {
    assert.ok(g.rows.length > 0, g.v);
    for (const [id] of g.rows) for (const lang of I18N.LANGS) {
      assert.ok(I18N.UI[lang]['wn.' + id + '.t'], `${lang} wn.${id}.t`);
      assert.ok(I18N.UI[lang]['wn.' + id + '.d'], `${lang} wn.${id}.d`);
    }
  }
  for (const lang of I18N.LANGS) for (const k of ['wn.titleRecent', 'wn.now']) assert.ok(I18N.UI[lang][k], `${lang} ${k}`);
});

test('whats new: 업데이트한 사람에게만 한 번 (처음 설치한 사람은 첫 실행 안내)', async () => {
  const old = makeHost({ state: { onboarded: true, lastVersion: '1.2.5' } });
  old.plugin.manifest = { version: '1.3.0' };
  old.host.checkVersion();
  assert.strictEqual((await old.host.onInvoke('house:get')).whatsNew, '1.3.0');
  await old.host.onInvoke('house:whats-new-seen');
  assert.strictEqual((await old.host.onInvoke('house:get')).whatsNew, null);
  const fresh = makeHost();
  fresh.plugin.manifest = { version: '1.3.0' };
  fresh.host.checkVersion();
  assert.strictEqual((await fresh.host.onInvoke('house:get')).whatsNew, null);
});

test('house.css: 빌드하면 중첩 · :has · !important 가 없다 (옵시디언 자동 리뷰)', () => {
  const fs = require('fs');
  const build = fs.readFileSync(path.join(__dirname, '..', 'scripts/build.js'), 'utf8');
  const fn = build.match(/function flattenDark[\s\S]*?\n}\n/)[0];
  const flattenDark = new Function(fn + '; return flattenDark;')();
  const css = flattenDark(fs.readFileSync(path.join(src, 'kit/house.css'), 'utf8'));
  assert.ok(!css.includes(':has('), ':has');
  assert.ok(!css.includes('!important'), '!important');
  let i = 0;
  while ((i = css.indexOf(':root.dark', i)) >= 0) {
    const open = css.indexOf('{', i);
    const close = css.indexOf('}', open + 1);
    const again = css.indexOf('{', open + 1);
    assert.ok(!(again >= 0 && again < close), 'nested block at ' + css.slice(i, i + 60));
    i = open + 1;
  }
});

/* ── 중국어 (zh) · 러시아어 (ru) ── */
// 빠진 글은 한국어로 나온다 (Strings.t · lines 가 ko 로 떨어진다). 그래서 영어에 있는 건 중국어에도 다 있어야 한다
const placeholders = (s) => [...String(s).matchAll(/\{(\w+)/g)].map((m) => m[1]);
for (const L of ['zh', 'ru']) test(`i18n ${L}: 영어에 있는 화면 글 · 대사 종류가 ${L} 에도 다 있고, {자리}가 같다`, () => {
  assert.ok(I18N.LANGS.includes(L), 'LANGS');
  const en = I18N.UI.en;
  const zh = I18N.UI[L];
  const missing = Object.keys(en).filter((k) => !(k in zh));
  assert.deepStrictEqual(missing, [], `${L} UI 빠짐`);
  for (const k of Object.keys(en)) {
    assert.strictEqual(typeof zh[k], 'string', k);
    assert.deepStrictEqual([...new Set(placeholders(zh[k]))].sort(), [...new Set(placeholders(en[k]))].sort(), `UI ${k}: ${zh[k]}`);
    assert.strictEqual((zh[k].match(/\|\|/g) || []).length, (en[k].match(/\|\|/g) || []).length, `UI || ${k}`);
    assert.ok(!/[\uac00-\ud7a3]/.test(zh[k]), `UI 한글 ${k}: ${zh[k]}`);
  }
  const kinds = Object.keys(I18N.LINE.en);
  assert.deepStrictEqual(kinds.filter((k) => !I18N.LINE[L][k] || !Array.isArray(I18N.LINE[L][k].angel)), [], `${L} LINE 빠짐`);
  for (const kind of kinds) {
    const enLines = I18N.LINE.en[kind].angel;
    const zhLines = I18N.LINE[L][kind].angel;
    if (enLines.length) assert.ok(zhLines.length, `LINE ${kind} 비었다`);
    const enPh = new Set(enLines.flatMap(placeholders));
    const zhPh = new Set(zhLines.flatMap(placeholders));
    for (const p of enPh) assert.ok(zhPh.has(p), `LINE ${kind}: {${p}} 없음`);
    for (const p of zhPh) assert.ok(enPh.has(p), `LINE ${kind}: 영어에 없는 {${p}}`);
    for (const s of zhLines) {
      assert.strictEqual(typeof s, 'string', `LINE ${kind} 글이 아님`);
      assert.ok(!/[\uac00-\ud7a3]/.test(s), `LINE 한글 ${kind}: ${s}`);
      assert.ok(!/\{\w+#/.test(s), `LINE 조사 문법 ${kind}: ${s}`);
    }
  }
});

test('i18n zh: 물건 · 모션 이름이 다 있고, 로케일은 zh-CN', () => {
  const shop = require(path.join(src, 'core/shop'));
  for (const it of [...shop.ACCESSORIES, ...shop.FOODS, ...shop.TOYS]) assert.ok(I18N.UI.zh['item.' + it.key], `item.${it.key}`);
  for (const m of shop.MOTIONS) assert.ok(I18N.UI.zh['motion.' + m.key], `motion.${m.key}`);
  const T = new I18N.Strings('zh');
  assert.strictEqual(T.lang, 'zh');
  assert.strictEqual(T.locale, 'zh-CN');
  assert.strictEqual(new I18N.Strings('en').locale, 'en-US');
  assert.strictEqual(new I18N.Strings('ko').locale, 'ko-KR');
  assert.ok(T.line('hello', { name: '奇奇' }).includes('奇奇'));
});

test('legacy · 설정: 언어 zh 를 받아들인다', async () => {
  assert.strictEqual(legacyMod.legacySettings({ settings: { language: 'zh' } }).language, 'zh');
  const { host } = makeHost();
  await host.onInvoke('house:set', null, { language: 'zh' });
  assert.strictEqual(host.settings.get('language'), 'zh');
  assert.strictEqual(host.T.lang, 'zh');
  await host.onInvoke('house:set', null, { language: 'fr' });
  assert.strictEqual(host.settings.get('language'), 'zh', '모르는 언어는 무시');
});

test('i18n ru: 로케일 ru-RU, 예전 설정 · 하우스 설정이 ru 를 받아들이고, 시간은 24시간으로 (#18)', async () => {
  const T = new I18N.Strings('ru');
  assert.strictEqual(T.lang, 'ru');
  assert.strictEqual(T.locale, 'ru-RU');
  assert.ok(T.t('obs.star.t') && !/[가-힣]/.test(T.t('obs.star.t')), '별 요청 창이 한국어로 떨어지지 않는다');
  assert.strictEqual(legacyMod.legacySettings({ settings: { language: 'ru' } }).language, 'ru');
  const { DEFAULT_PET_NAME } = require(path.join(src, 'plugin/store'));
  assert.strictEqual(DEFAULT_PET_NAME.ru, 'Kit', '첫 이름이 한국어 킷이 아니다');
  const { host } = makeHost();
  await host.onInvoke('house:set', null, { language: 'ru' });
  assert.strictEqual(host.settings.get('language'), 'ru');
  const late = I18N.LINE.ru.late.angel.find((s) => s.includes('{hl}'));
  if (late) assert.ok(!/[가-힣]|AM|PM/.test(I18N.fill(late, { hl: '23:00' })));
});

/* ── 1.5.0: 단어 · 끝낸 할 일 · 하루 목표 · 집중 시간 ── */

const goalsMod = require(path.join(src, 'core/goals'));

test('measure: 단어를 센다 (중국어 · 일본어 글자는 한 글자 = 한 단어, 할 일 표시 x 는 빼고)', () => {
  assert.strictEqual(measure("Hello world, it's me — 3 cats").words, 6);
  assert.strictEqual(measure('今天写作').words, 4);
  assert.strictEqual(measure('안녕 친구야 반가워').words, 3);
  assert.strictEqual(measure('- [x] Buy milk\n- [ ] Call mom').words, 4);
  assert.strictEqual(measure('See [docs](https://example.com/a-b-c) now').words, 3, 'URL 은 단어가 아니다');
});

test('usage: 단어도 늘어난 만큼만, 예전(1.4) 기록은 처음 볼 때 기준만 잡는다', () => {
  const u = new UsageTracker();
  // 1.4 때 만든 기록: 단어 칸이 없다
  u.observe('a.md', measure('one two three four five'), new Date(), { baseline: true });
  u.data.files[Object.keys(u.data.files)[0]].length = 10;
  u.observe('a.md', measure('one two three four five six'), new Date());
  assert.strictEqual(u.totals().w, 0, '단어 기준이 없던 노트는 이번엔 기준만');
  assert.ok(u.totals().c > 0, '글자는 그대로 센다');
  u.observe('a.md', measure('one two three four five six seven eight'), new Date());
  assert.strictEqual(u.totals().w, 2);
  // 새 노트는 0 에서 센다
  u.observe('b.md', measure('alpha beta gamma'), new Date());
  assert.strictEqual(u.totals().w, 5);
  // 붙여넣기 몫은 단어에서도 빠진다
  u.observe('c.md', measure('pasted words here typed'), new Date(), { skip: { c: 17, l: 0, w: 3 } });
  assert.strictEqual(u.totals().w, 6);
  assert.strictEqual(u.today().w, 6);
  assert.strictEqual(u.daily(1)[0].w, 6);
});

test('growth · coins: 끝낸 할 일 하나 = 5 XP · 5코인, 체크를 풀었다 다시 해도 한 번', () => {
  assert.strictEqual(growth.xpOf({ k: 3 }), 15);
  const { host, usage } = makeHost();
  const xp0 = host.growth.xp;
  const coins0 = host.shop.wallet().balance;
  usage.observe('일기/할 일.md', measure('- [ ] a\n- [ ] b'), new Date(), { baseline: true });
  usage.observe('일기/할 일.md', measure('- [x] a\n- [x] b'), new Date());
  usage.observe('일기/할 일.md', measure('- [ ] a\n- [ ] b'), new Date());
  usage.observe('일기/할 일.md', measure('- [x] a\n- [x] b'), new Date());
  host.onUsage();
  assert.strictEqual(usage.totals().k, 2);
  assert.ok(host.growth.xp >= xp0 + 10, 'XP');
  assert.strictEqual(host.shop.wallet().balance - coins0, 10, '코인');
});

test('goal: 오늘 목표를 채우면 한 번만 축하 · 코인 100 · XP 50 · 업적 횟수, 상태 표시줄 줄', () => {
  const { host, usage, sent, settings } = makeHost({ settings: { language: 'en' } });
  assert.deepStrictEqual(host.goals.config(), { on: true, unit: 'words', target: 300 }, '영어는 300단어');
  assert.ok(/0 \/ 300 words/.test(host.goalLine()));
  const coins0 = host.shop.wallet().balance;
  usage.observe('일기/draft.md', measure('word '.repeat(150)), new Date());
  host.onUsage();
  assert.strictEqual(host.goals.progress().done, false);
  usage.observe('일기/draft.md', measure('word '.repeat(320)), new Date());
  host.onUsage();
  const p = host.goals.progress();
  assert.strictEqual(p.done, true);
  assert.strictEqual(p.current, 1);
  assert.ok(sent.some(([ch, x]) => ch === 'pet:bubble' && x.kind === 'goal'), '말풍선');
  const coins1 = host.shop.wallet().balance;
  assert.ok(coins1 - coins0 >= 100, '목표 코인');
  assert.ok(host.gamify.st.bonus.some((b) => b.why && b.why.k === 'bonus.goalW' && b.xp === 50));
  assert.strictEqual(host.gamify.st.cnt.goal, 1);
  const n = sent.filter(([ch, x]) => ch === 'pet:bubble' && x.kind === 'goal').length;
  usage.observe('일기/draft.md', measure('word '.repeat(400)), new Date());
  host.onUsage();
  assert.strictEqual(sent.filter(([ch, x]) => ch === 'pet:bubble' && x.kind === 'goal').length, n, '하루 한 번');
  assert.ok(/reached/.test(host.goalLine()));
  // 끄면 세지 않는다
  settings.set({ goal: { on: false, unit: 'words', target: 300 } });
  assert.strictEqual(host.goals.check(), null);
});

test('goal: 이어서 채운 날 · 최고 기록, 한국어 기본은 1,000자', () => {
  const { host, state } = makeHost();
  assert.deepStrictEqual(host.goals.config(), { on: true, unit: 'chars', target: 1000 });
  const now = new Date(2026, 9, 19, 12);
  const d = (n) => goalsMod.GOAL_DEFAULT && require(path.join(src, 'core/usage')).dayOf(new Date(2026, 9, 19 - n));
  state.set({ goalLog: { [d(1)]: 1000, [d(2)]: 1000, [d(4)]: 1000 } });
  const s = host.goals.streaks(now);
  assert.strictEqual(s.current, 2, '오늘 아직이면 어제까지');
  assert.strictEqual(s.best, 2);
  assert.strictEqual(s.total, 3);
});

test('focus: 시작하면 방해 금지 + 머리 위 시간, 끝나면 축하 · 코인 · XP, 방해 금지는 풀린다', () => {
  const { host, sent, state } = makeHost();
  const t0 = Date.now();
  host.focusStart(25);
  assert.ok(host.isQuiet(), '집중하는 동안 방해 금지');
  assert.ok(sent.some(([ch, x]) => ch === 'pet:focus' && x && x.min === 25));
  assert.strictEqual(host.focusTick(t0 + 10 * 60_000), null, '아직');
  const coins0 = host.shop.wallet().balance;
  const r = host.focusTick(t0 + 25 * 60_000 + 1000);
  assert.strictEqual(r.min, 25);
  assert.strictEqual(host.shop.wallet().balance - coins0, 50);
  assert.ok(!host.isQuiet(), '끝나면 방해 금지도 끝');
  assert.ok(sent.some(([ch, x]) => ch === 'pet:bubble' && x.kind === 'focus' && /25/.test(x.text)), '끝 말풍선은 방해 금지여도 나온다');
  assert.ok(sent.some(([ch, x]) => ch === 'pet:focus' && x === null));
  assert.strictEqual(host.gamify.st.cnt.focus, 1);
  assert.deepStrictEqual(host.goals.focusTotal(), { sessions: 1, minutes: 25, today: 1, todayMin: 25, lastAt: host.goals.focusTotal().lastAt });
  assert.strictEqual(state.get('focus'), null);
});

test('focus: 그만두면 벌 없이 끝, 원래 켜 둔 방해 금지는 그대로 · 꺼져 있던 동안 끝난 건 상 없이 접는다', () => {
  const { host } = makeHost();
  host.setQuiet(180);
  host.focusStart(15);
  host.focusStop();
  assert.ok(host.isQuiet(), '원래 3시간 방해 금지는 남는다');
  host.setQuiet(0);
  const t0 = Date.now();
  host.focusStart(15);
  const coins0 = host.shop.wallet().balance;
  const r = host.focusTick(t0 + 15 * 60_000 + goalsMod.FOCUS_STALE + 60_000);
  assert.ok(r.stale);
  assert.strictEqual(host.shop.wallet().balance, coins0, '상 없음');
  assert.ok(!host.isQuiet());
  // 집중이 켠 방해 금지는 끝 시각이 어긋나도(시계 · 꺼졌다 켜짐) 집중과 함께 끝난다
  host.focusStart(25);
  const f = host.state.get('focus');
  host.state.set({ focus: { ...f, end: Date.now() - 1000 } });
  host.focusTick();
  assert.ok(!host.isQuiet(), '방해 금지도 같이 끝');
});

test('house:set: 목표 · 집중 시간은 아는 모양만', async () => {
  const { host, settings } = makeHost({ settings: { language: 'en' } });
  let p = await host.onInvoke('house:set', null, { goal: { on: true, unit: 'words', target: 500 } });
  assert.deepStrictEqual(p.goal.target, 500);
  await host.onInvoke('house:set', null, { goal: { unit: 'pages', target: -3, hack: 1 } });
  assert.deepStrictEqual(settings.get('goal'), { on: true, unit: 'words', target: 300 }, '모르는 단위 · 이상한 값은 기본으로');
  await host.onInvoke('house:set', null, { goal: { unit: 'chars', target: 10_000_000 } });
  assert.strictEqual(settings.get('goal').target, 100000, '상한');
  await host.onInvoke('house:set', null, { goal: 'lots' });
  assert.strictEqual(settings.get('goal').unit, 'chars', '객체가 아니면 무시');
  await host.onInvoke('house:set', null, { focusMin: 50 });
  assert.strictEqual(settings.get('focusMin'), 50);
  await host.onInvoke('house:set', null, { focusMin: 7 });
  assert.strictEqual(settings.get('focusMin'), 50, '15 · 25 · 50 만');
  p = await host.onInvoke('focus:start', null, 15);
  assert.strictEqual(p.focus.on, true);
  assert.strictEqual(p.focus.min, 15);
  p = await host.onInvoke('focus:stop');
  assert.strictEqual(p.focus.on, false);
});

test('첫날: 처음 만난 지 2시간 안에는 밥 알림 · 배고프다 조르기를 쉰다', () => {
  const { host, sent, settings } = makeHost();
  const now = new Date();
  const hh = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  settings.set({ lunchTime: hh(now), dinnerEnabled: false });
  host.brain.activity(Date.now());
  host.brain.tick();
  assert.ok(!sent.some(([ch, x]) => ch === 'pet:bubble' && x.kind === 'lunch'), '첫날 2시간은 조용');
  // 오래된 사용자는 그대로 알린다
  const old = makeHost({ state: { startedAt: Date.now() - 3 * 86_400_000 } });
  old.settings.set({ lunchTime: hh(now), dinnerEnabled: false });
  old.host.brain.activity(Date.now());
  old.host.brain.tick();
  assert.ok(old.sent.some(([ch, x]) => ch === 'pet:bubble' && x.kind === 'lunch'), '평소엔 점심 알림');
});

test('achievements: 목표 · 집중 · 할 일 업적 15개가 있고 묶음 이름이 세 언어 다 있다', () => {
  const ids = ACHIEVEMENTS.filter((a) => a.cat === 'focus').map((a) => a.id);
  assert.strictEqual(ids.length, 15);
  assert.ok(CATS.includes('focus'));
  for (const lang of ['ko', 'en', 'zh', 'ru']) {
    assert.ok(I18N.UI[lang]['ach.cat.focus'], lang);
    for (const id of ids) assert.ok(I18N.UI[lang][`ach.${id}.name`] && I18N.UI[lang][`ach.${id}.desc`], `${lang} ${id}`);
  }
});

/* ── 여러 기기 합치기 (1.5.1, plugin/sync.js) ── */

const { SyncBook, mergeData, sharedOf, same } = require(path.join(src, 'plugin/sync'));
const SYNC_T0 = new Date(2026, 9, 19, 10).getTime();
const HOUR_MS = 3600_000;
const clone = (x) => structuredClone(x);
function devData() {
  const u = new UsageTracker();
  u.observe('일기/a.md', measure('a'.repeat(100)), new Date(SYNC_T0 - HOUR_MS), { baseline: true });
  return {
    version: 1,
    settings: { ...clone(DEFAULT_SETTINGS), petName: 'Kit', position: { x: 100, v: 3 } },
    state: {
      ...clone(STATE_DEFAULTS), walletSpent: 1000, walletBonus: 50, items: ['none', 'scarf'], pantry: { churu: 5 }, cnt: { goal: 3 },
      achievements: { write_1: 111 }, rewarded: { write_1: true }, lastLevel: 10, lastStage: 1,
      gauge: { food: 50, at: SYNC_T0, foodLockUntil: 0 }, life: { hungrySince: 0, fedAt: SYNC_T0 - HOUR_MS }, purchases: [{ at: 1, key: 'scarf', price: 500 }],
    },
    usage: u.data,
    meta: { scanned: true },
  };
}
// 노트를 쓴다 (기기 하나의 사용량에)
function write(data, file, chars, at) {
  const u = new UsageTracker(data.usage);
  u.observe(file, measure('a'.repeat(chars)), new Date(at));
  data.usage = u.data;
}

test('sync: 쉬던 기기는 다른 기기에서 한 것을 그대로 받고, 기기마다 따로인 칸(자리 · 방해 금지)은 그대로', () => {
  const A = new SyncBook('A', null);
  const a1 = A.stamp(devData(), SYNC_T0);
  // B 는 A 의 파일을 받아 이어서 썼다: 물건 · 코인 · 먹이 · 업적 · 글 · 옷
  const B = new SyncBook('B', clone(a1));
  const b1 = clone(a1);
  b1.state.items.push('wizard');
  b1.state.walletSpent += 500;
  b1.state.pantry.churu = 7;
  b1.state.achievements.write_100 = 222;
  b1.settings.outfit = { head: 'wizard' };
  b1.settings.position = { x: 900, v: 3 };
  write(b1, '일기/b.md', 300, SYNC_T0 + 60_000);
  B.stamp(b1, SYNC_T0 + 90_000);
  // A 는 그동안 쉬었다 (고양이 자리 · 방해 금지만 이 기기에서 바뀜)
  const local = clone(a1);
  local.settings.position = { x: 40, v: 3 };
  local.state.quietUntil = SYNC_T0 + HOUR_MS;
  const r = A.incoming(local, b1, SYNC_T0 + 100_000);
  assert.ok(r.exact, '공통 조상(A 의 판)을 안다');
  assert.ok(r.changed);
  assert.ok(same(sharedOf(r.merged), sharedOf(b1)), '공유 칸은 B 와 같다');
  assert.deepStrictEqual(r.merged.settings.position, { x: 40, v: 3 });
  assert.strictEqual(r.merged.state.quietUntil, SYNC_T0 + HOUR_MS);
  assert.strictEqual(new UsageTracker(r.merged.usage).totals().c, 300);
});

test('sync: 두 기기가 같이 바뀌면 코인 · 먹이 · 횟수 · 글은 양쪽 몫을 더하고, 물건 · 업적은 합집합, 노트 기록은 큰 쪽', () => {
  const A = new SyncBook('A', null);
  const a1 = A.stamp(devData(), SYNC_T0);
  const B = new SyncBook('B', clone(a1));
  const a2 = clone(a1);
  a2.state.walletSpent += 100;
  a2.state.items.push('glasses');
  a2.state.cnt.goal = 4;
  write(a2, '일기/a.md', 150, SYNC_T0 + 60_000); // a.md 100 → 150 (+50)
  A.stamp(a2, SYNC_T0 + 70_000);
  const b1 = clone(a1);
  b1.state.walletSpent += 300;
  b1.state.items.push('wizard');
  b1.state.cnt.goal = 5;
  b1.state.pantry.churu = 2; // 먹였다 (5 → 2)
  b1.state.achievements.goal_1 = 333;
  write(b1, '일기/b.md', 200, SYNC_T0 + 65_000); // 새 노트 200자
  B.stamp(b1, SYNC_T0 + 80_000);
  const r = A.incoming(clone(a2), b1, SYNC_T0 + 90_000);
  assert.ok(r.exact);
  const s = r.merged.state;
  assert.strictEqual(s.walletSpent, 1400, '1000 + 100 + 300');
  assert.deepStrictEqual(s.items, ['none', 'scarf', 'glasses', 'wizard']);
  assert.strictEqual(s.cnt.goal, 6, '3 + 1 + 2');
  assert.strictEqual(s.pantry.churu, 2, 'A 는 안 건드렸으니 B 값');
  assert.strictEqual(s.achievements.goal_1, 333);
  const u = new UsageTracker(r.merged.usage);
  assert.strictEqual(u.totals().c, 250, 'A 50자 + B 200자');
  assert.strictEqual(u.totals().n, 1);
  // 노트 기록이 둘 다 남아서, 어느 기기에서 다시 봐도 또 세지 않는다
  assert.strictEqual(u.observe('일기/a.md', measure('a'.repeat(150)), new Date()).dc, 0);
  assert.strictEqual(u.observe('일기/b.md', measure('a'.repeat(200)), new Date()).dc, 0);
});

test('sync: 공통 조상을 모르면(오래 오프라인 · 1.5.0 기기) 잃지 않는 쪽 — 횟수는 큰 쪽, 물건은 합집합, 설정은 내 것', () => {
  const local = devData();
  local.state.walletSpent = 1100;
  local.state.items.push('glasses');
  write(local, '일기/a.md', 150, SYNC_T0 + 60_000);
  // 1.5.0 기기: meta.sync 가 없다 → 사용량은 섞지 않는다 (그 기기는 이 기기의 글을 자기 것으로 다시 세었다)
  const old = devData();
  old.state.walletSpent = 1200;
  old.state.items.push('wizard');
  old.settings.petName = 'Mochi';
  write(old, '일기/a.md', 150, SYNC_T0 + 3 * HOUR_MS);
  const A = new SyncBook('A', null);
  A.stamp(clone(local), SYNC_T0);
  const r = A.incoming(clone(local), old);
  assert.ok(!r.exact && r.legacy);
  assert.strictEqual(r.merged.state.walletSpent, 1200);
  assert.deepStrictEqual(r.merged.state.items, ['none', 'scarf', 'glasses', 'wizard']);
  assert.strictEqual(r.merged.settings.petName, 'Kit');
  assert.ok(same(r.merged.usage, local.usage), '1.5.0 기기의 사용량은 안 섞는다');
  // 1.5.1 기기인데 내 판을 모른다 → 사용량은 시간대마다 큰 쪽 (더하면 같은 글을 두 번 셀 수 있다)
  const far = devData();
  write(far, '일기/c.md', 70, SYNC_T0 + 120_000); // 같은 10시대에 70자
  write(far, '일기/b.md', 200, SYNC_T0 + 3 * HOUR_MS); // 13시대에 200자
  far.meta = { sync: { A: 12345, C: 1 }, syncBy: 'C' };
  const r2 = A.incoming(clone(local), far);
  assert.ok(!r2.exact && !r2.legacy);
  assert.strictEqual(new UsageTracker(r2.merged.usage).totals().c, 270, '10시 max(50, 70) + 13시 200');
});

test('sync: 두 기기가 따로 같은 보상(업적 · 하루 목표)을 줬으면 보너스 XP 는 한 줄만, 집중 시간은 둘 다', () => {
  const l = devData();
  const r = devData();
  const ach = (at) => ({ at, xp: 50, why: { k: 'bonus.ach', v: { name: 'First letter' } } });
  const goal = (at) => ({ at, xp: 50, why: { k: 'bonus.goalW', v: { n: '300' } } });
  const focus = (at) => ({ at, xp: 25, why: { k: 'bonus.focus', v: { m: 25 } } });
  l.state.bonus = [ach(SYNC_T0), goal(SYNC_T0 + 1000), focus(SYNC_T0 + 2000)];
  r.state.bonus = [ach(SYNC_T0 + 500), goal(SYNC_T0 + 1500), focus(SYNC_T0 + 3000), goal(SYNC_T0 + 24 * HOUR_MS)];
  const m = mergeData(null, l, { ...r, meta: { sync: { B: 1 } } }, { now: SYNC_T0 });
  const kinds = m.state.bonus.map((x) => x.why.k);
  assert.strictEqual(kinds.filter((k) => k === 'bonus.ach').length, 1);
  assert.strictEqual(kinds.filter((k) => k === 'bonus.goalW').length, 2, '다른 날 목표는 따로');
  assert.strictEqual(kinds.filter((k) => k === 'bonus.focus').length, 2);
});

test('sync: 판 번호는 공유 칸이 바뀔 때만 오르고, 내 파일이 다시 와도(메아리) 아무것도 안 바뀐다', () => {
  const A = new SyncBook('A', null);
  const d = devData();
  A.stamp(d, 1000);
  assert.strictEqual(d.meta.sync.A, 1000);
  assert.strictEqual(d.meta.syncBy, 'A');
  A.stamp(d, 2000);
  d.settings.position = { x: 5, v: 3 };
  d.state.quietUntil = 99;
  d.state.gauge = { food: 10, at: 3000, foodLockUntil: 0 };
  A.stamp(d, 3000);
  assert.strictEqual(d.meta.sync.A, 1000, '자리 · 방해 금지 · 밥 게이지로는 안 오른다');
  d.state.items.push('x');
  A.stamp(d, 4000);
  assert.strictEqual(d.meta.sync.A, 4000);
  assert.strictEqual(A.incoming(clone(d), clone(d)).changed, false);
  // 켤 때: 내가 쓴 파일이면 그 판을 기억하고, 남이 쓴 파일이면 내용이 같아도 다음 저장에 새 판
  const mine = new SyncBook('A', clone(d));
  assert.strictEqual(mine.stamp(clone(d), 5000).meta.sync.A, 4000);
  const theirs = clone(d);
  theirs.meta.syncBy = 'B';
  assert.strictEqual(new SyncBook('A', theirs).stamp(clone(d), 6000).meta.sync.A, 6000);
});

test('sync: 밥 게이지는 지금 시각까지 줄여 많은 쪽, 마지막 끼니는 늦은 쪽, 하루 횟수는 늦은 날 쪽', () => {
  const l = devData();
  const r = devData();
  l.state.gauge = { food: 40, at: SYNC_T0, foodLockUntil: 0 };
  r.state.gauge = { food: 90, at: SYNC_T0 - HOUR_MS, foodLockUntil: 0 }; // 한 시간 전에 먹였다 → 지금 65
  l.state.life = { hungrySince: 0, fedAt: SYNC_T0 - 3 * HOUR_MS };
  r.state.life = { hungrySince: 0, fedAt: SYNC_T0 - HOUR_MS };
  Object.assign(l.state, { pokesDay: '2026-10-18', pokesToday: 9 });
  Object.assign(r.state, { pokesDay: '2026-10-19', pokesToday: 2 });
  const m = mergeData(null, l, { ...r, meta: { sync: { B: 1 } } }, { now: SYNC_T0 });
  assert.strictEqual(m.state.gauge.food, 65);
  assert.strictEqual(m.state.life.fedAt, SYNC_T0 - HOUR_MS);
  assert.strictEqual(m.state.pokesDay, '2026-10-19');
  assert.strictEqual(m.state.pokesToday, 2);
});

test('plugin: 다른 기기의 data.json 을 합치면 지갑 · 성장 · 밥 게이지가 바로 바뀌고, 이미 축하한 레벨 업은 다시 안 한다', async () => {
  const KitCommitPlugin = require(path.join(src, 'plugin/main'));
  // 두 시간 전에 만난 고양이 (정각 직후에 돌려도 30초 전 글이 '만나기 전'이 되지 않게)
  const { host, settings, state, usage, sent } = makeHost({ state: { startedAt: Date.now() - 2 * HOUR_MS } });
  const P = Object.create(KitCommitPlugin.prototype);
  Object.assign(P, { settings, state, usage, host, meta: { scanned: true }, started: true, manifest: { dir: 'p' }, saved: 0 });
  P.saveSoon = () => P.saved++;
  P.sync = new SyncBook('A', null);
  const mine = P.snapshot();
  P.sync.stamp(mine, Date.now() - 60_000);
  P.meta = mine.meta;
  // B: A 의 파일을 받아 3만 자를 쓰고, 마법사 모자를 사고, 밥을 먹였다. 레벨 업 축하는 B 에서 이미 했다
  const b = clone(mine);
  write(b, '일기/b.md', 30000, Date.now() - 30_000);
  b.state.items = [...(b.state.items || []), 'wizard'];
  b.state.walletSpent = (b.state.walletSpent || 0) + 500;
  b.state.gauge = { food: 95, at: Date.now(), foodLockUntil: 0 };
  b.state.lastLevel = 80;
  b.state.lastStage = 99;
  b.meta = { sync: { ...mine.meta.sync, B: Date.now() }, syncBy: 'B' };
  P.app = { vault: { adapter: fakeAdapter({ 'p/data.json': JSON.stringify(b) }) } };
  const before = { spent: host.shop.wallet().spent, xp: host.growth.xp };
  sent.length = 0;
  await P.onExternalSettingsChange();
  assert.ok(state.get('items').includes('wizard'));
  assert.strictEqual(host.shop.wallet().spent, before.spent + 500);
  assert.ok(host.growth.xp >= before.xp + 3000, '3만 자 = 3,000 XP');
  assert.ok(host.gauge.get().food >= 94);
  assert.ok(sent.some(([ch]) => ch === 'pet:config'));
  assert.ok(!sent.some(([ch, x]) => ch === 'pet:bubble' && x && x.kind === 'grow'), '레벨 업 축하를 다시 안 한다');
  assert.strictEqual(P.saved, 1);
  assert.ok('p/data.premerge.json' in P.app.vault.adapter.files, '합치기 전 자료를 남긴다');
  // 내가 저장한 파일이 다시 오면(메아리) 아무것도 안 한다
  const echo = P.snapshot();
  P.sync.stamp(echo);
  P.meta = echo.meta;
  P.app.vault.adapter.files['p/data.json'] = JSON.stringify(echo);
  await P.onExternalSettingsChange();
  assert.strictEqual(P.saved, 1);
});

test('plugin: 다른 기기의 data.json 을 아직 못 합쳤으면 저장이 덮어쓰지 않고 먼저 합친다', async () => {
  const KitCommitPlugin = require(path.join(src, 'plugin/main'));
  const hadWindow = 'window' in globalThis;
  globalThis.window = globalThis;
  try {
    const { host, settings, state, usage } = makeHost();
    const files = {};
    const ver = {};
    const adapter = {
      files,
      exists: async (f) => f in files,
      read: async (f) => files[f],
      write: async (f, t) => {
        files[f] = t;
        ver[f] = (ver[f] || 0) + 1;
      },
      stat: async (f) => (f in files ? { mtime: ver[f], size: files[f].length } : null),
    };
    const P = Object.create(KitCommitPlugin.prototype);
    Object.assign(P, { settings, state, usage, host, meta: { scanned: true }, started: true, manifest: { dir: 'p' }, app: { vault: { adapter } } });
    P.saveSoon = () => {};
    P.saveData = (d) => adapter.write('p/data.json', JSON.stringify(d));
    P.sync = new SyncBook('A', null);
    await P.saveNow();
    // 다른 기기가 물건을 사고 data.json 을 썼다. 이 기기에는 아직 소식(onExternalSettingsChange)이 안 왔다
    const b = JSON.parse(files['p/data.json']);
    b.state.items = [...(b.state.items || []), 'wizard'];
    b.meta = { ...b.meta, sync: { ...b.meta.sync, B: Date.now() }, syncBy: 'B' };
    await adapter.write('p/data.json', JSON.stringify(b));
    await P.saveNow();
    const disk = JSON.parse(files['p/data.json']);
    assert.ok(disk.state.items.includes('wizard'), '저장하기 전에 합쳤다');
    assert.strictEqual(disk.meta.syncBy, 'A');
    assert.ok(disk.meta.sync.B, '상대 판도 적었다');
    // 켜는 중(볼트 읽는 중)이면 합칠 수 없으니 저장을 미룬다
    await adapter.write('p/data.json', JSON.stringify({ ...b, state: { ...b.state, items: ['none', 'crown'] } }));
    host.loading = true;
    let again = 0;
    P.saveSoon = () => again++;
    await P.saveNow();
    assert.strictEqual(again, 1);
    assert.ok(JSON.parse(files['p/data.json']).state.items.includes('crown'), '덮어쓰지 않았다');
    host.loading = false;
  } finally {
    if (!hadWindow) delete globalThis.window;
  }
});

test('plugin: 이 기기에서 쓰지 않은 노트 변화는 30초 기다렸다 세고, 그 사이 다른 기기 기록이 오면 다시 안 센다', () => {
  const KitCommitPlugin = require(path.join(src, 'plugin/main'));
  const self = { typed: new Map(), foreign: new Map() };
  const wait = (p, t) => KitCommitPlugin.prototype.foreignWait.call(self, p, t);
  const t0 = 1_000_000;
  assert.strictEqual(wait('a.md', t0), 30_000);
  assert.strictEqual(wait('a.md', t0 + 10_000), 20_000);
  assert.strictEqual(wait('a.md', t0 + 30_000), 0);
  assert.strictEqual(self.foreign.size, 0);
  self.typed.set('b.md', t0);
  assert.strictEqual(wait('b.md', t0 + 1000), 0, '이 기기 편집기에서 쓴 노트는 바로');
  assert.strictEqual(wait('b.md', t0 + 3 * 60_000), 30_000, '오래전에 손댄 노트면 다시 기다린다');
  // 기다리는 동안 다른 기기의 data.json 이 와서 합쳐졌다 → 그 기기가 센 300자는 여기서 0
  const mine = { settings: {}, state: {}, usage: new UsageTracker().data };
  new UsageTracker(mine.usage).observe('일기/a.md', measure('a'.repeat(100)), new Date(), { baseline: true });
  const other = clone(mine);
  write(other, '일기/a.md', 400, Date.now());
  const merged = mergeData(null, mine, { ...other, meta: { sync: { B: 1 } } });
  const u = new UsageTracker(merged.usage);
  assert.strictEqual(u.observe('일기/a.md', measure('a'.repeat(400)), new Date(), { cap: 3000 }).dc, 0);
  assert.strictEqual(u.totals().c, 300, '다른 기기가 센 300자를 한 번만');
});

/* ── 동네 친구 · 보물 공방 (2.2.0, 이슈 #9) ── */

// 펫 판에 보낸 것 중 이 채널만
const sentOf = (sent, ch) => sent.filter(([c]) => c === ch).map(([, p]) => p);

test('features: 동네 친구 · 보물 공방 스위치는 처음부터 켜져 있고, 설정 화면 · 세 언어 글이 있다', async () => {
  assert.strictEqual(DEFAULT_SETTINGS.friendsOn, true);
  assert.strictEqual(DEFAULT_SETTINGS.workshopOn, true);
  const { host } = makeHost();
  assert.ok(host.friendsOn() && host.workshopOn());
  const d = await host.onInvoke('house:get');
  assert.strictEqual(d.settings.friendsOn, true);
  assert.strictEqual(d.settings.workshopOn, true);
  // 켜고 끄기는 true/false 만
  await host.onInvoke('house:set', null, { friendsOn: 'no', workshopOn: 0 });
  assert.ok(host.friendsOn() && host.workshopOn());
  const fs = require('fs');
  const house = fs.readFileSync(path.join(src, 'kit/house.js'), 'utf8');
  for (const k of ['friendsOn', 'workshopOn']) {
    assert.ok(house.includes(`sw('${k}'`), 'switch ' + k);
    for (const lang of I18N.LANGS) for (const key of [`set.${k}`, `set.${k}Sub`]) assert.ok(I18N.UI[lang][key], `${lang} ${key}`);
  }
  for (const lang of I18N.LANGS) {
    for (const k of ['tab.friends', 'tab.workshop', 'wn.back22.t', 'wn.back22.d', 'foodFxWs.goldMouseChoco', 'foodFxWs.cloudMallow', 'foodFxWs.fortuneCookie']) assert.ok(I18N.UI[lang][k], `${lang} ${k}`);
    for (const k of ['eventFetchOut', 'eventBird', 'eventGuest', 'treasureNew', 'goldMouseTreasure', 'fortuneTreasure', 'mallowSurprise', 'workshopWear']) assert.ok(I18N.LINE[lang][k], `${lang} line ${k}`);
  }
  // 하우스 탭 버튼
  const build = fs.readFileSync(path.join(__dirname, '..', 'scripts/build.js'), 'utf8');
  for (const tab of ['friends', 'workshop']) assert.ok(!build.includes(`data-tab="${tab}"`) && /cat: \[[^\]]*\]/.exec(house)[0].includes(`'${tab}'`), tab);
});

test('workshop: 깜짝 이벤트 → 바닥 보물 → 줍기. 떨군 보물만 받고, 건너뛴 이벤트는 오늘 횟수를 돌려준다', async () => {
  const { host, sent, state } = makeHost();
  const ev = host.maybeEvent(true, 'fetch');
  assert.ok(ev && ev.treasure, '물어 오기');
  assert.ok(sentOf(sent, 'pet:event').some((e) => e.id === ev.id));
  assert.strictEqual(state.get('eventLoot').length, 1, '줍기 전에 끄면 다음에 상자로');
  host.onSend('pet:treasure', null, 'oldkey-없는-보물');
  host.onSend('pet:treasure', null, ev.treasure);
  assert.strictEqual(state.get('treasures')[ev.treasure], 1);
  assert.deepStrictEqual(state.get('eventLoot'), []);
  assert.strictEqual(host.gamify.st.cnt.treasure, 1);
  host.onSend('pet:treasure', null, ev.treasure);
  assert.strictEqual(state.get('treasures')[ev.treasure], 1, '한 번 떨군 건 한 번만');
  // 펫 판이 못 보여 준 이벤트
  const ev2 = host.maybeEvent(true, 'bird');
  const n = state.get('eventLog').n;
  host.onSend('pet:event-skip', null, ev2.id);
  assert.strictEqual(state.get('eventLog').n, n - 1);
  host.onSend('pet:treasure', null, ev2.treasure);
  assert.ok(!(state.get('treasures')[ev2.treasure] > (ev2.treasure === ev.treasure ? 1 : 0)), '건너뛴 이벤트의 보물은 안 받는다');
  // 보물 업적 (treasureKinds)
  host.recomputeGrowth();
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(host.gamify.context({}).treasureKinds >= 1);
});

test('workshop: 프리미엄 먹이 — 공방을 켜면 황금 쥐 초콜릿은 보물, 구름 마시멜로는 깜짝 이벤트 (1.6.1)', async () => {
  const { host, state } = makeHost();
  host.shop.state.set({ walletBonus: 100000 });
  for (const key of ['goldMouseChoco', 'cloudMallow']) {
    assert.ok((await host.onInvoke('shop:buy', null, key)).ok, key);
    assert.ok((await host.onInvoke('shop:use', null, key)).ok, key);
  }
  const coins = host.shop.wallet().balance;
  host.onSend('pet:treat-eaten', null, 'goldMouseChoco');
  assert.strictEqual(host.shop.wallet().balance, coins, '코인이 아니라');
  assert.strictEqual(Object.values(state.get('treasures') || {}).reduce((a, n) => a + n, 0), 1, '보물 1개');
  const timers = [];
  host.later = (fn, ms) => timers.push([fn, ms]);
  host.onSend('pet:treat-eaten', null, 'cloudMallow');
  const ev = timers.find(([, ms]) => ms === 25_000);
  assert.ok(ev, '25초 뒤 깜짝 이벤트');
  assert.ok(!timers.some(([, ms]) => ms === 6_000), '우다다가 아니라');
  // 상점 글도 공방 쪽
  const fs = require('fs');
  assert.ok(fs.readFileSync(path.join(src, 'kit/house.js'), 'utf8').includes("'foodFxWs.'"));
});

test('workshop off: 이벤트를 굴리지 않고, 공방 통로는 거절하고, 바닥 보물은 상자로 (다시 켜면 그대로 이어서)', async () => {
  const { host, sent, state } = makeHost();
  const ev = host.maybeEvent(true, 'fetch');
  assert.ok(ev);
  state.set({ treasures: { bottlecap: 9, worm: 1 } });
  const before = { ...state.get('treasures') };
  sent.length = 0;
  await host.onInvoke('house:set', null, { workshopOn: false });
  // 바닥 보물은 고양이가 챙겨 둔다
  assert.deepStrictEqual(state.get('eventLoot'), []);
  assert.strictEqual(state.get('treasures')[ev.treasure], (before[ev.treasure] || 0) + 1, '바닥 보물이 상자에');
  assert.strictEqual(host.pendingLoot.length, 0);
  assert.ok(sentOf(sent, 'pet:loot-keep').length === 1, '펫 판의 바닥 보물을 치운다');
  // 굴리지도 보내지도 않는다
  sent.length = 0;
  const log = JSON.stringify(state.get('eventLog'));
  for (let i = 0; i < 20; i++) host.minuteTick();
  assert.strictEqual(host.maybeEvent(true, 'bird'), null);
  assert.strictEqual(sentOf(sent, 'pet:event').length, 0);
  assert.strictEqual(JSON.stringify(state.get('eventLog')), log, '오늘 횟수도 그대로');
  // 줍기 · 교환소 · 채우기 · 만들기는 거절, 가진 보물은 그대로
  host.onSend('pet:treasure', null, ev.treasure);
  for (const [ch, arg] of [['workshop:exchange', 'receipt'], ['workshop:fill', 'capcrown'], ['workshop:craft', 'capcrown']]) {
    const r = await host.onInvoke(ch, null, arg);
    assert.strictEqual(r.ok, false, ch);
    assert.strictEqual(r.reason, 'off', ch);
  }
  assert.ok(!(state.get('items') || []).includes('capcrown'));
  assert.strictEqual(state.get('treasures').bottlecap, 9, '아무것도 지우지 않는다');
  // 이벤트 말도 안 한다
  sent.length = 0;
  host.onSend('pet:event-say', null, 'eventBird');
  assert.strictEqual(sentOf(sent, 'pet:bubble').length, 0);
  // 다시 켜면 그대로
  await host.onInvoke('house:set', null, { workshopOn: true });
  const r = await host.onInvoke('workshop:exchange', null, 'receipt');
  assert.ok(r.ok, '모아 둔 보물로 바로 교환');
  assert.ok(host.maybeEvent(true, 'bird'));
});

test('friends: 놀러 와서 물물교환 · 밥 주기 · 인사, 두고 간 보물은 떨군 것만 줍는다 (1.6.1)', async () => {
  const { host, sent, state } = makeHost();
  host.friends.save({ nextAt: 0 });
  host.friendTick();
  const v = host.friends.current();
  assert.ok(v, '친구가 왔다');
  assert.ok(sentOf(sent, 'pet:friend').some((f) => f.id === v.id));
  state.set({ treasures: { [v.want.key]: v.want.n }, pantry: { churu: 2 } });
  const info = await host.onInvoke('pet:friend-info');
  assert.strictEqual(info.id, v.id);
  assert.strictEqual(info.treasures, true, '공방을 켰으면 물물교환 칸');
  const t = await host.onInvoke('pet:friend-trade');
  assert.ok(t.ok, '물물교환');
  assert.ok(!(state.get('treasures')[v.want.key] > 0));
  assert.ok(state.get('pantry')[v.gift.key] >= v.gift.n);
  const f = await host.onInvoke('pet:friend-feed', null, 'churu');
  assert.ok(f.ok, '밥 주기');
  // 인사하고 가며 떨군 보물
  const bye = await host.onInvoke('pet:friend-bye');
  assert.ok(bye && bye.id === v.id);
  assert.strictEqual(host.friends.current(), null);
  if (bye.gift) {
    host.onSend('pet:treasure', null, bye.gift);
    assert.ok(state.get('treasures')[bye.gift] >= 1);
  }
  assert.ok(host.friends.summary().list.find((x) => x.id === v.id).visits >= 1);
  // 단짝만 부를 수 있다
  const call = await host.onInvoke('house:friend-call', null, 'dust');
  assert.strictEqual(call.result.error, 'notBest');
});

test('선물: 공방에서 만든 옷은 빠지고, 상점에서 산 옷은 남는다 (2.8.2)', async () => {
  const { host, state } = makeHost();
  const fr = host.friends;
  fr.setOne('dust', { pts: 9999 });
  // 만든 옷: 빠진다
  state.set({ items: ['none', 'capcrown'], workshopMade: [{ key: 'capcrown', at: 100 }], purchases: [] });
  let r = fr.gift('dust', 'capcrown');
  assert.ok(r.ok && !r.kept);
  assert.ok(!state.get('items').includes('capcrown'), '만든 옷은 빠진다');
  // 선물한 뒤 상점에서 다시 산 옷: 남는다
  state.set({ items: ['none', 'capcrown'], purchases: [{ at: 200, key: 'capcrown', price: 1 }] });
  r = fr.gift('dust', 'capcrown');
  assert.ok(r.ok && r.kept);
  assert.ok(state.get('items').includes('capcrown'), '산 옷은 남는다');
  // 만든 기록이 없으면 산 것 (구매 기록이 잘렸어도)
  state.set({ items: ['none', 'gatekeeper'], workshopMade: [], purchases: [] });
  assert.ok(fr.gift('dust', 'gatekeeper').kept);
  // 별로 산 옷도 남는다
  state.set({ items: ['none', 'gatekeeper'], workshopMade: [{ key: 'gatekeeper', at: 100 }], starLog: [{ at: 300, key: 'gatekeeper', stars: 1 }] });
  assert.ok(fr.gift('dust', 'gatekeeper').kept);
});

test('friends off: 친구가 안 오고, 와 있던 친구는 인사하고 돌아간다 (친밀도 · 보물은 그대로). 다시 켜면 이어서', async () => {
  const { host, sent, state } = makeHost();
  host.friends.save({ nextAt: 0 });
  host.friendTick();
  const v = host.friends.current();
  assert.ok(v);
  state.set({ treasures: { bottlecap: 2 } });
  const pts = host.friends.summary().list.find((x) => x.id === v.id).pts;
  sent.length = 0;
  await host.onInvoke('house:set', null, { friendsOn: false });
  assert.strictEqual(host.friends.current(), null, '돌아갔다');
  assert.strictEqual(sentOf(sent, 'pet:friend-leave').length, 1, '펫 판에서도 나간다');
  assert.strictEqual(host.friends.summary().list.find((x) => x.id === v.id).pts, pts, '친밀도는 그대로');
  assert.ok(state.get('treasures').bottlecap >= 2);
  // 안 오고, 통로는 거절
  host.friends.save({ nextAt: 0 });
  sent.length = 0;
  for (let i = 0; i < 5; i++) host.minuteTick();
  assert.strictEqual(sentOf(sent, 'pet:friend').length, 0);
  assert.strictEqual(host.friends.current(), null);
  assert.strictEqual(await host.onInvoke('pet:friend-info'), null);
  for (const ch of ['pet:friend-trade', 'pet:friend-feed']) assert.strictEqual((await host.onInvoke(ch, null, 'churu')).reason, 'off', ch);
  for (const ch of ['house:friend-call', 'house:friend-gift']) {
    const r = await host.onInvoke(ch, null, 'dust', 'capcrown');
    assert.strictEqual(r.reason, 'off', ch);
    assert.ok(r.data, ch);
  }
  host.settings.set({ devMode: true });
  assert.strictEqual(await host.onInvoke('dev:event', null, 'guest'), null);
  // 다시 켜면 이어서 (켜자마자 오지는 않는다)
  await host.onInvoke('house:set', null, { friendsOn: true });
  assert.ok(host.friends.st().nextAt > Date.now(), '20분~두 시간 뒤');
  assert.strictEqual(host.friends.summary().list.find((x) => x.id === v.id).pts, pts);
  host.friends.save({ nextAt: 0 });
  host.friendTick();
  assert.ok(host.friends.current(), '다시 온다');
});

test('friends: 공방을 끄면 친구는 와도 보물을 주고받지 않는다 (물물교환 거절 · 두고 가는 보물 없음)', async () => {
  const { host, state } = makeHost({ settings: { workshopOn: false } });
  host.friends.save({ nextAt: 0 });
  host.friendTick();
  const v = host.friends.current();
  assert.ok(v, '친구는 온다');
  state.set({ treasures: { [v.want.key]: 99 } });
  assert.strictEqual((await host.onInvoke('pet:friend-info')).treasures, false);
  assert.strictEqual((await host.onInvoke('pet:friend-trade')).reason, 'off');
  assert.strictEqual(state.get('treasures')[v.want.key], 99);
  const real = Math.random;
  Math.random = () => 0; // 늘 선물하는 운이어도
  try {
    const bye = await host.onInvoke('pet:friend-bye');
    assert.strictEqual(bye.gift, null);
  } finally {
    Math.random = real;
  }
  assert.deepStrictEqual(state.get('eventLoot') || [], []);
});

test('workshop: 공방 코스튬은 상점에서 사도, 보물로 만들어도 된다 (만들면 옷장 + 만든 기록, 산 옷은 다시 안 만든다)', async () => {
  const { host, state } = makeHost();
  const { RECIPES } = require(path.join(src, 'core/workshop'));
  const shop = require(path.join(src, 'core/shop'));
  for (const r of RECIPES) assert.ok(shop.find(r.key).workshop && shop.find(r.key).price > 0, r.key);
  // 사기 (예전처럼)
  host.growth = { ...host.growth, level: 80 };
  state.set({ walletBonus: 100000 });
  const b = await host.onInvoke('shop:buy', null, 'capcrown');
  assert.ok(b.ok, '산다');
  assert.ok(state.get('items').includes('capcrown'));
  const again = await host.onInvoke('workshop:craft', null, 'capcrown');
  assert.strictEqual(again.reason, 'made', '산 옷은 이미 가졌다');
  const card = (await host.onInvoke('house:get')).workshop.recipes.find((x) => x.key === 'capcrown');
  assert.ok(card.owned && !card.made, '산 옷: 가짐 (만든 기록은 없음)');
  // 만들기
  const r = RECIPES.find((x) => x.key === 'receiptcape');
  const box = { ...r.need };
  for (const k of ['bottlecap', 'rubberband', 'button', 'pebble']) box[k] = (box[k] || 0) + 2;
  state.set({ treasures: box });
  const c = await host.onInvoke('workshop:craft', null, 'receiptcape');
  assert.ok(c.ok, '만든다');
  assert.ok(state.get('items').includes('receiptcape'));
  assert.ok(state.get('workshopMade').some((x) => x.key === 'receiptcape'));
  assert.strictEqual(state.get('treasures').receipt || 0, 0, '재료를 썼다');
  const d = await host.onInvoke('house:get');
  assert.ok(d.game.items.find((x) => x.key === 'receiptcape').workshop, '만든 옷엔 공방 도장');
  assert.ok(!d.game.items.find((x) => x.key === 'capcrown').workshop, '산 옷엔 없다');
  // 만든 옷도 상점에서는 '가짐'
  assert.ok(d.shop.acc.find((x) => x.key === 'receiptcape').owned);
});

test('sync: 보물은 늘어난 만큼, 도감 · 만든 기록은 합집합, 친밀도는 더하고 방문 · 바닥 보물은 기기마다 (2.2.0)', () => {
  const base = devData();
  Object.assign(base.state, { treasures: { bottlecap: 2 }, treasureSeen: ['bottlecap'], workshopMade: [], friends: { list: { dust: { pts: 10, visits: 3, lastAt: 1 } }, visit: null, nextAt: 5, callReadyAt: 0 }, eventLoot: [], eventLog: { day: 'd', n: 1, last: 1 } });
  const mine = clone(base);
  const theirs = clone(base);
  mine.state.treasures = { bottlecap: 5, worm: 1 };
  mine.state.treasureSeen = ['bottlecap', 'worm'];
  mine.state.workshopMade = [{ key: 'capcrown', at: 10 }];
  mine.state.friends.list.dust = { pts: 12, visits: 4, lastAt: 20 };
  mine.state.friends.visit = { id: 'dust', until: 99 };
  mine.state.eventLoot = [{ id: 'm', key: 'worm', at: 1 }];
  theirs.state.treasures = { bottlecap: 1, receipt: 2 };
  theirs.state.treasureSeen = ['bottlecap', 'receipt'];
  theirs.state.workshopMade = [{ key: 'gatekeeper', at: 11 }];
  theirs.state.friends.list.dust = { pts: 15, visits: 5, lastAt: 30 };
  theirs.state.friends.list.coal = { pts: 1, visits: 1, lastAt: 31 };
  theirs.state.friends.nextAt = 77;
  theirs.state.eventLoot = [{ id: 't', key: 'receipt', at: 2 }];
  theirs.state.eventLog = { day: 'd', n: 4, last: 2 };
  const m = mergeData(sharedOf(base), mine, theirs, { now: SYNC_T0 });
  const s = m.state;
  assert.deepStrictEqual(s.treasures, { bottlecap: 4, worm: 1, receipt: 2 }, '2 + 3 - 1');
  assert.deepStrictEqual([...s.treasureSeen].sort(), ['bottlecap', 'receipt', 'worm']);
  assert.deepStrictEqual(s.workshopMade.map((x) => x.key).sort(), ['capcrown', 'gatekeeper']);
  assert.strictEqual(s.friends.list.dust.pts, 17, '10 + 2 + 5');
  assert.strictEqual(s.friends.list.dust.visits, 6);
  assert.strictEqual(s.friends.list.dust.lastAt, 30);
  assert.ok(s.friends.list.coal, '상대가 처음 만난 친구');
  assert.deepStrictEqual(s.friends.visit, { id: 'dust', until: 99 }, '방문은 이 기기 것');
  assert.strictEqual(s.friends.nextAt, 5, '다음 방문도 이 기기 것');
  assert.deepStrictEqual(s.eventLoot, [{ id: 'm', key: 'worm', at: 1 }], '바닥 보물은 이 기기 것');
  assert.strictEqual(s.eventLog.n, 1, '오늘 이벤트 횟수도 이 기기 것');
  // 설정 스위치는 공유 (기기마다 따로가 아니다)
  const ds = require(path.join(src, 'plugin/sync'));
  assert.ok(!(ds.DEVICE_SETTINGS || []).includes('friendsOn'));
});

test('host: 다른 기기에서 공방을 껐다 (sync 뒤 reloadShared) — 바닥 보물을 상자에 넣는다', () => {
  const { host, state, settings } = makeHost();
  const ev = host.maybeEvent(true, 'fetch');
  settings.data.workshopOn = false; // 합친 설정이 들어왔다
  host.reloadShared();
  assert.deepStrictEqual(state.get('eventLoot'), []);
  assert.strictEqual(state.get('treasures')[ev.treasure], 1);
  assert.strictEqual(host.maybeEvent(true), null);
});

// ---------- LP 플레이어 (2.10.0) ----------
const LPC = require(path.join(src, 'core/lp'));

test('lp: 폴더 경로 · 파일 이름 다듬기, 오디오 확장자, 곡 이름', () => {
  assert.strictEqual(LPC.cleanFolder('LP'), 'LP');
  assert.strictEqual(LPC.cleanFolder(' 음악 / 앨범 '), '음악/앨범');
  assert.strictEqual(LPC.cleanFolder('../밖'), '밖', '.. 은 뺀다');
  assert.strictEqual(LPC.cleanFolder('/'), 'LP');
  assert.strictEqual(LPC.cleanFolder(''), 'LP');
  assert.strictEqual(LPC.cleanFolder(null), 'LP');
  assert.strictEqual(LPC.cleanFolder('.obsidian/plugins'), 'LP', '설정 폴더는 못 쓴다');
  assert.strictEqual(LPC.safeName('a/b:c*d?'), 'a b c d');
  assert.strictEqual(LPC.safeName('...'), '');
  assert.ok(LPC.isAudio('x.MP3') && LPC.isAudio('a.flac') && !LPC.isAudio('a.txt') && !LPC.isAudio('mp3'));
  assert.strictEqual(LPC.trackTitle('01 - 첫 곡.mp3'), '첫 곡');
  assert.strictEqual(LPC.trackTitle('12. Song.m4a'), 'Song');
  assert.strictEqual(LPC.trackTitle('2024.mp3'), '2024', '번호만 있으면 그대로');
  assert.strictEqual(LPC.freeName('d', 'a.mp3', (p) => p === 'd/a.mp3'), 'a (2).mp3');
  assert.strictEqual(LPC.freeName('d', 'a.mp3', () => false), 'a.mp3');
  assert.strictEqual(LPC.labelColor('x'), LPC.labelColor('x'));
});

test('lp: 폴더 아래 하위 폴더 하나가 앨범 하나, 곡은 번호 순, 낱장은 맨 끝', () => {
  const al = LPC.buildAlbums(
    ['LP/b/10.mp3', 'LP/b/2.mp3', 'LP/a/x.wav', 'LP/loose.mp3', 'LP/a/readme.md', 'LP/a/sub/deep.ogg', 'other/z.mp3', 'LP/c/cover.png'],
    'LP',
  );
  assert.deepStrictEqual(al.map((a) => a.name), ['a', 'b', ''], '이름순, 낱장은 끝');
  assert.deepStrictEqual(al[1].tracks.map((x) => x.file), ['2.mp3', '10.mp3'], '숫자는 숫자 순');
  assert.strictEqual(al[0].tracks.length, 2, '깊은 폴더의 곡도 같은 앨범');
  assert.ok(!al.some((a) => a.name === 'c'), '오디오가 없는 폴더는 LP 가 아니다');
  assert.deepStrictEqual(LPC.buildAlbums([], 'LP'), []);
});

test('lp: 상점 물건은 플레이어 1 + 색 10 + 무늬 22, 키가 안 겹치고 색 · 무늬는 플레이어가 있어야 산다', () => {
  const shop = require(path.join(src, 'core/shop'));
  assert.deepStrictEqual(shop.duplicateKeys(), []);
  assert.strictEqual(LPC.LP_ITEMS.length, 1 + 10 + 22);
  for (const lang of I18N.LANGS) {
    const T = new I18N.Strings(lang);
    for (const x of [...LPC.LP_ITEMS, ...LPC.LP_COLORS, ...LPC.LP_PATTERNS]) assert.notStrictEqual(T.t('item.' + x.key), 'item.' + x.key, `${lang} ${x.key}`);
  }
  const { host } = makeHost();
  host.shop.give({ coins: 20000 });
  host.growth = { ...host.growth, level: 40 };
  assert.strictEqual(host.shop.blocker('lpc_red'), 'player');
  assert.strictEqual(host.shop.blocker('lpp_stars'), 'player');
  const r = host.shop.buy('lpplayer');
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(host.shop.blocker('lpc_red'), null);
  assert.ok(host.shop.buy('lpc_red').ok);
  assert.strictEqual(host.shop.blocker('lpc_red'), 'owned');
  const sum = host.shop.summary();
  assert.strictEqual(sum.lp.length, 33);
  assert.deepStrictEqual(sum.lp[1], { ...sum.lp[1], lpKind: 'color', hex: '#c0392b', owned: true });
});

test('lp: 설정은 산 색 · 무늬만, 폴더는 볼트 안 경로로, 음량은 0~1', async () => {
  const { host, settings } = makeHost();
  host.shop.give({ coins: 20000 });
  host.growth = { ...host.growth, level: 40 };
  await host.onInvoke('house:set', null, { lpColor: 'lpc_red', lpPattern: 'lpp_stars' });
  assert.strictEqual(settings.get('lpColor'), 'lpc_black', '안 산 색은 안 받는다');
  assert.strictEqual(settings.get('lpPattern'), 'lpp_plain');
  host.shop.buy('lpplayer');
  const b = await host.onInvoke('shop:buy', null, 'lpc_red');
  assert.ok(b.ok);
  assert.strictEqual(settings.get('lpColor'), 'lpc_red', '산 색은 바로 적용된다');
  await host.onInvoke('house:set', null, { lpColor: 'lpc_nope', lpPattern: 'lpp_plain', lpFolder: '../a//b', lpVolume: 5 });
  assert.strictEqual(settings.get('lpColor'), 'lpc_red', '모르는 색은 그대로');
  assert.strictEqual(settings.get('lpFolder'), 'a/b');
  assert.strictEqual(settings.get('lpVolume'), 1);
  await host.onInvoke('house:set', null, { lpVolume: 'x', lpFocusAuto: 'yes' });
  assert.strictEqual(settings.get('lpVolume'), 1, '숫자가 아니면 그대로');
  assert.strictEqual(settings.get('lpFocusAuto'), false, '켜고 끄기는 true/false 만');
});

// 가짜 볼트 + 가짜 <audio>
function lpFake(paths) {
  const files = new Map(paths.map((p) => [p, { path: p, name: p.split('/').pop() }]));
  const folders = new Set();
  const dirOf = (p) => p.split('/').slice(0, -1).join('/');
  for (const p of paths) {
    let d = dirOf(p);
    while (d) {
      folders.add(d);
      d = dirOf(d);
    }
  }
  const node = (p) => {
    if (files.has(p)) return files.get(p);
    if (!folders.has(p)) return null;
    const kids = [];
    for (const f of files.keys()) if (dirOf(f) === p) kids.push(files.get(f));
    for (const d of folders) if (dirOf(d) === p) kids.push(node(d));
    return { path: p, children: kids };
  };
  const written = [];
  const vault = {
    getAbstractFileByPath: node,
    getResourcePath: (f) => `app://res/${f.path}`,
    createFolder: async (p) => {
      folders.add(p);
    },
    createBinary: async (p, buf) => {
      assert.ok(buf instanceof ArrayBuffer);
      files.set(p, { path: p, name: p.split('/').pop() });
      written.push([p, buf.byteLength]);
    },
  };
  return { vault, written };
}
class FakeAudio {
  static durs = {};
  constructor() {
    this.paused = true;
    this.currentTime = 0;
    this.duration = NaN;
    this.volume = 1;
    this.loop = false;
    this._src = '';
    this.ls = {};
  }
  get src() {
    return this._src;
  }
  set src(v) {
    this._src = v;
    if (v) setTimeout(() => { this.duration = FakeAudio.durs[v] || 100; this.fire('loadedmetadata'); }, 0);
  }
  addEventListener(ev, fn) {
    (this.ls[ev] ||= []).push(fn);
  }
  fire(ev) {
    for (const f of this.ls[ev] || []) f();
  }
  play() {
    this.paused = false;
    this.fire('play');
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
    this.fire('pause');
  }
  removeAttribute() {
    this._src = '';
  }
  load() {}
}

test('lp: 호스트가 폴더를 읽어 앨범 목록을 주고, 재생 · 일시정지 · 다음 곡 · 끝나면 멈춘다', async () => {
  const { host, plugin, settings } = makeHost();
  const fake = lpFake(['LP/Jazz/01 A.mp3', 'LP/Jazz/02 B.mp3', 'LP/Jazz/notes.txt', 'LP/Rock/x.flac']);
  plugin.app = { vault: fake.vault };
  globalThis.Audio = FakeAudio;
  try {
    host.shop.give({ coins: 20000 });
  host.growth = { ...host.growth, level: 40 };
    assert.deepStrictEqual((await host.onInvoke('house:get')).lp.albums, [], '안 샀으면 비어 있다');
    assert.strictEqual((await host.onInvoke('lp:play', null, 'Jazz', 0)).ok, false, '안 산 사람의 재생은 거절');
    host.shop.buy('lpplayer');
    const p = (await host.onInvoke('house:get')).lp;
    assert.strictEqual(p.owned, true);
    assert.deepStrictEqual(p.albums.map((a) => [a.name, a.tracks.map((t) => t.title)]), [['Jazz', ['A', 'B']], ['Rock', ['x']]]);
    assert.strictEqual(p.now, null);
    let r = await host.onInvoke('lp:play', null, 'Jazz', 0);
    assert.ok(r.ok);
    assert.strictEqual(host.lp.audio.src, 'app://res/LP/Jazz/01 A.mp3');
    assert.strictEqual(r.payload.lp.now.playing, true);
    assert.deepStrictEqual([r.payload.lp.now.album, r.payload.lp.now.idx], ['Jazz', 0]);
    assert.strictEqual(host.state.get('lpLast'), 'Jazz');
    await host.onInvoke('lp:toggle', null);
    assert.strictEqual(host.lp.audio.paused, true);
    await host.onInvoke('lp:toggle', null);
    assert.strictEqual(host.lp.audio.paused, false);
    await host.onInvoke('lp:next', null);
    assert.strictEqual(host.lp.now.idx, 1);
    host.lp.audio.currentTime = 1;
    await host.onInvoke('lp:prev', null);
    assert.strictEqual(host.lp.now.idx, 0, '3초 안이면 앞 곡');
    host.lp.audio.fire('ended');
    assert.strictEqual(host.lp.now.idx, 1, '곡이 끝나면 다음 곡');
    host.lp.audio.fire('ended');
    assert.deepStrictEqual([host.lp.now.album, host.lp.now.idx], ['Rock', 0], '한 LP 가 끝나면 선반의 다음 LP 로 이어진다');
    host.lp.audio.fire('ended');
    assert.strictEqual(host.lp.now, null, '반복이 꺼져 있으면 마지막 LP 의 마지막 곡이 끝날 때 멈춘다');
    assert.strictEqual((await host.onInvoke('lp:play', null, 'Nope', 0)).ok, false);
    await host.onInvoke('lp:volume', null, 0.3);
    assert.strictEqual(settings.get('lpVolume'), 0.3);
    host.destroy();
    assert.strictEqual(host.lp.audio, null);
  } finally {
    delete globalThis.Audio;
  }
});

test('lp: 파일 추가는 오디오만 앨범 폴더로 복사하고, 같은 이름은 (2) 를 붙인다', async () => {
  const { host, plugin } = makeHost();
  const fake = lpFake(['LP/Jazz/a.mp3']);
  plugin.app = { vault: fake.vault };
  host.shop.give({ coins: 20000 });
  host.growth = { ...host.growth, level: 40 };
  const mk = (name, n, size = n) => ({ name, size, arrayBuffer: async () => new Uint8Array(n).fill(7).buffer });
  const frame = (list) => ({ win: { __lpPick: list } });
  assert.strictEqual((await host.onInvoke('lp:add', frame([mk('a.mp3', 4)]), 'Jazz')).ok, false, '안 산 사람은 거절');
  host.shop.buy('lpplayer');
  assert.strictEqual((await host.onInvoke('lp:add', frame([]), 'Jazz')).reason, 'none');
  assert.strictEqual((await host.onInvoke('lp:add', frame([mk('a.mp3', 4)]), '///')).reason, 'name');
  const f = frame([mk('a.mp3', 4), mk('b.m4a', 5), mk('c.txt', 2), mk('huge.mp3', 1, 10 ** 10)]);
  const r = await host.onInvoke('lp:add', f, 'Jazz');
  assert.ok(r.ok);
  assert.deepStrictEqual([r.added, r.skipped], [2, 2]);
  assert.deepStrictEqual(fake.written, [['LP/Jazz/a (2).mp3', 4], ['LP/Jazz/b.m4a', 5]]);
  assert.strictEqual(f.win.__lpPick, null, '고른 파일은 한 번 쓰고 비운다');
  const r2 = await host.onInvoke('lp:add', frame([mk('s.wav', 3)]), '새 앨범');
  assert.ok(r2.ok && r2.album === '새 앨범');
  assert.ok(r2.payload.lp.albums.some((a) => a.name === '새 앨범'));
});

test('lp: 집중 시간과 같이 틀기는 켰을 때만, 직접 멈춘 음악도 새 집중이 시작되면 잇는다', async () => {
  const { host, plugin, settings } = makeHost();
  plugin.app = { vault: lpFake(['LP/Jazz/a.mp3', 'LP/Jazz/b.mp3']).vault };
  globalThis.Audio = FakeAudio;
  try {
    host.shop.give({ coins: 20000 });
  host.growth = { ...host.growth, level: 40 };
    host.shop.buy('lpplayer');
    host.focusStart(25);
    assert.strictEqual(host.lp.now, null, '꺼져 있으면 안 튼다');
    host.focusStop(true);
    settings.set({ lpFocusAuto: true });
    host.focusStart(25);
    assert.strictEqual(host.lp.audio.paused, false, '집중이 시작되면 튼다');
    host.focusStop(true);
    assert.strictEqual(host.lp.audio.paused, true, '집중이 끝나면 멈춘다');
    host.focusStart(25);
    assert.strictEqual(host.lp.audio.paused, false, '이어서 튼다');
    await host.onInvoke('lp:toggle', null); // 직접 멈춤
    host.focusStop(true);
    host.focusStart(25);
    assert.strictEqual(host.lp.audio.paused, false, '직접 멈춘 음악도 새 집중에는 잇는다');
    host.focusStop(true);
    assert.strictEqual(host.lp.audio.paused, true, '집중이 이어 준 음악은 끝날 때 멈춘다');
    host.lp.play('Jazz', 1); // 직접 튼 음악
    host.focusStart(25);
    host.focusStop(true);
    assert.strictEqual(host.lp.audio.paused, false, '직접 틀어 둔 음악은 그대로 둔다');
  } finally {
    delete globalThis.Audio;
  }
});

test('lp: 섞어 듣기는 한 바퀴에 모든 곡을 한 번씩, 앞 곡은 온 길로, 전체 반복이면 새 바퀴', async () => {
  const { host, plugin, settings } = makeHost();
  const names = ['01 A', '02 B', '03 C', '04 D', '05 E'];
  plugin.app = { vault: lpFake(names.map((n) => `LP/Tabletop/${n}.mp3`)).vault };
  globalThis.Audio = FakeAudio;
  try {
    host.shop.give({ coins: 20000 });
    host.growth = { ...host.growth, level: 40 };
    host.shop.buy('lpplayer');
    let seed = 7;
    host.lp.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const r = await host.onInvoke('lp:shuffle', null, true);
    assert.strictEqual(r.payload.lp.shuffle, true);
    assert.strictEqual(settings.get('lpShuffle'), true);
    await host.onInvoke('lp:play', null, 'Tabletop', 2);
    const heard = [host.lp.now.file];
    for (let i = 1; i < names.length; i++) {
      host.lp.payload();
      host.lp.audio.fire('ended');
      heard.push(host.lp.now.file);
    }
    assert.strictEqual(heard[0], '03 C.mp3', '고른 곡부터');
    assert.strictEqual(new Set(heard).size, names.length, '한 바퀴에 한 번씩');
    assert.notDeepStrictEqual(heard, names.map((n) => `${n}.mp3`));
    host.lp.audio.currentTime = 0;
    host.lp.prev();
    assert.strictEqual(host.lp.now.file, heard[3], '앞 곡은 온 길로');
    host.lp.next();
    assert.strictEqual(host.lp.now.file, heard[4]);
    host.lp.audio.fire('ended');
    assert.strictEqual(host.lp.now, null, '반복이 꺼져 있으면 한 바퀴 뒤에 멈춘다');
    host.lp.setRepeat('all');
    await host.onInvoke('lp:play', null, 'Tabletop', 0);
    for (let i = 1; i < names.length; i++) host.lp.audio.fire('ended');
    const last = host.lp.now.file;
    host.lp.audio.fire('ended');
    assert.ok(host.lp.now && host.lp.now.file !== last, '새 바퀴는 방금 곡이 아닌 곡부터');
    host.lp.stop();
    host.lp.random = () => 0.99;
    settings.set({ lpFocusAuto: true });
    host.focusStart(25);
    assert.strictEqual(host.lp.now.idx, 4, '집중 시작도 아무 곡부터');
  } finally {
    delete globalThis.Audio;
  }
});

test('lp: 홈 칸 · 상점 쪽 · 판 그림 · 글이 연결돼 있다', () => {
  const fs = require('fs');
  const house = fs.readFileSync(path.join(src, 'kit/house.js'), 'utf8');
  assert.ok(house.includes('lp: lpTile') && house.includes('lp: () => lpPanel()'), '홈 타일 · 시트');
  assert.ok(house.includes("'toy', 'lp'"), '상점 페이지');
  const LpArt = require(path.join(src, 'kit/lp'));
  let drawn = 0;
  const canvas = { width: 0, height: 0, getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: (img) => (drawn = img.data.some((v) => v) ? 1 : 0) }) };
  for (const x of LPC.LP_PATTERNS) {
    drawn = 0;
    LpArt.draw(canvas, { hex: '#c0392b', pat: x.pat, label: '#f2c14e' });
    assert.strictEqual(drawn, 1, x.pat);
  }
  assert.strictEqual(canvas.width, 48);
  for (const lang of I18N.LANGS) {
    const T = new I18N.Strings(lang);
    for (const k of ['lp.title', 'lp.add', 'lp.emptyHint', 'lp.addTitle', 'lp.added', 'lp.styleTitle', 'shop.lp', 'shop.lpSub', 'shop.needPlayer']) assert.notStrictEqual(T.t(k), k, `${lang} ${k}`);
  }
  const { COMMON, HOUSE } = (() => ({ COMMON: fs.readFileSync(path.join(src, '../scripts/build.js'), 'utf8'), HOUSE: '' }))();
  assert.ok(COMMON.includes("'kit/i18n-lp.js'") && COMMON.includes("'kit/lp.js'"), '빌드 목록');
});


test('lp: 선반 순서 · 곡 순서를 저장하고, 새로 들어온 것은 맨 뒤, 틀고 있는 곡은 이름으로 따라간다', async () => {
  const { host, plugin, settings } = makeHost();
  const fake = lpFake(['LP/Jazz/01 A.mp3', 'LP/Jazz/02 B.mp3', 'LP/Jazz/03 C.mp3', 'LP/Rock/x.flac', 'LP/Pop/p.wav']);
  plugin.app = { vault: fake.vault };
  globalThis.Audio = FakeAudio;
  try {
    host.shop.give({ coins: 20000 });
    host.growth = { ...host.growth, level: 40 };
    host.shop.buy('lpplayer');
    const names = () => host.lp.payload().albums.map((a) => a.name);
    assert.deepStrictEqual(names(), ['Jazz', 'Pop', 'Rock'], '처음에는 이름순');
    const r = await host.onInvoke('lp:reorder-albums', null, ['Rock', 'Jazz', 'Nope', 'Rock']);
    assert.ok(r.ok);
    assert.deepStrictEqual(names(), ['Rock', 'Jazz', 'Pop'], '모르는 이름은 버리고 빠진 건 뒤에');
    assert.strictEqual((await host.onInvoke('lp:reorder-albums', null, 'x')).ok, false);
    assert.strictEqual((await host.onInvoke('lp:reorder-albums', null, ['Nope'])).ok, false, '하나도 못 맞추면 거절');
    await host.onInvoke('lp:play', null, 'Jazz', 0);
    await host.onInvoke('lp:reorder-tracks', null, 'Jazz', ['03 C.mp3', '01 A.mp3', '02 B.mp3']);
    const jazz = () => host.lp.payload().albums.find((a) => a.name === 'Jazz');
    assert.deepStrictEqual(jazz().tracks.map((t) => t.title), ['C', 'A', 'B']);
    assert.strictEqual(host.lp.now.idx, 1, '틀고 있던 곡 A 는 새 자리(1)로 따라간다');
    await fake.vault.createBinary('LP/Jazz/04 D.mp3', new ArrayBuffer(1)); // 새 파일 (맨 뒤)
    host.lp.dirty();
    assert.deepStrictEqual(jazz().tracks.map((t) => t.title), ['C', 'A', 'B', 'D']);
    assert.deepStrictEqual(settings.get('lpOrder'), ['Rock', 'Jazz', 'Pop']);
    // 순서대로 이어 재생: Rock → Jazz → Pop
    await host.onInvoke('lp:play', null, 'Rock', 0);
    host.lp.audio.fire('ended');
    assert.deepStrictEqual([host.lp.now.album, host.lp.now.idx], ['Jazz', 0], 'Rock 다음은 선반의 Jazz');
    // 설정 통로로는 순서를 못 쓴다
    await host.onInvoke('house:set', null, { lpOrder: ['Pop'], lpTrackOrder: { Jazz: [] }, lpStyles: { Jazz: {} } });
    assert.deepStrictEqual(settings.get('lpOrder'), ['Rock', 'Jazz', 'Pop']);
  } finally {
    delete globalThis.Audio;
  }
});

test('lp: 반복 (끔은 마지막에 멈추고, 전체는 선반 전체를 다시 돌고, 한 곡은 되감는다). 다음 곡 버튼은 늘 돈다', async () => {
  const { host, plugin, settings } = makeHost();
  plugin.app = { vault: lpFake(['LP/A/1.mp3', 'LP/A/2.mp3', 'LP/B/1.mp3']).vault };
  globalThis.Audio = FakeAudio;
  try {
    host.shop.give({ coins: 20000 });
    host.growth = { ...host.growth, level: 40 };
    host.shop.buy('lpplayer');
    assert.strictEqual((await host.onInvoke('lp:repeat', null, 'bad')).ok, false);
    await host.onInvoke('lp:play', null, 'B', 0);
    assert.strictEqual(host.lp.audio.loop, false);
    await host.onInvoke('lp:repeat', null, 'one');
    assert.strictEqual(settings.get('lpRepeat'), 'one');
    assert.strictEqual(host.lp.audio.loop, true, '한 곡 반복은 오디오가 스스로 되감는다');
    await host.onInvoke('lp:repeat', null, 'all');
    assert.strictEqual(host.lp.audio.loop, false);
    host.lp.audio.fire('ended');
    assert.deepStrictEqual([host.lp.now.album, host.lp.now.idx], ['A', 0], '전체 반복: 마지막 LP 가 끝나면 첫 LP 로');
    await host.onInvoke('lp:repeat', null, 'off');
    await host.onInvoke('lp:play', null, 'B', 0);
    await host.onInvoke('lp:next', null);
    assert.deepStrictEqual([host.lp.now.album, host.lp.now.idx], ['A', 0], '다음 곡 버튼은 반복이 꺼져 있어도 처음 LP 로 돈다');
    await host.onInvoke('lp:prev', null);
    assert.deepStrictEqual([host.lp.now.album, host.lp.now.idx], ['B', 0], '앞 곡 버튼: LP 의 첫 곡이면 앞 LP 의 마지막 곡');
    assert.strictEqual(host.lp.payload().next, null, '마지막 LP 라 다음 LP 가 없다 (반복 끔)');
    await host.onInvoke('lp:play', null, 'A', 1);
    assert.strictEqual(host.lp.payload().next, 'B', 'A 의 마지막 곡이면 다음 LP 이름을 알려 준다');
  } finally {
    delete globalThis.Audio;
  }
});

test('lp: LP마다 따로 꾸미고, 안 정한 LP 는 기본을 따르고, 안 산 것은 못 쓴다', async () => {
  const { host, plugin } = makeHost();
  plugin.app = { vault: lpFake(['LP/A/1.mp3', 'LP/B/1.mp3']).vault };
  host.shop.give({ coins: 30000 });
  host.growth = { ...host.growth, level: 40 };
  host.shop.buy('lpplayer');
  for (const k of ['lpc_red', 'lpc_blue', 'lpp_stars']) host.shop.buy(k);
  const st = (n) => host.lp.payload().albums.find((a) => a.name === n).style;
  assert.deepStrictEqual([st('A').color, st('A').own, st('B').own], ['lpc_black', false, false]);
  await host.onInvoke('house:set', null, { lpColor: 'lpc_red' }); // 기본
  assert.deepStrictEqual([st('A').color, st('B').color], ['lpc_red', 'lpc_red'], '기본을 따른다');
  assert.ok((await host.onInvoke('lp:style', null, 'B', { color: 'lpc_blue', pattern: 'lpp_stars' })).ok);
  assert.deepStrictEqual([st('B').color, st('B').pattern, st('B').own, st('A').color], ['lpc_blue', 'lpp_stars', true, 'lpc_red']);
  assert.strictEqual(st('B').pat, 'stars');
  await host.onInvoke('lp:style', null, 'B', { color: 'lpc_gold' });
  assert.strictEqual(st('B').color, 'lpc_blue', '안 산 색은 안 바뀐다');
  assert.strictEqual((await host.onInvoke('lp:style', null, 'Nope', { color: 'lpc_red' })).ok, false, '없는 LP');
  assert.ok((await host.onInvoke('lp:style', null, 'B', null)).ok);
  assert.deepStrictEqual([st('B').own, st('B').color], [false, 'lpc_red'], '기본 따르기로 되돌린다');
});

test('lp: 곡 길이는 파일 머리글을 늦게 읽어 캐시하고, 다시 읽지 않는다 (경로는 해시로만 저장)', async () => {
  const { host, plugin, state } = makeHost();
  plugin.app = { vault: lpFake(['LP/A/1.mp3', 'LP/A/2.mp3']).vault };
  globalThis.Audio = FakeAudio;
  FakeAudio.durs = { 'app://res/LP/A/1.mp3': 185.4, 'app://res/LP/A/2.mp3': 60 };
  try {
    host.shop.give({ coins: 20000 });
    host.growth = { ...host.growth, level: 40 };
    host.shop.buy('lpplayer');
    const first = host.lp.payload();
    assert.deepStrictEqual(first.albums[0].tracks.map((t) => t.dur), [0, 0], '처음에는 모른다');
    for (let i = 0; i < 40 && host.lp.durBusy; i++) await new Promise((r) => setTimeout(r, 20));
    await new Promise((r) => setTimeout(r, 60));
    const second = host.lp.payload();
    assert.deepStrictEqual(second.albums[0].tracks.map((t) => t.dur), [185, 60]);
    assert.ok(!JSON.stringify(state.get('lpDur')).includes('LP/A'), '경로 글자는 저장하지 않는다');
    let reads = 0;
    const orig = host.lp.probe.bind(host.lp);
    host.lp.probe = (p) => (reads++, orig(p));
    host.lp.payload();
    assert.strictEqual(reads, 0, '다시 읽지 않는다');
  } finally {
    delete globalThis.Audio;
    FakeAudio.durs = {};
  }
});


test('lp: LP 테이블은 장난감 코너 · 우클릭 장난감에서 감상 모션(음악은 안 튼다) · 아이콘과 모션이 있다', async () => {
  const fs = require('fs');
  const PixelArt = require(path.join(src, 'kit/pixelart'));
  assert.ok(PixelArt.has('lpplayer'), 'LP 테이블 아이콘');
  const house = fs.readFileSync(path.join(src, 'kit/house.js'), 'utf8');
  assert.ok(house.includes("toy: [...D.shop.toy, ...(D.shop.lp || []).filter((x) => x.lpKind === 'player')]"), '장난감 코너에 LP 테이블');
  assert.ok(fs.readFileSync(path.join(src, '../scripts/build.js'), 'utf8').includes("'kit/lpmotion.js'"), '펫 창이 모션을 읽는다');
  const had = globalThis.PetSprite;
  globalThis.PetSprite = { util: { rand: (a) => a, seg: () => 0, ease: (x) => x } };
  try {
    require(path.join(src, 'kit/lpmotion.js'));
    const M = globalThis.PetSprite.TOY_POSES.lplisten;
    assert.ok(M && M.len === 40, '감상 모션 40초');
    assert.ok(globalThis.PetSprite.LP_TABLE(0, true).length > 100, '테이블 그림');
  } finally {
    globalThis.PetSprite = had;
  }
  const { host, sent, plugin } = makeHost();
  plugin.app = { vault: lpFake([]).vault };
  assert.strictEqual(host.lpListen(true), false, '안 산 사람은 못 한다');
  host.shop.give({ coins: 20000 });
  host.growth = { ...host.growth, level: 40 };
  host.shop.buy('lpplayer');
  sent.length = 0;
  assert.ok(host.lpListen(true));
  assert.ok(sent.some(([ch, v]) => ch === 'pet:action' && v === 'lplisten'), '고양이에게 감상 모션');
  assert.ok(host.lpListenUntil > Date.now());
  assert.strictEqual(host.lp.audio, null, '음악은 틀지 않는다');
  host.lpListen(false);
  assert.strictEqual(host.lpListenUntil, 0);
  assert.ok(sent.some(([ch, v]) => ch === 'pet:action' && v === 'happy'));
});

/* ── vault-pet-mobile: 바닥 위치 · 키보드 ── */

// 옵시디언 화면을 흉내 낸다: 작업 영역(.workspace) 안에 창(.workspace-tabs)들
function stageEnv({ panes, mobile = false, w = 800, h = 1200, vvH = null, settings = {}, headers = [], bars = [] }) {
  const R = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  const env = { w, h, vvH, editable: true, timers: [], cleared: [] };
  const ws = () => R(0, 0, env.w, env.h); // 창 크기를 바꾸면 작업 영역도 따라 바뀐다
  const tabEls = panes.map((p) => ({ getBoundingClientRect: () => R(...p) }));
  const root = { getBoundingClientRect: ws, querySelectorAll: () => tabEls };
  const wsEl = { getBoundingClientRect: ws, querySelectorAll: () => headers.map((hd) => ({ getBoundingClientRect: () => R(...hd) })) };
  const doc = {
    querySelector: (sel) => (sel === '.workspace' ? wsEl : sel === '.workspace-split.mod-root' ? root : null),
    body: { classList: { contains: (c) => c === 'is-mobile' && mobile } },
    documentElement: {},
    querySelectorAll: () => bars.map((bar) => ({ getBoundingClientRect: () => R(...bar) })),
    get activeElement() { return env.editable ? { tagName: 'DIV', isContentEditable: true } : { tagName: 'BODY' }; },
  };
  const win = { get innerWidth() { return env.w; }, get innerHeight() { return env.h; }, visualViewport: null, setTimeout: (fn, ms) => { env.timers.push({ fn, ms }); return env.timers.length; }, clearTimeout: (id) => env.cleared.push(id), setInterval: () => 1, clearInterval() {} };
  Object.defineProperty(win, 'visualViewport', { get: () => (env.vvH == null ? null : { height: env.vvH, offsetTop: 0 }) });
  const base = { floorMode: 'window', floorPct: 50, floorKeyboard: true, ...settings };
  const plugin = { settings: { get: (k) => base[k] } };
  const { PetStage } = require(path.join(src, 'plugin/stage'));
  if (mobile) fakeObsidian.Platform = { isMobile: true };
  const stage = new PetStage(plugin, { detachPet() {} });
  delete fakeObsidian.Platform;
  stage.el = { style: {}, remove() {} };
  return { stage, env, base, run(fn) { const d = globalThis.document, w2 = globalThis.window, c = globalThis.getComputedStyle; globalThis.document = doc; globalThis.window = win; globalThis.getComputedStyle = () => ({ getPropertyValue: () => '', webkitAppRegion: '' }); try { return fn(); } finally { globalThis.document = d; globalThis.window = w2; globalThis.getComputedStyle = c; } } };
}

test('stage 바닥: window 는 작업 영역 맨 아래 (기존 동작 그대로)', () => {
  const e = stageEnv({ panes: [[0, 0, 800, 600], [0, 600, 800, 600]] });
  assert.strictEqual(e.run(() => e.stage.computeRect()).bottom, 1200);
});

test('stage 바닥: topPane 은 위아래로 나눈 화면에서 맨 위 창의 아래 (빨간 줄)', () => {
  const e = stageEnv({ panes: [[0, 0, 800, 600], [0, 600, 800, 600]], settings: { floorMode: 'topPane' } });
  const r = e.run(() => e.stage.computeRect());
  assert.strictEqual(r.bottom, 600);
  assert.strictEqual(r.top, 0);
  assert.strictEqual(r.height, 600);
});

test('stage 바닥: topPane — 창 순서와 상관없고, 좌우로 나눈 창은 한 줄이고, 창이 하나면 window 와 같다', () => {
  const swapped = stageEnv({ panes: [[0, 600, 800, 600], [0, 0, 800, 500]], settings: { floorMode: 'topPane' } });
  assert.strictEqual(swapped.run(() => swapped.stage.computeRect()).bottom, 500);
  const side = stageEnv({ panes: [[0, 0, 400, 1200], [400, 0, 400, 1200]], settings: { floorMode: 'topPane' } });
  assert.strictEqual(side.run(() => side.stage.computeRect()).bottom, 1200);
  const one = stageEnv({ panes: [[0, 0, 800, 1200]], settings: { floorMode: 'topPane' } });
  assert.strictEqual(one.run(() => one.stage.computeRect()).bottom, 1200);
  const none = stageEnv({ panes: [], settings: { floorMode: 'topPane' } });
  assert.strictEqual(none.run(() => none.stage.computeRect()).bottom, 1200, '창을 못 찾으면 맨 아래');
});

test('stage 바닥: custom 은 작업 영역 높이의 %, 너무 낮아도 고양이가 설 최소 높이는 남는다', () => {
  const e = stageEnv({ panes: [], settings: { floorMode: 'custom', floorPct: 40 } });
  assert.strictEqual(e.run(() => e.stage.computeRect()).bottom, 480);
  const tiny = stageEnv({ panes: [], settings: { floorMode: 'custom', floorPct: 1 } });
  assert.ok(tiny.run(() => tiny.stage.computeRect()).height >= 80);
});

test('stage 키보드: 모바일에서 화면이 줄어도 무대 자리를 지키고, 키보드가 내려가면 다시 맞춘다', () => {
  const e = stageEnv({ panes: [[0, 0, 800, 600], [0, 600, 800, 600]], mobile: true, settings: { floorMode: 'topPane' } });
  e.run(() => e.stage.fit());
  assert.strictEqual(e.stage.el.style.height, '600px');
  // 키보드가 올라와 화면이 1200 → 700, 창들도 비율대로 줄어든다
  e.env.h = 700;
  e.run(() => e.stage.fit());
  assert.strictEqual(e.stage.kbd, true);
  assert.strictEqual(e.stage.el.style.height, '600px', '무대는 그대로');
  assert.strictEqual(e.run(() => e.stage.rect()).bottom, 600, 'rect() 도 고정된 자리');
  // 키보드가 내려감
  e.env.h = 1200;
  e.run(() => e.stage.fit());
  assert.strictEqual(e.stage.kbd, false);
  // 화면을 돌리면(가로 폭이 바뀌면) 고정하지 않는다
  e.env.h = 700;
  e.run(() => e.stage.fit());
  assert.strictEqual(e.stage.kbd, true);
  e.env.w = 1280;
  e.run(() => e.stage.fit());
  assert.strictEqual(e.stage.kbd, false, '방향이 바뀌면 다시 맞춘다');
});

test('stage 키보드: 데스크톱이거나 끄면 고정하지 않는다 · 설정을 바꾸면 강제로 다시 맞춘다', () => {
  const desk = stageEnv({ panes: [], mobile: false });
  desk.run(() => desk.stage.fit());
  desk.env.h = 500;
  desk.run(() => desk.stage.fit());
  assert.strictEqual(desk.stage.kbd, false);
  assert.strictEqual(desk.stage.el.style.height, '500px');
  const off = stageEnv({ panes: [], mobile: true, settings: { floorKeyboard: false } });
  off.run(() => off.stage.fit());
  off.env.h = 500;
  off.run(() => off.stage.fit());
  assert.strictEqual(off.stage.el.style.height, '500px');
  const e = stageEnv({ panes: [], mobile: true });
  e.run(() => e.stage.fit());
  e.env.h = 600;
  e.run(() => e.stage.fit());
  assert.strictEqual(e.stage.el.style.height, '1200px');
  e.run(() => e.stage.fit(true));
  assert.strictEqual(e.stage.el.style.height, '600px', 'force 는 고정을 건너뛴다');
});

test('설정: floorMode · floorPct 를 거른다', async () => {
  const { host } = await makeHost();
  host.setSettings({ floorMode: 'topPane', floorPct: 33 });
  assert.strictEqual(host.settings.get('floorMode'), 'topPane');
  assert.strictEqual(host.settings.get('floorPct'), 33);
  host.setSettings({ floorMode: 'bogus', floorPct: 'x' });
  assert.strictEqual(host.settings.get('floorMode'), 'topPane');
  assert.strictEqual(host.settings.get('floorPct'), 33);
  host.setSettings({ floorPct: 5000 });
  assert.strictEqual(host.settings.get('floorPct'), 100);
  host.setSettings({ floorKeyboard: 'yes' });
  assert.strictEqual(host.settings.get('floorKeyboard'), true, '켜고 끄는 건 true/false 만');
  assert.ok(I18N.UI.en['obs.floorTopPane'] && I18N.UI.ru['obs.floorKbd'] && I18N.UI.zh['obs.floor'] && I18N.UI.ko['obs.floorCustom']);
});

/* ── vault-pet-mobile: 터치 · 펜 다리 ── */

function bridgeEnv({ hit = true, settings = {}, rect = { left: 100, top: 200, right: 900, bottom: 800 } } = {}) {
  const log = [];
  const mk = (name) => ({ name, dispatchEvent: (ev) => { log.push({ type: ev.type, on: name, x: ev.clientX, y: ev.clientY, sx: ev.screenX, button: ev.button, buttons: ev.buttons }); return true; }, tagName: 'DIV' });
  const doc = mk('document');
  const canvas = mk('canvas');
  const bubble = mk('bubble');
  doc.getElementById = (id) => (id === 'pet' ? canvas : null);
  doc.body = mk('body');
  doc.documentElement = mk('html');
  const env = { under: canvas };
  doc.elementFromPoint = () => env.under;
  class MouseEvent { constructor(type, o) { this.type = type; Object.assign(this, o); } }
  const W = { MouseEvent, document: doc, __kcHit: (x, y) => { env.lastHit = env.lastHit || [x, y]; return (typeof hit === 'function' ? hit(x, y) : hit) ? { x, y } : null; } };
  const timers = [];
  const win = { setTimeout: (fn) => { timers.push(fn); return timers.length; }, clearTimeout: (id) => { timers[id - 1] = null; }, navigator: {} };
  const base = { touchBridge: true, ...settings };
  const stage = { plugin: { settings: { get: (k) => base[k] } }, frame: { win: W }, hidden: false, mouse: null, rect: () => rect, leave() {} };
  const { TouchBridge } = require(path.join(src, 'plugin/touch'));
  const b = new TouchBridge(stage);
  const T = (x, y, id = 1) => ({ identifier: id, clientX: x, clientY: y, screenX: x + 5, screenY: y + 7 });
  const ev = (...ts) => ({ touches: ts, changedTouches: ts, cancelable: true, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, stopImmediatePropagation() { this.stopped = true; } });
  return {
    b, log, env, stage, bubble, canvas, ev, T,
    run(fn) { const old = globalThis.window; globalThis.window = win; try { return fn(); } finally { globalThis.window = old; } },
    fireTimers() { for (const t of timers.splice(0)) if (t) t(); },
  };
}
const types = (log) => log.map((l) => l.type).join(',');

test('touch 다리: 고양이가 아닌 곳은 건드리지 않는다 · 손가락 둘이면 · 무대 밖이면', () => {
  const miss = bridgeEnv({ hit: false });
  const e = miss.ev(miss.T(300, 400));
  miss.run(() => miss.b.start(e));
  assert.ok(!e.prevented && !e.stopped, '노트 스크롤 · 글쓰기는 그대로');
  assert.strictEqual(miss.log.length, 0);
  assert.strictEqual(miss.b.tp, null);
  const two = bridgeEnv();
  const e3 = two.ev(two.T(300, 400, 1), two.T(350, 420, 2));
  two.run(() => two.b.start(e3));
  assert.ok(!e3.prevented && two.log.length === 0, '두 손가락(확대 등)은 지나간다');
  const out = bridgeEnv();
  const e4 = out.ev(out.T(50, 400));
  out.run(() => out.b.start(e4));
  assert.ok(!e4.prevented && out.log.length === 0, '무대 밖');
});

test('touch 다리: 톡 = mousedown → mouseup → click, 삼키고, 좌표는 무대 기준', () => {
  const t = bridgeEnv();
  const down = t.ev(t.T(300, 400));
  t.run(() => t.b.start(down));
  assert.ok(down.prevented && down.stopped, '터치를 삼킨다 (스크롤 · 커서 이동 막기)');
  assert.deepStrictEqual(t.env.lastHit, [200, 200], '무대 왼쪽 위(100, 200)를 뺀 좌표로 묻는다');
  t.run(() => t.b.end(t.ev(t.T(300, 400)), false));
  assert.strictEqual(types(t.log), 'mousemove,mousedown,mouseup,click');
  const md = t.log.find((l) => l.type === 'mousedown');
  assert.deepStrictEqual([md.x, md.y, md.buttons, md.button, md.on], [200, 200, 1, 0, 'canvas']);
  assert.strictEqual(t.log.find((l) => l.type === 'mouseup').buttons, 0);
  assert.strictEqual(t.b.tp, null);
});

test('touch 다리: 두 번 톡 = dblclick (하우스 열기), 너무 멀면 아니다', () => {
  const t = bridgeEnv();
  const tap = (x, y) => { t.run(() => t.b.start(t.ev(t.T(x, y)))); t.run(() => t.b.end(t.ev(t.T(x, y)), false)); };
  tap(300, 400);
  assert.ok(!types(t.log).includes('dblclick'));
  tap(305, 402);
  assert.ok(types(t.log).endsWith('click,dblclick'));
  assert.strictEqual(t.log[t.log.length - 1].on, 'canvas');
  t.log.length = 0;
  tap(300, 400);
  assert.ok(!types(t.log).includes('dblclick'), '세 번째 톡은 새로 시작');
  const far = bridgeEnv();
  const tap2 = (x, y) => { far.run(() => far.b.start(far.ev(far.T(x, y)))); far.run(() => far.b.end(far.ev(far.T(x, y)), false)); };
  tap2(300, 400);
  tap2(700, 600);
  assert.ok(!types(far.log).includes('dblclick'));
});

test('touch 다리: 끌기 — 떨림(10px 안)은 톡이고, 넘으면 mousemove(buttons 1)로 끌고, 놓으면 mouseup 만 (click 없음)', () => {
  const t = bridgeEnv();
  t.run(() => t.b.start(t.ev(t.T(300, 400))));
  const m1 = t.ev(t.T(304, 403));
  t.run(() => t.b.move(m1));
  assert.ok(m1.prevented, '움직임도 삼킨다 (화면이 스크롤되지 않게)');
  assert.strictEqual(types(t.log), 'mousemove,mousedown', '아직 끌기가 아니다');
  t.run(() => t.b.move(t.ev(t.T(340, 360))));
  t.run(() => t.b.move(t.ev(t.T(420, 300))));
  const moves = t.log.filter((l) => l.type === 'mousemove');
  assert.strictEqual(moves.length, 3, '시작 때 1 + 끌기 2');
  assert.deepStrictEqual([moves[2].x, moves[2].y, moves[2].buttons], [320, 100, 1]);
  const down = t.log.find((l) => l.type === 'mousedown');
  assert.ok(Math.abs(moves[1].sx - down.sx) > 4, '펫 코드의 끌기 문턱(화면 좌표 4px)을 넘는다');
  t.run(() => t.b.end(t.ev(t.T(420, 300)), false));
  assert.strictEqual(types(t.log), 'mousemove,mousedown,mousemove,mousemove,mouseup');
  const up = t.log[t.log.length - 1];
  assert.deepStrictEqual([up.x, up.y], [320, 100], '놓은 자리');
  assert.strictEqual(t.b.lastTap, null, '끌고 난 뒤는 더블탭 짝이 아니다');
});

test('touch 다리: 길게 누르기 = contextmenu (메뉴), 놓을 때 쓰다듬기가 안 되게 오른쪽 버튼으로 뗀다', () => {
  const t = bridgeEnv();
  t.run(() => t.b.start(t.ev(t.T(300, 400))));
  t.run(() => t.fireTimers());
  assert.strictEqual(types(t.log), 'mousemove,mousedown,contextmenu');
  assert.strictEqual(t.log[2].button, 2);
  t.run(() => t.b.move(t.ev(t.T(380, 400))));
  assert.strictEqual(types(t.log), 'mousemove,mousedown,contextmenu', '메뉴가 뜬 뒤에는 끌기로 번지지 않는다');
  t.run(() => t.b.end(t.ev(t.T(380, 400)), false));
  const [up, clear] = t.log.slice(-2);
  assert.strictEqual(up.type, 'mouseup');
  assert.strictEqual(up.button, 2);
  assert.strictEqual(clear.type, 'mousemove', '누름 상태를 비운다');
  assert.ok(!types(t.log).includes('click'));
  const d = bridgeEnv();
  d.run(() => d.b.start(d.ev(d.T(300, 400))));
  d.run(() => d.b.move(d.ev(d.T(360, 400))));
  d.run(() => d.fireTimers());
  assert.ok(!types(d.log).includes('contextmenu'), '끌기를 시작하면 길게 누르기는 취소');
});

test('touch 다리: 말풍선 같은 요소는 그 요소가 받고, 터치가 취소되면 놓기만 하고, 다른 손가락은 무시한다', () => {
  const t = bridgeEnv();
  t.env.under = t.bubble;
  t.run(() => t.b.start(t.ev(t.T(300, 400))));
  t.run(() => t.b.end(t.ev(t.T(300, 400)), false));
  assert.strictEqual(t.log.find((l) => l.type === 'mousedown').on, 'bubble');
  assert.strictEqual(t.log.find((l) => l.type === 'click').on, 'bubble');
  const c = bridgeEnv();
  c.run(() => c.b.start(c.ev(c.T(300, 400))));
  c.run(() => c.b.end(c.ev(c.T(300, 400)), true));
  assert.strictEqual(types(c.log), 'mousemove,mousedown,mouseup,mousemove', 'touchcancel 은 click 없이 놓기만');
  const o = bridgeEnv();
  o.run(() => o.b.start(o.ev(o.T(300, 400, 1))));
  o.run(() => o.b.end(o.ev(o.T(500, 500, 2)), false));
  assert.ok(o.b.tp, '내 손가락이 아니다');
  o.run(() => o.b.reset());
  assert.strictEqual(o.b.tp, null);
  assert.ok(o.log.some((l) => l.type === 'mouseup'), '무대를 닫을 때 누르던 것을 놓는다');
});

test('stage 터치: 모바일에서는 펫 창이 늘 클릭 통과 (터치가 다리를 거치게), 데스크톱은 그대로', () => {
  const mk = (mobile) => {
    const e = stageEnv({ panes: [], mobile });
    e.stage.frame = { iframe: { style: {} }, win: {} };
    e.run(() => e.stage.setInteractive(true));
    return e.stage.frame.iframe.style.pointerEvents;
  };
  assert.strictEqual(mk(true), 'none');
  assert.strictEqual(mk(false), 'auto');
});

test('글: 진행 중 안내가 네 언어에 있고, 다리가 묻는 함수가 펫 코드에 있다', () => {
  for (const lang of ['ko', 'en', 'zh', 'ru']) assert.ok(I18N.UI[lang]['obs.wipNotice'], lang);
  assert.ok(/unreliable/i.test(I18N.UI.en['obs.wipNotice']));
  const pet = require('fs').readFileSync(path.join(src, 'kit/pet.js'), 'utf8');
  assert.ok(pet.includes('window.__kcHit'), '다리가 묻는 함수가 펫 코드에 있다');
});

/* ── vault-pet-mobile: 펜으로 그림판에 쓰기 ── */

// 아주 작은 가짜 요소: 태그 · 클래스 · 부모만 있고, closest() 는 'a, b' 모양의 단순 선택자(태그 · .클래스 · 태그.클래스)만 안다
function fakeEl(tag, classes = [], parent = null) {
  const el = { tagName: tag.toUpperCase(), tag, classes, parent };
  const one = (node, piece) => {
    const m = /^([a-z]*)((?:\.[\w-]+)*)$/.exec(piece.trim());
    if (!m) throw new Error('fake closest: unsupported selector ' + piece);
    const cls = m[2].split('.').filter(Boolean);
    return (!m[1] || node.tag === m[1]) && cls.every((c) => node.classes.includes(c));
  };
  el.closest = (sel) => {
    const pieces = sel.split(',');
    for (let n = el; n; n = n.parent) if (pieces.some((p) => one(n, p))) return n;
    return null;
  };
  return el;
}

function penEnv({ settings = {}, onCat = false } = {}) {
  const calls = [];
  const base = { penTyping: true, ...settings };
  const plugin = { settings: { get: (k) => base[k] }, stage: { catAt: () => onCat }, onPen: () => calls.push(Date.now()) };
  const { PenWatcher } = require(path.join(src, 'plugin/pen'));
  const w = new PenWatcher(plugin);
  const pe = (target, x, y, type = 'pen', id = 7) => ({ target, clientX: x, clientY: y, pointerType: type, pointerId: id });
  return { w, calls, pe, base };
}
const realNow = Date.now;
const withClock = (t0, fn) => { let t = t0; Date.now = () => t; try { return fn((d) => { t += d; }); } finally { Date.now = realNow; } };

test('pen: 캔버스 위에서 펜으로 8px 넘게 그으면 onPen, 톡 누른 건 아니다', () => {
  const e = penEnv();
  const canvas = fakeEl('canvas', ['hwm_canvas'], fakeEl('div', ['workspace-leaf-content']));
  e.w.down(e.pe(canvas, 100, 100));
  e.w.move(e.pe(canvas, 103, 102));
  assert.strictEqual(e.calls.length, 0, '3px 는 아직 획이 아니다');
  e.w.move(e.pe(canvas, 140, 120));
  assert.strictEqual(e.calls.length, 1);
  e.w.up(e.pe(canvas, 140, 120));
  e.w.move(e.pe(canvas, 200, 200));
  assert.strictEqual(e.calls.length, 1, '펜을 뗀 뒤의 움직임(호버)은 아니다');
});

test('pen: 같은 획 안에서는 0.4초에 한 번만, 시간이 지나면 다시', () => {
  withClock(1000000, (advance) => {
    const e = penEnv();
    const c = fakeEl('canvas');
    e.w.down(e.pe(c, 0, 0));
    e.w.move(e.pe(c, 50, 0));
    e.w.move(e.pe(c, 60, 0));
    e.w.move(e.pe(c, 70, 0));
    assert.strictEqual(e.calls.length, 1);
    advance(500);
    e.w.move(e.pe(c, 80, 0));
    assert.strictEqual(e.calls.length, 2);
  });
});

test('pen: 손가락은 아니고, 빈 pointerType(안드로이드가 깎아 보낸 펜)은 펜으로 본다', () => {
  const e = penEnv();
  const c = fakeEl('canvas');
  e.w.down(e.pe(c, 0, 0, 'touch'));
  e.w.move(e.pe(c, 80, 0, 'touch'));
  assert.strictEqual(e.calls.length, 0, '손가락 = 스크롤');
  e.w.down(e.pe(c, 0, 0, 'mouse'));
  e.w.move(e.pe(c, 80, 0, 'mouse'));
  assert.strictEqual(e.calls.length, 0, '마우스는 타이핑 모션이 따로 없다');
  e.w.down(e.pe(c, 0, 0, ''));
  e.w.move(e.pe(c, 80, 0, ''));
  assert.strictEqual(e.calls.length, 1);
});

test('pen: 그림판이 아닌 곳(글 · 그래프 · 아이콘 · 버튼 · 리본 · 보드)이나 고양이 위는 아니다', () => {
  const e = penEnv();
  const stroke = (el) => { e.w.down(e.pe(el, 0, 0)); e.w.move(e.pe(el, 90, 0)); e.w.up(e.pe(el, 90, 0)); };
  stroke(fakeEl('div', ['cm-line'], fakeEl('div', ['cm-content'])));
  stroke(fakeEl('canvas', [], fakeEl('div', ['graph-view-container'])));
  stroke(fakeEl('svg', ['svg-icon'], fakeEl('div', ['clickable-icon'])));
  stroke(fakeEl('svg', [], fakeEl('button')));
  stroke(fakeEl('svg', [], fakeEl('div', ['workspace-ribbon'])));
  stroke(fakeEl('canvas', [], fakeEl('div', ['canvas-wrapper'])));
  stroke(fakeEl('canvas', [], fakeEl('div', ['kitcommit-stage'])));
  assert.strictEqual(e.calls.length, 0);
  const onCat = penEnv({ onCat: true });
  onCat.w.down(onCat.pe(fakeEl('canvas'), 0, 0));
  onCat.w.move(onCat.pe(fakeEl('canvas'), 90, 0));
  assert.strictEqual(onCat.calls.length, 0, '고양이를 쓰다듬는 펜은 그림이 아니다');
  // 일반 <svg> 그림판(그림 플러그인)은 된다
  stroke(fakeEl('svg', ['ink-surface'], fakeEl('div', ['workspace-leaf-content'])));
  assert.strictEqual(e.calls.length, 1);
});

test('pen: 설정으로 끌 수 있고, 기본은 켜짐', async () => {
  const e = penEnv({ settings: { penTyping: false } });
  const c = fakeEl('canvas');
  e.w.down(e.pe(c, 0, 0));
  e.w.move(e.pe(c, 90, 0));
  assert.strictEqual(e.calls.length, 0);
  assert.strictEqual(DEFAULT_SETTINGS.penTyping, true, '기본은 켜짐');
  const { host } = await makeHost();
  host.setSettings({ penTyping: false });
  assert.strictEqual(host.settings.get('penTyping'), false);
  host.setSettings({ penTyping: 'x' });
  assert.strictEqual(host.settings.get('penTyping'), false, 'true/false 만');
  for (const lang of ['ko', 'en', 'zh', 'ru']) for (const k of ['obs.penTyping', 'obs.penTypingDesc', 'wn.pen2113.t', 'wn.pen2113.d']) assert.ok(I18N.UI[lang][k], lang + ' ' + k);
});

test('stage.catAt: 고양이 · 말풍선 · 물건 위인지 무대 좌표로 묻는다 (무대 밖 · 숨김 · 함수 없음은 아니다)', () => {
  const { PetStage } = require(path.join(src, 'plugin/stage'));
  const st = new PetStage({ settings: { get: () => null } }, {});
  const rect = { left: 100, top: 200, right: 900, bottom: 800 };
  st.rect = () => rect;
  const asked = [];
  st.frame = { win: { __kcHit: (x, y) => { asked.push([x, y]); return x === 200; } } };
  assert.strictEqual(st.catAt(300, 400), true);
  assert.deepStrictEqual(asked[0], [200, 200], '무대 왼쪽 위를 뺀 좌표');
  assert.strictEqual(st.catAt(50, 400), false, '무대 밖');
  assert.strictEqual(asked.length, 1, '밖이면 묻지도 않는다');
  st.hidden = true;
  assert.strictEqual(st.catAt(300, 400), false, '숨김');
  st.hidden = false;
  st.frame = { win: {} };
  assert.strictEqual(st.catAt(300, 400), false, '아직 펫 창이 준비 안 됨');
});

test('손글씨: 글자로 바뀌어 들어온 글도 타이핑과 똑같이 세고, 그 뒤에 쓴 글도 정상으로 센다 (붙여넣기 취급 아님)', () => {
  // 손글씨 플러그인: 노트에 ![[그림.svg]] 블록을 넣고(editor 로), 인식이 끝나면 그 블록을 글자로 바꿔 넣는다(vault.modify)
  // main.js flush() 가 usage.observe 에 주는 옵션(상한 · 몫)을 그대로 준다. 붙여넣기 몫(skip)은 없다
  const u = new UsageTracker();
  const P = '일기/2026-11-29.md';
  const words = (n) => Array.from({ length: n }, (_, i) => 'слово' + (i % 7)).join(' ');
  const embed = '\n![[handwriting/page-1.svg]]\n';
  const obs = (text) => u.observe(P, measure(text), new Date(), { mtime: Date.now(), cap: 3000, linkCap: 30, budget: { c: 6000, l: 60, n: 10 } });
  let text = words(60);
  u.observe(P, measure(text), new Date(), { baseline: true });
  obs((text += embed));
  const conv = obs((text = text.replace(embed, '\n' + words(250) + '\n')));
  assert.strictEqual(conv.dw, 248, '250단어 중 블록 링크가 이미 센 2단어만 빠진다');
  assert.ok(conv.dc > 1400, '글자도 거의 다');
  const after = obs((text += ' ' + words(30)));
  assert.strictEqual(after.dw, 30, '변환 뒤에 이어 쓴 글이 삼켜지지 않는다');
  // 한 번에 아주 많이 바뀌면 글자(경험치) 는 상한(3000)에서 멈춘다. 단어(하루 목표)는 글자 몫을 넘지 않는 한 그대로
  const big = obs((text += '\n' + words(700)));
  assert.strictEqual(big.dc, 3000);
  assert.strictEqual(big.dw, 700);
  assert.strictEqual(obs((text += '\n' + words(20))).dw, 20, '그다음 글은 정상');
});

/* ── vault-pet-mobile: 펜을 뗀 뒤 타이핑이 멈추기까지 ── */

function typeEnv(penStopSec) {
  const Plugin = require(path.join(src, 'plugin/main'));
  const timers = [];
  const calls = { hook: [], clear: 0, tick: 0 };
  const self = {
    typing: false,
    typeUntil: 0,
    lastInput: 0,
    settings: { get: (k) => (k === 'penStopSec' ? penStopSec : undefined) },
    host: { brain: { hook: (h) => calls.hook.push(h.name), activity() {}, clearSession: () => calls.clear++, tick: () => calls.tick++ } },
  };
  for (const m of ['onType', 'onPen', 'penStopMs', 'typeStop']) self[m] = Plugin.prototype[m];
  const win = { setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {} };
  return {
    self, calls, timers,
    run(fn) { const old = globalThis.window; globalThis.window = win; try { return fn(); } finally { globalThis.window = old; } },
    delay() { return timers[timers.length - 1].ms; },
  };
}

test('펜 멈춤: 펜은 기본 5초, 키보드는 20초 그대로', () => {
  withClock(5_000_000, () => {
    const pen = typeEnv(5);
    pen.run(() => pen.self.onPen());
    assert.strictEqual(pen.delay(), 5000);
    pen.run(() => pen.self.onPen());
    assert.strictEqual(pen.delay(), 5000, '계속 쓰면 늘 마지막 획에서 5초 (쌓이지 않는다)');
    const key = typeEnv(5);
    key.run(() => key.self.onType());
    assert.strictEqual(key.delay(), 20000);
    assert.deepStrictEqual(pen.calls.hook, ['UserPromptSubmit'], '펜도 같은 타이핑 상태를 켠다');
  });
});

test('펜 멈춤: 펜 획이 키보드의 20초를 잘라 먹지 않는다 (늦은 쪽이 이긴다)', () => {
  withClock(5_000_000, (advance) => {
    const e = typeEnv(5);
    e.run(() => e.self.onType());
    advance(3000);
    e.run(() => e.self.onPen());
    assert.strictEqual(e.delay(), 17000, '키보드로 정한 20초 중 남은 17초가 펜의 5초보다 길다');
    // 멈추고 나면 다음 펜은 다시 5초
    e.run(() => e.self.typeStop());
    assert.strictEqual(e.self.typing, false);
    assert.strictEqual(e.self.typeUntil, 0);
    advance(60000);
    e.run(() => e.self.onPen());
    assert.strictEqual(e.delay(), 5000);
  });
});

test('펜 멈춤: 설정값은 2~20초로 묶고, 없거나 이상하면 5초', async () => {
  withClock(5_000_000, () => {
    const ms = (v) => { const e = typeEnv(v); e.run(() => e.self.onPen()); return e.delay(); };
    assert.strictEqual(ms(2), 2000);
    assert.strictEqual(ms(12), 12000);
    assert.strictEqual(ms(1), 2000, '너무 짧으면 2초');
    assert.strictEqual(ms(99), 20000, '너무 길면 20초');
    assert.strictEqual(ms(undefined), 5000);
    assert.strictEqual(ms('x'), 5000);
  });
  assert.strictEqual(DEFAULT_SETTINGS.penStopSec, 5);
  const { host } = await makeHost();
  host.setSettings({ penStopSec: 8 });
  assert.strictEqual(host.settings.get('penStopSec'), 8);
  host.setSettings({ penStopSec: 500 });
  assert.strictEqual(host.settings.get('penStopSec'), 20);
  host.setSettings({ penStopSec: 0 });
  assert.strictEqual(host.settings.get('penStopSec'), 2);
  host.setSettings({ penStopSec: 'x' });
  assert.strictEqual(host.settings.get('penStopSec'), 2, '엉뚱한 값은 무시');
  for (const lang of ['ko', 'en', 'zh', 'ru']) for (const k of ['obs.penStop', 'obs.penStopDesc', 'wn.penstop2114.t', 'wn.penstop2114.d']) assert.ok(I18N.UI[lang][k], lang + ' ' + k);
});

/* ── vault-pet-mobile 2.11.5: 하우스 위 터치 · 놓친 터치 · 키보드 기준 · 적용된 무대 자리 ── */

test('touch 다리: 하우스(iframe) 위에서 시작한 터치도 받고, iframe 좌표를 옵시디언 화면 좌표로 옮긴다', () => {
  const t = bridgeEnv();
  const frameEl = { getBoundingClientRect: () => ({ left: 100, top: 300 }) };
  const e = t.ev(t.T(50, 60));
  t.run(() => t.b.start(e, frameEl));
  assert.ok(e.prevented && e.stopped, '하우스 위에서도 고양이 터치는 삼킨다');
  assert.deepStrictEqual(t.env.lastHit, [50, 160], 'iframe (50,60) = 화면 (150,360) = 무대 (50,160)');
  t.run(() => t.b.move(t.ev(t.T(90, 100))));
  t.run(() => t.b.end(t.ev(t.T(90, 100)), false));
  const moves = t.log.filter((l) => l.type === 'mousemove');
  assert.deepStrictEqual([moves[1].x, moves[1].y], [90, 200], '끌 때도 iframe 오프셋을 더한다');
  assert.strictEqual(t.log[t.log.length - 1].type, 'mouseup');
  // 고양이가 아닌 하우스 자리는 하우스가 그대로 받는다
  const miss = bridgeEnv({ hit: false });
  const e2 = miss.ev(miss.T(50, 60));
  miss.run(() => miss.b.start(e2, frameEl));
  assert.ok(!e2.prevented && miss.log.length === 0);
});

test('touch 다리: 놓친 touchend 로 터치가 남아 있어도 새 터치를 받는다 (고양이가 눌러도 반응 없던 것)', () => {
  const t = bridgeEnv();
  t.run(() => t.b.start(t.ev(t.T(300, 400, 1))));
  assert.ok(t.b.tp);
  t.log.length = 0;
  // 옛 터치의 touchend 는 오지 않았고, 지금 눌린 손가락은 새 것 하나뿐
  const e = t.ev(t.T(320, 420, 5));
  t.run(() => t.b.start(e));
  assert.ok(e.prevented, '새 터치를 받는다');
  assert.strictEqual(types(t.log), 'mouseup,mousemove,mousemove,mousedown', '옛 것은 놓고 새로 시작');
  assert.strictEqual(t.b.tp.id, 5);
  // 손가락이 둘 눌려 있으면(진짜로 누르는 중) 새 터치는 지나간다
  const m = bridgeEnv();
  m.run(() => m.b.start(m.ev(m.T(300, 400, 1))));
  m.log.length = 0;
  const e2 = m.ev(m.T(320, 420, 2), m.T(300, 400, 1));
  m.run(() => m.b.start(e2));
  assert.ok(!e2.prevented && m.log.length === 0);
  assert.strictEqual(m.b.tp.id, 1);
});

test('바닥 + 모바일 막대: topPane 은 막대와 상관없이 위 창 아래, 키보드 고정을 끄면 도구 막대 위로 따라 올라온다', () => {
  const panes = [[0, 0, 800, 600], [0, 600, 800, 600]];
  const top = stageEnv({ panes, mobile: true, bars: [[0, 1100, 800, 48]], settings: { floorMode: 'topPane' } });
  top.run(() => top.stage.fit());
  assert.strictEqual(top.stage.el.style.height, '600px');
  const low = stageEnv({ panes, mobile: true, bars: [[0, 1100, 800, 48]] });
  low.run(() => low.stage.fit());
  assert.strictEqual(low.stage.el.style.height, '1100px', 'window: 막대 위 (원작과 같게)');
  const ride = stageEnv({ panes: [], mobile: true, settings: { floorKeyboard: false } });
  ride.run(() => ride.stage.fit());
  ride.env.vvH = 700;
  ride.run(() => ride.stage.fit());
  assert.strictEqual(ride.stage.el.style.height, '700px');
});

test('stage.rect(): 실제로 적용된 무대 자리를 돌려준다 (레이아웃이 바뀌어도 맞추기 전에는 그대로)', () => {
  const panes = [[0, 0, 800, 600], [0, 600, 800, 600]];
  const e = stageEnv({ panes, mobile: false, settings: { floorMode: 'topPane' } });
  e.run(() => e.stage.fit());
  assert.strictEqual(e.run(() => e.stage.rect()).bottom, 600);
  panes[0][3] = 500; // 위 창이 줄었다 (관찰자가 못 보는 변화)
  assert.strictEqual(e.run(() => e.stage.computeRect()).bottom, 500, '새로 재면 500');
  assert.strictEqual(e.run(() => e.stage.rect()).bottom, 600, '고양이가 실제로 그려진 자리(600)로 눌림 판정을 해야 맞는다');
  e.run(() => e.stage.fit());
  assert.strictEqual(e.run(() => e.stage.rect()).bottom, 500);
});

test('stage 키보드: 한 걸음씩 올라오는 키보드도 알아보고, 글자 칸에 포커스가 없으면 고정하지 않는다', () => {
  const e = stageEnv({ panes: [], mobile: true });
  e.run(() => e.stage.fit());
  assert.strictEqual(e.stage.el.style.height, '1200px');
  for (const h of [1110, 1020, 930, 840]) {
    e.env.h = h;
    e.run(() => e.stage.fit());
  }
  assert.strictEqual(e.stage.kbd, true, '기준이 따라 내려가지 않는다');
  assert.strictEqual(e.stage.el.style.height, '1200px', '무대는 그대로');
  assert.strictEqual(e.stage.stable.h, 1200);
  // 키보드가 내려갔다
  e.env.h = 1200;
  e.run(() => e.stage.fit());
  assert.strictEqual(e.stage.kbd, false);
  // 글자 칸에 포커스가 없으면 창이 줄어도 키보드로 보지 않는다 (예: 분할 화면 모드로 창 크기가 바뀜)
  e.env.editable = false;
  e.env.h = 700;
  e.run(() => e.stage.fit());
  assert.strictEqual(e.stage.kbd, false);
  assert.strictEqual(e.stage.el.style.height, '700px');
  assert.strictEqual(e.stage.stable.h, 700, '포커스가 없을 때는 새 크기가 기준');
});

test('stage: fit() 은 값이 같으면 스타일을 다시 쓰지 않고, fitSoon() 은 바로 + 두 번 더 맞추고, 닫을 때 타이머를 치운다', () => {
  const e = stageEnv({ panes: [] });
  const writes = [];
  e.stage.el = { style: new Proxy({}, { set(t, k, v) { writes.push(k); t[k] = v; return true; } }), remove() {} };
  e.run(() => e.stage.fit());
  const first = writes.length;
  assert.ok(first >= 4);
  e.run(() => e.stage.fit());
  assert.strictEqual(writes.length, first, '같은 값이면 쓰지 않는다 (1초마다 맞춰도 레이아웃을 흔들지 않는다)');
  e.run(() => e.stage.fitSoon());
  assert.strictEqual(e.env.timers.length, 2, '150ms · 500ms 뒤에 다시');
  assert.strictEqual(e.stage.timers.size, 2);
  e.run(() => e.env.timers[0].fn());
  assert.strictEqual(e.stage.timers.size, 1);
  e.run(() => e.stage.unmount());
  assert.strictEqual(e.stage.timers.size, 0, '닫으면 타이머를 치운다');
  assert.ok(e.env.cleared.length >= 1);
});

test('stage 윗변: 터치 기기에서는 맨 위 탭 바와 노트 머리줄 아래부터 (카드가 탭 닫기 버튼을 덮지 않게), 아래 창 머리줄은 상관없다', () => {
  const headers = [[0, 0, 800, 40], [0, 40, 800, 44], [0, 700, 800, 40]];
  const touch = stageEnv({ panes: [], mobile: true, headers });
  touch.run(() => touch.stage.fit());
  assert.strictEqual(touch.stage.dragInset, 84);
  assert.strictEqual(touch.stage.el.style.top, '84px');
  const desktop = stageEnv({ panes: [], mobile: false });
  desktop.run(() => desktop.stage.fit());
  assert.strictEqual(desktop.stage.dragInset, 0, '데스크톱은 예전 그대로');
});

test('host: 열린 옵시디언 메뉴를 기억해 closeMenu 로 닫고, resetUi 는 메뉴 · 터치 · 무대 · 고양이를 한 번에 푼다', () => {
  const { host, sent } = makeHost();
  let hid = 0;
  host.lastMenu = { hide() { hid++; } };
  host.closeMenu();
  assert.strictEqual(hid, 1);
  assert.strictEqual(host.lastMenu, null);
  host.closeMenu();
  assert.strictEqual(hid, 1, '이미 닫혔으면 다시 부르지 않는다');
  const m = host.buildMenu([{ title: 'x', click() {} }]);
  assert.strictEqual(host.lastMenu, m, '만든 메뉴를 기억한다');
  host.lastMenu = { hide() { hid++; } };
  let touchReset = 0;
  const fits = [];
  host.stage = { touch: { reset: () => touchReset++ }, fit: (f) => fits.push(f), setInteractive() {}, visible: () => true, setHidden() {}, lastMouse: () => ({ x: 1, y: 1 }) };
  sent.length = 0;
  host.resetUi();
  assert.strictEqual(hid, 2);
  assert.strictEqual(touchReset, 1);
  assert.deepStrictEqual(fits, [true], '강제로 다시 맞춘다');
  assert.ok(sent.some(([ch]) => ch === 'pet:reset'), '고양이를 바닥으로');
});

test('2.11.5 연결: 하우스 창에 터치 다리 · 메뉴 닫기, 명령 둘, 초기화가 친구 카드도 닫고, 오래 뜬 고양이는 다시 끌 수 있다', () => {
  const fs = require('fs');
  const main = fs.readFileSync(path.join(src, 'plugin/main.js'), 'utf8');
  assert.ok(main.includes("listenTouch(fw, () => this.plugin.stage && this.plugin.stage.touch, this.frame.iframe)"), '하우스 iframe 에 다리');
  assert.ok(/fw\.addEventListener\('mousedown', \(\) => this\.plugin\.host\.closeMenu\(\)/.test(main));
  assert.ok(main.includes("cmd('fix-stuck'") && main.includes("cmd('layout-debug'"));
  const pet = fs.readFileSync(path.join(src, 'kit/pet.js'), 'utf8');
  const reset = /pet\.onReset\(\(\) => \{[\s\S]*?\n\}\);/.exec(pet)[0];
  assert.ok(reset.includes('closeFriendCard(true)') && reset.includes('dragging = false') && reset.includes('lifted = false'), '초기화가 꼬인 상태를 푼다');
  assert.ok(/noDrag: !!toy \|\| \(catLift > 0 && !\(airSince && performance\.now\(\) - airSince > 1200\)\)/.test(pet), '1.2초 넘게 떠 있으면 잡아 끌 수 있다');
  assert.ok(pet.includes('window.__kcState'));
  for (const lang of ['ko', 'en', 'zh', 'ru']) for (const k of ['obs.cmd.fixStuck', 'obs.fixStuckDone', 'obs.cmd.layoutDebug', 'wn.fix2115.t', 'wn.fix2115.d']) assert.ok(I18N.UI[lang][k], lang + ' ' + k);
});

test('notice: 3.0.0 안내 두 쪽의 글이 네 말 모두 있고, 가리키는 코스튬이 상점에 있다', () => {
  const shop = require(path.join(src, 'core/shop'));
  const house = require('fs').readFileSync(path.join(src, 'kit/house.js'), 'utf8');
  const used = [...house.matchAll(/t\('(upd\.[a-zA-Z]+)'/g)].map((m) => m[1]);
  assert.ok(used.length >= 12, used.join());
  const pics = (name) => [...house.match(new RegExp('const ' + name + ' = (.+);'))[1].matchAll(/\['(\w+)', '\w+'\]/g)].map((m) => m[1]);
  const xmas = pics('XMAS_PICS');
  assert.strictEqual(xmas.length, 9);
  for (const k of xmas) assert.ok(shop.find(k).price > 0, k);
  for (const k of pics('STAR_PICS')) assert.ok(shop.find(k).stars > 0, k);
  for (const lang of I18N.LANGS) for (const k of [...used, 'shop.xmas', ...xmas.map((x) => 'upd.x.' + x)]) assert.ok(I18N.UI[lang][k], `${lang} ${k}`);
  assert.strictEqual(I18N.NEWS.filter((g) => g.notice).length, 1);
});

test('support: 후원자 코드로 별 코스튬 모두 + 코인, 평생 한 번 (3.0)', async () => {
  const S = require(path.join(src, 'core/support'));
  const shop = require(path.join(src, 'core/shop'));
  const { mergeData } = require(path.join(src, 'plugin/sync'));
  assert.strictEqual(S.SUPPORT_LIVE, true, '3.0.0 에서 켰다 (README 의 Supporting Vault Pet 고지와 짝)');
  assert.ok(S.HASHES.every((h) => /^[0-9a-f]{64}$/.test(h)), '코드 원문이 아니라 지문만');
  assert.ok(S.PLACES.every((p) => p.url.startsWith('https://')));
  const hashes = [await S.hashOf('TESTCODE1234')];
  assert.ok(await S.codeOk(' test-code 1234 ', hashes), '소문자 · 빈칸 · 줄표');
  assert.ok(!(await S.codeOk('', [await S.hashOf('')])), '빈 코드는 안 된다');

  const { host } = makeHost();
  assert.strictEqual(host.supportInfo(false), null, '끄면 칸이 없다');
  const opened = [];
  host.plugin.openSupport = (url) => opened.push(url);
  assert.strictEqual(await host.onInvoke('support:open', null, 'github'), false, '승인 전인 곳은 안 연다');
  assert.strictEqual(await host.onInvoke('support:open', null, 'bmc'), true);
  assert.deepStrictEqual(opened, ['https://buymeacoffee.com/elliottpark']);
  const info = host.housePayload().support;
  assert.deepStrictEqual([info.at, info.usd, info.coins, info.count, info.places.map((p) => p.key).join()], [0, 3, 5000, 56, 'bmc']);
  assert.strictEqual((await host.onInvoke('support:redeem', null, 'nope')).reason, 'wrong');
  assert.strictEqual((await host.onInvoke('support:redeem', null, ' - ')).reason, 'empty');
  assert.ok(!host.state.get('supporterAt'));

  // 별로 하나 직접 열어 둔 사람
  host.growth = { ...host.growth, stars: 6, maxed: true };
  const mine = shop.ACCESSORIES.find((x) => x.stars === 1).key;
  assert.ok(host.shop.buy(mine).ok);
  const base = JSON.parse(JSON.stringify({ version: 1, settings: {}, state: host.state.data, usage: {} }));
  const before = host.shop.wallet().balance;
  const kinds = host.shop.ownedCounts().acc;
  const r = await host.redeemSupport('testcode-1234', hashes);
  assert.ok(r.ok);
  assert.strictEqual(r.opened, 55);
  assert.strictEqual(host.shop.wallet().balance - before, 5000);
  const star = r.payload.shop.star;
  assert.ok(star.filter((x) => x.kind === 'acc').every((x) => x.owned), '별 코스튬은 모두');
  assert.ok(star.filter((x) => x.kind === 'fur').every((x) => !x.owned), '별 털색은 그대로 별로');
  assert.deepStrictEqual(star.filter((x) => x.byStar).map((x) => x.key), [mine], '직접 모은 것 표시');
  assert.strictEqual(host.shop.ownedCounts().acc, kinds, '코스튬 개수 업적에는 안 들어간다');
  assert.strictEqual(host.shop.starWallet().spent, 1, '별은 안 쓴다');
  assert.ok(host.supportInfo(false).at > 0, '이미 후원자면 꺼도 감사 줄이 보인다');
  assert.strictEqual((await host.redeemSupport('testcode-1234', hashes)).reason, 'already');
  assert.strictEqual(host.shop.wallet().balance - before, 5000, '두 번 넣어도 한 번');

  // 두 기기에서 따로 넣어도 코인은 한 번
  const a = JSON.parse(JSON.stringify({ version: 1, settings: {}, state: host.state.data, usage: {} }));
  const b = JSON.parse(JSON.stringify(a));
  b.state.supporterAt += 1000;
  for (const root of [base, null]) {
    const m = mergeData(root, a, b).state;
    assert.strictEqual(m.supportCoins, 5000);
    assert.strictEqual(m.supporterAt, a.state.supporterAt);
    assert.strictEqual(new Set(m.items).size, m.items.length);
  }
  assert.strictEqual(host.supportInfo().ask, null, '후원자에게는 권하지 않는다');
  const keys = Object.keys(I18N.UI.ko).filter((k) => k.startsWith('sup.'));
  assert.ok(keys.length > 15);
  for (const lang of I18N.LANGS) for (const k of keys) assert.ok(I18N.UI[lang][k], lang + ' ' + k);
});

test('support: 권하는 한 줄은 7일 연속 목표 · 10레벨 단위에만, 평생 한 번', async () => {
  const { mergeData } = require(path.join(src, 'plugin/sync'));
  const dayOf = require(path.join(src, 'core/usage')).dayOf;
  const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return dayOf(d); };
  const run = (days) => {
    const m = makeHost({ settings: { goal: { on: true, unit: 'chars', target: 100 } }, state: { goalLog: Object.fromEntries(Array.from({ length: days }, (_, i) => [ago(i + 1), 100])) } });
    m.usage.observe('일기/a.md', measure('가'.repeat(150)), new Date(), { cap: 3000 });
    m.host.recomputeGrowth();
    return m;
  };
  assert.strictEqual(run(5).host.supportInfo().ask, null, '6일째는 아니다');
  const m = run(6);
  assert.deepStrictEqual(m.host.supportInfo().ask, { why: 'streak', n: 7 });
  assert.ok(!m.sent.some(([ch, x]) => ch === 'pet:bubble' && /커피|coffee/i.test(x.text)), '말풍선으로는 권하지 않는다');
  // 날이 바뀌면 버린다
  m.state.set({ supportAsk: { ...m.state.get('supportAsk'), day: ago(1) } });
  assert.strictEqual(m.host.supportInfo().ask, null);
  // 레벨: 10 단위를 넘을 때만
  const level = (from) => {
    const h = makeHost().host;
    h.gamify.grant(20000, { k: 'bonus.test', v: {} });
    h.recomputeGrowth();
    const lv = h.growth.level;
    h.state.set({ lastLevel: lv - from, supportAsk: null });
    h.recomputeGrowth();
    return [lv, h.supportInfo().ask];
  };
  const [lv] = level(0);
  assert.strictEqual(level(0)[1], null, '레벨이 그대로면 없다');
  assert.deepStrictEqual(level((lv % 10) + 1)[1], { why: 'level', n: lv });
  assert.ok(lv >= 10, '시험이 10레벨 위에서 돈다');
  if (lv % 10) assert.strictEqual(level(1)[1], null, '10 단위를 안 넘으면 없다');
  // 한 번 띄우면 끝. 다른 기기에서도
  const h = run(6).host;
  const other = JSON.parse(JSON.stringify({ version: 1, settings: {}, state: h.state.data, usage: {} }));
  const p = await h.onInvoke('support:asked');
  assert.strictEqual(p.support.ask, null);
  h.supportMoment('level', 20);
  assert.strictEqual(h.supportInfo().ask, null);
  const mine = JSON.parse(JSON.stringify({ version: 1, settings: {}, state: h.state.data, usage: {} }));
  assert.strictEqual(mergeData(other, other, mine).state.supportAsked, true);
  // 끄면 적지도 않는다
  const off = makeHost().host;
  off.supportMoment('level', 20, false);
  assert.ok(!off.state.get('supportAsk'));
});

(async () => {
  let fail = 0;
  for (const t of tests) {
    try {
      await t.fn();
      console.log('✓', t.name);
    } catch (e) {
      fail++;
      console.log('✗', t.name, '\n   ', e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n    ') : e);
    }
  }
  console.log(`\n${tests.length - fail} / ${tests.length} passed`);
  process.exit(fail ? 1 : 0);
})();
