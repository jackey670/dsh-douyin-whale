<div align="center">

<img src="icon.svg" width="96" alt="dsh-douyin-whale">

# dsh-douyin-whale — 大肥鱼刷抖音

**把抖音的「看、懂、聊」接进 DeepSeek Harness：热榜 / 搜索 / 视频抽帧 / 原生分享卡片，
私信经三道闸默认 dry-run，外加一套会自己值班的记忆系统。**

A Douyin toolkit for Dafeiyu and DeepSeek Harness (DSH), also callable from any HTTP client:
hot list, search, video frames, native share cards, guarded DM replies, and a duty brain
with local four-layer memory.

<p>
  <img alt="license" src="https://img.shields.io/badge/license-MIT-green">
  <img alt="python" src="https://img.shields.io/badge/python-3.10%2B-blue">
  <img alt="node" src="https://img.shields.io/badge/node-22%2B-339933">
  <img alt="dry-run" src="https://img.shields.io/badge/writes-dry--run%20by%20default-orange">
</p>

[安装](#安装) · [快速开始](#快速开始) · [私信安全模型](#私信安全模型) · [风险与合规](#风险与合规) · [完整手册](docs/MANUAL.md)

</div>

## 这是什么

一个 **DSH 插件**（Cordis Host 插件，工具直接注册到 `ctx.tools`，不是 MCP server），
外加一组可以单独调用的 Python 脚本。它解决五件事：

1. **读得动**：热榜、搜索、视频详情、用户主页、评论。
2. **看得懂**：视频下载 → ffmpeg 抽帧 → 交给支持视觉的模型，不需要自己实现视频理解。
3. **说得上话**：Playwright 驱动抖音网页版，私信、群聊、原生分享卡片；默认 dry-run。
4. **接得住**：全部能力同时暴露成本地 HTTP API（`127.0.0.1:7709`），任何语言可调。
5. **跑得久**：调度器 / 值班大脑定时看主人私信，看完写日记、回一句，回读确认送达。

它**不做**：发布视频、批量点赞关注、养号、多账号矩阵、自动过验证码、签名逆向。

## 特性

| 能力 | 说明 | 需要登录 |
|---|---|---|
| 热榜 | 抖音热榜条目、热度、搜索链接 | 否 |
| 搜索 | 关键词搜索，`search_id` 链式翻页 | 是（多数情况） |
| 视频详情 | 文案、作者、互动数据、前 N 条评论 | 是 |
| 用户主页 | 简介、粉丝、近期作品 | 是 |
| 视频下载 | 移动端分享页解析无水印直链 | 是 |
| 抽帧 | ffmpeg 均匀抽 4–12 帧，供视觉模型使用 | 是 |
| 私信 / 群聊 | Playwright 驱动网页版，dry-run 默认，三道闸 | 是 |
| 分享卡片 | 走抖音自己的「分享给朋友」，原生卡片并回读确认 | 是 |
| 表情包 / 原生表情 | 图库斗图（dsh-meme）+ 抖音自带表情面板直发 | 是 |
| 本地记忆 | 四层记忆（事实/情节/叙事线/实体）+ 面板星图 | — |
| 发送闸 | 两次发送最少隔 30 秒；风控自动冷却，冷却期不开浏览器 | — |
| 值班大脑 | DSH 内常驻会话定时值班，轮换 + 交接简报 | — |
| HTTP API | 上述能力的 JSON 接口 | 视接口 |

工程底座：单 worker + 翻页抖动、小时配额 + 指数退避、凭证脱敏、账号指纹换号保护、
缺失字段返回 `null` 不猜值——细节见[手册](docs/MANUAL.md)。

## 项目定位

- **只读优先**：热榜、搜索、视频详情、评论、下载、抽帧都不产生公开写操作。
- **写操作默认关闭**：私信/群聊必须显式打开三道闸；评论默认 dry-run。
- **真实浏览器**：登录和评论使用本机 Edge/Chrome + 独立 profile，不使用指纹注入，不绕过验证码。
- **本地优先**：cookie、profile、下载物都在 `data/`，HTTP 服务只监听 `127.0.0.1`。
- **可接任意调度**：HTTP API 可以被任意程序调用；DSH 之外用 `node douyin.mjs` 也行。

## 架构

```mermaid
flowchart TD
    A[DSH Cordis 插件<br/>index.js + lib/tools.js] --> B[backend.js<br/>限频 / 配额 / 脱敏 / 串行]
    C[HTTP 客户端<br/>任意语言] --> D[douyin_http.py<br/>FastAPI :7709]
    B --> E[dy-cli<br/>python -m dy_cli.main]
    B --> F[douyin_bridge.py<br/>Playwright 登录 / 评论]
    D --> E
    D --> G[douyin_im.py<br/>Playwright 私信 / 群聊]
    D --> H[yt-dlp + ffmpeg<br/>下载 / 抽帧]
    F --> I[(系统浏览器<br/>Edge / Chromium)]
    G --> I
```

两条入口（DSH 插件 / HTTP）共享同一批 Python 脚本和同一个 `data/` 目录，互不
冲突：插件走子进程 + 自己的串行门；HTTP 服务另有进程级锁，避免同时开两个
Chromium。

## 大肥鱼流水线（定时看私信）

不是自主刷视频，而是**只看主人发来的内容**：主人发一条，大肥鱼看一条、写日记、回一句。

```mermaid
flowchart TD
    A[定时器<br/>watch.intervalMinutes] --> B[douyin_im.py read<br/>零 token]
    B --> C{有新内容?}
    C -- 否 --> A
    C -- 是 --> D[并入本地队列<br/>视频/图文按 item_id、文字按内容哈希去重]
    D --> E[取最早一条未回复的<br/>跨天不清队列]
    E --> F{内容类型}
    F -- 视频 --> G[唤醒 agent<br/>frames 抽帧 → 看图]
    F -- 图文 --> G2[带文字内容<br/>不抽帧]
    F -- 文字 --> G3[直接接话<br/>不抽帧、不写日记]
    G --> H[写公开日记 + 私人日记]
    H --> I[douyin.mjs send --send<br/>一轮只允许一条]
    G2 --> I
    G3 --> I
    I --> J[回读私信<br/>正文要和标记里的一致]
    J -- 一致 --> K[标记该条已回复]
    J -- 不一致/没发 --> L[失败次数 +1，3 次后标记 failed]
```

| 设计 | 要解决的问题 |
|---|---|
| 按 `item_id` 排队，不只依赖当前页面 | 私信页只渲染十来条，新消息会把老卡片挤出 DOM |
| 回读确认后才标记已回复 | agent「跑完了」不等于私信发出去了 |
| 每轮新会话 + 本地记忆 | 上下文底座从约 260k 降到约 30k |
| 发送闸 + 冷却 | 连续发送会触发风控，随后整段会话被服务端作废 |

调度器命令、表情包细节、记忆系统（固化/星图/反思/轮换/备份）、值班大脑模型路由、
面板 API 一览——都在[完整手册](docs/MANUAL.md)。

## 环境要求

| 项 | 要求 | 备注 |
|---|---|---|
| Python | 3.10+ | 实测 3.10 / 3.14 |
| Node.js | 22+ | DSH 自带 |
| 浏览器 | Edge（Windows）/ Chromium 或 Chrome（Linux、macOS） | 也可 `playwright install chromium` |
| ffmpeg / ffprobe | 可选 | 只有抽帧需要 |
| yt-dlp | 可选 | 没有时会退回 `urllib` 直接下载 |
| 磁盘 | ≥ 1 GB | 成片缓存默认上限 800 MB |

## 安装

**从 DSH 插件市场装（推荐）**：插件页 → 插件市场 → 搜 `dsh-douyin-whale`，一键安装。

**从源码装**：

```bash
git clone https://github.com/jackey670/dsh-douyin-whale.git
cd dsh-douyin-whale
python3 -m venv .venv
.venv/bin/pip install -r python/requirements.txt      # Windows: .venv\Scripts\pip install -r python\requirements.txt
dsh plugin --profile desktop add file:$PWD            # Windows: add file:%CD%
```

**从 Release 装打包版**（不 clone 仓库）：

```bash
curl -LO https://github.com/jackey670/dsh-douyin-whale/releases/latest/download/dsh-douyin-whale.tgz
dsh plugin --profile desktop add file:$PWD/dsh-douyin-whale.tgz
```

装完重启 DSH，`./scripts/selfcheck.sh` 自检。打包版的 dataDir/Python 环境差异、
HTTP 服务启动、Linux 浏览器安装——见[手册·安装](docs/MANUAL.md#安装)。

## 登录

运行时用**持久化浏览器 profile**（`<dataDir>/im-profile`）保存登录态，升级重装不丢。

```bash
.venv/bin/python tools/export_login_state.py    # 弹窗扫码；要求滑块就在窗口里拖
```

服务器/无显示器导出、无头二维码、判断「真掉登录」——见
[手册·登录](docs/MANUAL.md#登录) 与 [`docs/COOKIE-GUIDE.md`](docs/COOKIE-GUIDE.md)。

## 快速开始

装进 DSH 后直接对 agent 说，或用工具名调：

```text
douyin_status                                   # 先看状态
douyin_hot({"count": 10})                       # 热榜
douyin_search({"keyword": "开源", "limit": 5})   # 搜索
douyin_video({"aweme_id": "7xxxxxxxxxxxxxx"})   # 视频详情
douyin_frames({"aweme_id": "7xxxxxxxxxxxxxx", "n": 8})  # 抽帧 → 帧路径给视觉模型
```

HTTP 调用、Node 适配层（`node douyin.mjs ...`）、裸命令行示例——见
[手册·快速开始](docs/MANUAL.md#快速开始更多例子) 与 [`docs/HTTP-API.md`](docs/HTTP-API.md)。

## 私信安全模型

真实发出一条私信需要**同时**满足：

1. 调用方显式要求：HTTP 传 `send: true`，CLI 传 `--send`；
2. 服务端总闸打开：`DOUYIN_IM_ALLOW_SEND=1`；
3. 如果设了 `DOUYIN_IM_ALLOW_TO`，目标必须在白名单里。

缺第 1/2 道：文本填进输入框、截图、然后清空，**没有任何消息发出**，响应里
`data.dry_run` 为 `true`。
缺第 3 道：直接 `TARGET_NOT_ALLOWED`，连输入框都不填。

另外还有几层保护：

- **发送闸**：两次真实发送至少隔 30 秒；`SEND_FAILED` / `SEND_UNCONFIRMED` 进
  2 分钟冷却，`RISK_CONTROL` 进 10 分钟冷却。冷却期内直接拒绝，**连浏览器都不开**。
- **发送回读**：只数「我发的、内容与正文匹配」的消息条数有没有 +1，而不是找某个
  `isFromMe` 元素——后者在输入框还留着字、或别人说了同样的话时会假阳性。
- 群发前先校验打开的会话标题与目标群名匹配，不匹配立即 `NOT_GROUP` 中止；
- 超过 1800 字的正文直接拒绝（抖音私信放不下，拆开发）；
- 全局文件锁，同一时刻只有一个浏览器实例；超时用进程组回收，避免 Chromium 变孤儿。

评论（`douyin_comment`）是另一套：需要 `writesEnabled: true` +
`dry_run: false` + `confirm: true`，且账号指纹必须匹配。

安全模型的完整版本见 [`docs/SECURITY.md`](docs/SECURITY.md)。

## 风险与合规

**请务必读完这一节再使用。**

- 本项目使用**非官方接口**和浏览器自动化，不是抖音开放平台。接口、DOM 随时
  可能变，项目不保证可用性。
- 抖音有风控系统。高频请求、批量操作、机房 IP、多个实例共用 profile，都可能
  触发限流、验证码，极端情况导致**账号被限制或封禁**。限频参数只能降低概率，
  不能消除风险。
- 私信功能会以**你的账号身份**给真实的人发消息。误发、发错人、冒犯他人，后果
  由使用者承担。默认 dry-run 就是为了让你先看清楚会发生什么。
- 不要用于：垃圾营销、骚扰、诈骗、刷量、养号、多账号矩阵，或任何违反抖音
  用户协议与当地法律的行为。
- 不要绕过验证码，不要接打码平台，不要伪造设备指纹。
- 仅供**个人学习与研究**使用。因使用本项目产生的任何后果，作者不承担责任。
- 如果抖音官方提供了你要的能力（开放平台 API），优先用它。

## 文档

| 文档 | 内容 |
|---|---|
| [`docs/MANUAL.md`](docs/MANUAL.md) | **完整手册**：安装/登录细节、调度器与记忆系统、值班大脑、面板、配置表、FAQ、目录结构、开发指南 |
| [`docs/HTTP-API.md`](docs/HTTP-API.md) | HTTP 接口文档与错误码 |
| [`docs/COOKIE-GUIDE.md`](docs/COOKIE-GUIDE.md) | 登录与 cookie 导出 |
| [`docs/SECURITY.md`](docs/SECURITY.md) | 安全模型 |
| [`docs/MEMORY-LAYERS.md`](docs/MEMORY-LAYERS.md) | 记忆分层设计与验收 |
| [`docs/DUTY-ROTATE-VERIFY.md`](docs/DUTY-ROTATE-VERIFY.md) | 值班轮换真机验证清单 |
| [`docs/UPGRADE.md`](docs/UPGRADE.md) | 升级 / 回滚 / 记忆恢复 |
| [`docs/LINUX-ADAPTER.md`](docs/LINUX-ADAPTER.md) | Linux 适配说明 |
| [`CHANGELOG.md`](CHANGELOG.md) | 每个版本改了什么 |

## 许可

MIT，见 [LICENSE](LICENSE)。仓库中包含的第三方 MIT 代码版权声明保留在
LICENSE 中。

- [`WJZ-P/douyin-upload-mcp-skill`](https://github.com/WJZ-P/douyin-upload-mcp-skill)
  —— 多阶段登录状态机参考
- [`NanmiCoder/MediaCrawler`](https://github.com/NanmiCoder/MediaCrawler) ——
  `search_id` 链式翻页与风控坑位
- [`nisew2/dsh-whale-dive`](https://github.com/nisew2/dsh-whale-dive) —— 最接近的
  DSH 只读插件
- [`cong120/douyin-auto-fire`](https://github.com/cong120/douyin-auto-fire) ——
  `douyin_im.py` 的 DOM 选择器来源
- [Playwright](https://playwright.dev/)、[FastAPI](https://fastapi.tiangolo.com/)、
  [yt-dlp](https://github.com/yt-dlp/yt-dlp)、[FFmpeg](https://ffmpeg.org/)

以及 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 提供的
插件运行时。
