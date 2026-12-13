/**
 * lib/env_guard.test.mjs —— 给 python 子进程的 NO_PROXY 消毒。
 *
 * 运行：node lib/env_guard.test.mjs
 */
import assert from 'node:assert/strict';

import { sanitizeNoProxyEnv } from './env_guard.js';

let pass = 0;
const ok = (name) => { pass++; console.log(`[PASS] ${name}`); };

// 1) DSH dsh-http-proxy 的真实值：去掉 ::1 / [::1]，保留本机条目
{
  const out = sanitizeNoProxyEnv({
    NO_PROXY: 'localhost,127.0.0.1,::1,[::1]',
    no_proxy: 'localhost,127.0.0.1,::1,[::1]',
    PATH: '/bin',
  });
  assert.equal(out.NO_PROXY, 'localhost,127.0.0.1');
  assert.equal(out.no_proxy, 'localhost,127.0.0.1');
  assert.equal(out.PATH, '/bin');
  ok('去掉 IPv6 环回条目，保留 localhost/127.0.0.1');
}

// 2) 只有大小写其中一种时也能读出来并统一写回
{
  const out = sanitizeNoProxyEnv({ no_proxy: 'a.local,::1,b.local' });
  assert.equal(out.NO_PROXY, 'a.local,b.local');
  assert.equal(out.no_proxy, 'a.local,b.local');
  ok('小写输入也能消毒并写回两种大小写');
}

// 3) 没有 NO_PROXY → 不凭空造键
{
  const out = sanitizeNoProxyEnv({ PATH: '/bin' });
  assert.equal('NO_PROXY' in out, false);
  assert.equal('no_proxy' in out, false);
  ok('没有 NO_PROXY 时不新增键');
}

// 4) 空串 / 全是坏条目 → 两个键都清掉
{
  const out = sanitizeNoProxyEnv({ NO_PROXY: '::1,[::1]' });
  assert.equal('NO_PROXY' in out, false);
  assert.equal('no_proxy' in out, false);
  ok('全是坏条目时清空两个键');
}

// 5) 不传 ENV 的原始对象不被就地修改
{
  const env = { NO_PROXY: '[::1]', PATH: '/bin' };
  sanitizeNoProxyEnv(env);
  assert.equal(env.NO_PROXY, '[::1]');
  ok('不就地修改输入对象');
}

console.log(`\nALL PASSED (${pass})`);
