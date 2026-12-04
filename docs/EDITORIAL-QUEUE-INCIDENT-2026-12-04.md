# 内容流水线队列枯竭诊断与修复记录（2026-12-04）

## 第一步：只读诊断

读取 `.editorial/queue.json` 得到 135 项：`published=87`、`duplicate=39`、`blocked=4`、`candidate=5`；`pending=0`、`ready=0`、`in_progress=0`、`failed=0`、`skipped=0`。因此“total 大”来自已完成、判重、阻塞和候选历史项，不能代表可执行队列。

`scripts/editorial/watchdog.mjs` 在 7) 队列阶段先统计 candidate；低于 `caps.minCandidates`（本地配置为 10）时调用 `import-suggest` 补题，然后只按 `status === 'ready'` 计算 ready。如果为 0，默认会把优先级最高的 candidate 提升为 ready；只有关闭自动提升（`--no-auto-promote`）或补题后依然没有 candidate 时才以 `queue-empty` 返回。因此单凭 total>0 不足以唤醒；旧条目若都不是 ready/candidate 就会总量非零而 ready 为零。当前队列仍有 5 个 candidate，默认模式应提升一个；这次命令运行时还会受暂停、安全、未推送、配额、脏工作区和 token 等更早门禁影响。

结论：已核实的历史空转属于队列条目状态/可用候选枯竭，不是文章选题总量枯竭。watchdog 的状态筛选是明确且可解释的；现有逻辑会自动提升候选，但没有连续空队列告警。历史提到约 128–133 项，而本次只读快照为 135 项，反映队列仍在变化。

## 修复

- `scripts/editorial/verify-sources.mjs`：来源上限改为读取 `quality.maxSources`，缺省值 6；超限报错给出应精简到的数量。
- `.editorial/config.json` 与 `scripts/editorial/lib/config.mjs`：显式配置 `quality.maxSources=6`，本地与默认配置一致。
- `scripts/editorial/propose-topics.mjs`、`scripts/editorial/schemas/topic-proposals.schema.json`、`.editorial/prompts/topics-codex.md`：要求必填 `primarySource`，并在选题时指定来源白名单/排除生活常识主题；确定性校验要求其为 HTTPS 白名单域名且同时出现在 sources 中。白名单复用文章质量门禁的 `PRIMARY_SOURCE_DOMAINS`。
- `.editorial/tool-runs/severe-watchdog.mjs`：检查内容 watchdog 最近三条判定；若连续三次均为 `wake:false, reason=queue-empty`，加入 `content-queue-empty` 事件，交给既有 SEVERE 文件机制写出 `.editorial/watchdog/SEVERE.json`。

## 验证记录

实际执行：

```text
node --check scripts/editorial/verify-sources.mjs
node --check scripts/editorial/propose-topics.mjs
node --check .editorial/tool-runs/severe-watchdog.mjs
# 均退出 0
```

用隔离的临时 `.editorial` 状态目录和本机 HTTP fixture 验来源数量：

```text
DSH_EDITORIAL_STATE_DIR=<fixture> node scripts/editorial/verify-sources.mjs --slug sample --run sample-7
来源 7 条，超过单篇上限 6 条；请精简到 6 条以内后重试
# 退出 1，按预期拒绝

DSH_EDITORIAL_STATE_DIR=<fixture> node scripts/editorial/verify-sources.mjs --slug sample --run sample-6
"ok": true, "total": 6, "failed": []
# 六个 fixture URL 均返回 200，退出 0
```

另以隔离配置将 `quality.maxSources` 临时设为 7，七条样例通过且六条 fixture URL 全部返回 200，证明运行逻辑读取配置值；实际 `.editorial/config.json` 仍保持 6。临时配置和草稿位于 `/tmp`，未改生产队列或草稿。

```text
node scripts/editorial/watchdog.mjs --json
"wake": false,
"reason": "daily-limit-reached",
"runsToday": 3,
"publishedToday": 1,
"max": 3
```

这次真实运行在每日配额门禁提前返回，没有走到队列判定；所以它证实当前 wake 是被 daily limit 拦下，不可拿来证明当下 queue 状态。队列状态统计来自命令 `node -e "const q=require('./.editorial/queue.json'); console.log(q.items.reduce((a,x)=>(a[x.status]=(a[x.status]||0)+1,a),{}))"`，输出 `{ published: 87, duplicate: 39, blocked: 4, candidate: 5 }`。路径检视确认 `ready` 仅筛选 `status === 'ready'`，无 ready 时默认尝试 promotion；候选不足时先调用 `import-suggest`。

相关现有测试：

```text
node --test scripts/tests/editorial.test.mjs
tests 13, pass 13, fail 0
```

尝试执行 `node scripts/editorial/propose-topics.mjs --help` 时，它打印了用法后因现有同步 help 分支返回值与末尾 `.then()` 不兼容而报 `TypeError: main(...).then is not a function`。这不是本次来源门禁改动引入的；该 CLI 参数帮助问题未纳入修复。

## 未完成项与限制

- 仅编辑器本地的 `.editorial/config.json` 被 git 忽略，因此它不会出现在 `git status`；工作树中的运行时代码默认值也设为 6。
- 本轮 watchdog 实际被 `daily-limit-reached` 截断，未现场走到队列判定；queue-empty 代码路径与候选提升条件来自静态核对。
- 连续三轮 SEVERE 事件逻辑做了语法检查，未在真实 watchdog 日志中伪造三轮状态来触发告警，以免污染运行状态。
- `verify-sources` 超限由程序报错退出码 1；六条成功样例为通过，来源核验结果 `ok=true`。
