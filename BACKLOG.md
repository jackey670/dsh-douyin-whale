# 待修问题（2026-10-27 主人反馈）

> **2026-11-06 收工存档**
> 1. ~~GitHub 推送挂起~~ **11-07 已补**：main `5c033cd` + tag v1.9.3 + Release 全推齐。
> 2. **架构合并 D1-D3 收官**（v1.9.2 / v1.9.3）：调度器与值班大脑共用回读判定、
>    任务提示词、回合主循环和读私信，只剩 brain 适配器不同（见下表）。
> 3. 开机恢复：`cscript //nologo start-whale.vbs`（隐藏窗口）；wb2api 双击启动。

> **2026-10-31 收工存档（明日继续）**
> 1. **GitHub 推送挂起**：v1.6.0（`f4cee8e` + tag）只在 GitCode；今晚 github.com 直连/代理全断。
>    网络恢复后跑 `git push origin main refs/tags/v1.6.0`，
>    再 `gh release create v1.6.0`（说明从 CHANGELOG 抽）。
> 2. **值班大脑已在 0.2.2 真机常驻**（模型走自定义网关）：重启宿主用 `~/.dsh/start-dsh.cmd 022`
>    （已内嵌 `DOUYIN_IM_ALLOW_SEND` 与网关 key 环境变量，网关服务需先开着）。
>    关机前在飞的一轮会被掐断——队列/尝试次数已落盘，跨天保留，明天自然续上。
> 3. **自然验证继续**：今晚图片上传不稳（媒体计数不涨、caption 能出去，如实报
>    `SEND_UNCONFIRMED` 重试≤3 次）；明天网络正常应顺。任务 5（带图率）看自然轮次即可。
> 4. 任务 6（抖音自带表情面板直发）未开工，低优先。

> **2026-10-29 结案**：四个问题全部处理完（v1.4.2 + v1.5.0）。
> ① 白框：探针在「ZCode 桌面窗口关闭」状态下实测唤醒 **无新窗口**（CLEAN）——
>    来源是旧版 `--surface desktop` 与凭据过期登录弹窗，已分别被
>    `--surface terminal` 和 `--no-browser` 修掉；`npm run probe:whitebox`
>    留作以后取证。②③ 已修（v1.4.2）。④ 已修（v1.4.2 拟人化 + v1.5.0 表情包）。
> 2/3/4 的分析和修法保留在下面存档。

## 后续跟进（2026-10-30）

| # | 事项 | 状态 |
|---|---|---|
| 1 | ~~DSH 0.2.2 第三方插件 client 面板 404~~ **10-30 结案：误诊**——0.2.2 对无 rev 的猜测 URL 按设计回 404；真 UI 实测 boot graph 有本插件行、面板完整渲染、API 全通（见 `docs/UPSTREAM-NOTES.md` 更正） | ✅ 非 bug |
| 2 | 值班大脑模式的表情包回复未在真宿主实测 | ✅ **10-31 真机闭环**（v1.6.0：新增 `douyin_dm_send`/`douyin_meme_pick` 工具 + `duty.provider/model` 模型路由 + `dsh-llm-pi-ai` 挂自定义网关；修掉 childEnv homedir 拐跑标记、发送确认看错气泡两个真 bug） |
| 3 | agent 驱动的 sticker 回复带图率 | ✅ sticker 轮全部带图（meme_pick 硬性要求）；自然轮次继续观察 |
| 4 | 抖音自带表情面板直发（只发账号已有表情） | ✅ **11-03 v1.9.0**：`emoji-list`/`emoji-send` + `douyin_emoji_list`/`douyin_emoji_send` 工具；面板截图进对话，按中文名发，回读确认 |
| 5 | 值班环境已知限制：宿主工具结果暂不能带图；无文件工具（不写日记） | ✅ **10-31 起 attachment 工具面已可用**：sticker_look / frames / emoji 面板图都作为 image 块进对话；仍无文件工具（日记跳过） |
| 6 | `douyin_im.py read` 偶发快速退出（exit 0、stdout 空，~1/5 概率）；下一轮自愈 | ✅ **11-03 v1.9.1**：8 连跑复现 1 次（status=0、空输出、31s）；trace 证明 Python 已 emit/exit0，JSON 丢在 Node/Win 管道侧。修法：`DOUYIN_IM_OUT_FILE` 原子回退文件 + 三处读方文件兜底 + 本轮重试一次 |
| 8 | **白框再现身（10-31 22:50 / 11-01 18:19，均与值班读私信 tick 严丝合缝）**：无头 Edge 间歇性漏真窗口（Edge 自动更新后 --headless=new 行为漂移一类）。两次复现尝试均未捕获（间歇性）；已加固——无头自动化浏览器加 --window-position=-32000,-32000（headless 下无副作用，漏了也只在校外闪；有头登录/验证流程不受影响）。监视器 ~/.dsh/whitebox-watch.log 持续取证 | ✅ 已加固，观察中 |
| 7 | ~~任务 6：抖音自带表情面板直发~~ **10-31 评估：挂起**——值班模型看不到面板缩略图，直发=随机发；等宿主 attachment 面落地后再做 | ✅ **11-03 前置依赖已解除**（v1.8.0 frames 之后），v1.9.0 完成 |

## 架构合并进度（D）

| 步骤 | 状态 |
|---|---|
| D1 共享回读判定（`lib/whale_readback.js`） | ✅ **11-04 v1.9.2**：文字/表情/卡片统一 `judgeDelivery`，两侧 tick 接入 + 7 项单测 |
| D2 共享任务提示词（`lib/whale_prompt.js`） | ✅ **11-04 v1.9.2**：`tools` / `shell` 两模式，旧文案逐字对比仅 video 一处措辞统一 + 6 项单测 |
| D3 回合主循环合并（brain 适配器） | ✅ **11-06 v1.9.3**：`runWatchRound` 引擎（lib/whale_round.js）+ 共享 readDm（lib/dm_reader.js）；修复调度器抹掉 shares 的 bug；fiber 不可读统一投递前 bail。**D1-D3 收官，两路径只剩 brain 适配器不同** |
| D4 值班大脑补日记 | ✅ **11-07 v1.10.0**：`douyin_diary_read`/`douyin_diary_write` 工具（lib/diary.js），路径固定 DSH home，与调度器共用同一份日记文件 |

## 状态与人格（E）

| 步骤 | 状态 |
|---|---|
| E1 心情/作息（`lib/mood.js`） | ✅ **11-10 v1.13.0**：精力/想念/无聊三轴漂移 + 事件 + 跨午夜作息；面板「现在」卡 + 摸摸头 |
| E2 可编辑人设（`persona.text`） | ✅ **11-10 v1.13.0**：≤800 字，拼进值班/调度器两条路径的任务提示词 |
| E3 桌宠联动（`lib/pet_bridge.js`） | ✅ **11-10 v1.13.0**：气泡 + 睡觉/起床；避开与 ZCode hook 共用的 `/work-status` 槽位 |

## 记忆分层（F，方案）

方案全文：[docs/MEMORY-LAYERS.md](docs/MEMORY-LAYERS.md)。

| 步骤 | 状态 |
|---|---|
| F0 现状诊断 | ✅ **11-11**：工作记忆 80 条/15KB，`facts` 0 条（`addFacts` 只有测试调用），日记 143KB 无检索，每轮只注入最近 6 条 + 自己 5 句 |
| F1 方案设计 | ✅ **11-11**：工作/情节/语义/反思四层 + 字符二元组索引 + 每日固化 + 会话轮换；含数据模型、验收指标、风险 |
| F2 Phase 1 实现 | ✅ **11-11 v1.14.0**：`lib/memory_layers.js`（profile/episodes/arcs/index/meta）+ 字符二元组索引 + `buildMemoryContext` + 迁移；真实数据 83 条情节/3035 索引词；两条 tick 已接入，私人日记默认不注入 |
| F3a 记忆固化 | ✅ **11-12 v1.14.1**：`lib/memory_consolidate.js`——新私信/日记 → facts/episodes；证据必须对上原话，私人日记标 private；独立调度器已接，真实 3 条素材 → 1 条情节 |
| F3b 会话轮换 | ✅ **11-15 v1.14.4**：`lib/session_rotate.js` + duty_agent `contextInfo/ask/rotate`——usage/7 天/200 轮触发；轮换前跑固化/反思；≤1400 字交接简报；`memory/session-epochs.json`；面板显示 eN·占用%。伪造宿主单测过，**真实 DSH 值班宿主待验证** |
| F3c 评测 + 面板 | ✅ **11-14 v1.14.2**：`tools/memory-eval.mjs` 30 题（hit@1 85.7% / hit@4 100%）；面板记忆卡 + overview/search/pin/pending/delete；低置信事实进待确认；配置偏好初始化置顶事实 |
| F4 Phase 3b | ✅ **11-14 v1.14.3**：`lib/memory_reflect.js`——最近 7 天情节 → 1–2 条叙事线；私人叙事线默认不注入；【最近这几周】注入 + 面板展示；真机 6 条情节 → 1 条 arc |
| F5 Phase 3c | ⬜ 暂不上向量召回：合成集 hit@4 100%，等真实问题集出现缺口再评估 |

## Roadmap（2026-11-22 排期，全部方向）

生产=闲置笔记本常驻；开发机只开发（DSH NEXT desktop profile 部署，值班默认关）。

| # | 方向 | 内容 | 预估 | 排期 |
|---|---|---|---|---|
| R1 | 值班轮换真机验证 | DSH NEXT 开值班按 [docs/DUTY-ROTATE-VERIFY.md](docs/DUTY-ROTATE-VERIFY.md) 跑一轮；发现问题当场修 | 0.5–1 天 | ✅ v1.14.5（全链路跑通，遗留见 §5） |
| R2 | 记忆迁移闭环 | `tools/memory-export.mjs`（export/push/verify → 私有仓 dsh-douyin-whale-memory）+ 笔记本恢复流程 | 0.5 天 | ✅ v1.14.5（dogfood PASS） |
| R3 | 真实语料评测 | 手写 30 题问题集（留本机不入库）跑 `--questions`，按结果调检索权重 | 0.5–1 天 | ✅ 基线 v1.15.1 → 调优 v1.15.2（负例误召修复：虚词二元组过滤；30 题 hit@1 87%/hit@4 100%/MRR 0.935 持平、负例 2/2）。`--questions` 支持 private/negative 语义；v1.16.1 工具化：`memory:eval:gen` / `memory:eval:local` |
| R4 | 面板记忆卡增强 | 情节 evidence 查看、待确认批量操作 | 1 天 | ✅ v1.15.0（看原话唯一出口 + 批量 20 条/一次写） |
| R5 | DSH NEXT 市场发布 | npm pack → tarball → dshmarket，笔记本一键装新版 | 0.5 天 | 部分完成 v1.16.1：`release:pack` 自动打 tarball + sha256 并挂 GitHub Release（市场认公网资产；README 写了打包安装差异与 `docs/UPGRADE.md`）。**完整市场发布仍暂缓**：dshmarket 不收本地包；打包安装会把 dataDir 切到 `~/.dsh/douyin-whale` 且要自备 Python 环境，笔记本迁移代价大。**11-29 走通收录流程**：市场目录在 awesome-dsh-plugin 仓库（PR 一个 `data/plugins/<owner>__<repo>.yml`，本地校验通过）；发版时除版本名资产外**必须同步上传固定名别名** `dsh-douyin-whale.tgz`（市场条目用 `releases/latest/download/` 指它，见 v1.22.1 已传）；repo 已加 `dsh-plugin` topic |
| R6 | 双机切换脚本 | `scripts/whale-switch.ps1`：停笔记本生产↔起本机值班 + IM_ALLOW_SEND 管理 | 0.5 天 | ✅ v1.15.1（`scripts/dev-duty.ps1 -Status/-Off/-On [-Yes]`，往返测试通过） |
| R7 | 白框取证 | 观察项：仅本机常驻调度器时复现 | — | 11-29 新增第三种成因并定位（DSH link 模式热载半成品 client.js → combo 解析炸 → 本体白框，重启即愈；见上方 10-29 存档的 2026-11-29 追记）。同日侧栏漏值班会话定性：pre-v1.14.6 创建的会话头部缺 origin，宿主 `sessionVisible()` 按 `origin==='subagent'` 过滤 —— 已直接补 e2/v1/v2 头部（备份 `~/.dsh/tmp/whale-header-backup-20261129`），e3 起由 v1.14.6+ 创建路径自动带 |
| R8 | 值班收轮优化 | dm_send 已发出后模型仍在生成 → 900s 超时收轮（回读兜住）；改成发出后提前收轮 | 0.5 天 | ✅ v1.14.9（含 lastSendInfo 死代码修复）；真机复核 ✅ 11-28（提前收轮 34s 实测 + SEND_UNCONFIRMED 冷却正确拦截随后的分享尝试，观察项 10） |
| R9 | 分享目标保活 | 分享面板只列「最近分享过的人」，目标不在面板时轮次必空转 | 0.5 天 | ✅ v1.15.3（`proactiveShare.linkFallback` 默认关：开启后退化成一条带链接文字；面板开关） |
| R10 | 记忆体检 | `/memory/health` 六项诊断（过期/重复/无引文/断引用/索引失配/积压）+ 面板体检卡 + 一键重建索引 | 0.5 天 | ✅ v1.16.0（诊断只提示不自动改；重建索引幂等；memory_layers 16 / panel_api 29 通过） |
| R11 | 记忆星图 | 把自我/性格/主人/事实/情节/叙事线/主题做成可交互 3D 星系；后续接衰减、共现边、图扩散回忆与思维链回放 | 2–3 天 | P1 ✅ v1.17.0（`memory_graph.js` + `/memory/graph` + canvas 3D 星图/时间布局/全屏/点选看原话；只读、原话不下发）。P2 ✅ v1.18.0（回忆强化 uses/last_used_at + `links.jsonl` 共现边 + `traces.jsonl`/`/memory/traces` + 星图轨迹回放；锁抽成 `memory_lock.js`；迁移包含 links/traces）。P3-lite ✅ v1.19.0（`memory_think.js` 激活扩散 + `/memory/think` + 面板联想链 + 心情星）。P3 续 ✅ v1.20.0（`expandByLinks` 扩散召回接进提示词，`memory.expand` 默认关 + `--expand-compare` 机制门禁；里程碑星 + owner 关系阶段 + 联想链中文标注）。实体抽取 ✅ v1.21.0（固化同一次调用顺带抽 entities，泛词黑名单 + 互相包含合并 + 星图实体星）。回放动画 + 实体治理 ✅ v1.22.0（「最近想起」逐星回放 k/n 动画；overview.entities + DELETE e_* + entityDeleted 黑名单防固化复活）。剩余：笔记本升级攒真实共现数据 → 真实题集对比过关后把 `memory.expand.enabled` 默认开；WebGL/Three 升级 |
| R12 | 面板 UI 冒烟自动化 | preview server + headless 浏览器，把手动验证固化成可重复测试 | 0.5 天 | ✅ v1.21.0（`tests/test_panel_ui.py` 7 项 DOM 断言，`npm run test:ui`；浏览器缺失 skip，不进默认门禁；canvas 点星仍走人工预览） |


| # | 问题 | 状态 |
|---|---|---|
| 1 | 白框 | ⚠️ 部分修复，等现场日志 |
| 2 | 回复顺序错乱 / 回错内容 | ✅ 已修 |
| 3 | 不回主人主动发的文字消息 | ✅ 已修 |
| 4 | 回复太机械、没人味 | ✅ 已修 |

---

## 1. 白框（未彻底解决）

**现象**：调度器唤醒 ZCode CLI 时，桌面会冒出一个大白色窗口（现在不抢前台，但窗口还在）。

**10-28 的新发现**
- `ZCODE_HOME` **不是 ZCode CLI 读取的变量**（全 bundle 只有 `ZCODE_DATA_BASE_DIR`，
  而且实测也被忽略）。之前那版「隔离 home」（`beaae96`）从来没生效过 —— 这条
  「已尝试」是假的。
- 用 `--surface terminal` + `--test-cli` 在 ZCode 桌面正在运行时做了 3 次唤醒：
  **没有产生任何新窗口**（`Get-Process` 前后快照一致，ZCode 主窗口句柄不变）。
- 用 VBS/cmd 启动调度器、跑 `--dry-tick`、启动 HTTP API：同样没有新窗口。
- 所以当前环境复现不出来；最可能是「ZCode 桌面没运行时 CLI 把它拉起来」这一场景。

**这一版做的**
- 唤醒参数加 `--no-browser`（凭据失效时不许拉浏览器/登录窗口）。
- 子进程强制 `DOUYIN_HEADLESS=1`（agent 侧所有抖音命令都无头）。
- 唤醒前后各拍一次可见窗口快照，出现新窗口时写日志：
  `[wake] ⚠️ 唤醒期间新窗口: <PID>|<进程名>|<标题>`。

**下次怎么做**
1. 复现后看 `~/.dsh/douyin-whale-scheduler.log` 里那行新窗口日志，直接定位进程。
2. 如果是 `ZCode.exe`：确认是不是桌面没开时 CLI 拉起的；考虑用
   `zcode.cjs app-server --stdio` 预热，或换纯 node 的模型调用（不再依赖桌面 CLI）。
3. 如果是 `msedge.exe`：检查 `DOUYIN_HEADLESS` 是否在某条子进程链路上丢了。

**2026-11-29 第三种成因（已定位，无需改码）**：DSH NEXT 本体白框——`link:` 模式下
改 client.js 改到一半时宿主/renderer 重载，combo 脚本解析炸（`SyntaxError: missing )
after argument list`，desktop-next 日志 `renderer.client uncaught-error`）→ 整窗白屏。
重启即愈（client.js 完成后宿主重载干净，desktop-next 日志 0 error 即健康）。
鉴别口诀：白框 + 日志有 renderer.client SyntaxError = 开发期热载撞上半成品；
白框 + 无日志 = 老的无头 Edge 泄窗路线。

---

## 2. 回复顺序错乱 + 回了对不上视频的内容（已修）

**根因（10-28 确认）**
- `scheduler.mjs` 的 `readState()` 跨天时把 `repliedIds` 和 `queue` **一起清空**。
  第二天私信页上还留着的旧卡片变成「新内容」，被按新顺序再回一遍 —— 这是
  「顺序乱、内容对不上号」的主因。
- `kind: note`（图文/失败的分享）被**直接标记已处理、一条消息都不发**，
  主人看到的就是「回复了但不知道是哪个视频」。
- 回复文本和 item_id 没有绑定，`send` 只发一条裸文本，agent 可以顺着最近对话回别的消息。

**修法**
- 状态模块 `scheduler/state.mjs`：跨天只清 `watches`/`loginFails`/冷却，保留
  `repliedIds`（上限 300）和 `queue`；队列按 `seen_at` 旧→新取第一条。
- 图文不再跳过：按文字内容回一句（不假装看过画面）。
- `lib/reply_marker.js`：唤醒前写标记，`douyin.mjs send` 发过一条就拒绝第二条，
  并把正文记进标记；调度器回读时按这条正文核对「回的就是这条内容」。
- `frames` 失败只回 `FRAMES_FAILED` 不发私信；每条最多试 3 次，超了标记 `failed`。

**验收**：`scheduler/state.test.mjs` 8 项 + `scheduler/send_gate.test.mjs` 3 项。

---

## 3. 不回主人主动发的文字消息（已修）

**根因**：`douyin_im.py` 早就把纯文字解析成 `kind: "text"` 并带 `from`，但队列只收
`dm.videos`（必须带 `item_id`），文字消息永远进不了队列。

**修法**
- 队列来源改成 `dm.messages`，`kind=text` 也入队（id = `from + 正文` 的哈希）。
- 文字走轻量提示词：不抽帧、不写日记，10–50 字接话。
- 每轮最多收最近 5 条文字，避免第一次接入把历史聊天一口气回完。

**已知限制**：主人连发两条一模一样的文字只会回一条（内容哈希去重）。

---

## 4. 回复太机械（已修）

**根因**：人设只有一行「称主人，自称本鱼/我/本小姐」，提示词只要求 80 字以内，
没有任何随机性或反重复约束，模型稳定收敛到「主人，……」句式。

**修法**
- `lib/persona.js`：每轮从池子里随机抽自称（我/咱/本鱼/本小姐）、语气、开头、
  emoji 数量。
- 提示词注入「最近说过的 5 句」，明确禁止重复开头和句式。
- 人设 + 值班 `systemPrompt` 同步重写，不再每条都以「主人」开头。
- emoji 走 `keyboard.insert_text`（CDP），Unicode emoji 可原样输入；
  抖音自带表情/贴纸需要操作表情面板，单独立项，这一版没做。

---

## 附：2026-10-27 停调度器时的现场

- 状态文件：`watches: 7`、`repliedIds: 10`（8 条视频 + 2 条被跳过的 note）、队列 10 条
- 唯一待回复：`7701273404049551526`
- 进程树 33740 → 32740 → 8316 已终止；无残留 msedge
- 清理了僵死的 `data/im.lock`（PID 34208 已不存在）
