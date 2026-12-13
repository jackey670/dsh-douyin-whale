/**
 * dsh-douyin-whale —— 浏览器半端（设置里的一页，中文名「大肥鱼刷抖音」）
 * ============================================================================
 * 结构对齐 dsh-douyin-scroll 的做法：
 *   · 整个面板包在 Boundary（error boundary）里 —— 任何子组件抛错只显示
 *     「这页出错了 + 重试」，不会再整块消失。
 *   · 数据一律来自 /api/douyin-whale/*，**只读运行时状态**；写操作仅限
 *     改配置和启停调度器。面板不提供绕过发送闸的发消息入口。
 *   · CSS 用宿主的设计令牌（--dsw-alias-*），深浅色自动跟随。
 *
 * ⭐ PANEL_BUILD：每次改完 client.js 就 +1，面板右上角 v1.5.1·b<N> 用来
 *   排「浏览器还在用缓存」的障。版本号必须和 package.json 一致 ——
 *   tools/release-audit.mjs 会机械核对，别让它漂。
 * ============================================================================
 */
window.__ModuleLoader__.load({
  id: 'dsh-douyin-whale',
  factory: (require) => {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback, useRef } = React;

    const API = '/api/douyin-whale';
    const PANEL_BUILD = 40;

    const asJson = async (res) => {
      if (res.ok) return res.json();
      const why =
        res.status === 401 ? '（未登录 / 没权限）' :
        res.status === 403 ? '（被宿主拦了）' :
        res.status === 404 ? '（宿主没有挂上 /api/douyin-whale 路由）' : '';
      throw new Error('HTTP ' + res.status + why);
    };
    const jget = async (p) => asJson(await fetch(API + p, { credentials: 'same-origin' }));
    const jpost = async (p, body) => asJson(await fetch(API + p, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
    }));
    const jdel = async (p) => asJson(await fetch(API + p, {
      method: 'DELETE', credentials: 'same-origin',
    }));

    const CSS = `
[data-dy2-page]{display:flex;flex-direction:column;gap:14px;padding:4px 2px 12px;max-width:680px;font-size:13px;}
[data-dy2-card]{display:flex;flex-direction:column;gap:10px;padding:14px;border-radius:12px;
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));
  background:var(--dsw-alias-bg-overlay,rgba(128,128,128,.06));}
[data-dy2-title]{font-size:13px;font-weight:600;display:flex;align-items:center;gap:8px;}
[data-dy2-sub]{font-size:11px;line-height:17px;color:var(--dsw-alias-label-tertiary,#9aa0a6);}
[data-dy2-row]{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
[data-dy2-grow]{flex:1;min-width:0;}
[data-dy2-btn]{padding:7px 13px;border-radius:8px;font-size:12px;cursor:pointer;font-family:inherit;
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));
  background:var(--dsw-alias-bg-overlay,rgba(128,128,128,.14));color:inherit;}
[data-dy2-btn]:hover:not([disabled]){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.24));}
[data-dy2-btn][data-primary]{background:#3b82f6;border-color:#3b82f6;color:#fff;}
[data-dy2-btn][data-danger]{border-color:#ef4444;color:#ef4444;}
[data-dy2-btn][disabled]{opacity:.5;cursor:default;}
[data-dy2-input]{width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;font-size:12px;
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));
  background:var(--dsw-alias-bg-overlay,rgba(128,128,128,.12));color:inherit;font-family:inherit;}
[data-dy2-form]{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px 16px;}
[data-dy2-grouphead]{padding-top:2px;}
[data-dy2-grouplabel]{font-size:12px;font-weight:600;line-height:18px;
  color:var(--dsw-alias-label-secondary,#b9bfc7);border-left:2px solid #3b82f6;padding-left:8px;}
[data-dy2-field]{display:flex;flex-direction:column;gap:6px;min-width:0;}
[data-dy2-field][data-wide]{grid-column:1/-1;}
[data-dy2-label]{font-size:12px;font-weight:500;line-height:18px;color:var(--dsw-alias-label-secondary,#b9bfc7);}
[data-dy2-control]{display:flex;align-items:center;gap:8px;min-width:0;}
[data-dy2-control] [data-dy2-input]{flex:1;min-width:0;}
[data-dy2-unit]{font-size:12px;color:var(--dsw-alias-label-tertiary,#9aa0a6);white-space:nowrap;}
[data-dy2-hint]{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#9aa0a6);}
[data-dy2-switch]{display:flex;align-items:flex-start;gap:10px;cursor:pointer;}
[data-dy2-switch] input{width:16px;height:16px;margin:1px 0 0;accent-color:#3b82f6;cursor:pointer;flex:none;}
[data-dy2-actions]{display:flex;justify-content:flex-end;gap:8px;}
@media (max-width:560px){[data-dy2-form]{grid-template-columns:1fr;}}
[data-dy2-kv]{display:flex;gap:6px;font-size:12px;line-height:20px;flex-wrap:wrap;}
[data-dy2-k]{color:var(--dsw-alias-label-secondary,#b9bfc7);min-width:72px;}
[data-dy2-stats]{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px 16px;}
[data-dy2-stat]{display:flex;flex-direction:column;gap:2px;min-width:0;}
[data-dy2-stat] [data-dy2-k]{min-width:0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#9aa0a6);}
[data-dy2-v]{font-size:14px;line-height:20px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
/* 宿主默认给 settings.section 画齿轮图标；用鲸鱼换掉。用后代选择器——
   2.0.24 起图标裹了一层 wrapper，直接子选择器会漏掉，齿轮和鲸鱼同时出现。
   wrapper 本身也要藏（空壳仍占宽度 + flex gap，鲸鱼和文字之间会留大白）。 */
[data-dy2-nav] svg,[data-dy2-nav] img,[data-dy2-nav] [data-icon]{display:none !important;}
[data-dy2-nav] :has(> svg),[data-dy2-nav] :has(> img){display:none !important;}
[data-dy2-nav]::before{content:'🐳';width:16px;height:16px;flex:none;
  display:inline-flex;align-items:center;justify-content:center;
  font-size:14px;line-height:1;overflow:hidden;}
@media (max-width:560px){[data-dy2-stats]{grid-template-columns:repeat(2,minmax(0,1fr));}}
[data-dy2-badge]{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:999px;font-size:11px;
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));}
[data-dy2-badge]::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor;flex:none;}
[data-dy2-badge="data-ok"]{color:#4ade80;background:rgba(34,197,94,.13);border-color:rgba(34,197,94,.4);}
[data-dy2-badge="data-warn"]{color:#fbbf24;background:rgba(245,158,11,.13);border-color:rgba(245,158,11,.4);}
[data-dy2-badge="data-err"]{color:#f87171;background:rgba(239,68,68,.13);border-color:rgba(239,68,68,.4);}
[data-dy2-log]{max-height:240px;overflow:auto;font-family:ui-monospace,Consolas,monospace;
  font-size:11px;line-height:16px;padding:8px;border-radius:8px;
  background:var(--dsw-alias-bg-overlay,rgba(0,0,0,.18));white-space:pre-wrap;word-break:break-all;}
[data-dy2-item]{display:flex;gap:8px;align-items:flex-start;padding:7px 9px;border-radius:8px;
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.08));}
[data-dy2-item="pending"]{border-left:3px solid #3b82f6;background:rgba(59,130,246,.07);}
[data-dy2-item="failed"]{border-left:3px solid #ef4444;background:rgba(239,68,68,.06);}
[data-dy2-item="done"]{opacity:.55;}
[data-dy2-alert]{padding:10px 12px;border-radius:8px;font-size:12px;line-height:18px;
  background:rgba(239,68,68,.12);border:1px solid rgba(239,68,68,.35);color:#fca5a5;}
[data-dy2-seg]{display:inline-flex;padding:3px;border-radius:8px;gap:2px;
  background:var(--dsw-alias-bg-overlay,rgba(128,128,128,.14));}
[data-dy2-seg] button{border:none;background:transparent;padding:5px 12px;border-radius:6px;
  font-size:12px;color:var(--dsw-alias-label-secondary,#b9bfc7);cursor:pointer;font-family:inherit;}
[data-dy2-seg] button[aria-pressed="true"]{background:rgba(255,255,255,.14);color:inherit;font-weight:600;}
[data-dy2-empty]{font-size:12px;color:var(--dsw-alias-label-tertiary,#9aa0a6);padding:6px 2px;}
[data-dy2-moodbars]{display:flex;flex-direction:column;gap:7px;}
[data-dy2-moodrow]{display:flex;align-items:center;gap:10px;font-size:12px;}
[data-dy2-moodk]{width:36px;flex:none;color:var(--dsw-alias-label-secondary,#b9bfc7);}
[data-dy2-track]{flex:1;height:8px;border-radius:999px;overflow:hidden;
  background:var(--dsw-alias-bg-overlay,rgba(128,128,128,.18));}
[data-dy2-fill]{height:100%;border-radius:999px;transition:width .3s ease;}
[data-dy2-moodv]{width:30px;flex:none;text-align:right;font-variant-numeric:tabular-nums;
  color:var(--dsw-alias-label-tertiary,#9aa0a6);}
[data-dy2-textarea]{min-height:104px;resize:vertical;line-height:1.55;}
[data-dy2-search]{display:flex;gap:8px;align-items:center;flex-wrap:wrap;}
[data-dy2-search] [data-dy2-input]{flex:1;min-width:180px;}
[data-dy2-memlist]{display:flex;flex-direction:column;gap:6px;}
[data-dy2-item] [data-dy2-btn]{padding:4px 9px;font-size:11px;flex:none;}
[data-dy2-quote-block]{margin-top:6px;padding:6px 9px;border-left:2px solid var(--dsw-alias-border-strong,rgba(128,128,128,.45));
  border-radius:4px;background:var(--dsw-alias-bg-secondary,rgba(128,128,128,.07));}
[data-dy2-quote]{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary,#b6bac0);margin:2px 0;}
[data-dy2-star]{position:relative;height:420px;border-radius:12px;overflow:hidden;
  background:radial-gradient(ellipse at 50% 45%,rgba(56,189,248,.10),rgba(2,6,23,.55) 58%,rgba(2,6,23,.9));
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.08));}
[data-dy2-star][data-full="1"]{height:min(72vh,680px);
  background:radial-gradient(ellipse at 50% 45%,rgba(56,189,248,.14),rgba(2,6,23,0) 62%),#020617;}
[data-dy2-star] canvas{display:block;width:100%;height:100%;touch-action:none;cursor:grab;}
[data-dy2-star] canvas:active{cursor:grabbing;}
[data-dy2-star-hud]{position:absolute;left:10px;top:8px;display:flex;gap:12px;align-items:center;
  flex-wrap:wrap;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#9aa0a6);
  pointer-events:none;z-index:2;}
[data-dy2-star-legend]{display:inline-flex;align-items:center;gap:5px;}
[data-dy2-star-dot]{width:7px;height:7px;border-radius:50%;display:inline-block;}
[data-dy2-star-exit]{position:absolute;right:10px;top:8px;z-index:3;}
[data-dy2-star-detail]{position:absolute;left:12px;bottom:12px;z-index:2;
  width:min(400px,calc(100% - 24px));max-height:56%;overflow:auto;
  padding:10px 12px;border-radius:10px;
  background:rgba(2,6,23,.78);border:1px solid rgba(148,163,184,.28);backdrop-filter:blur(6px);
  box-shadow:0 4px 16px rgba(0,0,0,.4);}
[data-dy2-star-detail] [data-dy2-kv]{color:#e2e8f0;}
[data-dy2-star-detail] [data-dy2-sub]{color:#94a3b8;}
[data-dy2-detail-text]{font-size:12px;line-height:1.55;word-break:break-word;color:#e2e8f0;
  margin-top:4px;}
[data-dy2-detail-sub]{font-size:11px;line-height:16px;color:#94a3b8;word-break:break-word;
  min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
[data-dy2-star-hint]{position:absolute;right:10px;bottom:8px;z-index:1;font-size:10px;
  color:rgba(148,163,184,.55);pointer-events:none;}
[data-dy2-memrow]{display:flex;align-items:center;gap:8px;width:100%;padding:6px 9px;
  border-radius:8px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.08));
  background:none;font:inherit;color:inherit;text-align:left;cursor:pointer;}
[data-dy2-memrow]:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.18));}
[data-dy2-memrow-text]{flex:1;min-width:0;font-size:12px;line-height:18px;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
[data-dy2-memrow-when]{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary,#9aa0a6);}
/* 大肥鱼主页（main 插槽）：不是设置页的一部分，自己控制版心 */
[data-dy2-home]{display:flex;flex-direction:column;gap:14px;padding:22px 20px 40px;
  width:100%;max-width:760px;margin:0 auto;box-sizing:border-box;font-size:13px;}
[data-dy2-home-quote]{font-size:13px;line-height:1.7;color:var(--dsw-alias-label-secondary,#b9bfc7);
  border-left:2px solid rgba(59,130,246,.5);padding-left:10px;}
[data-dy2-home-quote] [data-dy2-sub]{display:block;margin-bottom:2px;}
/* 主页登录提示：只在真过期/未登录/等待扫码时出现 */
[data-dy2-login]{border-color:rgba(245,158,11,.45);}
[data-dy2-login-qr]{display:block;width:180px;height:180px;margin-top:8px;border-radius:8px;background:#fff;}
[data-dy2-act]{display:flex;gap:10px;align-items:baseline;padding:5px 8px;border-radius:6px;
  font-size:12px;line-height:20px;}
[data-dy2-act]:nth-child(odd){background:rgba(128,128,128,.05);}
[data-dy2-act-when]{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary,#9aa0a6);
  font-variant-numeric:tabular-nums;}
[data-dy2-act-text]{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
[data-dy2-chain]{margin-top:6px;display:flex;flex-direction:column;gap:2px;}
[data-dy2-chain-item]{display:flex;gap:8px;align-items:baseline;text-align:left;width:100%;
  background:none;border:0;color:#cbd5e1;font:inherit;font-size:11px;line-height:1.5;
  padding:2px 4px;border-radius:4px;cursor:pointer;}
[data-dy2-chain-item]:hover{background:rgba(148,163,184,.14);}
[data-dy2-chain-hop]{flex:none;min-width:34px;font-size:9px;color:#fbbf24;opacity:.85;}
`;

    /* ── 错误边界：面板任何一块抛错，都只塌这一页 ─────────────────────── */
    class Boundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { err: null };
      }
      static getDerivedStateFromError(err) { return { err }; }
      render() {
        if (!this.state.err) return this.props.children;
        return h('div', { 'data-dy2-card': '' },
          h('div', { 'data-dy2-title': '' }, '这页出错了'),
          h('div', { 'data-dy2-sub': '' },
            String(this.state.err?.message ?? this.state.err)),
          h('div', { 'data-dy2-row': '' },
            h('button', {
              'data-dy2-btn': '',
              onClick: () => this.setState({ err: null }),
            }, '重试')));
      }
    }

    const fmtAgo = (sec) => {
      if (sec === null || sec === undefined) return '—';
      if (sec < 60) return `${sec} 秒前`;
      if (sec < 3600) return `${Math.floor(sec / 60)} 分钟前`;
      return `${Math.floor(sec / 3600)} 小时前`;
    };
    const fmtWhen = (iso) => {
      if (!iso) return '—';
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? String(iso) :
        `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };

    /* ── 记忆星图 ───────────────────────────────────────────────────────
       纯 canvas 3D：轨道相机 + 透视投影 + 光晕精灵，不引第三方库。
       数据由 /memory/graph 下发；这里只负责摆位、画、点选。 */
    const STAR_TYPE = {
      self: { label: '自我', color: '#f8fafc' },
      owner: { label: '主人', color: '#fda4af' },
      trait: { label: '性格', color: '#a78bfa' },
      mood: { label: '心情', color: '#f9a8d4' },
      fact: { label: '事实', color: '#fbbf24' },
      episode: { label: '情节', color: '#5eead4' },
      arc: { label: '叙事线', color: '#c084fc' },
      milestone: { label: '里程碑', color: '#f0abfc' },
      entity: { label: '实体', color: '#4ade80' },
      topic: { label: '主题', color: '#38bdf8' },
    };
    // 联想链里的「经由哪种边想起」，面板只显示中文
    const VIA_KIND = {
      core: '核心', co_recall: '一起想起', evidence: '同一场', part_of: '同一段叙事',
      about: '同话题', related: '内容相近', supersedes: '更新版',
    };
    const STAR_EDGE = {
      core: '#f5d0a9', about: '#38bdf8', evidence: '#fbbf24',
      part_of: '#c084fc', related: '#64748b', supersedes: '#ef4444', co_recall: '#fb923c',
    };
    const starHash = (s) => {
      let x = 2166136261;
      for (let i = 0; i < String(s).length; i += 1) {
        x ^= String(s).charCodeAt(i);
        x = Math.imul(x, 16777619);
      }
      return x >>> 0;
    };
    const starRand = (seed) => {
      let s = seed >>> 0;
      return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
      };
    };
    const hexRgba = (hex, a) => {
      const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
      if (!m) return `rgba(148,163,184,${a})`;
      const n = parseInt(m[1], 16);
      return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
    };
    const starSprites = new Map();
    const starSprite = (color) => {
      if (starSprites.has(color)) return starSprites.get(color);
      const c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      const g = c.getContext('2d');
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(255,255,255,.95)');
      grad.addColorStop(0.22, color);
      grad.addColorStop(0.55, hexRgba(color, 0.32));
      grad.addColorStop(1, hexRgba(color, 0));
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      starSprites.set(color, c);
      return c;
    };

    /** 轨道布局：按类型分层，情节按主标签聚成星座；时间布局把 x 换成时间轴。 */
    const starLayout = (nodes, mode) => {
      const pos = new Map();
      const rand = starRand(20261126);
      const put = (id, x, y, z) => pos.set(id, { x, y, z });
      const list = (type) => nodes.filter((n) => n.type === type);
      put('self', 0, 0, 0);
      put('owner', 0.16, 0.1, 0.08);
      const ring = (arr, r, tilt = 0.38) => arr.forEach((n, i) => {
        const a = (i / Math.max(1, arr.length)) * Math.PI * 2 + rand() * 0.12;
        put(n.id, r * Math.cos(a), Math.sin(a) * r * tilt, r * Math.sin(a));
      });

      if (mode === 'time') {
        const times = nodes
          .map((n) => Date.parse(n.ts || ''))
          .filter((t) => Number.isFinite(t));
        const min = times.length ? Math.min(...times) : 0;
        const max = times.length ? Math.max(...times) : min + 1;
        const span = Math.max(1, max - min);
        for (const n of nodes) {
          const t = Date.parse(n.ts || '');
          const x = Number.isFinite(t) ? ((t - min) / span) * 2.5 - 1.25 : -1.42;
          put(n.id,
            x,
            ((starHash(`${n.id}y`) % 1000) / 1000 - 0.5) * 0.9,
            ((starHash(`${n.id}z`) % 1000) / 1000 - 0.5) * 0.9);
        }
        return pos;
      }

      const tagCount = new Map();
      for (const n of list('episode')) {
        for (const t of n.tags || []) tagCount.set(t, (tagCount.get(t) || 0) + 1);
      }
      const tagAngle = new Map(
        [...tagCount.keys()].sort().map((t, i) => [t, 0.6 + i * 2.39996]),
      );
      const angleOf = (tag) => {
        if (!tagAngle.has(tag)) tagAngle.set(tag, rand() * Math.PI * 2);
        return tagAngle.get(tag);
      };
      ring(list('trait'), 0.42, 0.5);
      ring(list('fact'), 0.78, 0.36);
      ring(list('arc'), 1.02, 0.3);
      ring(list('topic'), 1.24, 0.34);
      for (const n of list('episode')) {
        const tags = [...(n.tags || [])].sort((a, b) => (tagCount.get(b) || 0) - (tagCount.get(a) || 0));
        const base = tags.length ? angleOf(tags[0]) : rand() * Math.PI * 2;
        const a = base + (((starHash(n.id) % 1000) / 1000) - 0.5) * 0.55;
        const r = 1.45 + ((starHash(`${n.id}r`) % 1000) / 1000) * 0.55;
        const y = (((starHash(`${n.id}y`) % 1000) / 1000) - 0.5) * 0.72;
        put(n.id, r * Math.cos(a), y, r * Math.sin(a));
      }
      return pos;
    };

    function StarMap({ graph, layout, full, onToggleFull, trace }) {
      const canvasRef = useRef(null);
      const wrapRef = useRef(null);
      const engineRef = useRef(null);
      const pickRef = useRef(null);
      const selectedRef = useRef(null);
      const [selected, setSelected] = useState(null);
      const [evidence, setEvidence] = useState(null);
      const [evBusy, setEvBusy] = useState(false);
      const [think, setThink] = useState(null);      // 思维链 { chain: [] }
      const [thinkBusy, setThinkBusy] = useState(false);

      const pick = useCallback(async (node, keepThink = false) => {
        setSelected(node);
        setEvidence(null);
        if (!keepThink) setThink(null);
        if (!node || node.type !== 'episode') return;
        setEvBusy(true);
        try {
          const j = await jget(`/memory/episode?id=${encodeURIComponent(node.id)}`
            + `&private=${node.private ? 1 : 0}`);
          if (j.ok) setEvidence(j.episode);
          else setEvidence({ error: j.error || '这条原话打不开' });
        } catch (e) {
          setEvidence({ error: String(e?.message ?? e) });
        } finally {
          setEvBusy(false);
        }
      }, []);
      pickRef.current = pick;
      selectedRef.current = selected?.id || null;

      const loadThink = useCallback(async (node) => {
        if (!node) return;
        setThinkBusy(true);
        try {
          const j = await jget(`/memory/think?seed=${encodeURIComponent(node.id)}&limit=10`
            + `&private=${graph?.stats?.includePrivate ? 1 : 0}`);
          setThink(j);
        } catch (e) {
          setThink({ error: String(e?.message ?? e) });
        } finally {
          setThinkBusy(false);
        }
      }, [graph]);

      useEffect(() => {
        const canvas = canvasRef.current;
        const wrap = wrapRef.current;
        if (!canvas || !wrap || !graph?.nodes?.length) return undefined;
        const ctx = canvas.getContext('2d');
        if (!ctx) return undefined;
        const nodes = graph.nodes;
        const edges = graph.edges || [];
        const pos = starLayout(nodes, layout);
        const cam = { yaw: 0.62, pitch: 0.3, zoom: 1 };
        const bg = Array.from({ length: 150 }, () => ({
          x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.4,
          p: Math.random() * Math.PI * 2,
        }));
        let W = 600; let H = 420; let dpr = 1;
        let raf = 0; let last = 0;
        let hovered = null;
        let traceIds = new Set();
        let traceSeq = [];    // 思维链回放顺序（轨迹 ids 原序）
        let traceStart = 0;   // 回放开始时刻（performance.now）
        let selectedId = selectedRef.current;
        let dragging = false; let moved = 0; let lx = 0; let ly = 0;
        const screen = new Map();

        const fit = () => {
          const rect = wrap.getBoundingClientRect();
          W = Math.max(240, Math.round(rect.width));
          H = Math.max(220, Math.round(rect.height));
          dpr = Math.min(2, window.devicePixelRatio || 1);
          canvas.width = Math.round(W * dpr);
          canvas.height = Math.round(H * dpr);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        };

        const project = (p) => {
          const cy = Math.cos(cam.yaw); const sy = Math.sin(cam.yaw);
          let x = p.x * cy - p.z * sy;
          let z = p.x * sy + p.z * cy;
          const cp = Math.cos(cam.pitch); const sp = Math.sin(cam.pitch);
          const y = p.y * cp - z * sp;
          z = p.y * sp + z * cp;
          const depth = z + 3.4;
          if (depth <= 0.25) return null;
          const scale = Math.min(W, H) * 0.52 * cam.zoom * (1.9 / depth);
          return { x: W / 2 + x * scale, y: H / 2 + y * scale, depth, scale };
        };

        const nearest = (mx, my) => {
          let best = null; let bestD = Infinity;
          for (const n of nodes) {
            const s = screen.get(n.id);
            if (!s) continue;
            const d = Math.hypot(s.x - mx, s.y - my);
            if (d < (s.hit || 10) && d < bestD) { best = n; bestD = d; }
          }
          return best;
        };

        const draw = (t) => {
          ctx.clearRect(0, 0, W, H);
          for (const s of bg) {
            const a = 0.12 + 0.16 * (0.5 + 0.5 * Math.sin(t / 1400 + s.p));
            ctx.fillStyle = `rgba(190,215,255,${a})`;
            ctx.fillRect(s.x * W, s.y * H, s.r, s.r);
          }
          const proj = new Map();
          for (const n of nodes) {
            const p = pos.get(n.id);
            const q = p ? project(p) : null;
            if (q) proj.set(n.id, q);
          }
          // 回放：每 600ms 点亮一颗星，边要两端都亮了才出现；走完保持全亮
          const played = traceSeq.length
            ? Math.min(traceSeq.length, Math.floor((t - traceStart) / 600) + 1)
            : 0;
          const litIds = new Set(traceSeq.slice(0, played));
          for (const e of edges) {
            const A = proj.get(e.a); const B = proj.get(e.b);
            if (!A || !B) continue;
            const linked = selectedId && (e.a === selectedId || e.b === selectedId);
            const inTrace = litIds.size > 0 && litIds.has(e.a) && litIds.has(e.b);
            let alpha = (0.07 + 0.18 * (Number(e.w) || 0.5)) * Math.min(1, 2.6 / Math.max(0.6, (A.depth + B.depth) / 2));
            if (hovered && (e.a === hovered || e.b === hovered)) alpha += 0.22;
            if (selectedId) alpha = linked ? alpha + 0.32 : alpha * 0.3;
            if (inTrace) alpha += 0.22 + 0.12 * Math.sin(t / 300 + e.a.length);
            ctx.strokeStyle = hexRgba(inTrace ? '#fbbf24' : (STAR_EDGE[e.kind] || '#94a3b8'), Math.min(0.9, alpha));
            ctx.lineWidth = inTrace ? 2.1 : linked ? 1.7 : 0.7 + (Number(e.w) || 0.5) * 0.7;
            ctx.setLineDash(e.kind === 'related' && !inTrace ? [3, 5] : []);
            ctx.beginPath();
            ctx.moveTo(A.x, A.y);
            ctx.lineTo(B.x, B.y);
            ctx.stroke();
          }
          ctx.setLineDash([]);
          screen.clear();
          const order = nodes.filter((n) => proj.has(n.id))
            .sort((a, b) => proj.get(b.id).depth - proj.get(a.id).depth);
          ctx.globalCompositeOperation = 'lighter';
          for (const n of order) {
            const q = proj.get(n.id);
            const meta = STAR_TYPE[n.type] || { color: '#94a3b8' };
            const strength = n.state === 'pinned' ? 1 : Math.max(0.12, Number(n.strength) || 0.7);
            const isTrace = litIds.has(n.id);
            let base = n.type === 'self' ? 9
              : n.type === 'owner' ? 7
                : n.type === 'arc' ? 6 + Math.min(5, n.episodeCount || 0)
                  : n.type === 'fact' ? 4.6 + (Number(n.confidence) || 0) * 2.4
                    : n.type === 'episode' ? 3.4 + (Number(n.importance) || 2) * 0.9
                      : n.type === 'trait' ? 3.6
                        : 3.8 + Math.min(8, Number(n.count) || 0) * 0.45;
            base *= Math.min(1.8, 2.7 / q.depth) * cam.zoom;
            const alpha = (0.3 + 0.7 * strength) * (n.private ? 0.55 : 1)
              * Math.min(1, 3.2 / q.depth) * (isTrace ? 1.2 : 1);
            ctx.globalAlpha = Math.min(0.95, alpha);
            const sp = starSprite(meta.color);
            ctx.drawImage(sp, q.x - base * 2.2, q.y - base * 2.2, base * 4.4, base * 4.4);
            ctx.globalAlpha = Math.min(1, alpha + 0.28);
            ctx.fillStyle = meta.color;
            ctx.beginPath();
            ctx.arc(q.x, q.y, Math.max(1.1, base * 0.4), 0, Math.PI * 2);
            ctx.fill();
            if (n.state === 'pinned' || selectedId === n.id || hovered === n.id || isTrace) {
              ctx.globalAlpha = selectedId === n.id ? 0.95 : isTrace ? 0.75 : 0.55;
              ctx.strokeStyle = isTrace ? '#fbbf24' : meta.color;
              ctx.lineWidth = selectedId === n.id ? 1.6 : isTrace ? 1.5 : 1;
              ctx.beginPath();
              ctx.arc(q.x, q.y, base + 3, 0, Math.PI * 2);
              ctx.stroke();
            }
            screen.set(n.id, { ...q, hit: Math.max(11, base + 5) });
          }
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;

          const want = new Set(['self', 'owner']);
          if (selectedId) want.add(selectedId);
          if (hovered) want.add(hovered);
          for (const n of nodes) {
            if (n.type === 'arc' || n.type === 'topic') want.add(n.id);
            else if (cam.zoom > 1.2 && (Number(n.degree) || 0) >= 3) want.add(n.id);
          }
          const prio = (n) => (selectedId === n.id ? 0
            : hovered === n.id ? 1
              : n.type === 'self' ? 2
                : n.type === 'owner' ? 3
                  : n.type === 'arc' ? 4
                    : n.type === 'topic' ? 5 : 6);
          const labels = nodes.filter((n) => want.has(n.id) && proj.has(n.id))
            .sort((a, b) => prio(a) - prio(b) || String(a.id).localeCompare(String(b.id)));
          const placed = [];
          ctx.font = '11px ui-sans-serif,system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
          ctx.textBaseline = 'middle';
          for (const n of labels) {
            const q = proj.get(n.id);
            const text = String(n.label || '');
            if (!text) continue;
            const w = ctx.measureText(text).width;
            const x = Math.min(W - w - 8, Math.max(6, q.x + 8));
            const y = Math.max(12, Math.min(H - 8, q.y - 10));
            const box = { x: x - 4, y: y - 9, w: w + 8, h: 18 };
            const hit = placed.some((b) => box.x < b.x + b.w + 4 && b.x < box.x + box.w + 4
              && box.y < b.y + b.h + 2 && b.y < box.y + box.h + 2);
            if (hit) continue;
            placed.push(box);
            ctx.fillStyle = 'rgba(2,6,23,.62)';
            ctx.fillRect(box.x, box.y, box.w, box.h);
            ctx.fillStyle = selectedId === n.id ? '#f8fafc' : 'rgba(226,232,240,.86)';
            ctx.fillText(text, x, y);
          }

          // 思维链回放进度：还没走完就在左上角挂一个 k/n
          const playedTotal = traceSeq.length
            ? Math.min(traceSeq.length, Math.floor((t - traceStart) / 600) + 1) : 0;
          if (traceSeq.length && playedTotal < traceSeq.length) {
            ctx.globalAlpha = 1;
            ctx.fillStyle = 'rgba(2,6,23,.72)';
            ctx.font = '11px sans-serif';
            const label = `回放 ${playedTotal}/${traceSeq.length}`;
            ctx.fillRect(8, 8, ctx.measureText(label).width + 14, 20);
            ctx.fillStyle = '#fbbf24';
            ctx.fillText(label, 15, 22);
          }
        };

        let drawErrLogged = false;
        const tick = (t) => {
          try {
            if (t - last >= 32) { draw(t); last = t; }
          } catch (err) {
            if (!drawErrLogged) {
              drawErrLogged = true;
              console.error('[star] draw failed', err);
            }
          }
          raf = requestAnimationFrame(tick);
        };

        const onDown = (e) => {
          dragging = true; moved = 0;
          lx = e.clientX; ly = e.clientY;
          try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        };
        const onMove = (e) => {
          const rect = canvas.getBoundingClientRect();
          const mx = e.clientX - rect.left;
          const my = e.clientY - rect.top;
          if (dragging) {
            const dx = e.clientX - lx; const dy = e.clientY - ly;
            moved += Math.abs(dx) + Math.abs(dy);
            cam.yaw += dx * 0.006;
            cam.pitch = Math.max(-1.15, Math.min(1.15, cam.pitch + dy * 0.006));
            lx = e.clientX; ly = e.clientY;
            draw(performance.now());
          } else {
            const n = nearest(mx, my);
            hovered = n?.id || null;
            canvas.style.cursor = n ? 'pointer' : 'grab';
          }
        };
        const onUp = (e) => {
          dragging = false;
        };
        const onClick = (e) => {
          if (moved >= 5) return;
          const rect = canvas.getBoundingClientRect();
          const n = nearest(e.clientX - rect.left, e.clientY - rect.top);
          pickRef.current?.(n || null);
        };
        const onWheel = (e) => {
          // 只在 Ctrl/⌘+滚轮时缩放；裸滚轮留给页面滚动（星图内嵌在设置页里，
          // 劫持滚轮会让页面滚不过去）
          if (!e.ctrlKey && !e.metaKey) return;
          e.preventDefault();
          cam.zoom = Math.max(0.45, Math.min(3.2, cam.zoom * Math.exp(-e.deltaY * 0.0012)));
          draw(performance.now());
        };
        const onDbl = () => { cam.yaw = 0.62; cam.pitch = 0.3; cam.zoom = 1; draw(performance.now()); };
        const onLeave = () => { hovered = null; };

        canvas.addEventListener('pointerdown', onDown);
        canvas.addEventListener('pointermove', onMove);
        canvas.addEventListener('pointerup', onUp);
        canvas.addEventListener('click', onClick);
        canvas.addEventListener('pointerleave', onLeave);
        canvas.addEventListener('wheel', onWheel, { passive: false });
        canvas.addEventListener('dblclick', onDbl);
        const onResize = () => { fit(); draw(performance.now()); };
        const ro = new ResizeObserver(onResize);
        ro.observe(wrap);
        fit();
        draw(performance.now());
        raf = requestAnimationFrame(tick);
        engineRef.current = {
          setSelected: (id) => { selectedId = id || null; },
          playTrace: (ids) => {
            // 思维链逐步回放：从设置时刻起每 600ms 点亮一颗星，走完保持全亮
            traceSeq = Array.isArray(ids) ? ids.filter(Boolean) : [];
            traceIds = new Set(traceSeq);
            traceStart = traceSeq.length ? performance.now() : 0;
            draw(performance.now());
          },
          reset: () => { cam.yaw = 0.62; cam.pitch = 0.3; cam.zoom = 1; },
        };
        return () => {
          cancelAnimationFrame(raf);
          ro.disconnect();
          canvas.removeEventListener('pointerdown', onDown);
          canvas.removeEventListener('pointermove', onMove);
          canvas.removeEventListener('pointerup', onUp);
          canvas.removeEventListener('click', onClick);
          canvas.removeEventListener('pointerleave', onLeave);
          canvas.removeEventListener('wheel', onWheel);
          canvas.removeEventListener('dblclick', onDbl);
          engineRef.current = null;
        };
      }, [graph, layout]);

      useEffect(() => {
        engineRef.current?.setSelected(selected?.id || null);
      }, [selected]);

      useEffect(() => {
        engineRef.current?.playTrace(trace?.ids || []);
      }, [trace]);

      useEffect(() => {
        setSelected(null);
        setEvidence(null);
        setThink(null);
      }, [graph]);

      useEffect(() => {
        if (!full) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') onToggleFull(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [full, onToggleFull]);

      const sel = selected;
      const meta = sel ? (STAR_TYPE[sel.type] || { label: '记忆', color: '#94a3b8' }) : null;
      const quotes = evidence?.evidence || [];
      return h('div', {
        'data-dy2-star': '', 'data-full': full ? '1' : '0', ref: wrapRef,
      },
      h('canvas', { ref: canvasRef }),
      h('div', { 'data-dy2-star-hud': '' },
        Object.entries(STAR_TYPE)
          .filter(([type]) => graph?.stats?.nodes?.[type])
          .map(([type, m]) => h('span', { 'data-dy2-star-legend': '', key: `lg:${type}` },
            h('span', { 'data-dy2-star-dot': '', style: { background: m.color } }), m.label)),
        h('span', {}, `${graph?.nodes?.length ?? 0} 星 · ${graph?.edges?.length ?? 0} 连线`),
        layout === 'time' ? h('span', {}, '时间：左早 → 右近') : null),
      full
        ? h('button', {
          'data-dy2-btn': '', 'data-dy2-star-exit': '', onClick: onToggleFull,
        }, '收起星图')
        : null,
      sel
        ? h('div', { 'data-dy2-star-detail': '' },
          h('div', { 'data-dy2-row': '' },
            h('span', {
              'data-dy2-badge': '',
              style: { color: meta.color, borderColor: hexRgba(meta.color, 0.45) },
            }, meta.label),
            h('span', { 'data-dy2-detail-sub': '' },
              (sel.sub || '')
              + (sel.strength != null && sel.state !== 'pinned'
                ? ` · 强度 ${Math.round(sel.strength * 100)}%` : ''))),
          h('div', { 'data-dy2-detail-text': '' }, sel.detail || sel.label),
          h('div', { 'data-dy2-row': '', style: { marginTop: '6px' } },
            h('button', {
              'data-dy2-btn': '', disabled: thinkBusy, onClick: () => loadThink(sel),
            }, thinkBusy ? '联想中…' : '联想'),
            h('button', {
              'data-dy2-btn': '', onClick: () => { setSelected(null); setEvidence(null); setThink(null); },
            }, '关闭')),
          evBusy ? h('div', { 'data-dy2-sub': '' }, '读原话…') : null,
          evidence?.error ? h('div', { 'data-dy2-sub': '' }, evidence.error) : null,
          quotes.length
            ? h('div', { 'data-dy2-quote-block': '' },
              quotes.slice(0, 6).map((ev, i) => h('div', { 'data-dy2-quote': '', key: `sq:${i}` },
                `「${ev.quote}」`,
                h('span', { 'data-dy2-sub': '' },
                  ` · ${ev.source === 'diary' ? '日记' : ev.source === 'dm' ? '私信' : (ev.source || '来源')}`
                  + (ev.at ? ` · ${fmtWhen(ev.at)}` : '')))))
            : (evidence && !evidence.error
              ? h('div', { 'data-dy2-sub': '' }, '这条没有引文') : null),
          think?.error ? h('div', { 'data-dy2-sub': '' }, think.error) : null,
          think?.chain?.length
            ? h('div', { 'data-dy2-chain': '' },
              h('div', { 'data-dy2-sub': '' },
                `联想链 · ${think.chain.length} 个节点（${think.stats?.hops ?? 2} 跳内，按关联强度）`),
              think.chain.slice(0, 9).map((c) => h('button', {
                'data-dy2-chain-item': '',
                key: `th:${c.id}`,
                title: c.viaKind ? `经由「${VIA_KIND[c.viaKind] || c.viaKind}」想起` : '起点',
                onClick: () => pick(graph.nodes.find((n) => n.id === c.id) || null, true),
              },
              h('span', { 'data-dy2-chain-hop': '' }, c.hop === 0 ? '起点' : `${c.hop} 跳`),
              h('span', {}, c.label))))
            : (think && !think.error
              ? h('div', { 'data-dy2-sub': '' }, '这条附近没有其它记忆') : null))
        : h('div', { 'data-dy2-star-hint': '' }, '拖动旋转 · Ctrl+滚轮缩放 · 点击星星看详情'),
      );
    }

    /* ── 大肥鱼主页（DSH 主面板，侧栏常驻图标点开） ────────────────────
     * 目的：不依赖桌宠也能看见大肥鱼——心情、今天做了什么、最近动态、
     * 此刻的日记。桌宠（dsh-pet）退化成可选的桌面彩蛋，装了就冒气泡，
     * 没装主页照样完整（市场用户大多没有 dsh-pet）。 */
    const moodBar = (label, value, color) => h('div', { 'data-dy2-moodrow': '' },
      h('span', { 'data-dy2-moodk': '' }, label),
      h('div', { 'data-dy2-track': '' },
        h('div', {
          'data-dy2-fill': '',
          style: {
            width: `${Math.max(0, Math.min(100, Number(value) || 0))}%`,
            background: color,
          },
        })),
      h('span', { 'data-dy2-moodv': '' }, Math.round(Number(value) || 0)));

    function WhaleHome() {
      const [st, setSt] = useState(null);
      const [diary, setDiary] = useState('');
      const [diaryWhen, setDiaryWhen] = useState('');
      const [acts, setActs] = useState([]);
      const [login, setLogin] = useState(null);
      const [loginBusy, setLoginBusy] = useState(false);
      const [qrBust, setQrBust] = useState(0);
      const [err, setErr] = useState('');
      const loginAt = useRef(0);
      const load = useCallback(async () => {
        try {
          setSt(await jget('/status'));
          setErr('');
        } catch (e) { setErr(String(e?.message ?? e)); }
        try {
          // bridge 探测要起一次 python；15 秒轮询里没必要每次问，60 秒一次够了。
          if (Date.now() - loginAt.current > 60000) {
            const l = await jget('/login/duty');
            loginAt.current = Date.now();
            if (l?.login) setLogin(l.login);
          }
        } catch { /* 登录状态读不到不影响主页 */ }
        try {
          const d = await jget('/diary');
          setDiary(String(d?.text || ''));
          setDiaryWhen(String(d?.when || ''));
        } catch { /* 日记读不到不影响主页 */ }
        try {
          const lg = await jget('/log?n=80&source=plugin');
          const out = [];
          for (const raw of (lg?.lines ?? [])) {
            const line = String(raw).trim();
            // /log 下发的是已格式化的 "HH:MM:SS [tag] 内容"，把时间拆到左边对齐
            const m = line.match(/^(\d{2}:\d{2}:\d{2})\s+(.*)$/);
            const at = m ? m[1] : '';
            const msg = m ? m[2] : line;
            if (!msg) continue;
            // 过滤掉空转噪音和宿主生命周期事件，只留「大肥鱼做了什么」
            if (/没有待回复|轮换未触发|session 读不到|已确认送达.*剩余/.test(msg)) continue;
            if (/\[(plugin|panel)\/|duty\/timer_started/.test(msg)) continue;
            out.push({ at, msg });
          }
          setActs(out.slice(-7).reverse());
        } catch { /* 日志读不到不影响主页 */ }
      }, []);
      useEffect(() => {
        load();
        const t = setInterval(load, 15000);
        return () => clearInterval(t);
      }, [load]);

      const mood = st?.mood || null;
      const today = st?.today || {};
      const queue = st?.queue || {};
      const gate = st?.gate || {};
      const duty = st?.duty || null;
      const dutyOn = st?.duty_enabled === true;
      const loginPhase = String(login?.phase || '');
      const loginOpen = ['qrcode', 'starting', 'sms_verification', 'sms_code_input',
        'challenge_required'].includes(loginPhase);
      // 只有「真的没法用」才提示登录：没有 cookie / 明确过期或失败。
      // cookie 在、状态机 idle 是常态（抖音服务端不作废，读私信已验证），不打扰。
      const loginBad = Boolean(login) && (
        login.cookiePresent === false || loginPhase === 'expired' || loginPhase === 'failed'
      );
      const showLoginCard = loginBad || loginOpen;
      const loginText = loginPhase === 'qrcode'
        ? '等待扫码：用手机抖音「扫一扫」下面的二维码。'
        : loginPhase === 'starting'
          ? '正在打开专用登录窗口…'
          : loginPhase === 'sms_verification' || loginPhase === 'sms_code_input'
            ? '已进入短信验证，请在登录窗口里完成验证。'
            : loginPhase === 'challenge_required'
              ? '抖音弹了滑块/安全验证，请在登录窗口里手动完成。'
              : loginPhase === 'expired'
                ? '登录已过期，需要重新扫码。'
                : loginPhase === 'failed'
                  ? '上次登录失败，可以重新出二维码再试。'
                  : '本机没有登录 cookie，扫码后才能读私信、搜索和热榜。';
      const startLogin = async () => {
        setLoginBusy(true);
        try {
          const r = await fetch(`${API}/login/duty`, { method: 'POST', credentials: 'same-origin' });
          const d = await asJson(r);
          if (d?.login) setLogin(d.login);
          setQrBust(Date.now());
          loginAt.current = Date.now();
        } catch (e) {
          setErr(String(e?.message ?? e));
        } finally {
          setLoginBusy(false);
        }
      };
      useEffect(() => {
        if (!loginOpen) return undefined;
        // 登录窗口开着时 4 秒问一次，扫完/关窗后卡片自己消失。
        const t = setInterval(async () => {
          try {
            const l = await jget('/login/duty');
            loginAt.current = Date.now();
            if (l?.login) setLogin(l.login);
          } catch { /* 下一轮再试 */ }
        }, 4000);
        return () => clearInterval(t);
      }, [loginOpen]);
      const stat = (k, v) => h('div', { 'data-dy2-stat': '' },
        h('span', { 'data-dy2-k': '' }, k),
        h('span', { 'data-dy2-v': '' }, v));
      return h('div', { 'data-dy2-home': '' },
        h('div', { 'data-dy2-row': '' },
          h('div', { 'data-dy2-title': '', style: { fontSize: '15px' } }, '🐳 大肥鱼'),
          st
            ? (mood?.enabled === false
              ? h('span', { 'data-dy2-badge': 'data-warn' }, '心情关闭')
              : h('span', {
                'data-dy2-badge': mood?.sleeping ? 'data-warn' : 'data-ok',
              }, mood?.label || '—'))
            : null,
          st
            ? (!dutyOn
              ? h('span', { 'data-dy2-badge': 'data-warn' }, '值班未启用')
              : h('span', { 'data-dy2-badge': 'data-ok' },
                duty?.sessionId
                  ? `值班 e${duty?.epoch ?? 1}${duty?.contextWindow
                    ? ` · ${Math.round((Number(duty?.ratio) || 0) * 100)}%` : ' · 就绪'}`
                  : '值班已启用'))
            : null,
          st?.pet?.online
            ? h('span', { 'data-dy2-badge': 'data-ok' }, '桌宠在线')
            : null,
          h('div', { 'data-dy2-grow': '' }),
          h('button', { 'data-dy2-btn': '', onClick: load }, '刷新')),
        err ? h('div', { 'data-dy2-alert': '' }, err) : null,
        showLoginCard
          ? h('div', { 'data-dy2-card': '', 'data-dy2-login': '' },
            h('div', { 'data-dy2-title': '' }, '扫码登录',
              h('span', {
                'data-dy2-badge': loginPhase === 'failed' || loginPhase === 'expired'
                  ? 'data-err' : 'data-warn',
              }, loginOpen ? '等待扫码' : '需要登录')),
            h('div', { 'data-dy2-sub': '' }, loginText),
            h('div', { 'data-dy2-row': '' },
              h('button', {
                'data-dy2-btn': '', 'data-primary': '', disabled: loginBusy,
                onClick: startLogin,
              }, loginBusy ? '正在打开…' : loginOpen ? '重新出二维码' : '出二维码'),
              h('button', { 'data-dy2-btn': '', onClick: load }, '刷新状态')),
            loginOpen && (qrBust || login?.screenshot)
              ? h('img', {
                'data-dy2-login-qr': '',
                src: `${API}/login/duty/qr.png?t=${qrBust || login?.updated_at || ''}`,
                alt: '抖音登录二维码',
              })
              : null,
            login?.note ? h('div', { 'data-dy2-sub': '' }, login.note) : null)
          : null,
        st ? null : h('div', { 'data-dy2-empty': '' }, '加载中…'),
        st
          ? h('div', { 'data-dy2-card': '' },
            h('div', { 'data-dy2-title': '' }, '此刻',
              h('span', { 'data-dy2-sub': '' },
                `上次互动 ${fmtWhen(mood?.lastInteractionAt)}`)),
            mood
              ? h('div', { 'data-dy2-moodbars': '' },
                moodBar('精力', mood.energy, '#22c55e'),
                moodBar('想念', mood.social, '#ec4899'),
                moodBar('无聊', mood.boredom, '#f59e0b'))
              : h('div', { 'data-dy2-empty': '' }, '还没有状态数据'),
            diary ? h('div', { 'data-dy2-home-quote': '' },
              diaryWhen ? h('div', { 'data-dy2-sub': '' }, diaryWhen) : null,
              `「${diary}」`) : null)
          : null,
        st
          ? h('div', { 'data-dy2-card': '' },
            h('div', { 'data-dy2-title': '' }, '今天'),
            h('div', { 'data-dy2-stats': '' },
              stat('已回复', `${today.watches ?? 0} 条`),
              stat('表情', `${today.memes ?? 0} 次`),
              stat('队列', `待回复 ${queue.pending ?? 0} 条`),
              stat('发送闸', (gate.cooldown_remaining_s ?? 0) > 0
                ? `冷却 ${gate.cooldown_remaining_s}s` : '正常'),
              stat('记忆', (st?.memory?.layers?.episodes ?? 0) > 0
                ? `${st.memory.layers.episodes} 情节`
                : '—'),
              stat('主人', st?.owner || '—')))
          : null,
        acts.length
          ? h('div', { 'data-dy2-card': '' },
            h('div', { 'data-dy2-title': '' }, '最近动态'),
            ...acts.map((a, i) => h('div', { 'data-dy2-act': '', key: `act:${i}` },
              h('span', { 'data-dy2-act-when': '' }, a.at || '—'),
              h('span', { 'data-dy2-act-text': '', title: a.msg }, a.msg))))
          : null,
        h('div', { 'data-dy2-sub': '' }, '完整面板（搜索记忆、星图、体检、配置）在 设置 → 大肥鱼刷抖音。'),
      );
    }

    /* ── 主面板 ─────────────────────────────────────────────────────── */
    function Panel() {
      const [data, setData] = useState(null);
      const [logLines, setLogLines] = useState(null);
      const [logSource, setLogSource] = useState('plugin');
      const [login, setLogin] = useState(null);
      const [busy, setBusy] = useState('');
      const [msg, setMsg] = useState('');
      const [nick, setNick] = useState('');
      const [interval, setIntervalMin] = useState(10);
      const [dailyMax, setDailyMax] = useState(60);
      const [enabled, setEnabled] = useState(true);
      const [winStart, setWinStart] = useState('00:00');
      const [winEnd, setWinEnd] = useState('24:00');
      const [memePct, setMemePct] = useState(30);
      const [memeMax, setMemeMax] = useState(6);
      const [shareEnabled, setShareEnabled] = useState(true);
      const [sharePct, setSharePct] = useState(8);
      const [shareMax, setShareMax] = useState(3);
      const [shareMin, setShareMin] = useState(120);
      const [shareLinkFallback, setShareLinkFallback] = useState(false);
      const [personaText, setPersonaText] = useState('');
      const [moodEnabled, setMoodEnabled] = useState(true);
      const [sleepStart, setSleepStart] = useState('23:30');
      const [sleepEnd, setSleepEnd] = useState('07:30');
      const [petEnabled, setPetEnabled] = useState(true);
      const [petSleep, setPetSleep] = useState(true);
      const [petMin, setPetMin] = useState(15);
      const [dutyVisible, setDutyVisible] = useState(false);
      const [expandEnabled, setExpandEnabled] = useState(false);
      const [mem, setMem] = useState(null);
      const [memQ, setMemQ] = useState('');
      const [memPrivate, setMemPrivate] = useState(false);
      const [memResults, setMemResults] = useState(null);
      const [memBusy, setMemBusy] = useState('');
      const [memDetail, setMemDetail] = useState(null);   // { id, episode } 展开的原话
      const [memShowAll, setMemShowAll] = useState(false); // 情节列表是否全量铺开（默认只看最近 3 条）
      const [memSel, setMemSel] = useState([]);           // 待确认批量选择
      const [health, setHealth] = useState(null);         // 记忆体检
      const [starGraph, setStarGraph] = useState(null);   // 记忆星图
      const [starPrivate, setStarPrivate] = useState(false);
      const [starLayout, setStarLayout] = useState('force'); // force | time
      const [starFull, setStarFull] = useState(false);
      const [starBusy, setStarBusy] = useState('');
      const [starTraces, setStarTraces] = useState([]);    // 最近想起（只有 id）
      const [starTraceSel, setStarTraceSel] = useState(''); // 选中的轨迹 id
      // 内容队列默认只展开最近几条；「展开全部」按钮切完整列表
      const [queueOpen, setQueueOpen] = useState(false);

      const load = useCallback(async () => {
        setBusy('load');
        try {
          const [s, q, c, l, m, hl, sg, st] = await Promise.all([
            jget('/status'), jget('/queue'), jget('/config'), jget('/login/duty'),
            jget('/memory/overview').catch(() => null),
            jget('/memory/health').catch(() => null),
            jget('/memory/graph').catch(() => null),
            jget('/memory/traces?limit=6').catch(() => null),
          ]);
          setData(s);
          setLogin(l?.login ?? null);
          setMem(m);
          setHealth(hl);
          setStarGraph(sg);
          setStarTraces(st?.traces || []);
          setNick(s.owner || '');
          setIntervalMin(s.watch?.intervalMinutes ?? 10);
          setDailyMax(s.watch?.dailyMax ?? 60);
          setEnabled(s.watch?.enabled !== false);
          const w = (s.watch?.windows ?? [])[0] ?? {};
          setWinStart(w.start ?? '00:00');
          setWinEnd(w.end ?? '24:00');
          setMemePct(Math.round((s.meme?.probability ?? 0.3) * 100));
          setMemeMax(s.meme?.maxPerDay ?? 6);
          setShareEnabled(s.proactiveShare?.enabled !== false);
          setSharePct(Math.round((s.proactiveShare?.probability ?? 0.08) * 100));
          setShareMax(s.proactiveShare?.maxPerDay ?? 3);
          setShareMin(s.proactiveShare?.minIntervalMinutes ?? 120);
          setShareLinkFallback(s.proactiveShare?.linkFallback === true);
          const cc = c.config || {};
          setPersonaText(cc.persona?.text ?? '');
          setMoodEnabled(cc.mood?.enabled !== false);
          const mw = (cc.mood?.sleepWindows ?? [])[0] ?? {};
          setSleepStart(mw.start ?? '23:30');
          setSleepEnd(mw.end ?? '07:30');
          setPetEnabled(cc.pet?.enabled !== false);
          setPetSleep(cc.pet?.sleepEnabled !== false);
          setPetMin(cc.pet?.minIntervalMinutes ?? 15);
          setDutyVisible(cc.duty?.sessionVisible === true);
          setExpandEnabled(cc.memory?.expand?.enabled === true);
          setMsg('');
        } catch (e) {
          setMsg(String(e?.message ?? e));
        } finally {
          setBusy('');
        }
      }, []);

      useEffect(() => { load(); }, [load]);

      const loadLogin = useCallback(async () => {
        try {
          const j = await jget('/login/duty');
          setLogin(j?.login ?? null);
        } catch (e) {
          setMsg(String(e?.message ?? e));
        }
      }, []);

      const loginAct = useCallback(async () => {
        setBusy('login');
        try {
          const j = await jpost('/login/duty');
          setLogin(j?.login ?? null);
          setMsg('已发起扫码 —— 二维码显示在下方，用手机抖音扫；出现滑块/短信验证在登录窗口里完成');
        } catch (e) {
          setMsg(String(e?.message ?? e));
        } finally {
          setBusy('');
        }
      }, []);

      const loginPhase = String(login?.phase || '');
      const loginOpen = ['qrcode', 'starting', 'sms_verification', 'sms_code_input',
        'challenge_required'].includes(loginPhase);
      useEffect(() => {
        if (!loginOpen) return undefined;
        // 登录窗口开着时 4 秒问一次，扫完/关窗后状态自己收敛。
        const t = setInterval(() => { loadLogin(); }, 4000);
        return () => clearInterval(t);
      }, [loginOpen, loadLogin]);

      const loadLog = useCallback(async (source) => {
        const src = source || logSource;
        setBusy('log');
        try {
          const j = await jget(`/log?n=80&source=${src}`);
          setLogLines(j.lines ?? []);
        } catch (e) {
          setMsg(String(e?.message ?? e));
        } finally {
          setBusy('');
        }
      }, [logSource]);

      const saveConfig = useCallback(async () => {
        setBusy('save');
        try {
          const j = await jpost('/config', {
            owner: { nickname: nick },
            watch: {
              enabled,
              intervalMinutes: interval,
              dailyMax,
              windows: [{ start: winStart, end: winEnd }],
            },
            meme: { probability: memePct / 100, maxPerDay: memeMax },
            proactiveShare: {
              enabled: shareEnabled,
              probability: sharePct / 100,
              maxPerDay: shareMax,
              minIntervalMinutes: shareMin,
              linkFallback: shareLinkFallback,
            },
            persona: { text: personaText },
            mood: {
              enabled: moodEnabled,
              sleepWindows: [{ start: sleepStart, end: sleepEnd }],
            },
            pet: {
              enabled: petEnabled,
              sleepEnabled: petSleep,
              minIntervalMinutes: petMin,
            },
            duty: { sessionVisible: dutyVisible },
            memory: { expand: { enabled: expandEnabled } },
          });
          if (j.ok) setMsg('配置已保存（下个 tick 生效）');
          else setMsg(j.error || '保存失败');
        } catch (e) {
          setMsg(String(e?.message ?? e));
        } finally {
          setBusy('');
        }
      }, [nick, enabled, interval, dailyMax, winStart, winEnd, memePct, memeMax,
        shareEnabled, sharePct, shareMax, shareMin, shareLinkFallback, personaText,
        moodEnabled, sleepStart, sleepEnd, petEnabled, petSleep, petMin, dutyVisible,
        expandEnabled]);

      const schedulerAct = useCallback(async (action) => {
        setBusy(action);
        try {
          const j = await jpost(`/scheduler/${action}`);
          setMsg(j.note || j.output || (j.ok ? '已执行' : (j.error || '失败')));
        } catch (e) {
          setMsg(String(e?.message ?? e));
        } finally {
          setBusy('');
          setTimeout(() => { load(); }, 3000);
        }
      }, [load]);

      const dutyTest = useCallback(async () => {
        setBusy('duty');
        try {
          const j = await jpost('/duty/selftest');
          setMsg(j.ok ? '值班会话已就绪（get/resume/create 通过）' : (j.error || '值班会话自检失败'));
        } catch (e) {
          setMsg(String(e?.message ?? e));
        } finally {
          setBusy('');
        }
      }, []);

      const poke = useCallback(async () => {
        setBusy('poke');
        try {
          const j = await jpost('/mood/poke');
          if (j.ok) {
            setData((d) => (d ? { ...d, mood: j.mood } : d));
            setMsg('摸了一下');
          } else setMsg(j.error || '摸摸头失败');
        } catch (e) {
          setMsg(String(e?.message ?? e));
        } finally {
          setBusy('');
        }
      }, []);

      const refreshMood = useCallback(async () => {
        try {
          setData(await jget('/status'));
        } catch (e) {
          setMsg(String(e?.message ?? e));
        }
      }, []);

      const loadHealth = useCallback(async () => {
        try { setHealth(await jget('/memory/health')); } catch { /* 体检失败不挡面板 */ }
      }, []);

      const loadMemory = useCallback(async () => {
        try {
          setMem(await jget('/memory/overview'));
          await loadHealth();
        } catch (e) {
          setMsg(String(e?.message ?? e));
        }
      }, [loadHealth]);

      const loadStar = useCallback(async (priv = false) => {
        setStarBusy('load');
        try {
          const [g, t] = await Promise.all([
            jget(`/memory/graph?private=${priv ? 1 : 0}`),
            jget('/memory/traces?limit=6').catch(() => null),
          ]);
          setStarGraph(g);
          setStarTraces(t?.traces || []);
          setStarTraceSel('');
        } catch (e) {
          setMsg(String(e?.message ?? e));
        } finally {
          setStarBusy('');
        }
      }, []);

      const toggleStarPrivate = useCallback(() => {
        const next = !starPrivate;
        setStarPrivate(next);
        loadStar(next);
      }, [starPrivate, loadStar]);

      const reindexMemory = useCallback(async () => {
        setMemBusy('reindex');
        try {
          const j = await jpost('/memory/reindex', {});
          if (!j.ok) setMsg(j.error || '重建失败');
          else setMsg(`索引已重建（${j.episodes} 条情节 / ${j.terms} 词）`);
          await loadHealth();
        } catch (e) {
          setMsg(String(e?.message ?? e));
        } finally {
          setMemBusy('');
        }
      }, [loadHealth]);

      const searchMem = useCallback(async () => {
        setMemBusy('search');
        try {
          const j = await jget(`/memory/search?q=${encodeURIComponent(memQ)}&private=${memPrivate ? 1 : 0}`);
          setMemResults(j);
        } catch (e) {
          setMsg(String(e?.message ?? e));
        } finally {
          setMemBusy('');
        }
      }, [memQ, memPrivate]);

      const refreshMemory = useCallback(async () => {
        await loadMemory();
        if (memResults) await searchMem();
        await loadStar(starPrivate);
      }, [loadMemory, searchMem, memResults, loadStar, starPrivate]);

      const pinFact = useCallback(async (id, pinned) => {
        setMemBusy('pin');
        try {
          const j = await jpost('/memory/pin', { id, pinned });
          if (!j.ok) setMsg(j.error || '置顶失败');
          await refreshMemory();
        } catch (e) {
          setMsg(String(e?.message ?? e));
        } finally {
          setMemBusy('');
        }
      }, [refreshMemory]);

      const deleteMem = useCallback(async (id) => {
        const okDel = typeof window === 'undefined'
          || window.confirm('只删除这条记忆摘要，原始私信/日记不会动。确定？');
        if (!okDel) return;
        setMemBusy('del');
        try {
          const j = await jdel(`/memory/item?id=${encodeURIComponent(id)}`);
          if (!j.ok) setMsg(j.error || '删除失败');
          await refreshMemory();
        } catch (e) {
          setMsg(String(e?.message ?? e));
        } finally {
          setMemBusy('');
        }
      }, [refreshMemory]);

      const pendingAct = useCallback(async (id, action) => {
        setMemBusy('pending');
        try {
          const j = await jpost('/memory/pending', { id, action });
          if (!j.ok) setMsg(j.error || '操作失败');
          await refreshMemory();
        } catch (e) {
          setMsg(String(e?.message ?? e));
        } finally {
          setMemBusy('');
        }
      }, [refreshMemory]);

      const pendingBatch = useCallback(async (action) => {
        const ids = memSel;
        if (!ids.length) return;
        if (action === 'dismiss' && typeof window !== 'undefined'
          && !window.confirm(`忽略 ${ids.length} 条待确认事实？`)) return;
        setMemBusy('pending');
        try {
          const j = await jpost('/memory/pending/batch', { ids, action });
          if (!j.ok) setMsg(j.error || '批量操作失败');
          else if ((j.missing ?? []).length) {
            setMsg(`${(j.resolved ?? []).length} 条已处理，${j.missing.length} 条已不存在`);
          }
          setMemSel([]);
          await refreshMemory();
        } catch (e) {
          setMsg(String(e?.message ?? e));
        } finally {
          setMemBusy('');
        }
      }, [memSel, refreshMemory]);

      const toggleMemSel = (id) => setMemSel((cur) => (cur.includes(id)
        ? cur.filter((x) => x !== id) : [...cur, id]));

      const toggleAllMemSel = (ids) => setMemSel((cur) => (ids.every((id) => cur.includes(id))
        ? cur.filter((id) => !ids.includes(id))
        : [...new Set([...cur, ...ids])]));

      /** 情节「看原话」：再点一次收起；私人情节要勾选「含私人日记」才给 */
      const toggleEpisodeDetail = useCallback(async (id) => {
        if (memDetail?.id === id) { setMemDetail(null); return; }
        setMemBusy('detail');
        try {
          const j = await jget(`/memory/episode?id=${encodeURIComponent(id)}&private=${memPrivate ? 1 : 0}`);
          if (!j.ok) {
            setMsg(j.private ? '私人情节：先勾选「含私人日记」再看原话' : (j.error || '读取原话失败'));
            setMemDetail(null);
            return;
          }
          setMemDetail({ id, episode: j.episode });
        } catch (e) {
          setMsg(String(e?.message ?? e));
        } finally {
          setMemBusy('');
        }
      }, [memDetail, memPrivate]);

      const running = data?.daemon?.running === true;
      // 插件值班模式下独立调度器本来就不启动；顶部徽章要看真正在干活的那套，
      // 否则「未运行」会和下面的「值班大脑 e4」自相矛盾。
      const dutyOn = data?.duty_enabled === true;
      const dutyReady = Boolean(data?.duty?.sessionId);
      const statusText = !data
        ? '加载中…'
        : dutyOn
          ? (dutyReady ? '值班运行中' : '值班已启用')
          : (running ? `运行中 · PID ${data?.daemon?.pid}` : '未运行');
      const statusOk = Boolean(data) && (dutyOn || running);
      const gate = data?.gate ?? {};
      const queue = data?.queue ?? {};
      // 内容队列收起时只展示最近 5 条；按钮切完整列表（queueOpen）
      const queueItems = queue.items ?? [];
      const queueShown = (queueOpen ? queueItems : queueItems.slice(-5))
        .slice().reverse();                    // 旧→新 存，渲染成 新→旧
      const mood = data?.mood ?? null;
      const memLocked = Boolean(busy) || Boolean(memBusy);
      const factRow = (f) => h('div', { 'data-dy2-item': '', key: `f:${f.id}` },
        h('span', { 'data-dy2-badge': f.private ? 'data-warn' : 'data-ok' },
          f.private ? '私人' : '事实'),
        h('div', { 'data-dy2-grow': '' },
          h('div', { 'data-dy2-kv': '' }, f.text),
          h('div', { 'data-dy2-sub': '' },
            `${f.category || 'fact'} · 置信 ${Math.round((Number(f.confidence) || 0) * 100)}%`
            + (f.pinned ? ' · 已置顶' : '')
            + (f.source === 'config' ? ' · 来自配置' : ''))),
        h('button', {
          'data-dy2-btn': '', disabled: memLocked,
          onClick: () => pinFact(f.id, !f.pinned),
        }, f.pinned ? '取消置顶' : '置顶'),
        h('button', {
          'data-dy2-btn': '', 'data-danger': '', disabled: memLocked,
          onClick: () => deleteMem(f.id),
        }, '删除'));

      const episodeRow = (e) => {
        const open = memDetail?.id === e.id;
        const evidence = memDetail?.episode?.evidence ?? [];
        if (!open) {
          // 折叠态：单行（徽章 + 摘要截断 + 日期），点行展开——情节默认不全铺开，
          // 浏览全量走下面的星图（两边是同一批数据）
          return h('button', {
            'data-dy2-memrow': '', key: `e:${e.id}`,
            title: '点击展开原话',
            onClick: () => toggleEpisodeDetail(e.id),
          },
          h('span', { 'data-dy2-badge': e.private ? 'data-warn' : 'data-ok' },
            e.private ? '私人' : '情节'),
          h('span', { 'data-dy2-memrow-text': '' }, clip(e.summary, 52)),
          h('span', { 'data-dy2-memrow-when': '' }, fmtWhen(e.ts)));
        }
        return h('div', { 'data-dy2-item': '', key: `e:${e.id}` },
          h('span', { 'data-dy2-badge': e.private ? 'data-warn' : 'data-ok' },
            e.private ? '私人' : '情节'),
          h('div', { 'data-dy2-grow': '' },
            h('div', { 'data-dy2-kv': '' }, e.summary),
            h('div', { 'data-dy2-sub': '' },
              `${fmtWhen(e.ts)} · 重要度 ${e.importance}`
              + ((e.tags ?? []).length ? ` · ${e.tags.join('/')}` : '')),
            h('div', { 'data-dy2-quote-block': '' },
              evidence.length
                ? evidence.map((ev, i) => h('div', { 'data-dy2-quote': '', key: `q:${e.id}:${i}` },
                  `「${ev.quote}」`,
                  h('span', { 'data-dy2-sub': '' },
                    ` · ${ev.source === 'diary' ? '日记' : ev.source === 'dm' ? '私信' : (ev.source || '来源')}`
                    + (ev.at ? ` · ${fmtWhen(ev.at)}` : ''))))
                : h('div', { 'data-dy2-sub': '' }, '这条没有引文（固化生成的情节可能只有摘要）'))),
          h('button', {
            'data-dy2-btn': '', disabled: memLocked && !open,
            onClick: () => toggleEpisodeDetail(e.id),
          }, '收起原话'),
          h('button', {
            'data-dy2-btn': '', 'data-danger': '', disabled: memLocked,
            onClick: () => deleteMem(e.id),
          }, '删除'));
      };

      const pendingRow = (p) => h('div', { 'data-dy2-item': 'pending', key: `p:${p.id}` },
        h('input', {
          type: 'checkbox',
          checked: memSel.includes(p.id),
          disabled: memLocked,
          title: '选中后可批量采纳/忽略',
          onChange: () => toggleMemSel(p.id),
        }),
        h('span', { 'data-dy2-badge': 'data-warn' }, '待确认'),
        h('div', { 'data-dy2-grow': '' },
          h('div', { 'data-dy2-kv': '' }, p.text),
          h('div', { 'data-dy2-sub': '' },
            `置信 ${Math.round((Number(p.confidence) || 0) * 100)}% · 采纳后进主人档案`)),
        h('button', {
          'data-dy2-btn': '', disabled: memLocked,
          onClick: () => pendingAct(p.id, 'accept'),
        }, '采纳'),
        h('button', {
          'data-dy2-btn': '', disabled: memLocked,
          onClick: () => pendingAct(p.id, 'dismiss'),
        }, '忽略'));

      const arcRow = (a) => h('div', { 'data-dy2-item': '', key: `a:${a.id}` },
        h('span', { 'data-dy2-badge': a.private ? 'data-warn' : 'data-ok' },
          a.private ? '私人叙事' : '叙事'),
        h('div', { 'data-dy2-grow': '' },
          h('div', { 'data-dy2-kv': '' }, a.title),
          h('div', { 'data-dy2-sub': '' },
            `${a.period} · ${a.summary}`
            + (a.episodeCount ? ` · 引用 ${a.episodeCount} 条` : ''))));

      const clip = (t, n) => {
        const s = String(t ?? '').replace(/\s+/g, ' ').trim();
        return s.length > n ? `${s.slice(0, n)}…` : s;
      };
      const healthRow = (it) => {
        const n = Number(it.count) || 0;
        const sample = Array.isArray(it.sample) ? it.sample : [];
        let more = '';
        if (it.key === 'staleFacts') {
          more = sample.map((x) => `${clip(x.text, 40)}（${x.days} 天）`).join('；');
        } else if (it.key === 'duplicateFacts') {
          more = sample.map((x) => `${clip(x.a?.text, 24)} ≈ ${clip(x.b?.text, 24)}`).join('；');
        } else if (it.key === 'episodesNoEvidence') {
          more = sample.map((x) => clip(x.summary, 40)).join('；');
        } else if (it.key === 'arcBrokenRefs') {
          more = sample.map((x) => `${clip(x.title, 20)}（缺 ${x.missing}）`).join('；');
        } else {
          more = it.detail || (it.key === 'indexStale' && n ? '索引与情节数/时间对不上，点下面重建' : '');
        }
        return h('div', { 'data-dy2-item': n > 0 ? 'failed' : 'done', key: `h:${it.key}` },
          h('span', { 'data-dy2-badge': n > 0 ? 'data-warn' : 'data-ok' },
            n > 0 ? `${n} 处` : '✓'),
          h('div', { 'data-dy2-grow': '' },
            h('div', { 'data-dy2-kv': '' }, it.label),
            more ? h('div', { 'data-dy2-sub': '' }, more) : null));
      };

      const memRows = () => {
        const r = memResults || mem;
        if (!r) return h('div', { 'data-dy2-empty': '' }, '还没有记忆数据');
        const facts = r.facts ?? [];
        const eps = r.episodes ?? [];
        if (!facts.length && !eps.length) {
          return h('div', { 'data-dy2-empty': '' },
            memResults ? '没有匹配的记忆' : '还没有记忆 —— 聊几天之后固化流程会开始积累');
        }
        // 情节默认只铺最近 3 条（全部展开太长，和星图是同一批数据）；搜索结果全量给
        const epsShown = memResults ? eps : (memShowAll ? eps : eps.slice(0, 3));
        return h('div', { 'data-dy2-memlist': '' },
          ...facts.map(factRow),
          ...epsShown.map(episodeRow),
          !memResults && eps.length > 3
            ? h('button', {
              'data-dy2-btn': '', style: { alignSelf: 'flex-start' },
              onClick: () => setMemShowAll(!memShowAll),
            }, memShowAll ? '收起，只看最近 3 条' : `展开全部 ${eps.length} 条情节`)
            : null);
      };

      return h('div', { 'data-dy2-page': '' },

        /* ── 状态 ── */
        h('div', { 'data-dy2-card': '' },
          h('div', { 'data-dy2-title': '' },
            '运行状态',
            h('span', { 'data-dy2-badge': statusOk ? 'data-ok' : 'data-warn' }, statusText),
            h('span', { 'data-dy2-sub': '' }, `v1.23.4·b${PANEL_BUILD}`)),
          data
            ? h('div', { 'data-dy2-stats': '' },
                h('div', { 'data-dy2-stat': '' },
                  h('span', { 'data-dy2-k': '' }, '主人'),
                  h('span', { 'data-dy2-v': '' }, data.owner || '（未配置）')),
                h('div', { 'data-dy2-stat': '' },
                  h('span', { 'data-dy2-k': '' }, '今天'),
                  h('span', { 'data-dy2-v': '' }, `已回复 ${data.today?.watches ?? 0} 条 · 表情 ${data.today?.memes ?? 0}`)),
                h('div', { 'data-dy2-stat': '' },
                  h('span', { 'data-dy2-k': '' }, '队列'),
                  h('span', { 'data-dy2-v': '' }, `共 ${queue.total ?? 0} 条 · 待回复 ${queue.pending ?? 0}`)),
                h('div', { 'data-dy2-stat': '' },
                  h('span', { 'data-dy2-k': '' }, '发送闸'),
                  h('span', { 'data-dy2-v': '' }, gate.cooldown_remaining_s > 0
                    ? `冷却中 · ${gate.cooldown_remaining_s}s`
                    : `正常 · ≥${gate.min_interval_s ?? 30}s`)),
                h('div', { 'data-dy2-stat': '' },
                  h('span', { 'data-dy2-k': '' }, '值班大脑'),
                  h('span', { 'data-dy2-v': '' }, !data.duty_enabled ? '未启用'
                    : data.duty?.sessionId
                      ? `e${data.duty.epoch ?? 1} · ${data.duty.contextWindow
                        ? `${Math.round((Number(data.duty.ratio) || 0) * 100)}%`
                        : '就绪'}`
                      : '已启用')),
                h('div', { 'data-dy2-stat': '' },
                  h('span', { 'data-dy2-k': '' }, '记忆'),
                  h('span', { 'data-dy2-v': '' },
                    data.memory?.layers?.episodes
                      ? `${data.memory.layers.episodes} 情节 · ${data.memory.layers.profile} 事实`
                      : data.memory?.files
                        ? `${data.memory.files} 份 · ${Math.round(data.memory.bytes / 1024)} KB`
                        : '还没有')))
            : h('div', { 'data-dy2-empty': '' }, busy === 'load' ? '加载中…' : '没有数据'),
          gate.cooldown_remaining_s > 0 || (data?.today?.loginFails ?? 0) > 0
            ? h('div', { 'data-dy2-row': '' },
                gate.cooldown_remaining_s > 0
                  ? h('span', { 'data-dy2-badge': 'data-err' }, gate.blocked_reason || '风控冷却')
                  : null,
                (data?.today?.loginFails ?? 0) > 0
                  ? h('span', { 'data-dy2-badge': 'data-err' }, `登录失效 ×${data.today.loginFails}`)
                  : null)
            : null,
          h('div', { 'data-dy2-row': '' },
            h('button', { 'data-dy2-btn': '', disabled: Boolean(busy), onClick: load }, '刷新'),
            h('button', { 'data-dy2-btn': '', disabled: Boolean(busy), onClick: dutyTest }, '测试值班会话'),
            running
              ? h('button', {
                'data-dy2-btn': '', 'data-danger': '', disabled: Boolean(busy),
                onClick: () => schedulerAct('stop'),
              }, '停止调度器')
              : h('button', {
                'data-dy2-btn': '', 'data-primary': '',
                disabled: Boolean(busy) || data?.zcode_available === false
                  || data?.duty_enabled === true,
                onClick: () => schedulerAct('start'),
              }, '启动本地调度器')),
          data?.duty_enabled === true
            ? h('div', { 'data-dy2-sub': '' },
              '值班大脑已启用：独立调度器与它共用状态文件，二选一，别同时开。')
            : data?.zcode_available === false
              ? h('div', { 'data-dy2-sub': '' },
                '没找到 ZCode CLI：独立调度器需要本地 ZCode；当前 DSH 插件模式由值班大脑接管，不需要它。')
              : null),

        /* ── 现在 ── */
        h('div', { 'data-dy2-card': '' },
          h('div', { 'data-dy2-title': '' },
            '现在',
            mood?.enabled === false
              ? h('span', { 'data-dy2-badge': 'data-warn' }, '心情关闭')
              : h('span', {
                'data-dy2-badge': mood?.sleeping ? 'data-warn' : 'data-ok',
              }, mood?.label || '—'),
            h('span', { 'data-dy2-sub': '' }, data?.pet?.online ? '桌宠在线' : '桌宠离线')),
          mood
            ? h('div', { 'data-dy2-moodbars': '' },
              moodBar('精力', mood.energy, '#22c55e'),
              moodBar('想念', mood.social, '#ec4899'),
              moodBar('无聊', mood.boredom, '#f59e0b'))
            : h('div', { 'data-dy2-empty': '' }, '还没有状态数据'),
          h('div', { 'data-dy2-row': '' },
            h('button', {
              'data-dy2-btn': '', 'data-primary': '', disabled: Boolean(busy), onClick: poke,
            }, '摸摸头'),
            h('button', {
              'data-dy2-btn': '', disabled: Boolean(busy), onClick: refreshMood,
            }, '刷新')),
          h('div', { 'data-dy2-sub': '' },
            `上次互动 ${fmtWhen(mood?.lastInteractionAt)} · 状态更新 ${mood?.updatedAt ? fmtWhen(mood.updatedAt) : '—'}`)),

        /* ── 运行参数 ── */
        h('div', { 'data-dy2-card': '' },
          h('div', { 'data-dy2-title': '' }, '运行参数',
            h('span', { 'data-dy2-sub': '' }, '控制什么时候看私信、看多少')),
          h('div', { 'data-dy2-form': '' },
            h('div', { 'data-dy2-field': '', 'data-wide': '' },
              h('div', { 'data-dy2-label': '' }, '主人昵称'),
              h('div', { 'data-dy2-control': '' },
                h('input', {
                  'data-dy2-input': '', value: nick,
                  onChange: (e) => setNick(e.target.value),
                  placeholder: '例如：漱月鸣筝',
                })),
              h('div', { 'data-dy2-hint': '' }, '必须和抖音上的昵称完全一致；回复会发给这个人。')),
            h('div', { 'data-dy2-field': '', 'data-wide': '', 'data-grouphead': '' },
              h('div', { 'data-dy2-grouplabel': '' }, '互动频率 —— 回复主人多勤快')),
            h('div', { 'data-dy2-field': '' },
              h('div', { 'data-dy2-label': '' }, '检查间隔'),
              h('div', { 'data-dy2-control': '' },
                h('input', {
                  'data-dy2-input': '', type: 'number', min: 1, max: 240,
                  value: interval, onChange: (e) => setIntervalMin(Number(e.target.value) || 10),
                }),
                h('span', { 'data-dy2-unit': '' }, '分钟')),
              h('div', { 'data-dy2-hint': '' }, '1–240；每隔这么久检查一次私信。')),
            h('div', { 'data-dy2-field': '' },
              h('div', { 'data-dy2-label': '' }, '每日上限'),
              h('div', { 'data-dy2-control': '' },
                h('input', {
                  'data-dy2-input': '', type: 'number', min: 1, max: 200,
                  value: dailyMax, onChange: (e) => setDailyMax(Number(e.target.value) || 60),
                }),
                h('span', { 'data-dy2-unit': '' }, '条 / 天')),
              h('div', { 'data-dy2-hint': '' }, '1–200；超过后当天不再回复。')),
            h('div', { 'data-dy2-field': '', 'data-wide': '' },
              h('div', { 'data-dy2-label': '' }, '观看时段'),
              h('div', { 'data-dy2-control': '' },
                h('input', {
                  'data-dy2-input': '', value: winStart,
                  onChange: (e) => setWinStart(e.target.value),
                }),
                h('span', { 'data-dy2-unit': '' }, '—'),
                h('input', {
                  'data-dy2-input': '', value: winEnd,
                  onChange: (e) => setWinEnd(e.target.value),
                })),
              h('div', { 'data-dy2-hint': '' }, 'HH:MM；只在此时段内检查，结束填 24:00 表示全天。')),
            h('div', { 'data-dy2-field': '', 'data-wide': '' },
              h('label', { 'data-dy2-switch': '' },
                h('input', {
                  type: 'checkbox', checked: enabled,
                  onChange: (e) => setEnabled(e.target.checked),
                }),
                h('div', null,
                  h('div', { 'data-dy2-label': '' }, '自动观看'),
                  h('div', { 'data-dy2-hint': '' },
                    '关闭后不检查私信、不消耗 token，只保留面板和工具。')))),
            h('div', { 'data-dy2-field': '', 'data-wide': '', 'data-grouphead': '' },
              h('div', { 'data-dy2-grouplabel': '' }, '表情包回复 —— 回敬贴图的强度')),
            h('div', { 'data-dy2-field': '' },
              h('div', { 'data-dy2-label': '' }, '表情包概率'),
              h('div', { 'data-dy2-control': '' },
                h('input', {
                  'data-dy2-input': '', type: 'number', min: 0, max: 100,
                  value: memePct, onChange: (e) => setMemePct(Number(e.target.value) || 0),
                }),
                h('span', { 'data-dy2-unit': '' }, '%')),
              h('div', { 'data-dy2-hint': '' }, '0–100；回复时允许带图的比例，0 = 不配图。')),
            h('div', { 'data-dy2-field': '' },
              h('div', { 'data-dy2-label': '' }, '表情每日上限'),
              h('div', { 'data-dy2-control': '' },
                h('input', {
                  'data-dy2-input': '', type: 'number', min: 0, max: 30,
                  value: memeMax, onChange: (e) => setMemeMax(Number(e.target.value) || 0),
                }),
                h('span', { 'data-dy2-unit': '' }, '张 / 天')),
              h('div', { 'data-dy2-hint': '' }, '0–30；防刷屏，收表情包回敬不受此限。')),
            h('div', { 'data-dy2-field': '', 'data-wide': '', 'data-grouphead': '' },
              h('div', { 'data-dy2-grouplabel': '' }, '主动分享 —— 没有私信时刷视频给主人的强度')),
            h('div', { 'data-dy2-field': '', 'data-wide': '' },
              h('label', { 'data-dy2-switch': '' },
                h('input', {
                  type: 'checkbox', checked: shareEnabled,
                  onChange: (e) => setShareEnabled(e.target.checked),
                }),
                h('div', null,
                  h('div', { 'data-dy2-label': '' }, '开启主动分享'),
                  h('div', { 'data-dy2-hint': '' },
                    '关闭后只在主人发内容时回复，不主动刷视频、不消耗 token。')))),
            h('div', { 'data-dy2-field': '' },
              h('div', { 'data-dy2-label': '' }, '分享概率'),
              h('div', { 'data-dy2-control': '' },
                h('input', {
                  'data-dy2-input': '', type: 'number', min: 0, max: 100,
                  value: sharePct, onChange: (e) => setSharePct(Number(e.target.value) || 0),
                }),
                h('span', { 'data-dy2-unit': '' }, '%')),
              h('div', { 'data-dy2-hint': '' }, '0–100；每次空闲按此概率刷一条，0 = 不刷。')),
            h('div', { 'data-dy2-field': '' },
              h('div', { 'data-dy2-label': '' }, '分享每日上限'),
              h('div', { 'data-dy2-control': '' },
                h('input', {
                  'data-dy2-input': '', type: 'number', min: 0, max: 20,
                  value: shareMax, onChange: (e) => setShareMax(Number(e.target.value) || 0),
                }),
                h('span', { 'data-dy2-unit': '' }, '条 / 天')),
              h('div', { 'data-dy2-hint': '' }, '0–20；防刷屏，一张原生卡片算一条。')),
            h('div', { 'data-dy2-field': '' },
              h('div', { 'data-dy2-label': '' }, '分享最小间隔'),
              h('div', { 'data-dy2-control': '' },
                h('input', {
                  'data-dy2-input': '', type: 'number', min: 5, max: 1440,
                  value: shareMin, onChange: (e) => setShareMin(Number(e.target.value) || 120),
                }),
                h('span', { 'data-dy2-unit': '' }, '分钟')),
              h('div', { 'data-dy2-hint': '' }, '5–1440；两次尝试至少隔这么久，压住 token 消耗。')),
            h('div', { 'data-dy2-field': '', 'data-wide': '' },
              h('label', { 'data-dy2-switch': '' },
                h('input', {
                  type: 'checkbox', checked: shareLinkFallback,
                  onChange: (e) => setShareLinkFallback(e.target.checked),
                }),
                h('div', null,
                  h('div', { 'data-dy2-label': '' }, '分享面板没目标时发链接'),
                  h('div', { 'data-dy2-hint': '' },
                    '抖音分享面板只列最近分享过的人；开启后目标不在面板时会退化成'
                    + '一条带视频链接的文字私信。默认关（宁可不发）。')))),
            h('div', { 'data-dy2-field': '', 'data-wide': '', 'data-grouphead': '' },
              h('div', { 'data-dy2-grouplabel': '' }, '值班会话 —— 侧栏显隐')),
            h('div', { 'data-dy2-field': '', 'data-wide': '' },
              h('label', { 'data-dy2-switch': '' },
                h('input', {
                  type: 'checkbox', checked: dutyVisible,
                  onChange: (e) => setDutyVisible(e.target.checked),
                }),
                h('div', null,
                  h('div', { 'data-dy2-label': '' }, '值班会话在侧栏可见'),
                  h('div', { 'data-dy2-hint': '' },
                    '默认关闭：值班会话不占侧栏对话框，每次轮换也不会多出新框。'
                    + '改完保存，下次轮换/重启拉起的新会话按新设置走，当前会话不变。')))),
            h('div', { 'data-dy2-field': '', 'data-wide': '', 'data-grouphead': '' },
              h('div', { 'data-dy2-grouplabel': '' }, '记忆 —— 联想扩散召回')),
            h('div', { 'data-dy2-field': '', 'data-wide': '' },
              h('label', { 'data-dy2-switch': '' },
                h('input', {
                  type: 'checkbox', checked: expandEnabled,
                  onChange: (e) => setExpandEnabled(e.target.checked),
                }),
                h('div', null,
                  h('div', { 'data-dy2-label': '' }, '沿共现边扩散回忆'),
                  h('div', { 'data-dy2-hint': '' },
                    '把「和本轮回忆一起被想起过」的旧事也补进【相关回忆】（行尾标「联想到」）。'
                    + '默认关：等真实共现数据攒起来、评测过关后再开。')))),
            h('div', { 'data-dy2-field': '', 'data-wide': '', 'data-grouphead': '' },
              h('div', { 'data-dy2-grouplabel': '' }, '状态与桌宠 —— 心情、作息、桌面反馈')),
            h('div', { 'data-dy2-field': '', 'data-wide': '' },
              h('label', { 'data-dy2-switch': '' },
                h('input', {
                  type: 'checkbox', checked: moodEnabled,
                  onChange: (e) => setMoodEnabled(e.target.checked),
                }),
                h('div', null,
                  h('div', { 'data-dy2-label': '' }, '心情系统'),
                  h('div', { 'data-dy2-hint': '' },
                    '开启后语气、主动分享节奏和作息都跟着状态走；关闭只停行为，不改历史值。')))),
            h('div', { 'data-dy2-field': '', 'data-wide': '' },
              h('div', { 'data-dy2-label': '' }, '睡觉时段'),
              h('div', { 'data-dy2-control': '' },
                h('input', {
                  'data-dy2-input': '', value: sleepStart,
                  onChange: (e) => setSleepStart(e.target.value),
                }),
                h('span', { 'data-dy2-unit': '' }, '—'),
                h('input', {
                  'data-dy2-input': '', value: sleepEnd,
                  onChange: (e) => setSleepEnd(e.target.value),
                })),
              h('div', { 'data-dy2-hint': '' },
                'HH:MM；跨午夜就填 23:30 — 07:30。这期间精力恢复、不主动分享，主人来消息照回。')),
            h('div', { 'data-dy2-field': '', 'data-wide': '' },
              h('label', { 'data-dy2-switch': '' },
                h('input', {
                  type: 'checkbox', checked: petEnabled,
                  onChange: (e) => setPetEnabled(e.target.checked),
                }),
                h('div', null,
                  h('div', { 'data-dy2-label': '' }, '桌宠播报'),
                  h('div', { 'data-dy2-hint': '' },
                    '回完私信/分享视频时在桌面上冒个短气泡；桌宠没开就自动跳过。')))),
            h('div', { 'data-dy2-field': '', 'data-wide': '' },
              h('label', { 'data-dy2-switch': '' },
                h('input', {
                  type: 'checkbox', checked: petSleep,
                  onChange: (e) => setPetSleep(e.target.checked),
                }),
                h('div', null,
                  h('div', { 'data-dy2-label': '' }, '自动睡觉'),
                  h('div', { 'data-dy2-hint': '' },
                    '到睡觉时段让桌宠睡、早上叫醒；关闭只是不联动桌宠。')))),
            h('div', { 'data-dy2-field': '' },
              h('div', { 'data-dy2-label': '' }, '播报最小间隔'),
              h('div', { 'data-dy2-control': '' },
                h('input', {
                  'data-dy2-input': '', type: 'number', min: 5, max: 1440,
                  value: petMin, onChange: (e) => setPetMin(Number(e.target.value) || 15),
                }),
                h('span', { 'data-dy2-unit': '' }, '分钟')),
              h('div', { 'data-dy2-hint': '' }, '5–1440；普通气泡至少隔这么久，摸摸头不受限。'))),
          h('div', { 'data-dy2-actions': '' },
            h('button', {
              'data-dy2-btn': '', 'data-primary': '', disabled: Boolean(busy),
              onClick: saveConfig,
            }, '保存设置'))),

        /* ── 人设 ── */
        h('div', { 'data-dy2-card': '' },
          h('div', { 'data-dy2-title': '' }, '人设',
            h('span', { 'data-dy2-sub': '' }, '拼进每轮任务提示词，改完下一轮生效')),
          h('textarea', {
            'data-dy2-input': '', 'data-dy2-textarea': '',
            maxLength: 800,
            value: personaText,
            onChange: (e) => setPersonaText(e.target.value),
            placeholder: '性格、喜欢/不喜欢、说话习惯……',
          }),
          h('div', { 'data-dy2-hint': '' },
            `${personaText.length}/800 字；留空就只用内置提示词。`),
          h('div', { 'data-dy2-actions': '' },
            h('button', {
              'data-dy2-btn': '', 'data-primary': '', disabled: Boolean(busy),
              onClick: saveConfig,
            }, '保存人设'))),

        /* ── 记忆 ── */
        h('div', { 'data-dy2-card': '' },
          h('div', { 'data-dy2-title': '' }, '记忆',
            mem
              ? h('span', {
                'data-dy2-badge': mem.stats?.episodes ? 'data-ok' : 'data-warn',
              }, `${mem.stats?.episodes ?? 0} 情节 · ${mem.stats?.profile ?? 0} 事实`)
              : null,
            (mem?.pending ?? []).length
              ? h('span', { 'data-dy2-badge': 'data-warn' }, `待确认 ${mem.pending.length}`)
              : null,
            h('span', { 'data-dy2-sub': '' }, '本地四层记忆；私人条目默认不进提示词')),
          mem
            ? h('div', { 'data-dy2-sub': '' },
              `索引 ${mem.stats?.terms ?? 0} 词 · 最后固化 ${fmtWhen(mem.stats?.lastConsolidatedAt)}`
              + ` · 叙事 ${mem.stats?.arcs ?? 0} 条`
              + ` · ${Math.round((mem.stats?.bytes ?? 0) / 1024)} KB`)
            : h('div', { 'data-dy2-empty': '' }, '还没有记忆数据'),
          h('div', { 'data-dy2-search': '' },
            h('input', {
              'data-dy2-input': '', value: memQ,
              placeholder: '搜一条回忆，例如：加班 / 火锅 / 团子',
              onChange: (e) => setMemQ(e.target.value),
              onKeyDown: (e) => { if (e.key === 'Enter') searchMem(); },
            }),
            h('label', { 'data-dy2-switch': '' },
              h('input', {
                type: 'checkbox', checked: memPrivate,
                onChange: (e) => setMemPrivate(e.target.checked),
              }),
              h('span', { 'data-dy2-sub': '' }, '含私人日记')),
            h('button', {
              'data-dy2-btn': '', disabled: memLocked, onClick: searchMem,
            }, '搜索'),
            memResults
              ? h('button', {
                'data-dy2-btn': '', disabled: memLocked,
                onClick: () => { setMemResults(null); setMemDetail(null); },
              }, '清空')
              : null),
          !memResults && (mem?.pending ?? []).length
            ? h('div', null,
              h('div', { 'data-dy2-label': '' }, `待确认（${mem.pending.length}）`),
              h('div', { 'data-dy2-row': '', style: { marginBottom: '6px' } },
                h('button', {
                  'data-dy2-btn': '', disabled: memLocked,
                  onClick: () => toggleAllMemSel(mem.pending.map((p) => p.id)),
                }, memSel.length && mem.pending.every((p) => memSel.includes(p.id))
                  ? '取消全选' : '全选'),
                h('button', {
                  'data-dy2-btn': '', 'data-primary': '', disabled: memLocked || !memSel.length,
                  onClick: () => pendingBatch('accept'),
                }, `采纳所选${memSel.length ? `(${memSel.length})` : ''}`),
                h('button', {
                  'data-dy2-btn': '', 'data-danger': '', disabled: memLocked || !memSel.length,
                  onClick: () => pendingBatch('dismiss'),
                }, `忽略所选${memSel.length ? `(${memSel.length})` : ''}`)),
              h('div', { 'data-dy2-memlist': '' }, ...mem.pending.map(pendingRow)))
            : null,
          memRows(),
          !memResults && (mem?.entities ?? []).length
            ? h('div', null,
              h('div', { 'data-dy2-label': '' }, '实体（点一下删除，固化不再收录同名）'),
              h('div', { 'data-dy2-row': '' },
                ...mem.entities.map((e) => h('button', {
                  'data-dy2-btn': '',
                  key: `ent:${e.id || e.name}`,
                  disabled: memLocked,
                  title: `${e.kind}${e.last_seen ? ` · ${e.last_seen}` : ''}`
                    + (e.private ? ' · 私人' : '') + ' · 点击删除',
                  onClick: () => deleteMem(e.id),
                }, `${e.name}${e.private ? ' ·私人' : ''}`))))
            : null,
          !memResults && (mem?.arcs ?? []).length
            ? h('div', null,
              h('div', { 'data-dy2-label': '' }, '最近这几周'),
              h('div', { 'data-dy2-memlist': '' }, ...mem.arcs.map(arcRow)))
            : null,
          memResults
            ? h('div', { 'data-dy2-sub': '' },
              `搜索「${memResults.query || '（空）'}」：事实 ${memResults.facts?.length ?? 0} 条 · `
              + `情节 ${memResults.episodes?.length ?? 0} 条`)
            : null),

        /* ── 记忆星图 ── */
        h('div', { 'data-dy2-card': '' },
          h('div', { 'data-dy2-title': '' }, '记忆星图',
            starGraph?.nodes?.length
              ? h('span', { 'data-dy2-badge': 'data-ok' },
                `${starGraph.nodes.length} 星 · ${starGraph.edges.length} 连线`)
              : null,
            h('span', { 'data-dy2-sub': '' }, '性格、事实、情节、叙事线绕成一个星系；只读')),
          h('div', { 'data-dy2-row': '' },
            h('div', { 'data-dy2-seg': '' },
              h('button', {
                'aria-pressed': starLayout === 'force',
                onClick: () => setStarLayout('force'),
              }, '星图'),
              h('button', {
                'aria-pressed': starLayout === 'time',
                onClick: () => setStarLayout('time'),
              }, '时间')),
            h('label', { 'data-dy2-switch': '' },
              h('input', {
                type: 'checkbox', checked: starPrivate,
                disabled: starBusy,
                onChange: toggleStarPrivate,
              }),
              h('span', { 'data-dy2-sub': '' }, '含私人')),
            h('button', {
              'data-dy2-btn': '', disabled: Boolean(starBusy),
              onClick: () => loadStar(starPrivate),
            }, starBusy ? '刷新中…' : '刷新'),
            h('button', {
              'data-dy2-btn': '', onClick: () => setStarFull(!starFull),
            }, starFull ? '收起星图' : '展开星图')),
          starGraph?.nodes?.length
            ? h(StarMap, {
              graph: starGraph,
              layout: starLayout,
              full: starFull,
              onToggleFull: () => setStarFull(!starFull),
              trace: starTraces.find((t) => t.id === starTraceSel) || null,
            })
            : h('div', { 'data-dy2-empty': '' },
              starBusy ? '加载星图…' : '还没有记忆 —— 聊几天之后这里会亮起来'),
          starTraces.length
            ? h('div', { 'data-dy2-row': '' },
              h('span', { 'data-dy2-sub': '' }, '最近想起：'),
              ...starTraces.map((tr) => h('button', {
                'data-dy2-btn': '',
                'data-primary': starTraceSel === tr.id ? '' : undefined,
                key: `tr:${tr.id}`,
                title: `触发：${tr.trigger || '未知'}`,
                onClick: () => setStarTraceSel(starTraceSel === tr.id ? '' : tr.id),
              }, `想起 ${tr.ids.length} 条 · ${fmtWhen(tr.at)}`)))
            : null,
          starGraph?.stats?.truncated?.episodes
            ? h('div', { 'data-dy2-sub': '' },
              `只显示最近 ${starGraph.nodes.filter((n) => n.type === 'episode').length}`
              + ` 条情节（共 ${starGraph.stats.available.episodes} 条）；旧星留作背景`)
            : null),

        /* ── 记忆体检 ── */
        h('div', { 'data-dy2-card': '' },
          h('div', { 'data-dy2-title': '' }, '记忆体检',
            health
              ? h('span', {
                'data-dy2-badge': health.issues?.some((i) => i.count > 0) ? 'data-warn' : 'data-ok',
              }, health.issues?.some((i) => i.count > 0) ? '有可处理项' : '一切正常')
              : null,
            h('span', { 'data-dy2-sub': '' }, '只做诊断，不自动改记忆')),
          health
            ? h('div', { 'data-dy2-sub': '' },
              `事实 ${health.totals?.facts ?? 0} · 待确认 ${health.totals?.pending ?? 0}`
              + ` · 情节 ${health.totals?.episodes ?? 0} · 叙事 ${health.totals?.arcs ?? 0}`
              + `；过期阈值 ${health.staleDays ?? 90} 天`)
            : null,
          health?.issues?.length
            ? h('div', { 'data-dy2-memlist': '' }, ...health.issues.map(healthRow))
            : h('div', { 'data-dy2-empty': '' }, '还没体检 —— 点「重新体检」'),
          h('div', { 'data-dy2-actions': '' },
            h('button', {
              'data-dy2-btn': '', disabled: memLocked, onClick: loadHealth,
            }, '重新体检'),
            h('button', {
              'data-dy2-btn': '', 'data-primary': '', disabled: memLocked,
              onClick: reindexMemory,
            }, memBusy === 'reindex' ? '重建中…' : '重建索引'))),

        /* ── 队列 ── */
        h('div', { 'data-dy2-card': '' },
          h('div', { 'data-dy2-title': '' }, '内容队列',
            h('span', { 'data-dy2-sub': '' },
              (queueOpen ? '' : queueItems.length > 5 ? '最近 5 条 · ' : '')
              + '旧 → 新；已回复的不再处理'),
            queueItems.length > 5
              ? h('button', { 'data-dy2-btn': '',
                onClick: () => setQueueOpen(!queueOpen),
              }, queueOpen ? '收起' : `展开全部 ${queueItems.length} 条`)
              : null),
          !queueItems.length
            ? h('div', { 'data-dy2-empty': '' }, '队列为空 —— 主人发视频或文字之后这里会出现')
            : h('div', { 'data-dy2-inner': '' },
              ...queueShown.map((it) => h('div', {
                'data-dy2-item': it.status === 'replied' ? 'done'
                  : it.status === 'failed' ? 'failed' : 'pending',
                key: it.id || it.item_id },
                h('span', {
                  'data-dy2-badge': it.status === 'replied' ? 'data-ok'
                    : it.status === 'failed' ? 'data-err' : 'data-warn',
                }, it.status === 'replied' ? '已回复'
                  : it.status === 'failed' ? `失败 ×${it.attempts}` : '待回复'),
                h('div', { 'data-dy2-grow': '' },
                  h('div', { 'data-dy2-kv': '' }, (it.title || it.text || '(无标题)').slice(0, 70)),
                  h('div', { 'data-dy2-sub': '' },
                    `${it.kind === 'note' ? '图文' : it.kind === 'text' ? '文字' : it.kind === 'sticker' ? '表情' : '视频'}`
                    + `${it.item_id ? ` · ${it.item_id}` : ''} · 见于 ${fmtWhen(it.seen_at)}`)))))),

        /* ── 登录 ── */
        h('div', { 'data-dy2-card': '' },
          h('div', { 'data-dy2-title': '' }, '登录',
            login
              ? h('span', {
                'data-dy2-badge': login.authenticated === true || loginPhase === 'logged_in'
                  ? 'data-ok' : loginPhase === 'failed' || loginPhase === 'expired'
                    ? 'data-err' : 'data-warn',
              }, login.authenticated === true || loginPhase === 'logged_in' ? '已登录'
                : loginPhase === 'failed' ? '上次失败'
                  : loginPhase === 'expired' ? '已过期'
                    : loginOpen ? '等待扫码'
                      : loginPhase === 'starting' ? '启动中…'
                        : login.cookiePresent ? 'Cookie 在' : '未登录')
              : null),
          h('div', { 'data-dy2-sub': '' },
            '掉登录是正常的（抖音会在服务端作废旧会话）。点「出二维码」拉起专用登录窗口，'
            + '二维码显示在下面；出现滑块/短信验证，在登录窗口里人工完成即可。'),
          h('div', { 'data-dy2-row': '' },
            h('button', {
              'data-dy2-btn': '', 'data-primary': '', disabled: Boolean(busy),
              onClick: () => loginAct(),
            }, loginOpen ? '重新出二维码' : '出二维码'),
            h('button', {
              'data-dy2-btn': '', disabled: Boolean(busy),
              onClick: () => loadLogin(),
            }, '刷新状态')),
          loginOpen
            ? h('img', {
              'data-dy2-login-qr': '',
              src: `${API}/login/duty/qr.png?t=${login?.updated_at || ''}`,
              alt: '抖音登录二维码',
            })
            : null,
          login?.note ? h('div', { 'data-dy2-sub': '' }, login.note) : null),

        /* ── 日志 ── */
        h('div', { 'data-dy2-card': '' },
          h('div', { 'data-dy2-title': '' }, '运行日志',
            h('span', { 'data-dy2-sub': '' },
              logSource === 'plugin'
                ? '插件值班日志（data/logs）'
                : '~/.dsh/douyin-whale-scheduler.log')),
          h('div', { 'data-dy2-row': '' },
            h('div', { 'data-dy2-seg': '' },
              h('button', {
                'aria-pressed': logSource === 'plugin' ? 'true' : 'false',
                disabled: Boolean(busy),
                onClick: () => { setLogSource('plugin'); loadLog('plugin'); },
              }, '值班日志'),
              h('button', {
                'aria-pressed': logSource === 'scheduler' ? 'true' : 'false',
                disabled: Boolean(busy),
                onClick: () => { setLogSource('scheduler'); loadLog('scheduler'); },
              }, '调度器日志')),
            h('button', {
              'data-dy2-btn': '', disabled: Boolean(busy),
              onClick: () => loadLog(),
            }, logLines === null ? '读取' : '刷新')),
          logLines !== null
            ? h('div', { 'data-dy2-log': '' },
              logLines.length ? logLines.join('\n') : '（日志是空的）')
            : h('div', { 'data-dy2-empty': '' }, '点「读取」加载最近的运行日志；日志只在本机，不进仓库。')),

        msg
          ? h('div', { 'data-dy2-sub': '', 'data-dy2-row': '' }, msg)
          : null,
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const style = document.createElement('style');
        style.setAttribute('data-plugin-css', 'dsh-douyin-whale');
        style.textContent = CSS;
        document.head.appendChild(style);
        ctx.effect(() => () => style.remove(), 'dsh-douyin-whale: 设置页样式');

        // 设置导航插槽只暴露 label/id，没有图标字段；给本插件按钮打标记，
        // 再用 CSS 把默认齿轮 SVG 换成小鲸鱼。
        const markNav = () => {
          try {
            for (const b of document.querySelectorAll('button')) {
              if ((b.textContent || '').includes('大肥鱼刷抖音')) b.setAttribute('data-dy2-nav', '');
            }
          } catch { /* DOM 不可用就算了 */ }
        };
        if (typeof MutationObserver === 'function' && document.body) {
          const navObserver = new MutationObserver(markNav);
          navObserver.observe(document.body, { childList: true, subtree: true });
          ctx.effect(() => () => navObserver.disconnect(), 'dsh-douyin-whale: 导航图标');
        }
        markNav();

        const slots = (typeof ctx.get === 'function' ? ctx.get('slots') : undefined) || ctx.slots;
        if (!slots) return; // 宿主没有 slots 能力就不显示面板（工具不受影响）
        slots.inject('settings.section', () => slots.register(
          { name: 'settings.section', id: 'douyin-whale', order: 32, label: '大肥鱼刷抖音' },
          () => h(Boundary, null, h(Panel)),
        ));

        // 侧栏常驻入口 + 主面板主页：宿主 ui-layout 的官方插槽
        // （`main` keyed 面板 + `sidebar.panellist` 图标行，和「插件」「自动化任务」
        // 同一套机制）。旧宿主/离屏环境没有这些插槽时静默跳过，设置页照常。
        const panelId = 'douyin-whale';
        // 侧栏图标位是 16px 的 SVG 槽位；emoji 字宽随字体变化，会把后面的
        // 「大肥鱼」推得比上下插件多偏几像素。固定成同样大小的盒子再居中。
        const WhaleIcon = ({ size = 16 } = {}) => h('span', {
          style: {
            width: `${size}px`, height: `${size}px`, flex: '0 0 auto',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            fontSize: `${Math.max(11, Math.round(size * 0.86))}px`, lineHeight: '1',
            overflow: 'hidden',
          },
        }, '🐳');
        try {
          slots.inject('main', () => slots.register(
            { name: 'main', key: panelId },
            () => h(Boundary, null, h(WhaleHome)),
          ));
          slots.inject('sidebar.panellist', () => slots.register(
            { name: 'sidebar.panellist', id: panelId, order: 20, label: '大肥鱼' },
            WhaleIcon,
          ));
        } catch (e) {
          console.warn('[dsh-douyin-whale] 侧栏入口注册失败（宿主插槽不可用）', e);
        }
      },
    };
  },
});
