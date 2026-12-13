/**
 * lib/panel_api.js —— 设置页面板用的 HTTP 路由（挂 /api/douyin-whale/*）。
 *
 * 设计原则（对齐 dsh-douyin-scroll 的做法）：
 *   ① 面板**只读**运行时状态，状态唯一来源是 ~/.dsh/ 下的文件（scheduler 维护）；
 *   ② 写操作只允许：改配置、启动/停止调度器、摸摸头（心情状态）。
 *      **不提供绕过发送闸的口子**——面板想发消息也必须走 douyin_im.py 的闸；
 *   ③ 路由处理函数不抛错：出错返回 JSON，别让宿主的连接挂死。
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  memoryStats,
  queueView,
  readConfig,
  readGate,
  summary,
  tailLog,
  whalePaths,
} from './whale_state.js';
import { applyMoodEvent, moodLabel, readMood } from './mood.js';
import { petNotify } from './pet_bridge.js';
import { memoryLayersStats, memoryOverview, searchMemory, pinMemoryFact,
  deleteMemoryItem, memoryEpisodeDetail, memoryHealth, rebuildMemoryIndex,
  readRecallTraces,
  resolvePendingFact, resolvePendingFacts,
  seedPreferenceFacts } from './memory_layers.js';
import { memoryGraph } from './memory_graph.js';
import { thinkChain } from './memory_think.js';
import { acquireMemoryLock } from './memory_consolidate.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PLUGIN_ROOT = path.resolve(HERE, '..');

const MAX_LOG_LINES = 400;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const isHHMM = (v) => /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(String(v || ''));
const asInt = (v, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.floor(n) : fallback;
};
const asStr = (v, max = 120) =>
  typeof v === 'string' ? v.slice(0, max) : undefined;

/** 本地独立调度器依赖 ZCode CLI；DSH-only 安装里没有它，面板要能说清楚。 */
export function zcodeAvailable() {
  const cli = process.env.ZCODE_CLI || path.join(
    os.homedir(), 'AppData', 'Local', 'Programs', 'ZCode', 'resources', 'glm', 'zcode.cjs',
  );
  try { return fs.existsSync(cli); } catch { return false; }
}

/** 插件自己的运行日志（JSONL，按天一个文件）→ 适合面板阅读的短行 */
function pluginLogFile(dataDir) {
  return path.join(dataDir, 'logs', `douyin-${new Date().toISOString().slice(0, 10)}.log`);
}

function tailPluginLog(n, dataDir) {
  try {
    const lines = fs.readFileSync(pluginLogFile(dataDir), 'utf8')
      .split('\n').filter((l) => l.trim()).slice(-n);
    return lines.map((line) => {
      try {
        const j = JSON.parse(line);
        const ts = String(j.ts || '').slice(11, 19);
        const tag = [j.tool, j.event].filter(Boolean).join('/');
        const detail = j.message ? String(j.message).slice(0, 400)
          : j.hint ? String(j.hint).slice(0, 400) : '';
        return `${ts} [${tag}]${detail ? ` ${detail}` : ''}`;
      } catch {
        return line.slice(0, 500);
      }
    });
  } catch {
    return [];
  }
}

/** 配置写入：只接受已知字段、逐项钳制范围。返回 null 表示没有合法改动。 */
export function sanitizeConfigPatch(body) {
  if (!body || typeof body !== 'object') return null;
  const patch = {};
  const ownerNick = asStr(body.owner?.nickname, 60);
  if (ownerNick !== undefined) patch.owner = { nickname: ownerNick.trim() };
  if (body.persona && typeof body.persona === 'object') {
    const name = asStr(body.persona.name, 30);
    const ownerTitle = asStr(body.persona.ownerTitle, 20);
    const text = asStr(body.persona.text, 800);
    if (name !== undefined || ownerTitle !== undefined || text !== undefined) {
      patch.persona = {};
      if (name !== undefined) patch.persona.name = name;
      if (ownerTitle !== undefined) patch.persona.ownerTitle = ownerTitle;
      if (text !== undefined) patch.persona.text = text;
    }
  }
  const w = body.watch;
  if (w && typeof w === 'object') {
    patch.watch = {};
    if (typeof w.enabled === 'boolean') patch.watch.enabled = w.enabled;
    if (w.intervalMinutes !== undefined) {
      patch.watch.intervalMinutes = clamp(asInt(w.intervalMinutes, 10), 1, 240);
    }
    if (w.dailyMax !== undefined) patch.watch.dailyMax = clamp(asInt(w.dailyMax, 60), 1, 200);
    if (Array.isArray(w.windows)) {
      const windows = w.windows
        .map((win) => ({
          start: asStr(win?.start, 5) || '00:00',
          end: asStr(win?.end, 5) || '24:00',
        }))
        .slice(0, 6);
      if (windows.length) patch.watch.windows = windows;
    }
  }
  if (body.meme && typeof body.meme === 'object') {
    const m = {};
    if (typeof body.meme.enabled === 'boolean') m.enabled = body.meme.enabled;
    if (body.meme.probability !== undefined) {
      m.probability = clamp(asInt(Number(body.meme.probability) * 100, 30), 0, 100) / 100;
    }
    if (body.meme.maxPerDay !== undefined) m.maxPerDay = clamp(asInt(body.meme.maxPerDay, 6), 0, 30);
    if (Object.keys(m).length) patch.meme = m;
  }
  if (body.proactiveShare && typeof body.proactiveShare === 'object') {
    const ps = {};
    if (typeof body.proactiveShare.enabled === 'boolean') ps.enabled = body.proactiveShare.enabled;
    if (body.proactiveShare.probability !== undefined) {
      ps.probability = clamp(asInt(Number(body.proactiveShare.probability) * 100, 8), 0, 100) / 100;
    }
    if (body.proactiveShare.maxPerDay !== undefined) ps.maxPerDay = clamp(asInt(body.proactiveShare.maxPerDay, 3), 0, 20);
    if (body.proactiveShare.minIntervalMinutes !== undefined) {
      ps.minIntervalMinutes = clamp(asInt(body.proactiveShare.minIntervalMinutes, 120), 5, 1440);
    }
    if (typeof body.proactiveShare.linkFallback === 'boolean') {
      ps.linkFallback = body.proactiveShare.linkFallback;
    }
    if (Object.keys(ps).length) patch.proactiveShare = ps;
  }
  if (body.mood && typeof body.mood === 'object') {
    const m = {};
    if (typeof body.mood.enabled === 'boolean') m.enabled = body.mood.enabled;
    if (Array.isArray(body.mood.sleepWindows)) {
      // 空数组/两头都空 = 不睡；最多两组（够表达「23:30–07:30」跨午夜）。
      // 只填了畸形时间就忽略这次改动，别把已有作息悄悄清掉。
      const pairs = body.mood.sleepWindows
        .map((w) => ({ start: asStr(w?.start, 5) || '', end: asStr(w?.end, 5) || '' }));
      const valid = pairs.filter((w) => isHHMM(w.start) && isHHMM(w.end));
      const allBlank = pairs.every((w) => !w.start && !w.end);
      if (valid.length || allBlank) m.sleepWindows = valid.slice(0, 2);
    }
    if (Object.keys(m).length) patch.mood = m;
  }
  if (body.pet && typeof body.pet === 'object') {
    const p = {};
    if (typeof body.pet.enabled === 'boolean') p.enabled = body.pet.enabled;
    if (typeof body.pet.sleepEnabled === 'boolean') p.sleepEnabled = body.pet.sleepEnabled;
    if (body.pet.minIntervalMinutes !== undefined) {
      p.minIntervalMinutes = clamp(asInt(body.pet.minIntervalMinutes, 15), 5, 1440);
    }
    if (Object.keys(p).length) patch.pet = p;
  }
  if (body.memory && typeof body.memory === 'object') {
    const m = {};
    if (body.memory.expand && typeof body.memory.expand === 'object') {
      const e = {};
      if (typeof body.memory.expand.enabled === 'boolean') e.enabled = body.memory.expand.enabled;
      if (body.memory.expand.max !== undefined) e.max = clamp(asInt(body.memory.expand.max, 2), 1, 3);
      if (Object.keys(e).length) m.expand = e;
    }
    if (Object.keys(m).length) patch.memory = m;
  }
  if (body.duty && typeof body.duty === 'object'
    && typeof body.duty.sessionVisible === 'boolean') {
    // 值班会话侧栏显隐：false（默认）= origin=subagent 不进侧栏；
    // 只动这一位，rotate 子对象交给别处管，别在这里整包覆盖。
    patch.duty = { sessionVisible: body.duty.sessionVisible };
  }
  return Object.keys(patch).length ? patch : null;
}

/** 把 patch 深合并进磁盘上的配置（保留未知字段），返回写入后的文件内容 */
export function applyConfigPatch(patch, paths = whalePaths()) {
  const file = paths.config;
  const stored = (() => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return {};
    }
  })();
  const deepMerge = (base, extra) => {
    const out = { ...base };
    for (const k of Object.keys(extra)) {
      const v = extra[k];
      out[k] = v && typeof v === 'object' && !Array.isArray(v)
        ? deepMerge(out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]) ? out[k] : {}, v)
        : v;
    }
    return out;
  };
  const next = deepMerge(stored, patch);
  const tmp = `${file}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
  return next;
}

/** 启动调度器：借 VBS 的静默启动（窗口隐藏 + 与宿主进程解耦） */
export function startScheduler(root = PLUGIN_ROOT) {
  const vbs = path.join(root, 'start-whale.vbs');
  if (!fs.existsSync(vbs)) {
    return { ok: false, error: `找不到 ${vbs}` };
  }
  const child = spawn('cscript', ['//nologo', vbs], {
    cwd: root,
    windowsHide: true,
    stdio: 'ignore',
  });
  child.unref();
  return { ok: true, note: '已启动（异步），几秒后用 status 确认' };
}

export function stopScheduler(root = PLUGIN_ROOT) {
  const script = path.join(root, 'scheduler', 'scheduler.mjs');
  const r = spawnSync(process.execPath, [script, '--stop'], {
    cwd: root,
    timeout: 30_000,
    windowsHide: true,
    encoding: 'utf8',
  });
  const text = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  return { ok: r.status === 0, output: text.slice(-400) };
}

// ── 登录引导：出二维码 + 轮询状态（工具是 tools/login_headless.py）──────
// 状态/日志/二维码都放 dataDir：开发 checkout 是 <repo>/data，打包安装是
// ~/.dsh/douyin-whale；测试传临时 dataDir，不会污染真实文件。
const LOGIN_STATUS_FILE = (dataDir = path.join(PLUGIN_ROOT, 'data')) =>
  path.join(dataDir, 'login-status.json');
const LOGIN_LOG_FILE = (dataDir = path.join(PLUGIN_ROOT, 'data')) =>
  path.join(dataDir, 'login-qr.log');

/** 起一个无头扫码进程（后台），状态写进 <dataDir>/login-status.json */
export function startLogin({
  root = PLUGIN_ROOT,
  dataDir = path.join(root, 'data'),
  py,
  spawnFn = spawn,
  statusFile,
  logFile,
} = {}) {
  const statusFile_ = statusFile || LOGIN_STATUS_FILE(dataDir);
  const logFile_ = logFile || LOGIN_LOG_FILE(dataDir);
  const script = path.join(root, 'tools', 'login_headless.py');
  if (!fs.existsSync(script)) return { ok: false, error: `找不到 ${script}` };
  // 已有扫码进程在跑就不重复起（看状态文件的进程是否还活着）
  const cur = readLoginStatus({ statusFile: statusFile_ });
  if (cur.running_pid && pidAlive(cur.running_pid)) {
    return { ok: true, already_running: true, pid: cur.running_pid,
             note: '扫码进程已在跑，请继续用「刷新状态」轮询' };
  }
  fs.mkdirSync(path.dirname(logFile_), { recursive: true });
  const outPath = path.join(dataDir, 'im-shots', 'login-qr.png');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const out = fs.openSync(logFile_, 'w');
  const python = py
    || (fs.existsSync(path.join(root, '.venv', 'Scripts', 'python.exe'))
      ? path.join(root, '.venv', 'Scripts', 'python.exe')
      : 'python');
  try {
    const child = spawnFn(python, [
      script, '--timeout', '600', '--status-file', statusFile_, '--out', outPath,
    ], {
      cwd: root, windowsHide: true, stdio: ['ignore', out, out],
      env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8',
             DOUYIN_DATA_DIR: dataDir, DOUYIN_HEADLESS: '1' },
    });
    fs.closeSync(out);
    writeJson(statusFile_, { phase: 'waiting', running_pid: child.pid, ok: null, qr: '' });
    return { ok: true, pid: child.pid };
  } catch (e) {
    try { fs.closeSync(out); } catch { /* ignore */ }
    return { ok: false, error: String(e?.message ?? e) };
  }
}

function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readJsonFile(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function writeJson(file, obj) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(obj, null, 1), 'utf8');
  } catch { /* 写不进去不致命 */ }
}

export function readLoginStatus({ statusFile, logFile, dataDir = path.join(PLUGIN_ROOT, 'data') } = {}) {
  const statusFile_ = statusFile || LOGIN_STATUS_FILE(dataDir);
  const logFile_ = logFile || LOGIN_LOG_FILE(dataDir);
  const cur = readJsonFile(statusFile_) || {};
  const running = Boolean(cur.running_pid && pidAlive(cur.running_pid))
    && cur.ok === null;          // ok 为 null = 还没结束；true/false 都算结束
  // 进程不在了就不能再报「等待扫码」：被杀掉/超时的扫码流程停在 qr，
  // 面板会一直显示「等待扫码」并拿着一张过期二维码。按 ok 收敛成终态。
  const phase = running
    ? (cur.phase || 'waiting')
    : (cur.ok === true ? 'ok' : cur.ok === false ? 'failed' : 'idle');
  return {
    ok: true,
    phase,
    logged_in: cur.ok === true,
    // 进程不在了就别再把过期二维码塞给面板（phase 已经是 idle/failed）。
    qr: running ? (cur.qr || '') : '',
    hint: cur.hint || '',
    captcha: cur.captcha === true,
    running,
    running_pid: cur.running_pid || 0,
    log_tail: (() => {
      try {
        return fs.readFileSync(logFile_, 'utf8').split('\n').filter(Boolean).slice(-4);
      } catch { return []; }
    })(),
  };
}

/** 工厂：返回 (req, res, url) => Promise<void>；log 用于面板访问审计 */
export function createWhaleApi({
  log = () => {},
  dataDir = path.join(PLUGIN_ROOT, 'data'),
  loginRoot = PLUGIN_ROOT,
  dutyEnabled = false,
  dutyProbe = null,
  dutyStatus = null,
  // 值班大脑的登录状态机（index.js 接 backend.loginStatus/loginStart）。
  // 与上面基于 tools/login_headless.py 的旧扫码流程是两套：这套走有头 Edge，
  // 面板主页的「扫码登录」用它。
  loginStatus = null,
  loginStart = null,
  // 宿主准入校验（index.js 接 connection.requestRejection/admit）；返回数字即拒绝码
  guard = null,
} = {}) {
  const paths = whalePaths();

  // 记忆写入和固化共用一把锁：面板置顶/删除/采纳不会被后台固化覆盖。
  const memoryWrite = (fn) => {
    const release = acquireMemoryLock(paths.home);
    if (!release) return { ok: false, busy: true, error: '记忆正在固化，稍后再试' };
    try {
      return fn();
    } finally {
      release();
    }
  };

  // 星图的心情星：readMood 只做纯计算，不写盘
  const graphMood = (cfg) => {
    try {
      const view = readMood({ file: paths.mood, cfg: cfg || readConfig(paths) });
      if (!view?.enabled) return null;
      return {
        energy: view.energy, social: view.social, boredom: view.boredom,
        label: moodLabel(view, { awake: true }),
      };
    } catch {
      return null;
    }
  };

  const buildGraph = ({ includePrivate = false, maxEpisodes = 280, minSim = 0.18 } = {}) => {
    const cfg = readConfig(paths);
    return memoryGraph({
      home: paths.home,
      includePrivate,
      maxEpisodes,
      minSim,
      persona: cfg.persona,
      owner: cfg.owner,
      preferences: cfg.preferences,
      mood: graphMood(cfg),
    });
  };

  const sendJson = (res, code, obj) => {
    const body = JSON.stringify(obj);
    res.writeHead(code, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    });
    res.end(body);
  };

  const readBody = (req) =>
    new Promise((resolve) => {
      let data = '';
      req.on('data', (chunk) => {
        data += chunk;
        if (data.length > 1_000_000) {
          resolve(null);
          req.destroy();
        }
      });
      req.on('end', () => {
        try {
          resolve(JSON.parse(data || '{}'));
        } catch {
          resolve(null);
        }
      });
      req.on('error', () => resolve(null));
    });

  return async function handle(req, res, url) {
    // 宿主准入校验：guard(req) 返回 HTTP 状态码即拒绝——Host/Origin 栅栏和
    // 浏览器会话鉴权由宿主的 connection 服务做（接线见 index.js）。null 放行。
    if (typeof guard === 'function') {
      let rej;
      try {
        rej = guard(req);
      } catch {
        rej = 500; // 校验自身出错 → 拒绝（fail-closed）
      }
      if (typeof rej === 'number') {
        try { log(`拒绝请求 ${rej} ${req.method} ${url.pathname}`); } catch { /* 日志失败不影响拒绝 */ }
        res.statusCode = rej;
        res.setHeader('content-type', 'text/plain; charset=utf-8');
        res.end(rej === 401 ? 'unauthorized' : 'forbidden');
        return;
      }
    }
    const route = `${req.method} ${path.posix.normalize(url.pathname)}`;
    try {
      if (route === 'GET /api/douyin-whale/status') {
        return sendJson(res, 200, {
          ...summary(paths),
          zcode_available: zcodeAvailable(),
          duty_enabled: Boolean(dutyEnabled),
          duty: (() => {
            try { return typeof dutyStatus === 'function' ? dutyStatus() : null; } catch { return null; }
          })(),
        });
      }
      if (route === 'GET /api/douyin-whale/queue') {
        return sendJson(res, 200, { ok: true, queue: queueView(paths) });
      }
      if (route === 'GET /api/douyin-whale/log') {
        const n = clamp(asInt(url.searchParams.get('n'), 60), 5, MAX_LOG_LINES);
        // 默认看插件自己的值班日志；显式 source=scheduler 才看 ZCode 调度器日志。
        const source = url.searchParams.get('source') === 'scheduler' ? 'scheduler' : 'plugin';
        const lines = source === 'scheduler' ? tailLog(n, paths) : tailPluginLog(n, dataDir);
        return sendJson(res, 200, { ok: true, source, lines });
      }
      if (route === 'GET /api/douyin-whale/gate') {
        return sendJson(res, 200, { ok: true, gate: readGate(paths) });
      }
      if (route === 'GET /api/douyin-whale/diary') {
        // 主页「此刻」用：公开日记的**最后一条**（标题日期 + 正文）。
        // 私人日记（whale-diary-private.md）绝不下发——这里只读公开那本。
        try {
          const raw = fs.readFileSync(path.join(paths.home, 'whale-diary.md'), 'utf8');
          const entries = [];
          let cur = null;
          for (const line of raw.split('\n')) {
            const t = line.trim();
            if (!t) continue;
            if (t.startsWith('#')) {
              cur = { when: t.replace(/^#+\s*/, ''), parts: [] };
              entries.push(cur);
              continue;
            }
            if (t.startsWith('|')) continue; // 表格（观看清单）不进「此刻」
            if (!cur) { cur = { when: '', parts: [] }; entries.push(cur); }
            cur.parts.push(t.replace(/\*\*|__|`|~~|^[-*]\s*/g, ''));
          }
          const last = entries.reverse().find((e) => e.parts.length);
          return sendJson(res, 200, {
            ok: true,
            when: last?.when || '',
            text: last ? last.parts.join(' ').slice(-220) : '',
          });
        } catch {
          return sendJson(res, 200, { ok: true, when: '', text: '' });
        }
      }
      if (route === 'GET /api/douyin-whale/login/status') {
        return sendJson(res, 200, readLoginStatus({ dataDir }));
      }
      if (route === 'GET /api/douyin-whale/login/qr.png') {
        // 面板直接显示二维码，不用让用户去文件管理器里找 PNG。
        // 只认“扫码进程还活着 + 路径在 dataDir 下 + .png”的文件。
        const st = readLoginStatus({ dataDir });
        const file = st.running && st.qr ? path.resolve(st.qr) : '';
        const dataRoot = path.resolve(dataDir);
        const safe = file
          && file.startsWith(dataRoot + path.sep)
          && file.toLowerCase().endsWith('.png')
          && fs.existsSync(file);
        if (!safe) return sendJson(res, 404, { ok: false, error: '没有可用的二维码' });
        const buf = fs.readFileSync(file);
        res.writeHead(200, {
          'content-type': 'image/png',
          'cache-control': 'no-store',
          'content-length': buf.length,
        });
        res.end(buf);
        return;
      }
      if (route === 'POST /api/douyin-whale/login/qr') {
        const r = startLogin({ root: loginRoot, dataDir, spawnFn: spawn });
        log(r.ok ? `面板发起扫码登录（pid ${r.pid ?? '?'}）` : `面板扫码失败: ${r.error}`);
        return sendJson(res, r.ok ? 200 : 500, r);
      }
      if (route === 'GET /api/douyin-whale/login/duty') {
        // 值班大脑的登录状态（有头 Edge 扫码流程，data/state/login.json）。
        try {
          const value = typeof loginStatus === 'function' ? await loginStatus() : null;
          return sendJson(res, 200, { ok: true, login: value });
        } catch (e) {
          return sendJson(res, 200, { ok: false, error: String(e?.message ?? e), login: null });
        }
      }
      if (route === 'POST /api/douyin-whale/login/duty') {
        // 面板主页「扫码登录」：拉起和值班同一套有头 Edge 登录流程。
        try {
          const value = typeof loginStart === 'function' ? await loginStart() : null;
          log(`面板主页发起值班登录（phase ${value?.phase ?? '?'}）`);
          return sendJson(res, 200, { ok: true, login: value });
        } catch (e) {
          return sendJson(res, 500, { ok: false, error: String(e?.message ?? e) });
        }
      }
      if (route === 'GET /api/douyin-whale/login/duty/qr.png') {
        try {
          const value = typeof loginStatus === 'function' ? await loginStatus() : null;
          const file = value?.screenshot ? path.resolve(value.screenshot) : '';
          const dataRoot = path.resolve(dataDir);
          const safe = file
            && file.startsWith(dataRoot + path.sep)
            && file.toLowerCase().endsWith('.png')
            && fs.existsSync(file);
          if (!safe) return sendJson(res, 404, { ok: false, error: '没有可用的二维码' });
          const buf = fs.readFileSync(file);
          res.writeHead(200, {
            'content-type': 'image/png',
            'cache-control': 'no-store',
            'content-length': buf.length,
          });
          res.end(buf);
          return;
        } catch {
          return sendJson(res, 404, { ok: false, error: '没有可用的二维码' });
        }
      }
      if (route === 'GET /api/douyin-whale/memory') {
        return sendJson(res, 200, { ok: true, memory: memoryStats(paths) });
      }
      if (route === 'GET /api/douyin-whale/memory/layers') {
        return sendJson(res, 200, { ok: true, layers: memoryLayersStats(paths.home) });
      }
      if (route === 'GET /api/douyin-whale/memory/overview') {
        try {
          seedPreferenceFacts({ home: paths.home, cfg: readConfig(paths) });
        } catch { /* 初始化失败不挡面板 */ }
        return sendJson(res, 200, { ok: true, ...memoryOverview({ home: paths.home }) });
      }
      if (route === 'GET /api/douyin-whale/memory/search') {
        const q = url.searchParams.get('q') || '';
        const limit = clamp(asInt(url.searchParams.get('limit'), 8), 1, 20);
        const includePrivate = url.searchParams.get('private') === '1';
        return sendJson(res, 200, {
          ok: true,
          ...searchMemory({ home: paths.home, q, limit, includePrivate }),
          includePrivate,
        });
      }
      if (route === 'GET /api/douyin-whale/memory/health') {
        // 只读体检：过期事实/重复/无引文/断引用/索引失配/待确认积压
        const rawDays = url.searchParams.get('staleDays');
        const staleDays = rawDays == null || rawDays === ''
          ? 90
          : clamp(asInt(rawDays, 90), 7, 365);
        return sendJson(res, 200, memoryHealth({ home: paths.home, staleDays }));
      }
      if (route === 'POST /api/douyin-whale/memory/reindex') {
        const r = memoryWrite(() => rebuildMemoryIndex({ home: paths.home }));
        if (r?.busy) return sendJson(res, 409, r);
        log(`面板重建检索索引（${r.episodes} 条情节 / ${r.terms} 词）`);
        return sendJson(res, 200, r);
      }
      if (route === 'GET /api/douyin-whale/memory/graph') {
        // 只读星图：节点只带摘要，原话只参与相似度计算、不下发
        const rawMax = url.searchParams.get('max');
        const max = rawMax == null || rawMax === ''
          ? 280
          : clamp(asInt(rawMax, 280), 20, 600);
        const rawSim = url.searchParams.get('minSim');
        const minSim = rawSim == null || rawSim === ''
          ? 0.18
          : clamp(Number(rawSim) || 0.18, 0.05, 0.95);
        return sendJson(res, 200, buildGraph({
          includePrivate: url.searchParams.get('private') === '1',
          maxEpisodes: max,
          minSim,
        }));
      }
      if (route === 'GET /api/douyin-whale/memory/think') {
        // 思维链：从 seed 或问题出发在星图上扩散；只回摘要与路径，不回原话
        const q = String(url.searchParams.get('q') || '').trim().slice(0, 120);
        const seed = String(url.searchParams.get('seed') || '').trim().slice(0, 80);
        if (!q && !seed) return sendJson(res, 400, { ok: false, error: '缺少 q 或 seed' });
        const rawHops = url.searchParams.get('hops');
        const hops = rawHops == null || rawHops === ''
          ? 2
          : clamp(asInt(rawHops, 2), 1, 3);
        const rawLimit = url.searchParams.get('limit');
        const limit = rawLimit == null || rawLimit === ''
          ? 12
          : clamp(asInt(rawLimit, 12), 5, 30);
        const graph = buildGraph({ includePrivate: url.searchParams.get('private') === '1' });
        return sendJson(res, 200, thinkChain({ graph, q, seed, hops, limit }));
      }
      if (route === 'GET /api/douyin-whale/memory/traces') {
        // 回忆轨迹：只含 id/时间/触发来源，不含任何正文
        const rawLimit = url.searchParams.get('limit');
        const limit = rawLimit == null || rawLimit === ''
          ? 20
          : clamp(asInt(rawLimit, 20), 1, 100);
        return sendJson(res, 200, {
          ok: true,
          traces: readRecallTraces({ home: paths.home, limit }),
        });
      }
      if (route === 'POST /api/douyin-whale/memory/pin') {
        const body = await readBody(req);
        const id = asStr(body?.id, 80);
        if (!id) return sendJson(res, 400, { ok: false, error: '缺少 id' });
        const r = memoryWrite(() => pinMemoryFact({
          home: paths.home, id, pinned: body?.pinned !== false,
        }));
        if (r?.busy) return sendJson(res, 409, r);
        if (!r) return sendJson(res, 404, { ok: false, error: '没有这条事实' });
        log(`面板${r.pinned ? '置顶' : '取消置顶'}记忆 ${id}`);
        return sendJson(res, 200, { ok: true, fact: r });
      }
      if (route === 'GET /api/douyin-whale/memory/episode') {
        // 面板「看原话」：唯一返回 evidence 的出口；只读，不加写锁
        const id = asStr(url.searchParams.get('id'), 80);
        if (!id) return sendJson(res, 400, { ok: false, error: '缺少 id' });
        const includePrivate = url.searchParams.get('private') === '1';
        const r = memoryEpisodeDetail({ home: paths.home, id, includePrivate });
        if (!r.ok) {
          if (r.reason === 'private') {
            // 200 + ok:false：资源存在但被「含私人日记」门拦住。
            // 面板的 jget 对非 2xx 统一抛 transport 错误，走 404 会把提示吃掉。
            return sendJson(res, 200, {
              ok: false, private: true, error: '私人情节需要先勾选「含私人日记」',
            });
          }
          return sendJson(res, 404, { ok: false, error: '没有这条情节' });
        }
        return sendJson(res, 200, r);
      }
      if (route === 'POST /api/douyin-whale/memory/pending') {
        const body = await readBody(req);
        const id = asStr(body?.id, 80);
        const action = body?.action === 'accept' ? 'accept' : body?.action === 'dismiss' ? 'dismiss' : '';
        if (!id || !action) return sendJson(res, 400, { ok: false, error: '缺少 id 或 action' });
        const r = memoryWrite(() => resolvePendingFact({ home: paths.home, id, action }));
        if (r?.busy) return sendJson(res, 409, r);
        if (!r) return sendJson(res, 404, { ok: false, error: '没有这条待确认事实' });
        log(`面板${action === 'accept' ? '采纳' : '忽略'}待确认事实 ${id}`);
        return sendJson(res, 200, r);
      }
      if (route === 'POST /api/douyin-whale/memory/pending/batch') {
        const body = await readBody(req);
        const action = body?.action === 'accept' ? 'accept' : body?.action === 'dismiss' ? 'dismiss' : '';
        const ids = Array.isArray(body?.ids) ? body.ids : [];
        if (!action) return sendJson(res, 400, { ok: false, error: '缺少 action' });
        if (!ids.length) return sendJson(res, 400, { ok: false, error: '缺少 ids' });
        if (ids.length > 20) return sendJson(res, 400, { ok: false, error: '一次最多 20 条' });
        if (!ids.every((x) => typeof x === 'string' && x.trim())) {
          return sendJson(res, 400, { ok: false, error: 'ids 必须是字符串数组' });
        }
        const r = memoryWrite(() => resolvePendingFacts({ home: paths.home, ids, action }));
        if (r?.busy) return sendJson(res, 409, r);
        if (!r) return sendJson(res, 400, { ok: false, error: '没有可处理的 id' });
        log(`面板批量${action === 'accept' ? '采纳' : '忽略'}待确认事实 ${r.resolved.length} 条`);
        return sendJson(res, 200, r);
      }
      if (route === 'DELETE /api/douyin-whale/memory/item') {
        const id = asStr(url.searchParams.get('id'), 80);
        if (!id) return sendJson(res, 400, { ok: false, error: '缺少 id' });
        const r = memoryWrite(() => deleteMemoryItem({ home: paths.home, id }));
        if (r?.busy) return sendJson(res, 409, r);
        if (!r) return sendJson(res, 404, { ok: false, error: '没有这条记忆' });
        log(`面板删除记忆 ${id}（${r.kind}）`);
        return sendJson(res, 200, r);
      }
      if (route === 'GET /api/douyin-whale/config') {
        return sendJson(res, 200, { ok: true, config: readConfig(paths) });
      }
      if (route === 'POST /api/douyin-whale/config') {
        const body = await readBody(req);
        const patch = sanitizeConfigPatch(body);
        if (!patch) return sendJson(res, 400, { ok: false, error: '没有可识别的配置字段' });
        const next = applyConfigPatch(patch, paths);
        log(`面板更新配置：${JSON.stringify(patch)}`);
        return sendJson(res, 200, { ok: true, config: next });
      }
      if (route === 'POST /api/douyin-whale/mood/poke') {
        // 唯一的情绪写入口：面板「摸摸头」；桌宠气泡立刻反馈，不受播报限流
        const cfg = readConfig(paths);
        const mood = applyMoodEvent({ file: paths.mood, event: 'poke', cfg });
        void petNotify({ text: '唔…被摸头了', home: paths.home, cfg, force: true });
        log('面板摸摸头');
        return sendJson(res, 200, { ok: true, mood });
      }
      if (route === 'POST /api/douyin-whale/scheduler/start') {
        if (!zcodeAvailable()) {
          return sendJson(res, 400, {
            ok: false,
            zcode_available: false,
            error: '没有找到 ZCode CLI：独立调度器需要本地 ZCode；DSH 插件模式请用值班大脑',
          });
        }
        const r = startScheduler();
        log(`面板请求启动调度器：${r.ok ? '已发起' : r.error}`);
        return sendJson(res, r.ok ? 200 : 500, r);
      }
      if (route === 'POST /api/douyin-whale/scheduler/stop') {
        const r = stopScheduler();
        log(`面板请求停止调度器：${r.ok ? '已停止' : r.output}`);
        return sendJson(res, 200, r);
      }
      if (route === 'POST /api/douyin-whale/duty/selftest') {
        // 只拉值班会话，不投任务、不发私信；用来在没有抖音登录时验证
        // agents.get/resume/create 这条链在真宿主里是否通。
        const r = typeof dutyProbe === 'function' ? await dutyProbe() : null;
        if (!r) {
          return sendJson(res, 400, {
            ok: false,
            error: '值班大脑未启用（whaleEnabled=false 或宿主没有 agents）',
          });
        }
        log(`面板测试值班会话：${r.ok ? '就绪' : r.error}`);
        return sendJson(res, r.ok ? 200 : 500, r);
      }
      return sendJson(res, 404, { ok: false, error: `unknown ${route}` });
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: String(e?.message ?? e) });
    }
  };
}
