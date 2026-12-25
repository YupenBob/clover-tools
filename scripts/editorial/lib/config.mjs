/** 流水线配置：默认值 + 本地覆盖（.editorial/config.json）。 */
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { STATE_PATHS } from './paths.mjs';

export const DEFAULT_CONFIG = {
  /** 槽位所在时区与时刻（24h，两位小时） */
  timezone: 'Asia/Shanghai',
  slots: ['06', '12', '18'],
  maxArticlesPerSlot: 1,
  maxArticlesPerDay: 3,

  /** push-main：通过 PAT 推送 main（默认，用户决定）；local-commit：只本地提交；review-branch：推分支并开 PR */
  publishMode: 'push-main',
  dryRun: false,

  quality: {
    minCjk: 1500,
    targetCjkMin: 1800,
    maxCjk: 6000,
    minH2: 5,
    minParagraphs: 5,
    minSources: 2,
    maxSources: 6,
    minInternalToolLinks: 2,
    minEvidenceClaims: 5,
    minReviewerConfidence: 0.7,
    maxSimilarity: 0.2,
    maxCsdnSimilarity: 0.25,
    maxTitleSimilarity: 0.6,
    minReadingMinutes: 2,
    maxDescriptionCjk: 120,
    minDescriptionCjk: 40,
    /** 简体中文指南的 SEO meta description 长度（Unicode 码点，Bing 建议 150–160）。 */
    seoDescriptionMinChars: 150,
    seoDescriptionMaxChars: 160,
    maxTitleCjk: 40,
    maxFirstParagraphCjk: 120,
  },

  /** 多语言：新增自动文章必须同时产出这些语言的译文（2026-11-06 决策，旧文章不回填） */
  translation: {
    languages: ['tw', 'en', 'ko', 'ja'],
    requireAll: true,
    mode: 'gated',
    /**
     * 翻译闸门。这些值以前只存在于被 gitignore 的 `.editorial/config.json` 里，
     * 意味着 CI 看不到它们、改动也不留 diff。放在这里作为默认值，config.json 仍可覆盖。
     * `.editorial/prompts/reviewer-zh.md` 里写明的 minConfidence 必须与这里一致，
     * 由 scripts/tests/editorial-reviewer-thresholds.test.mjs 拦截。
     */
    gate: {
      minScore: 11,
      maxScore: 13,
      minConfidence: 0.85,
      minEvidenceClaims: 30,
      maxSimilarity: 0.02,
      minPrimarySources: 1,
      requireNoWarnings: true,
    },
  },

  caps: {
    maxDraftAttempts: 2,
    minCandidates: 10,
    /** 候选准入的一手来源数与翻译评分满档（≥3 条）对齐，避免准入候选最高只能拿部分分。 */
    minPrimarySourcesPerCandidate: 3,
    /** 自动 Codex 选题：usable 低于 4 才触发，每日最多尝试 6 次（失败也计入成本上限）。 */
    autoTopicProposalsBelow: 4,
    maxAutoTopicProposalsPerDay: 6,
    /** 当天 Codex input token 超过此值后停止自动选题，保护内容生成额度。 */
    autoTopicDailyInputTokenLimit: 8000000,
    autoTopicProposalCount: 6,
    maxWebFetches: 40,
    maxMinutesPerTick: 45,
    consecutiveFailuresToPause: 2,
    throttleWindow: 6,
    throttleReviewPassRate: 0.8,
  },

  git: {
    branch: 'main',
    remote: 'origin',
    authorName: 'CloverTools Content Bot',
    authorEmail: 'content-bot@clovertools.cn',
    /** 流水线只允许改这些路径；前缀以 / 结尾表示目录 */
    allowedPaths: [
      'data/editorial-guides/',
      'src/lib/guides-auto.ts',
      'src/lib/guides-translated.ts',
      'public/article-images/',
      'public/article-assets/',
      'scripts/editorial/cases/',
    ],
    /** 人工复核后可随流水线一起推送的引导提交（sha 列表，通常用于初始化） */
    approvedCommits: [],
  },

  capture: {
    enabled: true,
    /** 工作区内安装的 Playwright 浏览器目录（.gitignore 已忽略） */
    browsersPath: '.playwright-browsers',
    devServerPort: 4399,
    baseUrl: 'http://127.0.0.1:4399',
    viewport: { width: 1280, height: 1000 },
  },

  /**
   * 后端路由：每个生产阶段由谁承担。
   * - draft/polish/altVerify/illustration：deepseek | codex | off
   * - translate：按语言分别路由（tw 走机械转换，其余默认 deepseek）
   * - review：保持 deepseek，且评审员不被告知作者后端
   * 切换只改 .editorial/config.json（gitignored），不产生仓库改动。
   */
  backends: {
    draft: 'deepseek',
    polish: 'off',
    altVerify: 'off',
    illustration: 'off',
    translate: { tw: 'mechanical', en: 'deepseek', ko: 'deepseek', ja: 'deepseek' },
    review: 'deepseek',
  },

  /** Codex CLI 运行参数（scripts/editorial/codex-run.mjs 读取） */
  codex: {
    command: 'codex',
    model: 'gpt-6-luna',
    sandbox: 'workspace-write',
    networkAccess: false,
    isolation: 'namespace',
    timeoutMinutes: { draft: 22, polish: 6, altVerify: 6, illustration: 8, translate: 12 },
  },

  /** 任务配比：每 3 篇≈2 新 + 1 升级 */
  taskMix: { 'new-guide': 2, 'upgrade-guide': 1 },

  /** 允许的新文章分类（与现有指南分类一致；不在列表内会被门禁拒绝） */
  contentCategories: [
    '开发实用',
    '日常实用',
    '趣味工具',
    '接口排错',
    '手作与图像',
    '日常排查',
    '专注与练习',
    '媒体处理',
    '写作与文档',
  ],
};

function deepMerge(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch === undefined ? base : patch;
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const current = out[key];
    out[key] =
      current && typeof current === 'object' && !Array.isArray(current) && value && typeof value === 'object' && !Array.isArray(value)
        ? deepMerge(current, value)
        : value;
  }
  return out;
}

/** 流水线固定生成物：即使本地 .editorial/config.json 覆盖了 allowedPaths，也必须允许。 */
const PIPELINE_ARTIFACT_PATHS = ['src/lib/guides-translated.ts'];

function withPipelineArtifacts(config) {
  if (!config.git || !Array.isArray(config.git.allowedPaths)) return config;
  config.git.allowedPaths = [...new Set([...config.git.allowedPaths, ...PIPELINE_ARTIFACT_PATHS])];
  return config;
}

export function loadConfig() {
  try {
    const raw = JSON.parse(readFileSync(STATE_PATHS.config, 'utf8'));
    return withPipelineArtifacts(deepMerge(structuredClone(DEFAULT_CONFIG), raw));
  } catch {
    return withPipelineArtifacts(structuredClone(DEFAULT_CONFIG));
  }
}

export function saveConfig(config) {
  mkdirSync(dirname(STATE_PATHS.config), { recursive: true });
  const tmp = `${STATE_PATHS.config}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(config, null, 2)}\n`);
  renameSync(tmp, STATE_PATHS.config);
}

export function ensureDefaultConfig() {
  let existing = null;
  try {
    existing = JSON.parse(readFileSync(STATE_PATHS.config, 'utf8'));
  } catch {
    existing = null;
  }
  if (!existing) {
    saveConfig(DEFAULT_CONFIG);
    return { created: true, config: DEFAULT_CONFIG };
  }
  return { created: false, config: loadConfig() };
}
