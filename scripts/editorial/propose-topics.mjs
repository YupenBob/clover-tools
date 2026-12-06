#!/usr/bin/env node
/**
 * Codex 选题：从真实需求信号里产出「问题型长尾」候选题目，供 Lead 审题后入队。
 *
 * 为什么需要它（2026-12-04 结论）：
 * - 旧的补题链路只有「工具 → 查询」这一条：`matchQueryToTool` 分数不够就丢，够就按 slug 判重；
 * - 站内 68 个工具 / 86 篇文章后，每条查询都必然落到「已发布」或「升级稿」，
 *   于是队列结构性枯竭（2026-12-02 起连续空转），而升级稿又必然撞「来源 ≤6 条」上限。
 * - 这里把「选题判断」交给 Codex（会读真实需求、会判断增量），把「质量门禁」留给确定性脚本。
 *
 * 用法：
 *   node scripts/editorial/propose-topics.mjs [--run <key>] [--count 6] [--apply] [--json]
 *
 * 产物：
 *   .editorial/topics/<run>/proposals.json   原始输出（schema 校验后）
 *   .editorial/topics/<run>/review.md        人读的审题表（含校验结论）
 *   --apply 时写入 .editorial/queue.json（status=candidate，source=codex-topics）
 *
 * 退出码：0 成功｜2 参数/环境错误｜4 codex 失败｜5 产物不合法
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, STATE_PATHS } from './lib/paths.mjs';
import { addOrReviveQueueCandidate, getActiveQueueSlugs } from './lib/queue-promotion.mjs';
import { ensureDefaultConfig, loadConfig } from './lib/config.mjs';
import { loadSiteCorpus, loadToolIndex } from './lib/corpus.mjs';
import { ensureStateDirs, loadQueue, saveQueue } from './lib/state.mjs';
import { readGscDir } from './lib/gsc.mjs';
import { validateTopic } from './lib/topic-validation.mjs';
import { recordStageFailure } from './lib/stage-events.mjs';

const EXIT = { ok: 0, usage: 2, codex: 4, invalid: 5 };
const SCHEMA = join(ROOT, 'scripts/editorial/schemas/topic-proposals.schema.json');
const PROMPT_TEMPLATE = join(ROOT, '.editorial/prompts/topics-codex.md');
const telemetry = { runKey: null, artifactFile: null };
/** 不作为选题来源的站点（博客/教程/AI 站）。 */
function parseArgs(argv) {
  const options = { count: 6, apply: false, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--run') options.run = argv[++index];
    else if (arg === '--count') options.count = Number(argv[++index]);
    else if (arg === '--apply') options.apply = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '-h' || arg === '--help') options.help = true;
    else throw new Error(`未知参数：${arg}`);
  }
  return options;
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

const shortHash = (value) => createHash('sha1').update(String(value)).digest('hex').slice(0, 10);
const clampText = (text, max) => {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
};

/** 站内清单：已发布文章 + 工具索引（Codex 判断「有没有写过」的唯一依据）。 */
function buildSiteDoc(guides, tools) {
  const lines = ['# 站内现状', '', `文章 ${guides.length} 篇，工具 ${tools.length} 个。`, '', '## 已发布文章', '', '| slug | 标题 | 工具 | 开头 |', '| --- | --- | --- | --- |'];
  for (const guide of guides) {
    lines.push(`| ${guide.slug} | ${clampText(guide.title, 40)} | ${guide.toolSlug ?? '—'} | ${clampText(guide.text, 70)} |`);
  }
  lines.push('', '## 工具清单', '', '| slug | 名称 | 关键词 | 分类 |', '| --- | --- | --- | --- |');
  for (const tool of tools) {
    const keywords = (tool.keywords ?? []).slice(0, 6).join('、');
    lines.push(`| ${tool.slug} | ${clampText(tool.name, 24)} | ${clampText(keywords, 60)} | ${tool.category ?? '—'} |`);
  }
  return `${lines.join('\n')}\n`;
}

/** 需求信号：Search Console（真数据）> 搜索联想词 > 历史判重查询（负样本）。 */
function buildDemandDoc({ gscRows, queue }) {
  const items = queue.items ?? [];
  const lines = [];

  lines.push('# 需求信号', '');
  if (gscRows.length > 0) {
    lines.push('## Search Console 查询（真实点击/展现，优先）', '', '| 查询 | 点击 | 展现 | CTR | 平均排名 |', '| --- | --- | --- | --- | --- |');
    for (const row of [...gscRows].sort((a, b) => (b.impressions ?? 0) - (a.impressions ?? 0)).slice(0, 120)) {
      lines.push(`| ${clampText(row.query, 60)} | ${row.clicks ?? 0} | ${row.impressions ?? 0} | ${row.ctr ?? 0} | ${row.position ?? 0} |`);
    }
    lines.push('');
  } else {
    lines.push('## Search Console 查询', '', '（本轮没有 Search Console 数据：不要假装有点击/展现，也不要编造搜索量。）', '');
  }

  const suggestionQueries = items
    .filter((item) => item.source === 'suggest' || item.source === 'gsc')
    .map((item) => item.primaryQuery)
    .filter(Boolean);
  if (suggestionQueries.length > 0) {
    lines.push('## 采集到的搜索查询（联想词/GSC，按优先级排序）', '');
    for (const query of [...new Set(suggestionQueries)].slice(0, 80)) lines.push(`- ${clampText(query, 60)}`);
    lines.push('');
  }

  const duplicates = items.filter((item) => item.status === 'duplicate').map((item) => item.primaryQuery).filter(Boolean);
  if (duplicates.length > 0) {
    lines.push('## 已判定重复的查询（站内已有能覆盖的内容，**换个说法也请不要再提**）', '');
    for (const query of [...new Set(duplicates)].slice(0, 60)) lines.push(`- ${clampText(query, 60)}`);
    lines.push('');
  }

  lines.push('## 提示', '', '- 联想词只是「有人在搜」的弱信号，不代表现有内容答不了；判重以站内文章语义为准。', '- 真实痛点常常不在联想词里，而在「格式/编码/转义/权限/超时/幂等/大小限制」这类具体故障场景上。', '');
  return `${lines.join('\n')}\n`;
}

function buildQueueDoc(queue) {
  const pending = (queue.items ?? []).filter((item) => item.status !== 'published' && item.status !== 'rejected');
  const lines = ['# 已在队列的题目（不要重复提议）', ''];
  if (pending.length === 0) lines.push('（空）');
  for (const item of pending) {
    lines.push(`- [${item.status}/${item.type ?? '—'}] ${clampText(item.primaryQuery ?? item.slug ?? item.id, 60)}`);
  }
  lines.push('');
  return `${lines.join('\n')}\n`;
}

/** 确定性校验：Codex 的提议必须过这一关才允许入队。 */
function buildPrompt({ runKey, count }) {
  const template = readFileSync(PROMPT_TEMPLATE, 'utf8');
  const header = [
    '> 本文件由 propose-topics.mjs 生成；模板：`.editorial/prompts/topics-codex.md`。',
    '',
    `- runKey: \`${runKey}\``,
    '- 输入清单：`site.md`、`demand.md`、`queue.md`（都在当前工作目录，先全读）',
    `- 本轮最多产出：${count} 个题目（少而精优先，少于 ${count} 个是允许的）`,
    '',
    '输出要求：严格按给定 JSON Schema 输出一个 JSON 对象（顶层字段 `topics` / `rejected` / `notes`），不要输出任何其他文字。',
    '',
  ].join('\n');
  return `${header}\n${template}`;
}

function main() {
  ensureStateDirs();
  ensureDefaultConfig();
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log('用法：node scripts/editorial/propose-topics.mjs [--run <key>] [--count 6] [--apply] [--json]');
    return EXIT.ok;
  }
  const config = loadConfig();
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
  const runKey = options.run ?? `topics-${stamp}`;
  const dir = join(STATE_PATHS.dir, 'topics', runKey);
  telemetry.runKey = runKey;
  telemetry.artifactFile = join(dir, 'proposals.raw.json');
  const ws = join(dir, 'ws');
  mkdirSync(ws, { recursive: true });

  return Promise.resolve().then(async () => {
    const tools = (await loadToolIndex(ROOT)).tools;
    const guides = await loadSiteCorpus(ROOT);
    const queue = loadQueue();
    const { rows: gscRows } = readGscDir(STATE_PATHS.gsc);

    writeFileSync(join(ws, 'site.md'), buildSiteDoc(guides, tools));
    writeFileSync(join(ws, 'demand.md'), buildDemandDoc({ gscRows, queue }));
    writeFileSync(join(ws, 'queue.md'), buildQueueDoc(queue));
    const promptFile = join(dir, 'prompt.md');
    writeFileSync(promptFile, buildPrompt({ runKey, count: options.count }));
    const prompt = readFileSync(promptFile, 'utf8');

    const outLast = join(dir, 'proposals.raw.json');
    const argv = [
      join(ROOT, 'scripts/editorial/codex-run.mjs'),
      '--stage', 'draft',
      '--run', runKey,
      '--prompt-file', promptFile,
      '--cwd', ws,
      '--schema', SCHEMA,
      '--out-last', outLast,
      '--timeout-min', '14',
      '--network',
    ];
    let codexOk = true;
    let codexDetail = 'ok';
    try {
      execFileSync(process.execPath, argv, { cwd: ROOT, stdio: 'pipe', timeout: 16 * 60_000, maxBuffer: 32 * 1024 * 1024 });
    } catch (error) {
      codexOk = false;
      recordStageFailure('codex-run', error.status, { runKey });
      codexDetail = `exit ${error.status ?? '?'}：${clampText(error.stderr ?? error.message, 300)}`;
    }
    // codex-run 的 --schema 会校验 out-last，但以本脚本自己的校验为最终依据
    const raw = existsSync(outLast) ? readFileSync(outLast, 'utf8') : '';
    let parsed = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    if (!parsed || !Array.isArray(parsed.topics)) {
      const payload = { ok: false, reason: 'invalid-proposal-artifact', codexOk, codexDetail, dir, raw: clampText(raw, 400) };
      console.log(JSON.stringify(payload, null, 2));
      return EXIT.invalid;
    }

    const guideSlugs = new Set(guides.map((guide) => guide.slug));
    const toolSlugs = new Set(tools.map((tool) => tool.slug));
    const queueSlugs = getActiveQueueSlugs(queue);

    const seen = new Set();
    const accepted = [];
    const rejected = [];
    for (const topic of parsed.topics) {
      const problems = validateTopic(topic, { guideSlugs, toolSlugs, queueSlugs });
      if (seen.has(topic.slug)) problems.push('本轮重复提议同一 slug');
      seen.add(topic.slug);
      if (problems.length === 0) accepted.push(topic);
      else rejected.push({ topic, problems });
    }

    const reviewLines = [
      `# 选题提案 · ${runKey}`,
      '',
      `- codex: ${codexOk ? 'ok' : codexDetail}`,
      `- 提议 ${parsed.topics.length} 个，通过确定性校验 ${accepted.length} 个，未通过 ${rejected.length} 个`,
      '',
      '## 通过校验（待人工审题）',
      '',
      '| # | slug | 标题 | 主查询 | 分类 | 风险 | 预计字数 |',
      '| --- | --- | --- | --- | --- | --- | --- |',
    ];
    accepted.forEach((topic, index) => {
      reviewLines.push(`| ${index + 1} | ${topic.slug} | ${clampText(topic.title, 30)} | ${clampText(topic.primaryQuery, 24)} | ${topic.category} | ${topic.overlapRisk} | ${topic.estimatedCjk} |`);
    });
    for (const [index, topic] of accepted.entries()) {
      reviewLines.push('', `### ${index + 1}. ${topic.title}`, '');
      reviewLines.push(`- slug：\`${topic.slug}\``, `- 主查询：${topic.primaryQuery}`, `- 角度：${topic.angle}`);
      reviewLines.push(`- 增量：${topic.whyIncremental}`, `- 最近文章：\`${topic.closestExistingSlug}\`（风险 ${topic.overlapRisk}）`);
      reviewLines.push(`- 关联工具：${(topic.relatedToolSlugs ?? []).join('、')}`);
      reviewLines.push(`- 截图计划：${topic.screenshotPlan}`);
      for (const source of topic.sources ?? []) reviewLines.push(`- 来源：${source.url} —— ${source.whyAuthoritative}`);
    }
    if (rejected.length > 0) {
      reviewLines.push('', '## 未通过校验', '');
      for (const entry of rejected) reviewLines.push(`- \`${entry.topic.slug ?? '?'}\`：${entry.problems.join('；')}`);
    }
    if (Array.isArray(parsed.rejected) && parsed.rejected.length > 0) {
      reviewLines.push('', '## Codex 主动否掉的查询', '');
      for (const entry of parsed.rejected) reviewLines.push(`- ${entry.query} —— ${entry.reason}`);
    }
    reviewLines.push('', '## Codex 说明', '', clampText(parsed.notes, 400), '');
    const reviewFile = join(dir, 'review.md');
    writeFileSync(reviewFile, `${reviewLines.join('\n')}\n`);

    let applied = 0;
    if (options.apply && accepted.length > 0) {
      const store = loadQueue();
      const known = new Set((store.items ?? []).filter((item) => item.status !== 'rejected').map((item) => String(item.slug ?? '')));
      const now = new Date().toISOString();
      for (const [index, topic] of accepted.entries()) {
        const candidate = {
          id: `topic-${shortHash(topic.slug)}`,
          type: 'new-guide',
          status: 'candidate',
          priority: 320 - index * 10,
          score: 320 - index * 10,
          toolSlug: topic.relatedToolSlugs?.[0] ?? null,
          slug: topic.slug,
          primaryQuery: topic.primaryQuery,
          angle: topic.angle,
          category: topic.category,
          source: 'codex-topics',
          evidence: {
            proposedAt: now,
            runKey,
            whyIncremental: topic.whyIncremental,
            closestExistingSlug: topic.closestExistingSlug,
            overlapRisk: topic.overlapRisk,
            relatedToolSlugs: topic.relatedToolSlugs ?? [],
            primarySource: topic.primarySource,
            sources: topic.sources ?? [],
            screenshotPlan: topic.screenshotPlan,
            estimatedCjk: topic.estimatedCjk,
          },
          createdAt: now,
          updatedAt: now,
        };
        const result = addOrReviveQueueCandidate(store, candidate, {
          matchesActive: (item, next) => item.slug === next.slug,
          matchesRejected: (item, next) => item.slug === next.slug,
        });
        if (result.revived) {
          known.add(topic.slug);
          applied += 1;
          continue;
        }
        if (known.has(topic.slug)) continue;
        if (!result.added) continue;
        known.add(topic.slug);
        applied += 1;
      }
      if (applied > 0) saveQueue(store);
    }

    const payload = {
      ok: accepted.length > 0,
      runKey,
      dir,
      codexOk,
      codexDetail: codexOk ? 'ok' : codexDetail,
      proposed: parsed.topics.length,
      accepted: accepted.length,
      rejectedByValidator: rejected.length,
      applied,
      reviewFile,
      top: accepted.map((topic) => ({ slug: topic.slug, title: topic.title, primaryQuery: topic.primaryQuery, risk: topic.overlapRisk })),
    };
    if (options.json) console.log(JSON.stringify(payload, null, 2));
    else {
      console.log(`${reviewLines.slice(0, 40).join('\n')}`);
      console.log(`\n完整审题表：${reviewFile}`);
    }
    return accepted.length > 0 ? EXIT.ok : EXIT.invalid;
  });
}

function recordRun(code) {
  let artifactBytes = 0;
  try {
    artifactBytes = statSync(telemetry.artifactFile).size;
  } catch {
    // Missing output is recorded as zero bytes.
  }
  try {
    mkdirSync(STATE_PATHS.dir, { recursive: true });
    appendFileSync(join(STATE_PATHS.dir, 'runs.log'), `${JSON.stringify({ at: new Date().toISOString(), event: 'propose-topics-run', runKey: telemetry.runKey, exitCode: code, artifactBytes })}\n`);
  } catch {
    // Keep process outcome independent of telemetry logging.
  }
  if (code !== EXIT.ok) recordStageFailure('propose-topics', code, { runKey: telemetry.runKey });
}

Promise.resolve().then(() => main()).then((code) => {
  recordRun(code);
  process.exit(code);
}).catch((error) => {
  console.error(JSON.stringify({ ok: false, reason: 'propose-topics-failed', error: String(error.stack ?? error).slice(0, 600) }, null, 2));
  recordRun(EXIT.codex);
  process.exit(EXIT.codex);
});
