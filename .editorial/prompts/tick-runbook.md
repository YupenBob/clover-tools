# Tick 运行手册（2026-11-20 改版：Codex 写作后端 + 精确改动清单）

> 一次 tick = 1 篇简体文章。**默认只发布简体中文**；只有通过「翻译门槛」的高质量文章才产出
> tw/en/ko/ja 四份译文。规则细节以 `docs/EDITORIAL-AUTOMATION.md` 为准。
> 本版新增：来源 manifest/digest 前置、Codex 隔离写作与白名单导入、精确改动清单提交、AI 示意图验收。
> 所有命令在仓库根执行。

## 0. 守卫（watchdog，先跑它再决定要不要干活）
```bash
node scripts/editorial/watchdog.mjs --json
```
- `wake=false` → **只回一行** `watchdog: skip <reason>` 并结束：不读文件、不调其它工具、不写摘要（这是省 token 的关键）。
- `wake=true` → 按 `reason` 继续：
  - `deploy-verify-pending` / `push-pending` → 只做第 2 步（续传），做完直接收尾；当天配额已满时**不要**再写作。
  - `tick-due` → 完整走第 1–12 步。

```bash
[ -f .editorial/PAUSED ] && echo PAUSED   # watchdog 已判，双保险
git status --porcelain                    # 记录 tick 开始前已存在的无关改动（见 1.7）
```

## 0.5 整趟驱动（P5 默认路径：Codex 干整趟，Lead 只做复核/翻译复核/收尾）

```bash
node scripts/editorial/tick-driver.mjs prepare --json    # 选源→冻结摘录→写作→自检→导入→截图→核验→预检（失败自动开新 Codex 会话（最小上下文）自修 1 次）
```
- 退出码 2 / `skipped:true` → 只回一行 `tick-driver: skip <reason>`，结束（本趟无事）。
- `next: "awaiting-review"` → 走第 7 步 zh 独立复核：
  - `verdict=pass` → 把 `_meta.reviewerVerdict/reviewerConfidence/verifiedAt` 写进草稿 `guide.json`，然后
    `node scripts/editorial/tick-driver.mjs land --run <runKey>`
  - `verdict=fail` 有 blocking → `node scripts/editorial/tick-driver.mjs repair --run <runKey> --reason review --feedback <review.json>`，再复审。
- `land` 输出 `translate:false` → 直接 `node scripts/editorial/tick-driver.mjs finalize --run <runKey>`（提交/推送/部署校验/收尾一条龙）。
- `land` 输出 `translate:true` → `node scripts/editorial/tick-driver.mjs i18n --run <runKey>`（tw 机械 + en/ko/ja Codex + 落盘 + precheck-i18n）→ 多语复核写回 `_meta.translation` → `finalize`。
- **部署陷阱**：内容推送后 ~20 分钟内不要再往 main 推提交（含维护提交），否则 CI 的 deploy job 会因「main 已前移」而 `skipped`，页面不会上线；补救办法是推一个空的 `chore: trigger production deploy`。
- 退出码 3 或 `.editorial/runs/<runKey>/escalate.json` 存在 → 自修预算用尽，**这时才需要 Lead 亲手诊断**（先看 `.editorial/runs/<runKey>/driver.log`）。

判活顺序不变：先第 0 步 watchdog，`wake=false` 立刻停。下面第 1–12 步是手工路径 / 回退路径（整趟驱动不可用时使用）。

## 1. 准备
```bash
node scripts/editorial/tick-prepare.mjs --slot auto
```
`proceed:false` 时按 `reason` 结束。成功则拿到 `runKey/date/slot/item{slug,toolSlug,type}/draftDir`。

### 1.5 后端路由
```bash
node -e 'const c=require("./.editorial/config.json");console.log(JSON.stringify(c.backends))'
```
记录本趟：`draft=<codex|deepseek> polish=<codex|off> altVerify=<...> illustration=<...>`。
`backends.draft=codex` 才走 3B 分支；任何 codex 阶段失败都回退 deepseek，**不得空跑或降门禁**。

### 1.6 来源 manifest + digest（必须在 Writer 之前）
1. Lead 选 5–7 条一手来源（官方文档/RFC/源码），写成 `.editorial/runs/<runKey>/source-manifest.json`：
   ```json
   {"slug":"<slug>","frozenAt":"<ISO>","sources":[{"id":"S1","url":"…","title":"…","sections":["关键词"]}]}
   ```
2. 抓取并生成摘录：
   ```bash
   node scripts/editorial/source-digest.mjs --run <runKey>
   ```
   `exit 0` 才继续；有抓取失败就换 URL 或删掉该条，不要留死链。

### 1.7 记录既有无关改动
```bash
node -e 'const {execSync}=require("child_process");const p=execSync("git status --porcelain -uall",{encoding:"utf8"}).split("\n").filter(Boolean).map(l=>l.slice(3).trim());require("fs").writeFileSync(".editorial/runs/<runKey>/pre-existing.json",JSON.stringify({paths:p},null,2))'
```
用于后面 `stage-changes` / `check-workspace-scope` 区分「别的任务留下的改动」与「本趟越权」。

## 2. 续传（若上一 tick 未收尾）
```bash
git log --oneline origin/main..main                                   # 有未推送提交 → node scripts/editorial/push-main.mjs
node .editorial/tools/usage-report.mjs --run <上一个runKey>            # 顺手记上一个 tick 成本
node scripts/editorial/deploy-verify.mjs --run <上一个runKey>          # 待验证部署；失败按 rollback 流程
```

## 3. Writer

### 3A 分支：`backends.draft=deepseek`（回退路径）
```
读 .editorial/prompts/writer.md 并执行。
参数：runKey=<runKey> slug=<slug> toolSlug=<toolSlug> type=<new-guide|upgrade-guide>
```
来源只能引用 1.6 的 digest；交付前自跑 `precheck-zh --strict` 与 `precheck-style --strict`。

### 3B 分支：`backends.draft=codex`
```bash
node scripts/editorial/codex-worktree.mjs --prepare --run <runKey> --slug <slug>
# 后台跑（写 prompt 文件：writer.md + writer-codex.md + item + digest 清单）
node scripts/editorial/codex-run.mjs --stage draft --run <runKey> --slug <slug> \
  --cwd /tmp/clovertools-codex/<runKey> --prompt-file .editorial/runs/<runKey>/draft-prompt.md \
  --expect .editorial/drafts/<slug>/guide.json --expect .editorial/drafts/<slug>/evidence.json \
  --timeout-min 22
node scripts/editorial/import-draft.mjs --run <runKey> --slug <slug>        # 白名单导入 + sha 复验
node scripts/editorial/codex-worktree.mjs --cleanup --run <runKey>
```
- `codex-run` 退出码：0 成功｜3 超时｜5 产物不达标 → 立即回退 3A，并在收尾时 `finish-run --warning "backend-fallback"`（只在最终状态写一次）。
- `import-draft` 非 0：说明 model 写了越权文件或产物缺失 → 不导入、回退 3A；现场保留在 `/tmp/clovertools-codex/<runKey>`。
- 预算 ≤60 步、证据 ≤45 条、browser evidence ≤12 项。

### 3.5 工作区对账
```bash
node scripts/editorial/check-workspace-scope.mjs --run <runKey>
```
非 0 → 先处理越权文件（删除或问用户），**不要直接进 4**。

## 4. 来源核验（Lead 自己跑）
```bash
node scripts/editorial/verify-sources.mjs --slug <slug> --run <runKey>
```

## 5. 截图（沙箱执行）
```bash
node scripts/editorial/capture-tool.mjs --slug <slug> --timeout-min 6    # 建议后台 job
node scripts/editorial/inject-images.mjs --slug <slug>
```
`capture-tool` 现在把用例放进独立 namespace + Node permission 模型执行，**dev server 在沙箱外启动**；
超时会自动清理残留进程。`read_image` 看 2 张图，逐字核对 alt/caption 只描述可见像素。

### 5.5 alt/caption 复核（P2，`backends.altVerify=codex` 时启用）
```bash
node scripts/editorial/codex-run.mjs --stage altVerify --run <runKey> --slug <slug> \
  --cwd /tmp/clovertools-codex/<runKey> --prompt-file .editorial/runs/<runKey>/alt-prompt.md \
  --schema scripts/editorial/schemas/alt-suggestions.schema.json --timeout-min 6
```
模型只给建议 JSON（按 file+sha256 绑定）；Lead 用脚本把建议写回 case 常量，再由 `inject-images` 派生
`captures.json` 与正文三处（**单一事实源：case 常量**）。

### 5.6 AI 示意图（P4，`backends.illustration=codex` 时启用）
```bash
node scripts/editorial/codex-run.mjs --stage illustration --run <runKey> --slug <slug> \
  --cwd /tmp/clovertools-codex/<runKey> --prompt-file .editorial/runs/<runKey>/illustration-prompt.md \
  --timeout-min 8
node scripts/editorial/insert-illustration.mjs --run <runKey> --slug <slug>
node scripts/editorial/tools/precheck-illustration.mjs --slug <slug> --draft-dir .editorial/drafts/<slug>
```
每篇 ≤1 张、`/article-assets/<YYYY-MM>/<slug>.jpg`、alt 前缀「AI 生成示意图：」、caption 后缀「（AI 生成示意图，非界面截图）」、≤400KB。

## 6. 机械预检（zh，必须先过）
```bash
node .editorial/tools/precheck-zh.mjs --slug <slug> --json > .editorial/drafts/<slug>/precheck-zh.json
node .editorial/tools/precheck-zh.mjs --slug <slug> --strict
node scripts/editorial/tools/precheck-style.mjs --slug <slug> --json .editorial/drafts/<slug>/style.json
node scripts/editorial/tools/precheck-style.mjs --slug <slug> --strict
```

## 7. zh 独立复核 r1（子代理，fresh，不告知作者后端）
```
读 .editorial/prompts/reviewer-zh.md 并执行。参数：runKey=<runKey> slug=<slug>
```
`verdict=pass`、`confidence ≥0.7`、`blockingIssues` 必须是数组（空数组也要写）才继续。

## 8. 修复 + 复审（最多 1 轮，续聊）
- Lead 只改 blocking；每条修完把「修复后原文」写进 `.editorial/runs/<runKey>/fix-notes.md`。
- 按 `.editorial/prompts/review-verify.md` 用 `send_message` 续原 Reviewer（预算 ≤15 步），不要新开。
- 复审仍 fail → `failed` + 清理草稿 + 结束（不降级发布）。

## 9. 落盘 zh + 首轮门禁
```bash
# 先把 _meta.reviewerVerdict/reviewerConfidence/verifiedAt 写进 guide.json
node scripts/editorial/apply-draft.mjs --slug <slug> --run <runKey>
node scripts/editorial/verify-article.mjs --slug <slug> --run <runKey>   # requireAll=false：缺译文只是 warning
```

## 10. 翻译门槛决策（关键分支）
```bash
node .editorial/tools/decide-translate.mjs --run <runKey> --json > .editorial/runs/<runKey>/translate-decision.json
node .editorial/tools/decide-translate.mjs --run <runKey>
```
- 质量分模型：篇幅/结构/来源/一手来源/审校置信度/审校轮次各 0–2 分 + 相似度 -1…1 分，满分 13，**≥11 分**且过硬线才翻译。
- 需要特批时：`--force true`（翻译）/`--force false`（只发中文）。

### 分支 A：`translate=false` → 只发简体中文
```bash
ASTRO_TELEMETRY_DISABLED=1 npm run check:all
node scripts/editorial/stage-changes.mjs --run <runKey>          # 只暂存本趟精确清单（含 public/article-assets/）
node scripts/editorial/check-workspace-scope.mjs --run <runKey>
git commit -m 'content: add guide "<title>" (zh only)'
node scripts/editorial/push-main.mjs
node scripts/editorial/finish-run.mjs --run <runKey> --status published --slug <slug> --title "<title>" \
  --commit <sha> --push-ok --push-sha <sha> --deploy-status pending \
  --warning "zh-only：翻译门槛未过（质量分 <score>/13）"
```

### 分支 B：`translate=true` → 5 语言
1. tw 机械转换：`node scripts/editorial/translate-tw.mjs --slug <slug> --run <runKey>`
2. en/ko/ja：
   - `backends.translate.<lang>=codex`（当前 en 已开）：先 `codex-worktree.mjs --prepare --run <runKey> --slug <slug> --force`
     （会把 zh 定稿 `guide.json` 一起带进工作区），然后
     ```bash
     node scripts/editorial/codex-run.mjs --stage translate --run <runKey> --slug <slug> \
       --cwd /tmp/clovertools-codex/<runKey> --prompt-file .editorial/runs/<runKey>/translate-en-prompt.md \
       --expect .editorial/drafts/<slug>/translations/en.json --timeout-min 12
     node scripts/editorial/import-draft.mjs --run <runKey> --slug <slug>
     ```
     prompt 用 `.editorial/prompts/translator-en-codex.md`；失败/超时 → 该语言回退 DeepSeek Translator，不留空。
   - 其它语言用 Translator 子代理：
     ```
     读 .editorial/prompts/translator.md 并执行。参数：runKey=<runKey> slug=<slug> lang=<en|ko|ja>
     ```
   - 译文复核仍是 DeepSeek 的 `reviewer-i18n.md`；Lead 把每语言 verdict/confidence 写回译文 `_meta.translation`
     （`reviewerVerdict=pass`、`reviewerConfidence ≥0.7`），否则 `apply-translations` 会拒绝。
3. 机械预检（i18n，必须 0 error）：
   ```bash
   node .editorial/tools/precheck-i18n.mjs --slug <slug> --json > .editorial/runs/<runKey>/precheck-i18n.json
   node .editorial/tools/precheck-i18n.mjs --slug <slug>
   ```
4. 多语复核 r1：`读 .editorial/prompts/reviewer-i18n.md 并执行。参数：runKey=<runKey> slug=<slug>`；
   fail 的语言按「续聊 + 差异核验」复审（只复审 fail 的语言）。
5. 回写每语言 verdict/confidence → 逐语言 `build.mjs <lang>` + `check.mjs <lang>`（必须 exit 0）。
6. 落盘与强校验：
   ```bash
   node scripts/editorial/apply-translations.mjs --slug <slug> --run <runKey>
   node .editorial/tools/decide-translate.mjs --run <runKey> --assert-applied
   node scripts/editorial/verify-article.mjs --slug <slug> --run <runKey>
   ASTRO_TELEMETRY_DISABLED=1 npm run check:all
   node scripts/editorial/stage-changes.mjs --run <runKey>
   node scripts/editorial/check-workspace-scope.mjs --run <runKey>
   git commit -m 'content: add guide "<title>"'
   node scripts/editorial/push-main.mjs
   node scripts/editorial/finish-run.mjs --run <runKey> --status published --slug <slug> --title "<title>" \
     --commit <sha> --push-ok --push-sha <sha> --deploy-status pending
   ```
   `--assert-applied` 是硬闸：决策为翻译的稿件必须 4 语言全部存在且复核 pass，否则整篇不发布。

## 11. 推送后核对
```bash
git fetch -q && [ "$(git rev-parse HEAD)" = "$(git ls-remote origin refs/heads/main | cut -f1)" ] && echo pushed-ok
```

## 12. 收尾（必做）
```bash
node .editorial/tools/usage-report.mjs --run <runKey>
```
- 摘要 ≤12 行：标题/slug/URL、门禁结果、**本趟后端（draft=codex …）与 codex 阶段用量**、翻译决策、各语言 verdict、commit/push/部署状态、队列、**成本行**、耗时。
- 摘要后 `compact_conversation()`。

## 硬规则（违反即停）
1. 写作后端不得执行 git 写操作；Codex 只在隔离 worktree 里写，主仓由 `import-draft` 白名单导入。
2. codex 失败必须回退 deepseek；不得空跑、不得降门禁、同一 tick 不重试第二次。
3. 提交只走 `stage-changes`（精确清单），禁止目录级 `git add`。

## Lead 省钱纪律（v2：token 优先）
- **一轮只做一件事**：先 `watchdog` 判活；`wake=false` 立刻停，别为了「看一眼」读 runbook。
- 独立命令同一批发出；输出用 `| tail -20`、`--json > 文件`，不整篇打印。
- 每一步只读该步骤需要的文件：不整篇读 guide.json（用 `jq -r .content | head -c 1500`）、不列全目录、不重复读同一文件。
- 大文件（日志/JSONL）只取尾部；审校交给子代理读，Lead 只拿结论。
- 不整篇 `cat` 文章 JSON；用 `jq -r '.content' | head -c 1500` 或 `read` 指定 offset。
- 每篇最多 2 轮 zh 审校、1 轮 i18n 修复；续聊复审代替新开 Reviewer。
