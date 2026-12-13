/**
 * lib/whale_tick.test.mjs —— 一轮 tick 的离线自测。
 *
 * 值班 agent 用假件（send 记录、awaitIdle 立即返回）；私信读数用一个
 * **假 douyin_im.py**（放在假 root 的 python/ 下，由真实 venv 解释器执行，
 * 按调用次数出罐头 JSON）。全程不碰真实账号、不碰真实调度器状态。
 *
 * 运行：node lib/whale_tick.test.mjs
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

import { createWhaleTick, resolvePy, inWatchWindow } from './whale_tick.js';
import { endReplyMarker, markReplySent, readReplyMarker } from './reply_marker.js';
import { whalePaths } from './whale_state.js';

// 2026-11-22：360 对 .venv 的 python.exe 加了 Temp 写入限制（开发机环境问题，
// 生产/工具链需要用户在 360 里放行）。测试桩只用标准库，优先用 PATH 上的
// python —— 仍然走 resolvePy 的「配置优先」分支，只是换了一个绝对路径。
// 2026-12-13：PATH 上的第一个 python 可能是 Windows 商店占位符（spawn 返回 9009）。
// 用 `where python` 列出所有候选并逐个试跑，跳过 WindowsApps 占位符；都不可用才退回 venv。
const ALT_PY = (() => {
  const candidates = [];
  try {
    candidates.push(...execFileSync('where', ['python'], { encoding: 'utf8' })
      .split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
  } catch { /* 非 Windows 或无 where 命令 */ }
  candidates.push('python3', path.join('.venv', 'Scripts', 'python.exe'));
  for (const cmd of candidates) {
    if (/WindowsApps/i.test(cmd)) continue;
    try {
      const exe = execFileSync(cmd, ['-c', 'import sys;print(sys.executable)'],
        { encoding: 'utf8' }).trim();
      if (!exe || /WindowsApps/i.test(exe)) continue;
      return exe;
    } catch { /* 试下一个 */ }
  }
  return '';
})();

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-tick-'));
const ROOT = path.resolve('.');
const paths = whalePaths(home);
fs.mkdirSync(paths.memoryDir, { recursive: true });

const today = new Date().toLocaleDateString('sv-SE');
fs.writeFileSync(paths.config, JSON.stringify({
  owner: { nickname: '测试主人' },
  watch: { enabled: true, intervalMinutes: 10, dailyMax: 60,
           windows: [{ start: '00:00', end: '24:00' }] },
  // 假 root 下没有 venv：pythonPath 显式给绝对路径，让 resolvePy 走「配置优先」
  pythonPath: ALT_PY,
  // 主动分享默认开着（0.08/tick）会让空转断言变成掷骰子；按用例单独打开
  proactiveShare: { enabled: false },
}, null, 2));
fs.writeFileSync(paths.state, JSON.stringify({
  date: today, watches: 0, repliedIds: [], queue: [], loginFails: 0,
}, null, 2));

// ── 假 root：python/douyin_im.py 由真实 venv 执行，脚本自己数调用次数 ──
// tick 会读两次私信（处理前 / 回读确认），罐头必须在两次之间变化——
// 第一次读没有新回复，第二次读多一条「我发的」→ 回读判定才会通过。
const fakeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-fakeroot-'));
fs.mkdirSync(path.join(fakeRoot, 'python'), { recursive: true });
process.env.STUB_COUNT = path.join(home, 'stub-count.txt');
fs.writeFileSync(path.join(fakeRoot, 'python', 'douyin_im.py'), [
  'import json, sys, os',
  'cfile = os.environ["STUB_COUNT"]',
  'n = int(open(cfile).read() or 0) if os.path.exists(cfile) else 0',
  'open(cfile, "w").write(str(n + 1))',
  'dd = os.environ.get("STUB_DATADIR")',
  'if dd:',
  '    open(dd, "w").write(os.environ.get("DOUYIN_DATA_DIR", ""))',
  'mode = os.environ.get("STUB_MODE")',
  'if mode == "need_login":',
  '    out = {"ok": False, "error": {"code": "NEED_LOGIN", "message": "需要先登录抖音"}}',
  'else:',
  '    extra = [{"from": "me", "text": "新回复文本已发出#" + str(n), "kind": "text", "item_id": "", "title": ""}] if n >= 1 else []',
  '    if mode == "share":',
  '        extra = [{"from": "me", "text": "", "kind": "video", "item_id": "V9", "awe": 800, "title": ""}] if n >= 1 else []',
  '    if mode == "emoji":',
  '        extra = [{"from": "me", "text": "", "kind": "sticker", "item_id": "", "awe": 507, "image_uri": "emoji://x"}] if n >= 1 else []',
  '    messages = ["纯文本行（fiber 不可用）"] if mode == "strings" else [',
  '        {"from": "me", "text": "旧回复", "kind": "text", "item_id": "", "title": ""},',
  '        *extra,',
  '        {"from": "them", "text": "主人发的视频", "kind": "video", "item_id": "V1", "title": "待回复视频", "awe": 800},',
  '      ]',
  '    out = {"ok": True, "data": {"target": "测试主人", "message_count": 3, "fiber_diag": {},',
  '      "messages": messages,',
  '      "videos": [{"item_id": "V1", "title": "待回复视频", "kind": "video", "from": "them"}],',
  '      "video_urls": [], "card_authors": []}}',
  'sys.stdout.write(json.dumps(out, ensure_ascii=False))',
].join('\n'), 'utf8');
/** 测试 ② 用：让「新回复」一开始就在 → 回读无新增 */
const presetCounter = (n) => fs.writeFileSync(process.env.STUB_COUNT, String(n));
delete process.env.DOUYIN_PYTHON;            // 走真实 venv 解析

// ── 假值班 agent ──
// send 会模拟 douyin.mjs 的行为：真发成功后写「回复标记」，正文和桩脚本
// 第二次读数里的「新回复文本已发出#N」一致 —— 回读按标记正文核对。
const mkDuty = ({
  sendResult = { ok: true }, idle = { sawRunning: true, elapsedMs: 5 }, runningNow = false,
} = {}) => {
  const sent = [];
  const idleOpts = [];
  return {
    sent,
    idleOpts,
    send: async (text) => {
      sent.push(text);
      if (sendResult.ok) {
        try {
          const c = Number(fs.readFileSync(process.env.STUB_COUNT, 'utf8') || 0);
          markReplySent(home, `新回复文本已发出#${c}`);
        } catch { /* 标记失败=回读不通过，和真坏掉一样 */ }
      }
      return sendResult;
    },
    awaitIdle: async (opts) => { idleOpts.push(opts); return idle; },
    running: () => runningNow,
  };
};

const logLines = [];
const log = (m) => logLines.push(m);

let pass = 0;
const ok = (name) => { pass++; console.log(`[PASS] ${name}`); };

try {
  // ── ① 正常一轮：投递 → 回读发现新消息 → 标记已回复 ──
  {
    const duty = mkDuty();
    const dyData = path.join(home, 'dy-data');
    const dataDirOut = path.join(home, 'datadir.txt');
    process.env.STUB_DATADIR = dataDirOut;
    const tick = createWhaleTick({
      log, dutyAgent: duty, root: fakeRoot, home, dataDir: dyData,
    });
    await tick({ manual: true });
    const st = JSON.parse(fs.readFileSync(paths.state, 'utf8'));
    assert.deepEqual(st.repliedIds, ['V1']);
    assert.equal(st.watches, 1);
    assert.equal(duty.sent.length, 1);
    assert.match(duty.sent[0], /内容 ID：V1/);
    assert.match(duty.sent[0], /待回复视频/);
    assert.match(duty.sent[0], /douyin_frames \{"aweme_id": "V1", "n": 5\}/);
    assert.match(duty.sent[0], /douyin_dm_send/);
    // 首轮 tick 时本地记忆还是空的（回复成功后才写入），不该有「最近的对话」
    assert.doesNotMatch(duty.sent[0], /最近的对话/);
    // dataDir 必须真的传给 Python（否则读的是插件根下的 data/）
    assert.equal(fs.readFileSync(dataDirOut, 'utf8'), dyData);
    delete process.env.STUB_DATADIR;
    ok('① 投递+回读通过 → 标记已回复（dataDir 生效）');
  }

  // ── ①b 第二轮：上一轮的记忆应该出现在任务消息里 ──
  {
    // 新增一条待回复视频 V2；stub 的计数已让「新回复文本已发出」常驻
    fs.writeFileSync(paths.state, JSON.stringify({
      date: today, watches: 1,
      repliedIds: ['V1'],
      queue: [
        { item_id: 'V1', title: '待回复视频', kind: 'video', seen_at: today },
        { item_id: 'V2', title: '第二条视频', kind: 'video', seen_at: today },
      ],
      loginFails: 0,
    }, null, 2));
    const duty = mkDuty();
    const tick = createWhaleTick({ log, dutyAgent: duty, root: fakeRoot, home });
    await tick({ manual: true });
    assert.equal(duty.sent.length, 1);
    assert.match(duty.sent[0], /内容 ID：V2/);
    assert.match(duty.sent[0], /最近聊过/);            // ① 写入的记忆生效
    assert.match(duty.sent[0], /新回复文本已发出/);      // 上一轮的回复内容
    const st = JSON.parse(fs.readFileSync(paths.state, 'utf8'));
    assert.deepEqual(st.repliedIds.sort(), ['V1', 'V2']);
    ok('①b 第二轮带上一轮记忆');
  }

  // ── ② 已回复的不重复处理（读数重置：没有新消息）──
  {
    presetCounter(0);                          // 两次读都没有新回复
    const duty = mkDuty();
    const tick = createWhaleTick({ log, dutyAgent: duty, root: fakeRoot, home });
    await tick({ manual: true });
    assert.equal(duty.sent.length, 0);
    ok('② 已回复的不重复处理');
  }

  // ── ③ 投递失败 → 不标记 ──
  {
    fs.writeFileSync(paths.state, JSON.stringify({
      date: today, watches: 0, repliedIds: [],
      queue: [{ item_id: 'V2', title: 'T', kind: 'video', seen_at: today }],
    }));
    const duty = mkDuty({ sendResult: { ok: false, reason: '值班会话没拉起来' } });
    const tick = createWhaleTick({ log, dutyAgent: duty, root: fakeRoot, home });
    await tick({ manual: true });
    const st = JSON.parse(fs.readFileSync(paths.state, 'utf8'));
    assert.deepEqual(st.repliedIds, []);
    assert.ok(logLines.at(-1).includes('投递失败'));
    ok('③ 投递失败不标记，留给下轮');
  }

  // ── ④ 回读失败（fiber 不可用）→ 不标记 ──
  {
    process.env.STUB_MODE = 'strings';         // 消息是非对象 ⇒ meTextSet 为 null
    presetCounter(0);
    fs.writeFileSync(paths.state, JSON.stringify({
      date: today, watches: 0, repliedIds: [],
      queue: [{ item_id: 'V3', title: 'T', kind: 'video', seen_at: today }],
    }));
    const duty = mkDuty();
    const tick = createWhaleTick({ log, dutyAgent: duty, root: fakeRoot, home });
    await tick({ manual: true });
    delete process.env.STUB_MODE;
    const st = JSON.parse(fs.readFileSync(paths.state, 'utf8'));
    assert.deepEqual(st.repliedIds, []);
    assert.ok(logLines.some((l) => l.includes('无法回读确认')));
    ok('④ fiber 不可用时保守不标记');
  }

  // ── ⑤ 观看时段外不跑 ──
  {
    fs.writeFileSync(paths.config, JSON.stringify({
      owner: { nickname: '测试主人' },
      watch: { enabled: true, windows: [{ start: '03:00', end: '04:00' }] },
      pythonPath: ALT_PY,
    }));
    const duty = mkDuty();
    const tick = createWhaleTick({ log, dutyAgent: duty, root: fakeRoot, home });
    await tick({ manual: true });
    assert.equal(duty.sent.length, 0);
    assert.ok(logLines.at(-1).includes('观看时段'));
    ok('⑤ 时段外零消耗');
  }

  // ── ⑥ resolvePy 优先级 ──
  {
    const prev = process.env.DOUYIN_PYTHON;
    process.env.DOUYIN_PYTHON = 'C:/env/python.exe';
    assert.equal(resolvePy({ root: fakeRoot }), 'C:/env/python.exe');   // env 最优先
    delete process.env.DOUYIN_PYTHON;
    const venv = resolvePy({ root: path.resolve('.') });
    assert.match(venv, /[\\/]\.venv[\\/]/);                              // venv 次之
    if (prev !== undefined) process.env.DOUYIN_PYTHON = prev;
    ok('⑥ resolvePy env → venv → PATH');
  }

  // ── ⑦ inWatchWindow ──
  {
    assert.equal(inWatchWindow([{ start: '00:00', end: '24:00' }]), true);
    assert.equal(inWatchWindow(undefined), true);
    assert.equal(inWatchWindow([{ start: '03:00', end: '04:00' }],
      new Date(2026, 9, 26, 3, 30)), true);
    assert.equal(inWatchWindow([{ start: '03:00', end: '04:00' }],
      new Date(2026, 9, 26, 5, 0)), false);
    assert.equal(inWatchWindow([{ start: '22:00', end: '24:00' }],
      new Date(2026, 9, 26, 23, 0)), true);
    ok('⑦ 时段判定含 24:00 边界');
  }

  // ── ⑧ 登录失效 → 30 分钟冷却；手动 tick 可跳过；恢复后清空 ──
  {
    fs.writeFileSync(paths.config, JSON.stringify({
      owner: { nickname: '测试主人' },
      watch: { enabled: true, windows: [{ start: '00:00', end: '24:00' }] },
      pythonPath: ALT_PY,
    }));
    fs.writeFileSync(paths.state, JSON.stringify({
      date: today, watches: 0, repliedIds: [], queue: [], loginFails: 0,
    }, null, 2));
    const duty = mkDuty();
    const tick = createWhaleTick({ log, dutyAgent: duty, root: fakeRoot, home });
    const calls = () => Number(fs.readFileSync(process.env.STUB_COUNT, 'utf8') || 0);

    process.env.STUB_MODE = 'need_login';
    presetCounter(0);
    await tick();                                  // 非手动 → NEED_LOGIN → 写冷却
    let st = JSON.parse(fs.readFileSync(paths.state, 'utf8'));
    assert.ok(Date.parse(st.loginBlockedUntil) > Date.now());
    const afterFirst = calls();
    await tick();                                  // 冷却中 → 不再起浏览器
    assert.equal(calls(), afterFirst);
    await tick({ manual: true });                  // 手动跳过冷却
    assert.equal(calls(), afterFirst + 1);

    // 恢复登录后手动成功一轮 → 冷却清空
    delete process.env.STUB_MODE;
    presetCounter(0);
    await tick({ manual: true });
    st = JSON.parse(fs.readFileSync(paths.state, 'utf8'));
    assert.equal(st.loginBlockedUntil, '');
    ok('⑧ 登录失效冷却 30 分钟，手动可跳过，成功即清空');
  }

  // ── ⑨ 主动分享轮：空队列 + 概率命中 → 投分享任务 → 卡片回读计数；手动不触发 ──
  {
    const cfgPath = paths.config;
    const cfg0 = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    cfg0.proactiveShare = { enabled: true, probability: 1, maxPerDay: 3 };
    cfg0.mood = { enabled: false };   // 测试与真实时钟解耦：不在夜里被「作息」挡掉
    fs.writeFileSync(cfgPath, JSON.stringify(cfg0, null, 2));
    process.env.STUB_MODE = 'share';
    const duty = {
      sent: [],
      send: async (text) => {
        duty.sent.push(text);
        markReplySent(home, '视频分享 V9', { video: 'V9' });
        return { ok: true };
      },
      awaitIdle: async () => ({ sawRunning: true, elapsedMs: 5 }),
      running: () => false,
    };
    const tick = createWhaleTick({ log, dutyAgent: duty, root: fakeRoot, home });
    presetCounter(0);
    await tick({ manual: false });
    const st = JSON.parse(fs.readFileSync(paths.state, 'utf8'));
    assert.equal(st.shares, 1, '分享计数 +1');
    assert.equal(duty.sent.length, 1, '投了一次分享任务');
    assert.match(duty.sent[0], /douyin_hot/);
    assert.match(duty.sent[0], /douyin_dm_share/);
    // 手动 tick 不触发主动分享
    await tick({ manual: true });
    const st2 = JSON.parse(fs.readFileSync(paths.state, 'utf8'));
    assert.equal(st2.shares, 1, '手动 tick 不计数');
    assert.equal(duty.sent.length, 1, '手动 tick 不投分享任务');
    delete process.env.STUB_MODE;
    cfg0.proactiveShare = { enabled: false };
    fs.writeFileSync(cfgPath, JSON.stringify(cfg0, null, 2));
    ok('⑨ 主动分享轮（概率命中→卡片回读→计数；手动不触发）');
  }

  // ── ⑩ 纯原生表情回复：没有正文，按「我发的媒体条数 +1」确认 ──
  {
    process.env.STUB_MODE = 'emoji';
    presetCounter(0);                       // 第一次读没有新消息，第二次读多一条我的表情
    fs.writeFileSync(paths.state, JSON.stringify({
      date: today, watches: 0, repliedIds: ['V1'],
      queue: [{ id: 'txt:emoji', item_id: '', kind: 'text', title: '',
                text: '晚上好', seen_at: today }],
      loginFails: 0,
    }, null, 2));
    const duty = {
      sent: [],
      send: async (text) => {
        duty.sent.push(text);
        markReplySent(home, '', { emoji: true });   // douyin.mjs emoji send 成功后写的标记
        return { ok: true };
      },
      awaitIdle: async () => ({ sawRunning: true, elapsedMs: 5 }),
      running: () => false,
    };
    const tick = createWhaleTick({ log, dutyAgent: duty, root: fakeRoot, home });
    await tick({ manual: true });
    const st = JSON.parse(fs.readFileSync(paths.state, 'utf8'));
    assert.ok(st.repliedIds.includes('txt:emoji'), '纯表情回复应标记已回复');
    assert.equal(st.watches, 1);
    assert.ok(logLines.some((l) => l.includes('原生表情')), '日志应注明按媒体条数确认');
    delete process.env.STUB_MODE;
    ok('⑩ 纯原生表情回复按媒体条数确认');
  }

  // ── ⑪ 分享卡片回复：没有正文，按标记 aweme 在「我发的」卡片里确认 ──
  {
    process.env.STUB_MODE = 'share';
    presetCounter(0);                       // 第一次读没有卡片，第二次读多一张 V9
    fs.writeFileSync(paths.state, JSON.stringify({
      date: today, watches: 0, repliedIds: [],
      queue: [{ id: 'V1', item_id: 'V1', kind: 'video', title: '待回复视频',
                seen_at: today }],
      loginFails: 0,
    }, null, 2));
    const duty = {
      sent: [],
      send: async (text) => {
        duty.sent.push(text);
        markReplySent(home, '', { video: 'V9' });   // douyin.mjs share 成功后写的标记
        return { ok: true };
      },
      awaitIdle: async () => ({ sawRunning: true, elapsedMs: 5 }),
      running: () => false,
    };
    const tick = createWhaleTick({ log, dutyAgent: duty, root: fakeRoot, home });
    await tick({ manual: true });
    const st = JSON.parse(fs.readFileSync(paths.state, 'utf8'));
    assert.ok(st.repliedIds.includes('V1'), '分享卡片回读成功应标记已回复');
    assert.equal(st.watches, 1);
    assert.ok(logLines.some((l) => l.includes('分享卡片 V9')), '日志应注明卡片回读');
    delete process.env.STUB_MODE;
    ok('⑪ 分享卡片按 aweme 回读确认');
  }

  // ── ⑫ 上一轮还在跑：busy-skip，不排队不重置标记 ──
  {
    fs.writeFileSync(paths.state, JSON.stringify({
      date: today, watches: 0, repliedIds: [], queue: [], loginFails: 0,
    }, null, 2));
    const duty = mkDuty({ runningNow: true });
    const tick = createWhaleTick({ log, dutyAgent: duty, root: fakeRoot, home });
    await tick({ manual: true });
    assert.equal(duty.sent.length, 0, 'busy 时不该投递');
    const st = JSON.parse(fs.readFileSync(paths.state, 'utf8'));
    assert.deepEqual(st.repliedIds, [], '状态不该被推进');
    assert.ok(logLines.some((l) => l.includes('上一轮还在跑')), '应记 busy-skip 日志');
    ok('⑫ 上一轮还在跑时跳过');
  }

  // ── ⑬ awaitIdle 包装透传 earlyExit + 提前收轮日志 + 标记封存 ──
  {
    fs.writeFileSync(paths.state, JSON.stringify({
      date: today, watches: 0, repliedIds: [], queue: [], loginFails: 0,
    }, null, 2));
    const duty = mkDuty({
      idle: { sawRunning: true, elapsedMs: 9, via: 'marker', earlyExit: true },
    });
    const tick = createWhaleTick({ log, dutyAgent: duty, root: fakeRoot, home });
    await tick({ manual: true });
    assert.equal(duty.sent.length, 1);
    assert.equal(typeof duty.idleOpts[0]?.earlyExit, 'function', '普通轮必须传 earlyExit 谓词');
    assert.ok(logLines.some((l) => l.includes('确认发送提前收轮')), '日志应写明提前收轮');
    const st = JSON.parse(fs.readFileSync(paths.state, 'utf8'));
    assert.deepEqual(st.repliedIds, ['V1'], '提前收轮不影响确认送达');
    const m = readReplyMarker(home);
    assert.ok(m, '提前收轮应封存标记而不是删除');
    assert.equal(m.sent, true);
    assert.ok(m.sealed_until, '要有 sealed_until');
    endReplyMarker(home);                    // 清掉封存标记，别影响后续用例
    ok('⑬ awaitIdle 透传 earlyExit 并封存标记');
  }

  console.log(`\nALL PASSED (${pass})`);
} catch (e) {
  console.error('\n=== 失败，本轮 tick 日志 ===');
  logLines.forEach((l) => console.error(' LOG:', l.slice(0, 300)));
  throw e;
} finally {
  try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* ignore */ }
  try { fs.rmSync(fakeRoot, { recursive: true, force: true }); } catch { /* ignore */ }
  delete process.env.STUB_OUT;
}
