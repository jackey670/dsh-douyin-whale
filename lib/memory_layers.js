/**
 * lib/memory_layers.js —— 四层记忆的文件存储、索引与检索（Phase 1）。
 *
 * 设计见 docs/MEMORY-LAYERS.md。这一版只做：
 *   · 迁移：现有 dm-*.json 的 80 条消息 + 两本日记 → episodes；
 *   · 存储：profile.json / episodes.jsonl / arcs.json / index.json / meta.json；
 *   · 检索：字符二元组倒排 + 相关性/新近度/重要度/情绪强度打分；
 *   · 注入：buildMemoryContext 产出有字数预算的提示词块。
 *
 * 固化（模型抽取新事实）和会话轮换在 Phase 2，不在本模块里。
 * 原文是唯一真相：摘要只做导航，evidence 必须来自原文。
 */
import fs from 'node:fs';
import path from 'node:path';

import { loadDmMemory, safeKey } from '../scheduler/memory.mjs';
import { acquireMemoryLock } from './memory_lock.js';

export const MEMORY_VERSION = 1;
export const MEMORY_FILES = {
  profile: 'profile.json',
  episodes: 'episodes.jsonl',
  arcs: 'arcs.json',
  index: 'index.json',
  meta: 'meta.json',
  links: 'links.jsonl',
  traces: 'traces.jsonl',
};

const DAY_MS = 86_400_000;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const nowIso = (now = new Date()) => new Date(now).toISOString();

/** 归一化匹配键（空白/标点全剥掉）。memory_consolidate 从这里 import 同一把尺子，
 *  实体「互相包含即同一实体」的合并规则和删除黑名单都靠它，两边不能各写各的。 */
const PUNCT = /[\s\u0000-\u001f，。！？；：、"'“”‘’（）()\[\]【】…—\-·]/g;
export const normalizeMatch = (s) => String(s || '').toLowerCase().replace(PUNCT, '').trim();

export function memoryPaths(home) {
  const dir = path.join(home, 'memory');
  return {
    dir,
    profile: path.join(dir, MEMORY_FILES.profile),
    episodes: path.join(dir, MEMORY_FILES.episodes),
    arcs: path.join(dir, MEMORY_FILES.arcs),
    index: path.join(dir, MEMORY_FILES.index),
    meta: path.join(dir, MEMORY_FILES.meta),
    links: path.join(dir, MEMORY_FILES.links),
    traces: path.join(dir, MEMORY_FILES.traces),
  };
}

function readJson(file, fallback) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return raw && typeof raw === 'object' ? raw : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(obj, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
}

function readJsonl(file) {
  try {
    return fs.readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        try { return JSON.parse(line); } catch { return null; }
      })
      .filter((row) => row && typeof row === 'object' && row.id);
  } catch {
    return [];
  }
}

function writeJsonl(file, rows) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  const body = rows.length ? `${rows.map((r) => JSON.stringify(r)).join('\n')}\n` : '';
  fs.writeFileSync(tmp, body, 'utf8');
  fs.renameSync(tmp, file);
}

/** 中文按字符二元组切，英文/数字按词切；不引入分词依赖。 */
/** 分词的虚词过滤：语气/结构助词出现在任何位置都丢（「机的」「的哈」这类
 *  跨词边界二元组是负例误召的主因）；疑问/指代类虚词二元组整词丢。
 *  只过滤检索用的 token，不改原文。 */
const PARTICLE_CHARS = new Set([...'的了呢吧啊呀哦嘛']);
const FUNCTION_BIGRAMS = new Set([
  '怎么', '什么', '如何', '为什', '哪些', '哪个', '多少', '是否',
  '我们', '你们', '他们', '她们', '它们', '这个', '那个', '这些', '那些',
  '可以', '一下', '一点', '觉得', '知道', '时候',
]);

export function tokenize(text) {
  const out = new Set();
  const s = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
  for (const m of s.matchAll(/[a-z0-9][a-z0-9_+-]*/g)) {
    if (m[0].length >= 2) out.add(m[0]);
  }
  for (const m of s.matchAll(/[\u4e00-\u9fff]+/g)) {
    const run = m[0];
    if (run.length === 1) {
      if (!PARTICLE_CHARS.has(run)) out.add(run);
    }
    for (let i = 0; i < run.length - 1; i += 1) {
      const bg = run.slice(i, i + 2);
      if (PARTICLE_CHARS.has(bg[0]) || PARTICLE_CHARS.has(bg[1])) continue;
      if (FUNCTION_BIGRAMS.has(bg)) continue;
      out.add(bg);
    }
  }
  return [...out].slice(0, 400);
}

function episodeTokens(ep) {
  const parts = [ep.summary, (ep.tags || []).join(' ')];
  for (const e of ep.evidence || []) parts.push(e?.quote || '');
  return tokenize(parts.join(' '));
}

/** 倒排索引：term → [episode id]；可从 episodes 全量重建。 */
export function buildIndex(episodes, now = new Date()) {
  const terms = {};
  for (const ep of episodes || []) {
    for (const t of episodeTokens(ep)) {
      if (!terms[t]) terms[t] = [];
      terms[t].push(ep.id);
    }
  }
  return {
    version: MEMORY_VERSION,
    builtAt: nowIso(now),
    docCount: (episodes || []).length,
    terms,
  };
}

/** 查询命中度：idf 加权命中做饱和（0–1），避免长问句里的虚词把分数摊薄。 */
export function searchIndex(index, query) {
  const q = tokenize(query);
  if (!q.length || !index?.terms) return [];
  const total = Math.max(1, Number(index.docCount) || 1);
  const idf = (t) => Math.log(1 + total / Math.max(1, (index.terms[t] || []).length));
  const scores = new Map();
  for (const t of q) {
    const w = idf(t);
    for (const id of index.terms[t] || []) {
      scores.set(id, (scores.get(id) || 0) + w);
    }
  }
  // 只按「命中的词」计分并饱和：命中一个稀有词（魔方）比命中三个虚词更有用。
  // 若按整个问句的 idf 总和做分母，长问句会被没命中的词稀释，近期寒暄反而排前面。
  return [...scores.entries()]
    .map(([id, s]) => ({ id, relevance: s / (s + 2) }))
    .sort((a, b) => b.relevance - a.relevance);
}

/**
 * 选情节：有 query 时按相关性+新近度+重要度+情绪；无 query 时偏新近度和重要度。
 * 同一 tag 最多占 2 条，避免一个话题刷屏。
 */
export function selectEpisodes({
  episodes = [], index = null, query = '', now = new Date(), limit = 4,
  includePrivate = false,
} = {}) {
  const hasQuery = tokenize(query).length > 0;
  const rel = new Map(searchIndex(index, query).map((x) => [x.id, x.relevance]));
  const scored = [];
  for (const ep of episodes) {
    if (!ep?.summary) continue;
    if (!includePrivate && ep.visibility === 'private') continue;
    const at = Date.parse(ep.ts || '') || now.getTime();
    const days = Math.max(0, (now.getTime() - at) / DAY_MS);
    const recency = Math.exp(-days / 30);
    const importance = clamp(Number(ep.importance) || 2, 1, 5) / 5;
    const affect = clamp(Math.abs(Number(ep.valence) || 0), 0, 2) / 2;
    const relevance = rel.get(ep.id) || 0;
    const score = hasQuery
      ? 0.45 * relevance + 0.25 * recency + 0.2 * importance + 0.1 * affect
      : 0.55 * recency + 0.35 * importance + 0.1 * affect;
    if (hasQuery && relevance <= 0) continue;
    scored.push({ ep, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const out = [];
  const tagCount = new Map();
  for (const { ep } of scored) {
    if (out.length >= limit) break;
    const tags = ep.tags || [];
    if (tags.some((t) => (tagCount.get(t) || 0) >= 2)) continue;
    out.push(ep);
    for (const t of tags) tagCount.set(t, (tagCount.get(t) || 0) + 1);
  }
  return out;
}

function fmtDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '??';
  return `${d.getMonth() + 1}/${String(d.getDate()).padStart(2, '0')}`;
}

function oneLine(s, max = 120) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function formatEpisode(ep) {
  const summary = oneLine(ep.summary, 120);
  let line = `・${fmtDate(ep.ts)} ${summary}`;
  const quote = oneLine(ep.evidence?.[0]?.quote, 40);
  if (quote && !summary.includes(quote.slice(0, 8))) line += `（「${quote}」）`;
  return line;
}

/** 把当天的私信按天分组，规则摘要（不调模型），evidence 保留原话。 */
function chatEpisodes(dm, now) {
  const groups = new Map();
  for (const m of dm?.messages || []) {
    const at = Date.parse(m.at || '') || now.getTime();
    const d = new Date(at);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ...m, _at: at });
  }
  const out = [];
  let i = 0;
  for (const [date, msgs] of groups) {
    i += 1;
    const them = msgs.filter((m) => m.from === 'them');
    const last = them.at(-1) || msgs.at(-1);
    const summary = `聊天 ${msgs.length} 句，最后：${oneLine(last?.text, 90)}`;
    const evidence = msgs.slice(-3)
      .map((m) => ({
        source: 'dm',
        quote: oneLine(m.text, 80),
        at: new Date(m._at).toISOString(),
      }))
      .filter((e) => e.quote);
    out.push({
      id: `ep_${date.replace(/-/g, '')}_${String(i).padStart(2, '0')}`,
      ts: new Date(msgs[0]._at).toISOString(),
      kind: 'chat',
      summary: oneLine(summary, 120),
      evidence,
      tags: ['私信'],
      importance: 2,
      valence: 0,
      visibility: 'public',
      source_ref: 'dm',
      last_used_at: '',
      uses: 0,
    });
  }
  return out;
}

/** 两本日记按 `## ` 小节转 episode；私人日记只在本机索引。 */
function diaryEpisodes(home, now) {
  const files = [
    ['whale-diary.md', 'pub', '日记'],
    ['whale-diary-private.md', 'priv', '私人日记'],
  ];
  const out = [];
  for (const [file, tag, label] of files) {
    let text = '';
    try { text = fs.readFileSync(path.join(home, file), 'utf8'); } catch { continue; }
    const sections = text.split(/^## /m).slice(1);
    let i = 0;
    for (const sec of sections) {
      const nl = sec.indexOf('\n');
      const head = (nl >= 0 ? sec.slice(0, nl) : sec).trim();
      const body = (nl >= 0 ? sec.slice(nl + 1) : '').trim();
      if (!head || !body) continue;
      i += 1;
      const dateMatch = head.match(/(\d{4}-\d{2}-\d{2})/);
      const date = dateMatch ? dateMatch[1] : nowIso(now).slice(0, 10);
      const first = body.split(/\n/).map((s) => s.trim()).find(Boolean) || body;
      out.push({
        id: `ep_${date.replace(/-/g, '')}_${tag}${String(i).padStart(2, '0')}`,
        ts: `${date}T12:00:00`,
        kind: 'diary',
        summary: oneLine(first, 120),
        evidence: [{ source: 'diary', quote: oneLine(body, 80) }],
        tags: [label],
        importance: 3,
        valence: 0,
        visibility: tag === 'priv' ? 'private' : 'public',
        source_ref: file,
        last_used_at: '',
        uses: 0,
      });
    }
  }
  return out;
}

/**
 * 一次性迁移：dm 消息 + 两本日记 → episodes；facts → profile。
 * 幂等：meta.migratedAt 存在就直接返回。
 */
export function migrateMemoryLayers({ home, nick = '', log = () => {}, now = new Date() } = {}) {
  const paths = memoryPaths(home);
  const existing = readJson(paths.meta, null);
  if (existing?.migratedAt) {
    return { ok: true, skipped: true, meta: existing };
  }
  const dm = nick ? loadDmMemory(home, nick) : null;
  const episodes = [
    ...chatEpisodes(dm, now),
    ...diaryEpisodes(home, now),
  ];
  const facts = (dm?.facts || []).slice(0, 20).map((text, i) => ({
    id: `f_${String(i + 1).padStart(3, '0')}`,
    text: oneLine(text, 80),
    category: 'fact',
    confidence: 0.8,
    first_seen: nowIso(now).slice(0, 10),
    last_seen: nowIso(now).slice(0, 10),
    evidence_ids: [],
    pinned: false,
    superseded_by: '',
  }));
  const profile = {
    version: MEMORY_VERSION,
    updatedAt: nowIso(now),
    facts,
    relationship: { stage: '', milestones: [] },
  };
  const arcs = { version: MEMORY_VERSION, updatedAt: nowIso(now), arcs: [] };
  const index = buildIndex(episodes, now);
  const meta = {
    version: MEMORY_VERSION,
    migratedAt: nowIso(now),
    lastConsolidatedAt: nowIso(now),   // 迁移只负责历史；Phase 2 从这里开始吃新素材
    lastConsolidateAttemptAt: '',
    source: {
      dmMessages: dm?.messages?.length || 0,
      diaryEpisodes: episodes.filter((e) => e.kind === 'diary').length,
    },
  };
  writeJson(paths.profile, profile);
  writeJsonl(paths.episodes, episodes);
  writeJson(paths.arcs, arcs);
  writeJson(paths.index, index);
  writeJson(paths.meta, meta);
  log(`[memory] 迁移完成：${episodes.length} 条情节，${facts.length} 条事实`);
  return { ok: true, skipped: false, episodes: episodes.length, facts: facts.length, meta };
}

/** 首次使用前确保迁移跑过；失败不挡回复。 */
export function ensureMemoryLayers({ home, nick = '', log = () => {}, now = new Date() } = {}) {
  const paths = memoryPaths(home);
  const meta = readJson(paths.meta, null);
  if (meta?.migratedAt) {
    // 迁移时没写固化基线：用迁移时间兜底，Phase 2 只处理迁移之后的新素材
    if (!meta.lastConsolidatedAt) {
      meta.lastConsolidatedAt = meta.migratedAt;
      writeJson(paths.meta, meta);
    }
    return { ok: true, migrated: false, meta };
  }
  try {
    const r = migrateMemoryLayers({ home, nick, log, now });
    return { ok: true, migrated: true, meta: r.meta };
  } catch (e) {
    log(`[memory] 迁移失败（不影响回复）: ${e?.message ?? e}`);
    return { ok: false, migrated: false, error: String(e?.message ?? e) };
  }
}

/** 读整个记忆库（Phase 2 固化用）。 */
export function readMemoryStore(home) {
  const paths = memoryPaths(home);
  return {
    paths,
    profile: readJson(paths.profile, {
      version: MEMORY_VERSION,
      facts: [],
      pending: [],
      relationship: { stage: '', milestones: [] },
    }),
    episodes: readJsonl(paths.episodes),
    arcs: readJson(paths.arcs, { version: MEMORY_VERSION, arcs: [] }),
    meta: readJson(paths.meta, null),
  };
}

/** 原子写整个记忆库并重建索引。 */
export function writeMemoryStore(home, { profile, episodes, arcs, meta }, now = new Date()) {
  const paths = memoryPaths(home);
  const index = buildIndex(episodes, now);
  writeJson(paths.profile, profile);
  writeJsonl(paths.episodes, episodes);
  writeJson(paths.arcs, arcs);
  writeJson(paths.index, index);
  writeJson(paths.meta, meta);
  return { paths, index };
}

/** 只更新 meta（固化失败/尝试时间用），不动其它文件。 */
export function writeMeta(home, meta) {
  writeJson(memoryPaths(home).meta, meta);
}

/**
 * 图扩散召回：从本轮已选中的情节出发，沿 co_recall 共现边找「文本检索看不见、
 * 但实际总被一起想起」的邻居。只读 links.jsonl，不建图——related/topic 这类
 * 结构边 BM25 本来就能覆盖，扩散只补「学出来的」那一半；没有共现数据时
 * 返回空，行为与不开扩散完全一致。
 */
export function expandByLinks({
  home, seeds = [], episodes = [], usedIds = [], includePrivate = false, max = 2,
} = {}) {
  const cap = Math.max(1, Math.min(3, Math.round(Number(max) || 2)));
  const seedIds = new Set(seeds.map((e) => e?.id).filter(Boolean));
  if (!seedIds.size) return [];
  const skip = new Set([...usedIds, ...seedIds]);
  const byId = new Map((episodes || []).map((e) => [e.id, e]));
  const hit = new Map();
  for (const l of readMemoryLinks(home)) {
    if (l?.kind !== 'co_recall') continue;
    const other = seedIds.has(l.a) ? l.b : seedIds.has(l.b) ? l.a : null;
    if (!other || skip.has(other)) continue;
    const ep = byId.get(other);
    if (!ep?.summary) continue;
    if (!includePrivate && ep.visibility === 'private') continue;
    const cur = hit.get(other) || { ep, w: 0, seeds: 0 };
    cur.w = Math.max(cur.w, Number(l.w) || 0.2);
    cur.seeds += 1;
    hit.set(other, cur);
  }
  return [...hit.values()]
    .sort((a, b) => b.seeds - a.seeds || b.w - a.w || (a.ep.id < b.ep.id ? -1 : 1))
    .slice(0, cap)
    .map(({ ep }) => ({ ...ep, viaLink: true }));
}

/**
 * 生成提示词里的长期记忆块。预算按字符算（中文约 1.6 字/token）。
 * 档案优先，其次关系里程碑，最后相关回忆；放不下就截断，不硬塞。
 */
export function buildMemoryContext({
  home, nick = '', query = '', budgetChars = 1000, now = new Date(), limit = 4,
  includePrivate = false, expand = null,
} = {}) {
  const paths = memoryPaths(home);
  try {
    ensureMemoryLayers({ home, nick, now });
  } catch { /* 迁移失败也继续用已有文件 */ }

  const profile = readJson(paths.profile, { facts: [], relationship: {} });
  const episodes = readJsonl(paths.episodes);
  const index = readJson(paths.index, null) || buildIndex(episodes, now);
  const arcsDoc = readJson(paths.arcs, { arcs: [] });
  const arcList = (Array.isArray(arcsDoc.arcs) ? arcsDoc.arcs : [])
    .filter((a) => a && a.title && a.summary && !a.deleted
      && (includePrivate || a.visibility !== 'private'))
    .sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0))
    .slice(0, 2);
  const facts = (Array.isArray(profile.facts) ? profile.facts : [])
    .filter((f) => f && f.text && !f.superseded_by && !f.deleted
      && (includePrivate || f.visibility !== 'private'))
    .sort((a, b) => (Number(b.pinned) || 0) - (Number(a.pinned) || 0)
      || (Number(b.confidence) || 0) - (Number(a.confidence) || 0))
    .slice(0, 8);
  const milestones = (profile.relationship?.milestones || [])
    .filter((m) => m?.text)
    .slice(-2);
  const usedBase = selectEpisodes({ episodes, index, query, now, limit, includePrivate });
  let expanded = [];
  if (expand && usedBase.length) {
    try {
      expanded = expandByLinks({
        home,
        seeds: usedBase,
        episodes,
        includePrivate,
        max: Number(expand?.max) || 2,
      });
    } catch { /* 扩散失败不影响主召回 */ }
  }
  const used = [...usedBase, ...expanded];

  const sections = [];
  if (facts.length) {
    sections.push({ title: '【主人档案】', lines: facts.map((f) => `・${oneLine(f.text, 80)}`) });
  }
  if (milestones.length) {
    sections.push({
      title: '【我们之间】',
      lines: milestones.map((m) => `・${fmtDate(m.at)} ${oneLine(m.text, 80)}`),
    });
  }
  if (arcList.length) {
    sections.push({
      title: '【最近这几周】',
      lines: arcList.map((a) => `・${oneLine(a.period, 24)} ${oneLine(a.title, 16)}：${oneLine(a.summary, 80)}`),
    });
  }
  if (used.length) {
    sections.push({
      title: '【相关回忆】',
      lines: usedBase.map(formatEpisode)
        .concat(expanded.map((e) => `${formatEpisode(e)}（联想到）`)),
    });
  }

  const out = [];
  let chars = 0;
  for (const sec of sections) {
    if (chars + sec.title.length + 2 > budgetChars) break;
    out.push(sec.title);
    chars += sec.title.length + 1;
    for (const line of sec.lines) {
      if (chars + line.length + 1 > budgetChars) break;
      out.push(line);
      chars += line.length + 1;
    }
    out.push('');
    chars += 1;
  }
  const text = out.join('\n').trim();
  return {
    text,
    used: used.map((e) => e.id),
    stats: {
      profile: facts.length,
      arcs: arcList.length,
      episodes: episodes.length,
      used: used.length,
      expanded: expanded.length,
      chars,
    },
  };
}

/** 把长期记忆块挂到 dmContext 上；读取失败返回原 mem。 */
export function withMemoryLayers({
  home, nick = '', query = '', mem = null, log = () => {}, budgetChars = 1000,
  includePrivate = false, record = false, trigger = 'prompt', expand = null,
} = {}) {
  try {
    const ctx = buildMemoryContext({ home, nick, query, budgetChars, includePrivate, expand });
    if (!ctx.text) return mem;
    if (ctx.used.length) {
      log(`[memory] 注入 ${ctx.used.length} 条情节（${ctx.stats.chars} 字）`
        + (ctx.stats.expanded ? `，扩散补 ${ctx.stats.expanded} 条` : ''));
    }
    if (record && ctx.used.length) {
      try {
        recordRecall({ home, ids: ctx.used, trigger });
      } catch (e) {
        log(`[memory] 回忆轨迹写入失败（不影响回复）: ${e?.message ?? e}`);
      }
    }
    return { ...(mem || {}), layers: ctx.text, layersMeta: ctx.stats, layersUsed: ctx.used };
  } catch (e) {
    log(`[memory] 分层记忆读取失败（不影响回复）: ${e?.message ?? e}`);
    return mem;
  }
}

/** 面板/状态用的只读统计，不触发迁移。 */
export function memoryLayersStats(home) {
  const paths = memoryPaths(home);
  const profile = readJson(paths.profile, { facts: [], pending: [] });
  const episodes = readJsonl(paths.episodes);
  const arcs = readJson(paths.arcs, { arcs: [] });
  const index = readJson(paths.index, null);
  const meta = readJson(paths.meta, null);
  let bytes = 0;
  for (const f of [paths.profile, paths.episodes, paths.arcs, paths.index, paths.meta]) {
    try { bytes += fs.statSync(f).size; } catch { /* 文件还没生成 */ }
  }
  return {
    version: MEMORY_VERSION,
    profile: (profile.facts || []).filter((f) => f && !f.superseded_by && !f.deleted).length,
    pending: (profile.pending || []).length,
    episodes: episodes.length,
    arcs: (arcs.arcs || []).length,
    terms: index ? Object.keys(index.terms || {}).length : 0,
    migratedAt: meta?.migratedAt || '',
    lastConsolidatedAt: meta?.lastConsolidatedAt || '',
    lastConsolidation: meta?.lastConsolidation || null,
    bytes,
  };
}

/** 文本相似度（二元组 Jaccard），用于偏好初始化去重。 */
function similarText(a, b) {
  const A = new Set(tokenize(a));
  const B = new Set(tokenize(b));
  if (!A.size || !B.size) return false;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter += 1;
  return inter / (A.size + B.size - inter) >= 0.8;
}

const publicFact = (f) => ({
  id: f.id,
  text: oneLine(f.text, 120),
  category: f.category || 'fact',
  confidence: Number(f.confidence) || 0,
  pinned: Boolean(f.pinned),
  private: f.visibility === 'private',
  source: f.source || 'consolidate',
  first_seen: f.first_seen || '',
  last_seen: f.last_seen || '',
});

const publicEpisode = (e) => ({
  id: e.id,
  ts: e.ts || '',
  kind: e.kind || 'chat',
  summary: oneLine(e.summary, 120),
  tags: (e.tags || []).slice(0, 3),
  importance: Number(e.importance) || 2,
  private: e.visibility === 'private',
});

const publicArc = (a) => ({
  id: a.id,
  period: oneLine(a.period, 24),
  title: oneLine(a.title, 24),
  summary: oneLine(a.summary, 120),
  episodeCount: Array.isArray(a.episode_ids) ? a.episode_ids.length : 0,
  private: a.visibility === 'private',
});

/**
 * 面板「看原话」：单条情节详情（含 evidence 引文）。
 * 这是唯一返回原话的出口（overview/search 仍只给摘要）；私人条目默认不给。
 */
export function memoryEpisodeDetail({ home, id, includePrivate = false } = {}) {
  if (!id) return { ok: false, reason: 'missing-id' };
  const store = readMemoryStore(home);
  const ep = (store.episodes || []).find((e) => e && e.id === id);
  if (!ep) return { ok: false, reason: 'not-found' };
  if (ep.visibility === 'private' && !includePrivate) return { ok: false, reason: 'private' };
  return {
    ok: true,
    episode: {
      id: ep.id,
      ts: ep.ts || '',
      kind: ep.kind || 'chat',
      summary: oneLine(ep.summary, 160),
      tags: (ep.tags || []).slice(0, 5),
      importance: Number(ep.importance) || 2,
      valence: Number(ep.valence) || 0,
      private: ep.visibility === 'private',
      source_ref: oneLine(ep.source_ref || '', 80),
      evidence: (Array.isArray(ep.evidence) ? ep.evidence : []).slice(0, 6).map((ev) => ({
        source: String(ev?.source || ''),
        quote: oneLine(ev?.quote, 120),
        at: String(ev?.at || ''),
      })),
    },
  };
}

/**
 * 记忆体检：只读诊断，帮面板发现「数据烂了」的情况。
 * 检查：长期未更新的事实 / 疑似重复事实 / 无引文情节 / 叙事线断引用 /
 *      检索索引失配 / 待确认积压。只返回计数 + 少量样例（短文本），不改数据。
 */
export function memoryHealth({
  home, now = new Date(), staleDays = 90, staleLimit = 8, dupLimit = 5,
} = {}) {
  const paths = memoryPaths(home);
  const profile = readJson(paths.profile, { facts: [], pending: [] });
  const episodes = readJsonl(paths.episodes);
  const arcs = readJson(paths.arcs, { arcs: [] });
  const index = readJson(paths.index, null);
  const facts = (Array.isArray(profile.facts) ? profile.facts : [])
    .filter((f) => f && f.text && !f.superseded_by && !f.deleted);
  const pending = (Array.isArray(profile.pending) ? profile.pending : []).filter((p) => p && p.text);
  const epIds = new Set(episodes.map((e) => e.id));
  const nowMs = now.getTime();
  const ageDays = (iso) => {
    const t = Date.parse(iso || '');
    return Number.isFinite(t) ? (nowMs - t) / DAY_MS : null;
  };

  const stale = facts
    .map((f) => ({ f, days: ageDays(f.last_seen || f.first_seen) }))
    .filter((x) => x.days != null && x.days >= staleDays)
    .sort((a, b) => b.days - a.days)
    .map(({ f, days }) => ({
      id: f.id,
      text: oneLine(f.text, 60),
      days: Math.floor(days),
      pinned: Boolean(f.pinned),
      private: f.visibility === 'private',
    }));

  const dups = [];
  for (let i = 0; i < facts.length; i += 1) {
    for (let j = i + 1; j < facts.length; j += 1) {
      if (facts[i].pinned && facts[j].pinned) continue;   // 都置顶的保留，不动
      if (similarText(facts[i].text, facts[j].text)) {
        dups.push({ a: publicFact(facts[i]), b: publicFact(facts[j]) });
      }
    }
  }

  const noEvidence = episodes.filter((e) => !Array.isArray(e.evidence) || !e.evidence.length);
  const arcRefs = [];
  for (const a of arcs.arcs || []) {
    const missing = (a?.episode_ids || []).filter((id) => !epIds.has(id));
    if (missing.length) {
      arcRefs.push({ id: a.id, title: oneLine(a.title, 24), missing: missing.length });
    }
  }

  const latestEpTs = episodes.length
    ? Math.max(...episodes.map((e) => Date.parse(e.ts || '') || 0))
    : 0;
  const indexStale = !index
    || Number(index.docCount) !== episodes.length
    || (latestEpTs > 0 && (Date.parse(index.builtAt || '') || 0) < latestEpTs);
  const pendingOldest = pending.length
    ? Math.max(...pending.map((p) => ageDays(p.first_seen) ?? 0))
    : 0;

  const issues = [
    { key: 'staleFacts', label: '长期未更新的事实', count: stale.length, sample: stale.slice(0, staleLimit) },
    { key: 'duplicateFacts', label: '疑似重复事实', count: dups.length, sample: dups.slice(0, dupLimit) },
    {
      key: 'episodesNoEvidence',
      label: '没有引文的情节',
      count: noEvidence.length,
      sample: noEvidence.slice(0, 5).map((e) => ({ id: e.id, summary: oneLine(e.summary, 60) })),
    },
    { key: 'arcBrokenRefs', label: '叙事线引用已删除情节', count: arcRefs.length, sample: arcRefs.slice(0, 5) },
    { key: 'indexStale', label: '检索索引失配', count: indexStale ? 1 : 0, sample: [] },
    {
      key: 'pendingBacklog',
      label: '待确认积压',
      count: pending.length,
      detail: pendingOldest ? `最老 ${Math.floor(pendingOldest)} 天` : '',
    },
  ];
  return {
    ok: true,
    issues,
    totals: {
      facts: facts.length,
      pending: pending.length,
      episodes: episodes.length,
      arcs: (arcs.arcs || []).length,
    },
    staleDays,
  };
}

/** 重建检索索引：只重算 index.json（由剧情重建），不动事实/情节内容。 */
export function rebuildMemoryIndex({ home, now = new Date() } = {}) {
  const store = readMemoryStore(home);
  writeMemoryStore(home, {
    profile: store.profile,
    episodes: store.episodes,
    arcs: store.arcs,
    meta: store.meta || {},
  }, now);
  return { ok: true, ...memoryLayersStats(home) };
}

/** 读共现边。不能用 readJsonl：它靠 `row.id` 过滤损坏行，
 *  而边没有 id（主键是 a+b），用它会把整个文件读成空。 */
export function readMemoryLinks(home) {
  const file = memoryPaths(home).links;
  try {
    return fs.readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => { try { return JSON.parse(line); } catch { return null; } })
      .filter((l) => l && typeof l === 'object' && l.a && l.b);
  } catch {
    return [];
  }
}

/** 读最近的回忆轨迹（只含 id，不含正文），新的在前。 */
export function readRecallTraces({ home, limit = 20 } = {}) {
  const rows = readJsonl(memoryPaths(home).traces);
  const max = Math.max(1, Math.min(200, Number(limit) || 20));
  return rows.slice(-max).reverse();
}

/**
 * 记录一次「想起」：强化被注入的情节、给同轮出现的记忆加共现边、写一条轨迹。
 *
 * · 强化：`uses++` / `last_used_at=now`，星图亮度与后续排序会用到；
 * · 共现：同轮 2–6 条两两 +0.05，封顶 0.8（类似 Hebbian，越一起想越连得紧）；
 * · 轨迹：`traces.jsonl` 只存 id + 触发来源，不存任何正文。
 *
 * 只做增量文件写。 episodes.jsonl 和固化/反思共用一把单写者锁：
 * 固化持有锁期间整库重写，这里不拿锁就写会被旧快照覆盖 → 拿不到锁就
 * 整次跳过（强化只是锦上添花，不该阻塞回复）。
 */
export function recordRecall({
  home, ids = [], trigger = 'prompt', now = new Date(), traceLimit = 2000,
} = {}) {
  const uniq = [...new Set((Array.isArray(ids) ? ids : []).filter(Boolean))].slice(0, 6);
  if (!uniq.length) return { ok: true, reinforced: 0, links: 0, trace: null };
  const paths = memoryPaths(home);

  const release = acquireMemoryLock(home, now);
  if (!release) return { ok: false, reason: 'busy', reinforced: 0, links: 0, trace: null };
  try {
    // 锁内重读：拿锁之前读到的可能已被固化改掉
    const episodes = readJsonl(paths.episodes);
    const wanted = new Set(uniq);
    const present = [];
    let reinforced = 0;
    for (const ep of episodes) {
      if (!wanted.has(ep.id)) continue;
      ep.uses = (Number(ep.uses) || 0) + 1;
      ep.last_used_at = nowIso(now);
      reinforced += 1;
      present.push(ep.id);
    }
    if (reinforced) writeJsonl(paths.episodes, episodes);

    // 共现边只连真实存在的情节：调用方传进来的 id 可能已被删除，
    // 给幽灵节点连边会在星图上画到虚无、在扩散时走到空节点。
    const live = uniq.filter((id) => present.includes(id));
    // 一条都没命中（比如刚被删）：这不是一次真实想起，不写轨迹
    if (!live.length) return { ok: true, reinforced: 0, links: 0, trace: null };
    const byPair = new Map(readMemoryLinks(home).map((l) => [
      l.a < l.b ? `${l.a}|${l.b}` : `${l.b}|${l.a}`, l,
    ]));
    let touched = 0;
    for (let i = 0; i < live.length; i += 1) {
      for (let j = i + 1; j < live.length; j += 1) {
        const [a, b] = live[i] < live[j] ? [live[i], live[j]] : [live[j], live[i]];
        const key = `${a}|${b}`;
        const cur = byPair.get(key);
        if (cur) {
          cur.w = Math.min(0.8, (Number(cur.w) || 0.2) + 0.05);
          cur.updated_at = nowIso(now);
        } else {
          byPair.set(key, {
            a, b, kind: 'co_recall', w: 0.2,
            created_at: nowIso(now), updated_at: nowIso(now),
          });
        }
        touched += 1;
      }
    }
    if (touched) writeJsonl(paths.links, [...byPair.values()].slice(-5000));

    // 轨迹：只存 id + 触发来源，不存任何正文。同样只记真实存在的
    const trace = {
      id: `tr_${now.getTime().toString(36)}`,
      at: nowIso(now),
      trigger: String(trigger || 'prompt').slice(0, 20),
      ids: live,
    };
    const traces = readJsonl(paths.traces);
    traces.push(trace);
    writeJsonl(paths.traces, traces.slice(-Math.max(100, Math.min(5000, Number(traceLimit) || 2000))));
    return { ok: true, reinforced, links: touched, trace };
  } finally {
    release();
  }
}

/**
 * 面板「记忆」卡的数据：统计 + 置顶/高置信事实 + 待确认 + 最近情节。
 * 只返回摘要与日期，不返回 evidence 原话；私人条目带 private 标记。
 */
export function memoryOverview({ home, limit = 5 } = {}) {
  const store = readMemoryStore(home);
  const facts = (store.profile?.facts || [])
    .filter((f) => f && f.text && !f.superseded_by && !f.deleted)
    .sort((a, b) => (Number(b.pinned) || 0) - (Number(a.pinned) || 0)
      || (Number(b.confidence) || 0) - (Number(a.confidence) || 0))
    .slice(0, 8)
    .map(publicFact);
  const pending = (store.profile?.pending || [])
    .filter((f) => f && f.text)
    .slice(0, 20)                     // 与固化保留上限（20 条）对齐，别让 11–20 条永远不可见
    .map(publicFact);
  const episodes = [...(store.episodes || [])]
    .sort((a, b) => (Date.parse(b.ts || '') || 0) - (Date.parse(a.ts || '') || 0))
    .slice(0, Math.max(1, Math.min(20, Number(limit) || 5)))
    .map(publicEpisode);
  const arcs = [...(store.arcs?.arcs || [])]
    .filter((a) => a && a.title && a.summary && !a.deleted)
    .sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0))
    .slice(0, 3)
    .map(publicArc);
  const entities = (store.profile?.entities || [])
    .filter((e) => e && e.name)
    .sort((a, b) => (Date.parse(b.last_seen || '') || 0) - (Date.parse(a.last_seen || '') || 0))
    .slice(0, 6)
    .map((e) => ({
      id: e.id || '',
      name: e.name,
      kind: e.kind || 'topic',
      last_seen: e.last_seen || '',
      private: e.visibility === 'private',
    }));
  return {
    stats: memoryLayersStats(home),
    facts,
    pending,
    episodes,
    arcs,
    entities,
    lastConsolidation: store.meta?.lastConsolidation || null,
  };
}

/**
 * 本机搜索：事实按词覆盖率，情节走倒排索引；默认不返回私人条目。
 * 只返回摘要/日期/分数，不返回 evidence 原文。
 */
export function searchMemory({ home, q = '', limit = 8, includePrivate = false } = {}) {
  const paths = memoryPaths(home);
  const profile = readJson(paths.profile, { facts: [], pending: [] });
  const episodes = readJsonl(paths.episodes);
  const index = readJson(paths.index, null) || buildIndex(episodes);
  const query = oneLine(q, 60);
  const qTokens = new Set(tokenize(query));
  const max = Math.max(1, Math.min(20, Number(limit) || 8));

  const facts = (profile.facts || [])
    .filter((f) => f && f.text && !f.superseded_by && !f.deleted
      && (includePrivate || f.visibility !== 'private'))
    .map((f) => {
      if (!qTokens.size) return { f, score: 0 };
      const ft = new Set(tokenize(f.text));
      let inter = 0;
      for (const t of qTokens) if (ft.has(t)) inter += 1;
      return { f, score: inter / qTokens.size };
    })
    .filter((x) => !qTokens.size || x.score > 0)
    .sort((a, b) => b.score - a.score
      || (Number(b.f.pinned) || 0) - (Number(a.f.pinned) || 0)
      || (Number(b.f.confidence) || 0) - (Number(a.f.confidence) || 0))
    .slice(0, 6)
    .map(({ f, score }) => ({ ...publicFact(f), score }));

  const rel = new Map(searchIndex(index, query).map((x) => [x.id, x.relevance]));
  const eps = episodes
    .filter((e) => e && e.summary && (includePrivate || e.visibility !== 'private'))
    .map((e) => ({
      e,
      score: qTokens.size ? (rel.get(e.id) || 0) : (Date.parse(e.ts || '') || 0),
    }))
    .filter((x) => !qTokens.size || x.score > 0)
    .sort((a, b) => b.score - a.score
      || (Number(b.e.importance) || 0) - (Number(a.e.importance) || 0))
    .slice(0, max)
    .map(({ e, score }) => ({ ...publicEpisode(e), score: qTokens.size ? score : 0 }));

  return { query, facts, episodes: eps };
}

/** 置顶/取消置顶一条事实；找不到或已删除返回 null。 */
export function pinMemoryFact({ home, id, pinned = true, now = new Date() } = {}) {
  const store = readMemoryStore(home);
  const facts = store.profile?.facts;
  if (!Array.isArray(facts)) return null;
  const f = facts.find((x) => x && x.id === id && !x.deleted);
  if (!f) return null;
  f.pinned = Boolean(pinned);
  f.updatedAt = nowIso(now);
  store.profile.updatedAt = nowIso(now);
  writeMemoryStore(home, {
    profile: store.profile,
    episodes: store.episodes,
    arcs: store.arcs,
    meta: store.meta || {},
  }, now);
  return publicFact(f);
}

/**
 * 删除一条记忆：事实软删（保留记录便于排障），情节从 jsonl 移除并重建索引。
 * 私信/日记原文不动。
 */
export function deleteMemoryItem({ home, id, now = new Date() } = {}) {
  const store = readMemoryStore(home);
  const stamp = nowIso(now);
  let kind = '';
  if (String(id || '').startsWith('f_')) {
    const f = (store.profile?.facts || []).find((x) => x && x.id === id && !x.deleted);
    if (!f) return null;
    f.deleted = true;
    f.deletedAt = stamp;
    kind = 'fact';
  } else if (String(id || '').startsWith('e_')) {
    // 实体：硬删 + 名字进黑名单，固化下轮再抽到同名（或互相包含）也不再收录。
    const list = Array.isArray(store.profile?.entities) ? store.profile.entities : [];
    const hit = list.find((x) => x && x.id === id);
    if (!hit) return null;
    store.profile.entities = list.filter((x) => x !== hit);
    const key = normalizeMatch(hit.name);
    const banned = Array.isArray(store.profile.entityDeleted) ? store.profile.entityDeleted : [];
    if (key && !banned.includes(key)) banned.push(key);
    store.profile.entityDeleted = banned.slice(-50);
    kind = 'entity';
  } else {
    const before = store.episodes || [];
    const after = before.filter((e) => e && e.id !== id);
    if (after.length === before.length) return null;
    store.episodes = after;
    kind = 'episode';
  }
  store.profile.updatedAt = stamp;
  writeMemoryStore(home, {
    profile: store.profile,
    episodes: store.episodes,
    arcs: store.arcs,
    meta: store.meta || {},
  }, now);
  return { ok: true, kind, id };
}

/** 单条待确认的落地逻辑（accept 时写进 profile.facts）；不改 pending 数组本身。 */
function applyPendingResolution(profile, item, action, now) {
  if (action !== 'accept') return null;
  const facts = Array.isArray(profile.facts) ? profile.facts : [];
  const dup = facts.find((f) => f && f.text && !f.deleted && similarText(f.text, item.text));
  if (dup) {
    dup.last_seen = nowIso(now).slice(0, 10);
    dup.confidence = Math.max(Number(dup.confidence) || 0, 0.8);
    return publicFact(dup);
  }
  let newId = item.id.replace(/^p_/, 'f_');
  for (let n = 2; facts.some((f) => f && f.id === newId); n += 1) {
    newId = `${item.id.replace(/^p_/, 'f_')}_${n}`;
  }
  const fact = {
    id: newId,
    text: item.text,
    category: item.category || 'fact',
    confidence: Math.max(0.8, Number(item.confidence) || 0.8),
    first_seen: item.first_seen || nowIso(now).slice(0, 10),
    last_seen: nowIso(now).slice(0, 10),
    evidence: item.evidence || '',
    evidence_ids: [],
    pinned: false,
    superseded_by: '',
    visibility: item.visibility || 'public',
    source: 'pending',
  };
  facts.push(fact);
  profile.facts = facts;
  return publicFact(fact);
}

/** 待确认事实：accept 进档案（confidence 提到 0.8），dismiss 丢弃。 */
export function resolvePendingFact({ home, id, action, now = new Date() } = {}) {
  if (action !== 'accept' && action !== 'dismiss') return null;
  const store = readMemoryStore(home);
  const profile = store.profile || {};
  const pending = Array.isArray(profile.pending) ? profile.pending : [];
  const idx = pending.findIndex((x) => x && x.id === id);
  if (idx < 0) return null;
  const [item] = pending.splice(idx, 1);
  profile.pending = pending;
  const accepted = applyPendingResolution(profile, item, action, now);
  profile.updatedAt = nowIso(now);
  writeMemoryStore(home, {
    profile,
    episodes: store.episodes,
    arcs: store.arcs,
    meta: store.meta || {},
  }, now);
  return { ok: true, action, fact: accepted };
}

/**
 * 批量版的 resolvePendingFact：一次读、一次写（单条版每条都整库重写，
 * 20 条 = 20 次全量写 + 索引重建）。未知 id 进 missing，其余照常生效。
 */
export function resolvePendingFacts({ home, ids = [], action, now = new Date() } = {}) {
  if (action !== 'accept' && action !== 'dismiss') return null;
  const wanted = (Array.isArray(ids) ? ids : [])
    .filter((x) => typeof x === 'string' && x.trim())
    .slice(0, 20);
  if (!wanted.length) return null;
  const store = readMemoryStore(home);
  const profile = store.profile || {};
  const pending = Array.isArray(profile.pending) ? profile.pending : [];
  const resolved = [];
  const missing = [];
  for (const id of wanted) {
    const idx = pending.findIndex((x) => x && x.id === id);
    if (idx < 0) { missing.push(id); continue; }
    const [item] = pending.splice(idx, 1);
    resolved.push({ id, fact: applyPendingResolution(profile, item, action, now) });
  }
  if (resolved.length) {
    profile.pending = pending;
    profile.updatedAt = nowIso(now);
    writeMemoryStore(home, {
      profile,
      episodes: store.episodes,
      arcs: store.arcs,
      meta: store.meta || {},
    }, now);
  }
  return { ok: true, action, resolved, missing };
}

/**
 * 把配置里的喜好/雷点初始化成置顶事实（出处是主人配置，不算模型编造）。
 * 幂等：已有相同事实（Jaccard ≥0.8）就跳过；没有改动不写盘。
 */
export function seedPreferenceFacts({ home, cfg = {}, now = new Date() } = {}) {
  const store = readMemoryStore(home);
  if (!store.meta?.migratedAt) return { ok: false, added: 0, reason: 'not-migrated' };
  const profile = store.profile || {};
  const facts = Array.isArray(profile.facts) ? profile.facts : [];
  const pending = Array.isArray(profile.pending) ? profile.pending : [];
  const wanted = [];
  const likes = Array.isArray(cfg?.preferences?.like) ? cfg.preferences.like : [];
  const dislikes = Array.isArray(cfg?.preferences?.dislike) ? cfg.preferences.dislike : [];
  for (const item of likes) {
    const text = oneLine(`主人喜欢${item}`, 80);
    if (text.length > 4) wanted.push({ text, category: 'preference' });
  }
  for (const item of dislikes) {
    const text = oneLine(`主人不喜欢${item}`, 80);
    if (text.length > 5) wanted.push({ text, category: 'boundary' });
  }
  const stamp = nowIso(now).slice(0, 10);
  let added = 0;
  for (const w of wanted) {
    const dup = [...facts, ...pending].some((f) => f && f.text && !f.deleted
      && similarText(f.text, w.text));
    if (dup) continue;
    facts.push({
      id: `f_cfg_${stamp.replace(/-/g, '')}_${String(added + 1).padStart(2, '0')}`,
      text: w.text,
      category: w.category,
      confidence: 1,
      first_seen: stamp,
      last_seen: stamp,
      evidence: '主人配置',
      evidence_ids: [],
      pinned: true,
      superseded_by: '',
      visibility: 'public',
      source: 'config',
    });
    added += 1;
  }
  if (!added) return { ok: true, added: 0 };
  profile.facts = facts;
  profile.updatedAt = nowIso(now);
  writeMemoryStore(home, {
    profile,
    episodes: store.episodes,
    arcs: store.arcs,
    meta: store.meta,
  }, now);
  return { ok: true, added };
}
