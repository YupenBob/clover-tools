import { CONFIG_FILE } from './paths.mjs';
import { readJson } from './util.mjs';

const REQUIRED = [
  'timezone',
  'publishMode',
  'author',
  'models',
  'timeoutsMinutes',
  'budget',
  'guard',
  'caps',
  'diff',
  'gates',
  'verify',
];

export function loadConfig() {
  const config = readJson(CONFIG_FILE, null);
  if (!config) {
    throw new Error(`missing ${CONFIG_FILE}`);
  }
  for (const key of REQUIRED) {
    if (!(key in config)) throw new Error(`tool-pipeline.config.json missing "${key}"`);
  }
  if (!config.diff.allowed?.length) throw new Error('config.diff.allowed must not be empty');
  return config;
}

export function itemVars(item) {
  return {
    cat: item.category,
    slug: item.slug,
    tool: item.slug,
  };
}

/**
 * 模型名归一：6.1-sol / 6.2-sol / 6.1-terra / 6-astra 已下线，统一映射到当前可用的 gpt-6-luna。
 * 与内容线 scripts/editorial/codex-run.mjs 的 MODEL_ALIASES 保持一致。
 */
export const MODEL_ALIASES = {
  'gpt-6.1-sol': 'gpt-6-luna',
  'gpt-6.2-sol': 'gpt-6-luna',
  'gpt-6.1-terra': 'gpt-6-luna',
  'gpt-6-astra': 'gpt-6-luna',
  'gpt-6.3-astra': 'gpt-6-luna',
};

export function normalizeModel(model) {
  const name = String(model ?? '').trim();
  return MODEL_ALIASES[name] ?? name;
}

export function codexModel(config, role) {
  return normalizeModel(config.models?.[role] ?? config.models?.builder ?? 'gpt-6-luna');
}

export function codexReasoning(config, role) {
  return config.reasoning?.[role] ?? 'high';
}

export function timeoutMs(config, role) {
  const minutes = config.timeoutsMinutes?.[role] ?? 30;
  return minutes * 60 * 1000;
}

export function budgetDeadline(config, runStartedAt) {
  const start = new Date(runStartedAt).getTime();
  return start + (config.budget?.maxTotalMinutes ?? 330) * 60 * 1000;
}
