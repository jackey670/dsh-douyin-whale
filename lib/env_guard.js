/**
 * lib/env_guard.js —— 给 python 子进程的 NO_PROXY 消毒。
 *
 * 背景（2026-12-13 真机）：DSH 的 dsh-http-proxy 插件会把环回列表合并进
 * no_proxy，值是 `localhost,127.0.0.1,::1,[::1]`。httpx 把每个 NO_PROXY
 * 条目当 URL pattern 解析，`[::1]` 会被拆成 host `[` + port `:1]`，
 * 于是任何 `httpx.Client()` 在创建时就抛：
 *   httpx.InvalidURL: Invalid port: ':1]'
 * 我们的 dy-cli 走 httpx（热榜/搜索/详情），在 DSH 里必挂、在 shell 里正常。
 *
 * 只清 IPv6 环回（`:1` 写法），保留 localhost / 127.0.0.1——python 子进程
 * 只访问抖音与本机，没有需要绕 IPv6 环回代理的场景。
 */

const dropBrokenEntries = (value) => String(value || '')
  .split(',')
  .map((host) => host.trim())
  .filter((host) => host && !host.includes('::'))
  .join(',');

/** 返回新的 env 对象：NO_PROXY / no_proxy 去掉 httpx 解析不了的 IPv6 条目。 */
export function sanitizeNoProxyEnv(env) {
  const raw = env.NO_PROXY || env.no_proxy || '';
  const cleaned = dropBrokenEntries(raw);
  const out = { ...env };
  delete out.NO_PROXY;
  delete out.no_proxy;
  if (cleaned) {
    out.NO_PROXY = cleaned;
    out.no_proxy = cleaned;
  }
  return out;
}
