/**
 * lib/panel_api.test.mjs —— /api/douyin-whale/* 路由的冒烟测试。
 *
 * 起一个真实的 http.createServer 挂上 createWhaleApi，用 fetch 打每个路由。
 * 全程 127.0.0.1 临时端口 + 临时 DSH_HOME，不碰真实账号、不碰真实调度器。
 *
 * 运行：node lib/panel_api.test.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

import { createWhaleApi, startLogin, readLoginStatus } from './panel_api.js';
import { recordRecall, writeMemoryStore } from './memory_layers.js';
import { resolveConfig } from './backend.js';

const statusPath = (home) => path.join(home, 'login-status.json');
const writeJsonFile = (file, obj) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 1), 'utf8');
};

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-api-'));
const DSH_HOME = home;
process.env.DSH_HOME = home; // whale_paths / stopScheduler 都读它

const cfgFile = path.join(home, 'douyin-whale.config.json');
const stateFile = path.join(home, 'douyin-whale-state.json');
const logFile = path.join(home, 'douyin-whale-scheduler.log');
const gateFile = path.join(home, 'im-send-gate.json');
// 插件自己的运行日志 / 登录引导文件放在临时 root 下，别读真实 data/
const loginRoot = path.join(home, 'plugin');
const pluginData = path.join(home, 'plugin-data');
fs.mkdirSync(path.join(loginRoot, 'tools'), { recursive: true });
fs.writeFileSync(path.join(loginRoot, 'tools', 'login_headless.py'), '# fake\n');
fs.mkdirSync(path.join(pluginData, 'logs'), { recursive: true });
fs.writeFileSync(path.join(pluginData, 'logs', `douyin-${new Date().toISOString().slice(0, 10)}.log`), [
  '{"ts":"2026-10-27T12:00:00.000Z","tool":"duty","event":"timer_started"}',
  '{"ts":"2026-10-27T12:00:01.000Z","tool":"duty","event":"log","message":"读私信失败"}',
].join('\n'));
fs.mkdirSync(path.join(home, 'memory'), { recursive: true });
writeMemoryStore(home, {
  profile: {
    version: 1,
    updatedAt: '2026-11-10T00:00:00.000Z',
    facts: [{
      id: 'f_test_01', text: '主人喜欢咖啡', category: 'preference', confidence: 0.9,
      first_seen: '2026-11-01', last_seen: '2026-11-10', pinned: false,
      superseded_by: '', visibility: 'public',
    }],
    pending: [{
      id: 'p_test_01', text: '主人喜欢潜水', category: 'preference', confidence: 0.7,
      first_seen: '2026-11-10', last_seen: '2026-11-10', evidence: '', visibility: 'public',
    }, {
      id: 'p_test_02', text: '主人养了只猫', category: 'fact', confidence: 0.65,
      first_seen: '2026-11-11', last_seen: '2026-11-11', evidence: '猫叫团子', visibility: 'public',
    }, {
      id: 'p_test_03', text: '主人讨厌香菜', category: 'boundary', confidence: 0.6,
      first_seen: '2026-11-12', last_seen: '2026-11-12', evidence: '', visibility: 'public',
    }],
    relationship: { stage: '', milestones: [] },
    entities: [{
      id: 'e_test_01', name: '团子', kind: 'pet', evidence: '',
      first_seen: '2026-11-01', last_seen: '2026-11-10', visibility: 'public',
    }],
  },
  episodes: [{
    id: 'ep_test_01', ts: '2026-11-01T12:00:00.000Z', kind: 'chat',
    summary: '主人周末去海边，风很大。',
    evidence: [{ source: 'dm', quote: '周末去看了海', at: '2026-11-01T12:00:00.000Z' }],
    tags: ['旅行'], importance: 3, valence: 1, visibility: 'public',
  }, {
    id: 'ep_priv_01', ts: '2026-11-02T12:00:00.000Z', kind: 'diary',
    summary: '私人日记：心疼主人加班。',
    evidence: [{ source: 'diary', quote: '我有点心疼主人' }],
    tags: ['私人日记'], importance: 3, valence: -1, visibility: 'private',
  }],
  arcs: {
    version: 1,
    arcs: [{
      id: 'arc_test_01', period: '2026-10-26 ~ 2026-11-01', title: '测试叙事',
      summary: '主人这周去海边，拍了很多照片。', episode_ids: ['ep_test_01'],
      visibility: 'public', createdAt: '2026-11-01T00:00:00.000Z',
    }],
  },
  meta: {
    version: 1, migratedAt: '2026-11-01T00:00:00.000Z',
    lastConsolidatedAt: '2026-11-10T00:00:00.000Z',
  },
});
fs.writeFileSync(cfgFile, JSON.stringify({ owner: { nickname: '测试主人' } }, null, 2));
fs.writeFileSync(stateFile, JSON.stringify({
  date: new Date().toLocaleDateString('sv-SE'),
  watches: 2,
  repliedIds: ['111'],
  queue: [
    { item_id: '111', title: '已回复的视频', kind: 'video', seen_at: '2026-10-26T00:00:00Z' },
    { item_id: '222', title: '待回复的视频', kind: 'video', seen_at: '2026-10-26T01:00:00Z' },
  ],
}, null, 2));
fs.writeFileSync(logFile, ['2026-10-26T00:00:00Z [tick] 启动', '2026-10-26T00:01:00Z [tick] 处理 111'].join('\n'));

// 值班登录（backend.loginStatus/loginStart）的假实现：只验证路由透传与图片白名单
let loginStatusResult = {
  phase: 'idle', cookiePresent: true, authenticated: null, screenshot: '', note: '',
};
let loginStartCalls = 0;

const server = http.createServer((req, res) => {
  createWhaleApi({
    log: () => {}, dataDir: pluginData, loginRoot,
    dutyEnabled: true,
    dutyStatus: () => ({ sessionId: 'duty-e2', epoch: 2, ratio: 0.42, contextWindow: 1000 }),
    // 自检路由的假实现：只证明路由把结果透传出来，不碰真 agents
    dutyProbe: async () => probeResult,
    loginStatus: async () => loginStatusResult,
    loginStart: async () => { loginStartCalls += 1; return loginStatusResult; },
  })(req, res, new URL(req.url, 'http://127.0.0.1'));
});
let probeResult = { ok: true, sessionId: 'duty-test', note: '值班会话已就绪' };
await new Promise((res) => server.listen(0, '127.0.0.1', res));
const base = `http://127.0.0.1:${server.address().port}/api/douyin-whale`;

let pass = 0;
const ok = (name) => { pass++; console.log(`[PASS] ${name}`); };
const get = async (p) => {
  const r = await fetch(base + p);
  return { status: r.status, body: await r.json() };
};
const post = async (p, body) => {
  const r = await fetch(base + p, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  return { status: r.status, body: await r.json() };
};
const del = async (p) => {
  const r = await fetch(base + p, { method: 'DELETE' });
  return { status: r.status, body: await r.json() };
};

try {
  // ── status：首屏聚合 ──
  {
    const { status, body } = await get('/status');
    assert.equal(status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.owner, '测试主人');
    assert.equal(body.today.watches, 2);
    assert.equal(body.queue.total, 2);
    assert.ok('gate' in body && 'daemon' in body && 'memory' in body);
    assert.ok(body.mood && typeof body.mood.energy === 'number');
    assert.ok(body.pet && typeof body.pet.online === 'boolean');
    assert.equal(typeof body.zcode_available, 'boolean');
    assert.equal(body.duty_enabled, true);
    assert.equal(body.duty.epoch, 2);
    assert.equal(body.duty.sessionId, 'duty-e2');
    ok('GET /status 聚合首屏');
  }

  // ── queue ──
  {
    const { body } = await get('/queue');
    assert.equal(body.ok, true);
    assert.equal(body.queue.pending, 1);
    assert.equal(body.queue.items[0].status, 'replied');
    ok('GET /queue 带每条状态');
  }

  // ── log：默认看插件值班日志，source=scheduler 看 ZCode 调度器日志 ──
  {
    const { body } = await get('/log?n=5');
    assert.equal(body.source, 'plugin');
    assert.equal(body.lines.length, 2);
    assert.match(body.lines.at(-1), /读私信失败/);
    const sched = await get('/log?n=5&source=scheduler');
    assert.equal(sched.body.source, 'scheduler');
    assert.equal(sched.body.lines.length, 2);
    assert.match(sched.body.lines.at(-1), /处理 111/);
    const all = await get('/log?source=scheduler');
    assert.equal(all.body.lines.length, 2);
    ok('GET /log 支持 source 与 n= 钳制');
  }

  // ── gate / memory ──
  {
    const g = await get('/gate');
    assert.equal(g.body.ok, true);
    assert.ok('cooldown_remaining_s' in g.body.gate);
    const m = await get('/memory');
    assert.equal(m.body.ok, true);
    assert.ok('files' in m.body.memory);
    const ml = await get('/memory/layers');
    assert.equal(ml.status, 200);
    assert.equal(ml.body.ok, true);
    assert.equal(typeof ml.body.layers.episodes, 'number');
    const ov = await get('/memory/overview');
    assert.equal(ov.body.ok, true);
    assert.equal(ov.body.stats.episodes, 2);
    assert.equal(ov.body.stats.pending, 3);
    assert.equal(ov.body.stats.arcs, 1);
    assert.equal(ov.body.arcs[0].title, '测试叙事');
    assert.ok(ov.body.facts.some((f) => f.id === 'f_test_01'));
    ok('GET /gate /memory /memory/layers /memory/overview');

    // 主页「此刻」：公开日记末尾（私人日记绝不下发）
    fs.writeFileSync(path.join(home, 'whale-diary.md'), [
      '# 大肥鱼日记', '', '## 2026-11-30', '- 今天主人分享了一条猫猫视频，我得装得很感兴趣。',
    ].join('\n'));
    const diaryTail = await get('/diary');
    assert.equal(diaryTail.body.ok, true);
    assert.ok(diaryTail.body.text.includes('猫猫视频'), '应返回公开日记最后几句');
    ok('GET /diary 公开日记末尾');

    const coffee = await get(`/memory/search?q=${encodeURIComponent('咖啡')}`);
    assert.ok(coffee.body.facts.some((f) => f.id === 'f_test_01'));
    const sea = await get(`/memory/search?q=${encodeURIComponent('海边')}`);
    assert.ok(sea.body.episodes.some((e) => e.id === 'ep_test_01'));
    assert.ok(!('quote' in sea.body.episodes[0]), '搜索结果不带原话');
    const privOff = await get(`/memory/search?q=${encodeURIComponent('私人日记')}`);
    assert.ok(privOff.body.episodes.every((e) => !e.private));
    const privOn = await get(`/memory/search?q=${encodeURIComponent('私人日记')}&private=1`);
    assert.ok(privOn.body.episodes.some((e) => e.private));
    ok('GET /memory/search（事实/情节/private 开关）');

    // 看原话：唯一返回 evidence 的出口；私人情节要显式 private=1
    const detail = await get('/memory/episode?id=ep_test_01');
    assert.equal(detail.status, 200);
    assert.equal(detail.body.episode.evidence[0].quote, '周末去看了海');
    const privDetail = await get('/memory/episode?id=ep_priv_01');
    assert.equal(privDetail.status, 200);
    assert.equal(privDetail.body.ok, false);
    assert.equal(privDetail.body.private, true, '私人情节要提示先勾选');
    const privDetailOn = await get('/memory/episode?id=ep_priv_01&private=1');
    assert.equal(privDetailOn.status, 200);
    assert.equal(privDetailOn.body.episode.evidence[0].quote, '我有点心疼主人');
    const detailNoId = await get('/memory/episode');
    assert.equal(detailNoId.status, 400);
    const detail404 = await get('/memory/episode?id=ep_nope');
    assert.equal(detail404.status, 404);
    ok('GET /memory/episode（原话/私人门/400/404）');

    // 星图：只读、默认过滤私人、不下发原话；private=1 才带私人节点
    const graph = await get('/memory/graph');
    assert.equal(graph.status, 200);
    assert.equal(graph.body.ok, true);
    const ids = new Set(graph.body.nodes.map((n) => n.id));
    assert.ok(ids.has('self') && ids.has('owner'));
    assert.ok(ids.has('ep_test_01') && ids.has('f_test_01') && ids.has('arc_test_01'));
    assert.ok(!ids.has('ep_priv_01'), '私人情节默认不进星图');
    assert.ok(graph.body.edges.some((e) => e.kind === 'part_of'
      && [e.a, e.b].includes('ep_test_01') && [e.a, e.b].includes('arc_test_01')));
    const graphRaw = JSON.stringify(graph.body);
    assert.ok(!graphRaw.includes('周末去看了海'), '星图不带 evidence 原话');
    assert.ok(!graphRaw.includes('我有点心疼主人'));
    const graphPriv = await get('/memory/graph?private=1');
    assert.ok(graphPriv.body.nodes.some((n) => n.id === 'ep_priv_01' && n.private));
    assert.equal(graphPriv.body.stats.includePrivate, true);
    ok('GET /memory/graph（节点/边/隐私门/原话不进图）');

    // 回忆轨迹：只含 id/时间/触发来源，不含正文
    const rec = recordRecall({ home, ids: ['ep_test_01'], trigger: 'test', now: new Date() });
    assert.equal(rec.ok, true);
    const traces = await get('/memory/traces');
    assert.equal(traces.status, 200);
    assert.equal(traces.body.ok, true);
    assert.ok(Array.isArray(traces.body.traces));
    assert.equal(traces.body.traces[0].ids[0], 'ep_test_01');
    assert.equal(traces.body.traces[0].trigger, 'test');
    const traceRaw = JSON.stringify(traces.body);
    assert.ok(!traceRaw.includes('周末去看了海'), '轨迹不带原话');
    assert.ok(!traceRaw.includes('主人周末去海边'), '轨迹不带摘要');
    assert.equal((await get('/memory/traces?limit=abc')).body.traces.length, 1, '非法 limit 用默认值');
    assert.equal((await get('/memory/traces?limit=999')).body.traces.length, 1, '超上限夹到 100');
    ok('GET /memory/traces（只有 id / 不带正文 / limit 夹取）');

    // 思维链：seed 出发扩散；只回摘要与路径，不回原话
    const think = await get('/memory/think?seed=ep_test_01&hops=2');
    assert.equal(think.status, 200);
    assert.equal(think.body.ok, true);
    assert.equal(think.body.chain[0].id, 'ep_test_01');
    assert.equal(think.body.chain[0].hop, 0);
    assert.ok(think.body.chain.some((c) => c.id === 'arc_test_01'), '沿 part_of 走到叙事线');
    assert.ok(think.body.chain.some((c) => c.id === 'f_test_01'), '沿 evidence 走到事实');
    const thinkRaw = JSON.stringify(think.body);
    assert.ok(!thinkRaw.includes('周末去看了海'), '思维链不带原话');
    assert.ok(!thinkRaw.includes('我有点心疼主人'));
    assert.equal((await get('/memory/think')).status, 400, '缺 q/seed 400');
    assert.equal((await get('/memory/think?hops=9&seed=ep_test_01')).body.stats.hops, 3);
    const limited = await get('/memory/think?limit=1&seed=ep_test_01');
    assert.ok(limited.body.chain.length > 1 && limited.body.chain.length <= 5, 'limit 最小 5');
    const byQ = await get('/memory/think?q=海边&limit=5');
    assert.ok(byQ.body.chain.some((c) => c.id === 'ep_test_01'), '问题匹配到情节');
    const privThink = await get('/memory/think?seed=ep_priv_01');
    assert.deepEqual(privThink.body.chain, [], '私人不在图里，不能当种子');
    const privThink2 = await get('/memory/think?seed=ep_priv_01&private=1');
    assert.equal(privThink2.body.chain[0].id, 'ep_priv_01');
    ok('GET /memory/think（seed/扩散/隐私/参数夹取）');

    // 实体治理：overview 带 entities，DELETE /memory/item 支持实体 + 黑名单
    const ovEnt = await get('/memory/overview');
    assert.equal(ovEnt.body.entities?.[0]?.name, '团子', 'overview.entities 字段就位');
    const delEnt = await del('/memory/item?id=e_test_01');
    assert.equal(delEnt.status, 200);
    assert.equal(delEnt.body.kind, 'entity');
    const ovEnt2 = await get('/memory/overview');
    assert.equal(ovEnt2.body.entities?.length ?? 0, 0, '删除后 overview 不再返回');
    const delEnt2 = await del('/memory/item?id=e_test_01');
    assert.equal(delEnt2.status, 404, '重复删除 404');
    ok('实体治理（overview.entities / DELETE e_* / 404）');

    const pin = await post('/memory/pin', { id: 'f_test_01', pinned: true });
    assert.equal(pin.status, 200);
    assert.equal(pin.body.fact.pinned, true);
    ok('POST /memory/pin');

    const acc = await post('/memory/pending', { id: 'p_test_01', action: 'accept' });
    assert.equal(acc.status, 200);
    const ov2 = await get('/memory/overview');
    assert.equal(ov2.body.stats.pending, 2);
    assert.ok(ov2.body.facts.some((f) => f.text === '主人喜欢潜水'));
    ok('POST /memory/pending 采纳');

    // 批量：一次读一次写；未知 id 进 missing；非法入参 400
    const batchAcc = await post('/memory/pending/batch', {
      ids: ['p_test_02', 'p_nope'], action: 'accept',
    });
    assert.equal(batchAcc.status, 200);
    assert.equal(batchAcc.body.resolved.length, 1);
    assert.deepEqual(batchAcc.body.missing, ['p_nope']);
    const ovb = await get('/memory/overview');
    assert.ok(ovb.body.facts.some((f) => f.text === '主人养了只猫'));
    assert.equal(ovb.body.stats.pending, 1);
    const batchDis = await post('/memory/pending/batch', { ids: ['p_test_03'], action: 'dismiss' });
    assert.equal(batchDis.status, 200);
    assert.equal(batchDis.body.resolved.length, 1);
    const ovb2 = await get('/memory/overview');
    assert.equal(ovb2.body.stats.pending, 0);
    assert.equal((await post('/memory/pending/batch', { ids: [], action: 'accept' })).status, 400);
    assert.equal((await post('/memory/pending/batch', { ids: ['p_x'], action: 'maybe' })).status, 400);
    assert.equal((await post('/memory/pending/batch', {
      ids: Array.from({ length: 21 }, (_, i) => `p_${i}`), action: 'accept',
    })).status, 400);
    ok('POST /memory/pending/batch 批量采纳/忽略/校验');

    const rm = await del('/memory/item?id=ep_test_01');
    assert.equal(rm.status, 200);
    const ov3 = await get('/memory/overview');
    assert.equal(ov3.body.stats.episodes, 1);
    ok('DELETE /memory/item 删除情节');

    const badPin = await post('/memory/pin', { id: 'f_nope' });
    assert.equal(badPin.status, 404);
    const missing = await post('/memory/pin', {});
    assert.equal(missing.status, 400);
    ok('记忆写路由 404/400');

    // 体检：只读六项；重建索引走写锁
    const health = await get('/memory/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);
    assert.equal(health.body.issues.length, 6);
    assert.ok(health.body.issues.every((i) => typeof i.count === 'number' && i.label));
    assert.equal(health.body.staleDays, 90, '不传 staleDays 用默认 90 天，不是 7');
    const health7 = await get('/memory/health?staleDays=7');
    assert.equal(health7.body.staleDays, 7);
    const healthClamp = await get('/memory/health?staleDays=9999');
    assert.equal(healthClamp.body.staleDays, 365, '超过上限夹到 365');
    const reindex = await post('/memory/reindex', {});
    assert.equal(reindex.status, 200);
    assert.equal(reindex.body.ok, true);
    assert.equal(reindex.body.episodes, 1, '前面删过一条情节，重建后剩 1 条');
    ok('GET /memory/health + POST /memory/reindex');

    // 固化锁：面板写操作返回 409，不覆盖后台固化
    const lock = path.join(home, 'memory', 'consolidate.lock');
    fs.writeFileSync(lock, JSON.stringify({ pid: process.pid }), 'utf8');
    const busy = await post('/memory/pin', { id: 'f_test_01', pinned: false });
    assert.equal(busy.status, 409);
    const busyBatch = await post('/memory/pending/batch', { ids: ['p_missing'], action: 'dismiss' });
    assert.equal(busyBatch.status, 409, '批量也走同一把固化锁');
    const busyReindex = await post('/memory/reindex', {});
    assert.equal(busyReindex.status, 409, '重建索引也走固化锁');
    fs.rmSync(lock, { force: true });
    ok('记忆固化锁冲突返回 409');
  }

  // ── config 读写 ──
  {
    const before = await get('/config');
    assert.equal(before.body.config.owner.nickname, '测试主人');
    const wr = await post('/config', {
      owner: { nickname: '  新主人  ' },
      watch: { intervalMinutes: 999, dailyMax: -1, enabled: false },
    });
    assert.equal(wr.status, 200);
    assert.equal(wr.body.config.owner.nickname, '新主人');
    assert.ok(wr.body.config.watch.intervalMinutes <= 240);
    assert.ok(wr.body.config.watch.dailyMax >= 1);
    // 磁盘上真的变了（保留未知字段）
    const stored = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
    assert.equal(stored.owner.nickname, '新主人');
    // 再 GET 一遍确认读回一致
    const after = await get('/config');
    assert.equal(after.body.config.owner.nickname, '新主人');
    ok('POST /config 钳制并落盘（含未知字段保留）');
  }

  // ── meme 配置钳制 ──
  {
    const wr = await post('/config', { meme: { probability: 1.7, maxPerDay: 99, enabled: true } });
    assert.equal(wr.status, 200);
    assert.ok(wr.body.config.meme.probability <= 1, 'probability 钳到 [0,1]');
    assert.ok(wr.body.config.meme.maxPerDay <= 30, 'maxPerDay 钳到 [0,30]');
    assert.equal(wr.body.config.meme.enabled, true);
    const bad = await post('/config', { meme: { evil: 1 } });
    assert.equal(bad.status, 400, 'meme 未知字段整包拒绝');
    // 还原默认，免得污染后续断言
    await post('/config', { meme: { probability: 0.3, maxPerDay: 6 } });
    ok('POST /config meme 节钳制');
  }

  // ── duty.sessionVisible：面板开关写进配置，rotate 子对象不被覆盖 ──
  {
    const wr = await post('/config', { duty: { sessionVisible: true } });
    assert.equal(wr.status, 200);
    assert.equal(wr.body.config.duty.sessionVisible, true);
    // GET 走 readConfig 默认值深合并：rotate 子对象必须原样还在
    const after = await get('/config');
    assert.ok(after.body.config.duty.rotate, 'deep merge 不能动 duty.rotate');
    assert.ok(Number(after.body.config.duty.rotate?.contextRatio) > 0, 'rotate.contextRatio 还在');
    const bad = await post('/config', { duty: { sessionVisible: 'yes' } });
    assert.equal(bad.status, 400, '非布尔拒绝');
    // 还原默认（隐藏）
    await post('/config', { duty: { sessionVisible: false } });
    const back = await get('/config');
    assert.equal(back.body.config.duty.sessionVisible, false);
    ok('POST /config duty.sessionVisible 开关');
  }

  // ── memory.expand：面板开关写进配置，consolidate/reflect 子对象不被覆盖 ──
  {
    const wr = await post('/config', { memory: { expand: { enabled: true, max: 9 } } });
    assert.equal(wr.status, 200);
    assert.equal(wr.body.config.memory.expand.enabled, true);
    assert.equal(wr.body.config.memory.expand.max, 3, 'max 钳到 [1,3]');
    const after = await get('/config');
    assert.ok(after.body.config.memory.consolidate, 'deep merge 不能动 consolidate');
    assert.ok(after.body.config.memory.reflect, 'deep merge 不能动 reflect');
    const bad = await post('/config', { memory: { expand: { enabled: 'on' } } });
    assert.equal(bad.status, 400, '非布尔拒绝');
    const junk = await post('/config', { memory: { evil: 1 } });
    assert.equal(junk.status, 400, 'memory 未知子键整包拒绝');
    // 还原默认（关）
    await post('/config', { memory: { expand: { enabled: false } } });
    const back = await get('/config');
    assert.equal(back.body.config.memory.expand.enabled, false);
    ok('POST /config memory.expand 开关');
  }

  // ── proactiveShare 钳制 ──
  {
    const wr = await post('/config', {
      proactiveShare: { probability: 1.7, maxPerDay: 99, enabled: true, minIntervalMinutes: 0 },
    });
    assert.equal(wr.status, 200);
    assert.ok(wr.body.config.proactiveShare.probability <= 1, 'probability 钳到 [0,1]');
    assert.ok(wr.body.config.proactiveShare.maxPerDay <= 20, 'maxPerDay 钳到 [0,20]');
    assert.ok(wr.body.config.proactiveShare.minIntervalMinutes >= 5, 'minIntervalMinutes 钳到 [5,1440]');
    assert.equal(wr.body.config.proactiveShare.enabled, true);
    const huge = await post('/config', { proactiveShare: { minIntervalMinutes: 9999 } });
    assert.ok(huge.body.config.proactiveShare.minIntervalMinutes <= 1440, 'minIntervalMinutes 上限 1440');
    // 链接兜底开关：布尔落盘；非布尔忽略（不改变已有值）
    const lf = await post('/config', { proactiveShare: { linkFallback: true } });
    assert.equal(lf.body.config.proactiveShare.linkFallback, true);
    const lfBad = await post('/config', { proactiveShare: { linkFallback: 'yes' } });
    assert.equal(lfBad.status, 400, '非布尔不构成可识别配置');
    await post('/config', { proactiveShare: { probability: 0.08, maxPerDay: 3, minIntervalMinutes: 120, linkFallback: false } });
    ok('POST /config proactiveShare 节钳制（含 linkFallback）');
  }

  // ── persona / mood / pet 钳制 ──
  {
    const wr = await post('/config', {
      persona: { text: 'a'.repeat(900) },
      mood: {
        enabled: true,
        sleepWindows: [{ start: '23:30', end: '07:30' }, { start: 'bad', end: '99:99' }],
      },
      pet: { enabled: true, sleepEnabled: false, minIntervalMinutes: 1 },
    });
    assert.equal(wr.status, 200);
    assert.equal(wr.body.config.persona.text.length, 800, '人设截到 800 字');
    assert.equal(wr.body.config.mood.sleepWindows.length, 1, '畸形作息窗口被丢掉');
    assert.ok(wr.body.config.pet.minIntervalMinutes >= 5, '播报间隔钳到 [5,1440]');
    assert.equal(wr.body.config.pet.sleepEnabled, false);
    ok('POST /config persona/mood/pet 钳制');
  }

  // ── 摸摸头：写入心情并返回最新视图 ──
  {
    const r = await post('/mood/poke');
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.ok(r.body.mood.energy >= 0 && r.body.mood.energy <= 100);
    assert.equal(typeof r.body.mood.label, 'string');
    const again = await get('/status');
    assert.ok(again.body.mood.lastInteractionAt, '互动时间已记下');
    ok('POST /mood/poke 写入并回读');
  }

  // ── 非法配置 ──
  {
    const bad = await post('/config', { evil: 1 });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.ok, false);
    ok('POST /config 全未知字段返回 400');
  }

  // ── scheduler/stop（DSH_HOME 指向临时目录，不会动真实调度器）──
  {
    const r = await post('/scheduler/stop');
    assert.equal(r.status, 200);
    assert.ok('output' in r.body);
    ok('POST /scheduler/stop 有结构化返回');
  }

  // ── duty/selftest：只拉会话，不投任务 ──
  {
    probeResult = { ok: true, sessionId: 'duty-test', note: '值班会话已就绪' };
    const ready = await post('/duty/selftest');
    assert.equal(ready.status, 200);
    assert.equal(ready.body.ok, true);
    assert.equal(ready.body.sessionId, 'duty-test');
    probeResult = null;                       // 模拟 whaleEnabled=false / 无 agents
    const off = await post('/duty/selftest');
    assert.equal(off.status, 400);
    assert.match(off.body.error, /未启用/);
    ok('POST /duty/selftest 就绪/未启用');
  }

  // ── login/status 路由：读不到状态文件时 phase=idle ──
  {
    const r = await get('/login/status');
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(typeof r.body.phase, 'string');
    ok('GET /login/status 返回结构化状态');
  }

  // ── login/qr.png：只在进程活着且路径安全时下发 ──
  {
    const qrDir = path.join(pluginData, 'im-shots');
    fs.mkdirSync(qrDir, { recursive: true });
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const qrFile = path.join(qrDir, 'login-qr.png');
    fs.writeFileSync(qrFile, png);
    const statusFile = path.join(pluginData, 'login-status.json');
    writeJsonFile(statusFile, { phase: 'qr', ok: null, running_pid: process.pid, qr: qrFile });
    const r = await fetch(base + '/login/qr.png');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'image/png');
    assert.equal(Buffer.from(await r.arrayBuffer()).length, png.length);
    // 死 pid → 不认过期二维码
    writeJsonFile(statusFile, { phase: 'qr', ok: null, running_pid: 2147483000, qr: qrFile });
    assert.equal((await fetch(base + '/login/qr.png')).status, 404);
    // 路径越界 → 不读任意文件
    writeJsonFile(statusFile, { phase: 'qr', ok: null, running_pid: process.pid, qr: 'C:/Windows/win.ini' });
    assert.equal((await fetch(base + '/login/qr.png')).status, 404);
    ok('GET /login/qr.png 只在进程活着且路径安全时下发');
  }

  // ── 值班登录（/login/duty）：状态透传 + 拉起 + 二维码白名单 ──
  {
    loginStatusResult = {
      phase: 'idle', cookiePresent: true, authenticated: null, screenshot: '', note: '',
    };
    let r = await get('/login/duty');
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.login.cookiePresent, true);

    loginStatusResult = { phase: 'qrcode', cookiePresent: false, screenshot: '' };
    r = await post('/login/duty');
    assert.equal(r.status, 200);
    assert.equal(r.body.login.phase, 'qrcode');
    assert.equal(loginStartCalls, 1);

    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const qrFile = path.join(pluginData, 'login-qrcode.png');
    fs.writeFileSync(qrFile, png);
    loginStatusResult = { phase: 'qrcode', cookiePresent: false, screenshot: qrFile };
    const img = await fetch(base + '/login/duty/qr.png');
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/png');
    assert.equal(Buffer.from(await img.arrayBuffer()).length, png.length);

    // 路径越界 / 没有截图 → 404
    loginStatusResult = { phase: 'qrcode', cookiePresent: false, screenshot: 'C:/Windows/win.ini' };
    assert.equal((await fetch(base + '/login/duty/qr.png')).status, 404);
    loginStatusResult = { phase: 'qrcode', cookiePresent: false, screenshot: '' };
    assert.equal((await fetch(base + '/login/duty/qr.png')).status, 404);
    ok('值班登录路由：状态/拉起/二维码白名单');
  }

  // ── startLogin：假 spawn，验证参数与状态文件（不真开浏览器）──
  {
    const spawnCalls = [];
    const fakeSpawn = (cmd, args, opts) => {
      spawnCalls.push({ cmd, args, opts });
      return { pid: 424242 };
    };
    const statusFile = path.join(home, 'login-status.json');
    const logFile = path.join(home, 'login-qr.log');
    const r = startLogin({
      root: path.resolve('.'), py: 'fake-python',
      spawnFn: fakeSpawn, statusFile, logFile,
    });
    assert.equal(r.ok, true);
    assert.equal(r.pid, 424242);
    assert.equal(spawnCalls.length, 1);
    assert.equal(spawnCalls[0].cmd, 'fake-python');
    assert.match(spawnCalls[0].args[0], /login_headless\.py$/);
    assert.match(spawnCalls[0].args.join(' '), /--status-file/);
    assert.match(spawnCalls[0].args.join(' '), /--timeout 600/);
    assert.match(spawnCalls[0].args.join(' '), /--out/);
    assert.equal(spawnCalls[0].opts.windowsHide, true);
    const st = JSON.parse(fs.readFileSync(statusFile, 'utf8'));
    assert.equal(st.phase, 'waiting');
    assert.equal(st.running_pid, 424242);
    ok('startLogin 注入 spawn：参数/状态文件正确');
  }

  // ── startLogin：不传 statusFile/logFile 时，默认路径必须跟着 root ──
  //   2026-10-27 真宿主踩到：函数里算了 statusFile_/logFile_ 却用了未定义的
  //   statusFile/logFile，路由直接 500（The "path" argument must be of type string）。
  {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-login-root-'));
    try {
      fs.mkdirSync(path.join(tmpRoot, 'tools'), { recursive: true });
      fs.writeFileSync(path.join(tmpRoot, 'tools', 'login_headless.py'), '# fake\n');
      const calls = [];
      const r = startLogin({
        root: tmpRoot, py: 'fake-python',
        spawnFn: (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { pid: 424243 }; },
      });
      assert.equal(r.ok, true, r.error || 'startLogin 应成功');
      assert.equal(r.pid, 424243);
      const st = JSON.parse(fs.readFileSync(path.join(tmpRoot, 'data', 'login-status.json'), 'utf8'));
      assert.equal(st.running_pid, 424243);
      assert.ok(fs.existsSync(path.join(tmpRoot, 'data', 'login-qr.log')));
      assert.ok(calls[0].args.includes(path.join(tmpRoot, 'data', 'login-status.json')));
      assert.ok(calls[0].args.includes(path.join(tmpRoot, 'data', 'im-shots', 'login-qr.png')));
      ok('startLogin 默认路径跟随 root/data（无注入也不炸）');
    } finally {
      try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  }

  // ── readLoginStatus：运行中判定 ──
  {
    writeJsonFile(statusPath(home), {
      phase: 'qr', ok: null, running_pid: process.pid, qr: 'C:/x/qr.png',
    });
    const st = readLoginStatus({ statusFile: statusPath(home) });
    assert.equal(st.phase, 'qr');
    assert.equal(st.running, true);              // 自己的 pid 一定活着
    assert.equal(st.qr, 'C:/x/qr.png');
    writeJsonFile(statusPath(home), {
      phase: 'ok', ok: true, running_pid: 2147483000,
    });
    const done = readLoginStatus({ statusFile: statusPath(home) });
    assert.equal(done.logged_in, true);
    assert.equal(done.running, false);           // 死 pid
    // 扫码进程被杀/超时：状态文件还停在 qr，但不能继续报「等待扫码」
    writeJsonFile(statusPath(home), {
      phase: 'qr', ok: null, running_pid: 2147483000, qr: 'C:/x/qr.png',
    });
    const killed = readLoginStatus({ statusFile: statusPath(home) });
    assert.equal(killed.running, false);
    assert.equal(killed.phase, 'idle');
    assert.equal(killed.qr, '');                 // 过期二维码不再下发给面板
    ok('readLoginStatus 运行中/已完成/被杀掉判定');
  }

  // ── resolveConfig dataDir：checkout 用 repo/data，打包安装用 ~/.dsh ──
  {
    const repo = resolveConfig(path.resolve('.'), {});
    assert.equal(repo.dataDir, path.join(path.resolve('.'), 'data'));
    const noGit = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-packed-'));
    try {
      const packed = resolveConfig(noGit, {});
      assert.equal(packed.dataDir, path.join(os.homedir(), '.dsh', 'douyin-whale'));
      const custom = resolveConfig(noGit, { dataDir: path.join(noGit, 'custom') });
      assert.equal(custom.dataDir, path.join(noGit, 'custom'));
    } finally {
      try { fs.rmSync(noGit, { recursive: true, force: true }); } catch { /* ignore */ }
    }
    ok('resolveConfig dataDir 默认值（checkout/打包/显式覆盖）');
  }

  // ── 404 与坏 JSON ──
  {
    const nf = await get('/nope');
    assert.equal(nf.status, 404);
    const bad = await post('/config', undefined); // 无法构造坏 JSON，这里测空体
    assert.equal(bad.status, 400);
    ok('未知路由 404、空 body 400');
  }

  // ── 宿主准入校验（guard）──
  // 假宿主：x-admission: ok 放行，其余 403；另一个 guard 连抛错，必须 fail-closed。
  {
    const guarded = http.createServer((req, res) => {
      createWhaleApi({
        log: () => {}, dataDir: pluginData, loginRoot,
        guard: (request) => (request.headers['x-admission'] === 'ok' ? null : 403),
      })(req, res, new URL(req.url, 'http://127.0.0.1'));
    });
    const throwing = http.createServer((req, res) => {
      createWhaleApi({
        log: () => {}, dataDir: pluginData, loginRoot,
        guard: () => { throw new Error('boom'); },
      })(req, res, new URL(req.url, 'http://127.0.0.1'));
    });
    await new Promise((res) => guarded.listen(0, '127.0.0.1', res));
    await new Promise((res) => throwing.listen(0, '127.0.0.1', res));
    try {
      const gBase = `http://127.0.0.1:${guarded.address().port}/api/douyin-whale`;
      const tBase = `http://127.0.0.1:${throwing.address().port}/api/douyin-whale`;
      const denied = await fetch(`${gBase}/status`);
      assert.equal(denied.status, 403);
      const allowed = await fetch(`${gBase}/status`, { headers: { 'x-admission': 'ok' } });
      assert.equal(allowed.status, 200);
      const broken = await fetch(`${tBase}/status`);
      assert.equal(broken.status, 500, 'guard 抛错必须 fail-closed');
      ok('guard：拒绝 403 / 放行 200 / 抛错 fail-closed 500');
    } finally {
      guarded.close();
      throwing.close();
    }
  }

  console.log(`\nALL PASSED (${pass})`);
} finally {
  server.close();
  try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* ignore */ }
  delete process.env.DSH_HOME;
}
