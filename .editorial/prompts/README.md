# 子代理任务书（2026-11-14 成本优化版）

本目录是 tick 时**直接发给子代理的任务书**，取代 `docs/EDITORIAL-AUTOMATION.md` 里内联的旧任务书。
格式统一：Lead 只发一句「读 `.editorial/prompts/<stage>.md` 并执行，参数如下…」，不再在 prompt 里重复规则。

## 发布政策（2026-11-14 用户决定）

- 每天的文章**默认只发布简体中文**（zh-only），不再强制产出 5 语言。
- zh 过完所有门禁后跑 `decide-translate.mjs`：质量分 ≥11/13 且过硬线 → 才翻译 tw/en/ko/ja；
  否则 `finish-run --warning "zh-only：翻译门槛未过"` 收尾。
- 质量分：篇幅/小节数/来源/一手来源/审校置信度/审校轮次各 0–2 分 + 相似度 -1…1 分（满分 13）；历史校准约 1/4 达标。
- 因此 `.editorial/config.json` 的 `translation.requireAll` 改为 `false`；翻译路径用
  `decide-translate --assert-applied` 做硬校验（4 语言齐全 + pass + confidence），保证不会半套发布。
- 旧 zh-only 文章不回溯翻译。

## 为什么改（实测成本）

单 tick（5 语言）成本 ≈ **$1.0–1.9**；token 里 97% 是 cacheRead（单价只有输入的 1/50），
**成本 60% 在输出 token（含推理），20% 在新输入，20% 在缓存**。也就是说：少走步数、少生成、少整篇重读，
比「压缩上下文长度」更有效。

| 阶段 | 旧成本 | 目标 | 手段 |
| --- | --- | --- | --- |
| Writer | $0.20–0.28 | ≈$0.16 | ≤60 步；证据 ≤45 条；不整篇读规则/示例 |
| zh 审校 r1+r2 | $0.28–0.45 | ≈$0.18 | 机械数字先脚本溯源；r2 改「续聊+diff 核验」 |
| 翻译 ×3 | $0.18–0.38 | ≈$0.14 | 纯文本正文 + 术语表；自跑静态校验到 exit 0 |
| i18n 审校 r1+r2 | $0.17–0.25 | ≈$0.13 | 机械项（s2t/中文 UI 文案）脚本前置；只复审 fail 的语言 |
| Lead 编排 | $0.16–0.46 | ≈$0.11 | 批处理命令、jq 摘要、读本目录 runbook 而非重造流程 |

按新政策，混合成本预期：zh-only tick ≈$0.5，5 语言 tick ≈$1.0，**平均 ≈$0.6–0.7/篇**（基线 $1.45）。

## 新流程要点（相对旧流程的增量）

1. **审校前跑两个机械预检**（不花 LLM 钱，只看脚本输出）：
   - `node .editorial/tools/precheck-zh.mjs --slug <slug> --strict`
   - `node .editorial/tools/precheck-i18n.mjs --slug <slug>`
   有 error 先修，再送 LLM 审校；这是「一轮过审」的主要来源。
2. **审校 round2 不再开新会话**：用 `send_message` 续原 Reviewer，只给 blocking 清单 + 修复处 diff，
   模板见 `review-verify.md`。只有「续聊也说不清」时才换 fresh Reviewer。
3. **i18n 审校只查语义**（事实一致、漏译、术语、内链），机械问题交给 precheck-i18n。
4. **正文目标长度 2300–2500 汉字**（下限仍是 1500，硬上限 6000）。
5. **每个 tick 结束跑一次成本归集**：`node .editorial/tools/usage-report.mjs --run <runKey>`，
   结果写 `.editorial/usage/<runKey>.json`，并在 tick 摘要里带一行成本。

## Codex/GPT 后端（2026-11-20 起）

- 写作阶段可切到 `codex exec`（`backends.draft=codex`，模型 `gpt-6.2-sol`）：**按 ChatGPT/Codex 套餐额度计费，不进 DSH 美元账本**，
  `usage-report` 会追加一行 `外部后端 codex … （套餐额度，未折美元）`。
- 墙钟成本：draft 阶段约 8–20 分钟/篇（22 分钟硬超时），polish/altVerify 各 3–6 分钟，illustration 3–8 分钟。
- 隔离与回退：仓库外 worktree 写作 → 白名单导入；失败/超时立即回退 DeepSeek Writer，同 tick 不重试第二次。
- 文风标准共用 `style-zh.md`，机械执行 `scripts/editorial/tools/precheck-style.mjs --strict`。

## 预算与红线

- 预算超了**只记录不阻断**（超预算自报，Lead 记一笔；下一 tick 再收）。
- 所有硬门禁不变：`verify-article.mjs`、`apply-draft/apply-translations` 的静态校验、`npm run check:all`、
  独立 Reviewer verdict=pass 且 confidence ≥0.7、5 语言必发、失败整篇回滚。
- 允许路径、作者、推送流程、部署验证全部照旧（见 `docs/EDITORIAL-AUTOMATION.md` 第三、四节）。

## 回滚

prompt 是纯文本：改坏直接恢复本目录文件即可（现役版本可另存 `.editorial/prompts/archive/`）。
脚本（`precheck-*.mjs`、`usage-report.mjs`）都在 `.editorial/tools/`，改坏从备份恢复，不进仓库、不影响发布。
