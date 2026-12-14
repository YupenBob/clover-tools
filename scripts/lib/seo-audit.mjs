import { readFileSync } from 'node:fs';
import {
  LOCALES,
  languageFromPath,
  stripLanguage,
  localizedPath,
  alternateLanguages,
  isErrorPath,
  isIndexablePath,
} from '../../config/routes.mjs';
import { SEO_LIMITS } from '../../config/quality.mjs';
import { structuredData, auditBreadcrumbs, hasType } from './structured-data.mjs';
import {
  attributes,
  decodeEntities,
  pagePath,
  htmlTags,
} from './artifacts.mjs';

const GUIDE_ARTICLE_PATH = /^\/guides\/([^/]+)\/$/;
const TOOL_ARTICLE_PATH = /^\/tools\/(dev|daily|fun)\/([^/]+)\/$/;
const TOOL_PAGES_FILE = new URL('../../data/i18n-tool-pages.json', import.meta.url);
let toolManifestCache;
function toolManifest() {
  if (toolManifestCache === undefined) {
    try {
      toolManifestCache = JSON.parse(readFileSync(TOOL_PAGES_FILE, 'utf8'))?.tools ?? {};
    } catch {
      toolManifestCache = {};
    }
  }
  return toolManifestCache;
}
const GUIDE_TRANSLATIONS_FILE = new URL(
  '../../data/editorial-guides/translations.json',
  import.meta.url,
);

/** 译文清单是页面 hreflang 的数据源；读取失败时按“只有简体源”处理。 */
let guideManifestCache;
function guideManifest() {
  if (guideManifestCache === undefined) {
    try {
      guideManifestCache =
        JSON.parse(readFileSync(GUIDE_TRANSLATIONS_FILE, 'utf8'))?.slugs ?? {};
    } catch {
      guideManifestCache = {};
    }
  }
  return guideManifestCache;
}

/**
 * 指南文章只有存在译文时才输出对应 hreflang；旧文章（清单无记录）回退为仅有简体。
 * 其他页面继续使用路由策略（现在 /guides/ 列表页对五种语言开放）。
 */
function expectedAlternates(path) {
  const base = stripLanguage(path);
  if (base === '/guides/') {
    // 指南索引页：简体 + 至少有一篇译文的语言（与页面生成逻辑一致）。
    const withTranslation = new Set();
    for (const entry of Object.values(guideManifest())) {
      for (const locale of entry?.translations ?? []) withTranslation.add(locale);
    }
    const langs = ['zh', ...['tw', 'en', 'ko', 'ja'].filter((locale) => withTranslation.has(locale))].filter((locale) => Object.hasOwn(LOCALES, locale));
    return { langs, defaultLang: 'zh' };
  }
  const slug = stripLanguage(path).match(GUIDE_ARTICLE_PATH)?.[1];
  if (slug) {
    const entry = guideManifest()[slug];
    const translations = Array.isArray(entry?.translations)
      ? entry.translations.filter(
          (locale) => locale !== 'zh' && Object.hasOwn(LOCALES, locale),
        )
      : [];
    return { langs: ['zh', ...new Set(translations)], defaultLang: 'zh' };
  }
  const toolSlug = stripLanguage(path).match(TOOL_ARTICLE_PATH)?.[2];
  if (toolSlug && toolManifest()[toolSlug]) {
    const available = toolManifest()[toolSlug].langs ?? ['zh'];
    return { langs: available.filter((locale) => Object.hasOwn(LOCALES, locale)), defaultLang: 'zh' };
  }
  const langs = alternateLanguages(path);
  return { langs, defaultLang: langs.includes('zh') ? 'zh' : langs[0] };
}

export function auditSeoPage(content, file, siteUrl) {
  const problems = [];
  const path = pagePath(file);
  const lang = languageFromPath(path);
  const errorPage = isErrorPath(path);
  const tags = htmlTags(content)
    .filter((tag) => /^<(?:meta|link)\b/.test(tag))
    .map(attributes);
  const meta = (key, value) =>
    tags.find((tag) => tag[key] === value)?.content ?? '';
  const h1s = content.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/g) ?? [];
  if (h1s.length !== 1) problems.push(`h1 数量为 ${h1s.length}（应为 1）`);
  const title = decodeEntities(
    content.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.trim() ?? '',
  );
  const titleLength = [...title].length;
  const titleMin = SEO_LIMITS.titleMin[lang] ?? 0;
  if (
    !title ||
    titleLength > SEO_LIMITS.titleMax ||
    (!errorPage && titleLength < titleMin)
  )
    problems.push(
      `title 长度 ${titleLength} 不在 ${titleMin}~${SEO_LIMITS.titleMax}（${lang}）`,
    );
  const desc = meta('name', 'description');
  const descMin = SEO_LIMITS.descriptionMin[lang] ?? 0;
  const descMax = SEO_LIMITS.descriptionMax[lang] ?? SEO_LIMITS.descriptionMax.en;
  const descLength = [...desc].length;
  if (
    !desc ||
    (!errorPage && (descLength < descMin || descLength > descMax))
  ) {
    problems.push(
      `meta description 长度 ${descLength} 超出 ${descMin}~${descMax}（${lang}）`,
    );
  }
  const canonical = tags.find((tag) => tag.rel === 'canonical')?.href;
  try {
    const url = new URL(canonical);
    if (
      url.origin !== siteUrl ||
      url.search ||
      url.hash ||
      (!errorPage && url.pathname !== path)
    ) {
      problems.push(`canonical 与页面地址不一致（${canonical}）`);
    }
  } catch {
    problems.push(`canonical 缺失或不是有效的绝对地址（${canonical ?? ''}）`);
  }
  const htmlLang = attributes(content.match(/<html\b[^>]*>/)?.[0] ?? '').lang;
  if (htmlLang !== LOCALES[lang].htmlLang)
    problems.push(
      `html lang 应为 ${LOCALES[lang].htmlLang}（实际 ${htmlLang}）`,
    );
  if (meta('property', 'og:locale') !== LOCALES[lang].ogLocale)
    problems.push('og:locale 与页面语言不一致');
  const noindex = meta('name', 'robots')
    .split(/[\s,]+/)
    .includes('noindex');
  if (noindex === isIndexablePath(path))
    problems.push('robots noindex 与共享收录策略不一致');

  const { langs, defaultLang } = expectedAlternates(path);
  const expected = Object.fromEntries(
    langs.map((locale) => [
      LOCALES[locale].htmlLang,
      siteUrl + localizedPath(path, locale),
    ]),
  );
  if (langs.length) expected['x-default'] = siteUrl + localizedPath(path, defaultLang);
  const alternates = tags.filter(
    (tag) => tag.rel === 'alternate' && tag.hreflang,
  );
  if (alternates.length !== Object.keys(expected).length)
    problems.push(`hreflang 数量 ${alternates.length} 与可收录版本不一致`);
  for (const [locale, href] of Object.entries(expected)) {
    if (
      alternates.filter((tag) => tag.hreflang === locale && tag.href === href)
        .length !== 1
    ) {
      problems.push(`hreflang="${locale}" 应指向 ${href}`);
    }
  }

  // 页脚的语言入口必须是真实 <a>：语言切换器是 <select> + JS，<option value> 不是可爬链接，
  // 只靠它的话译文页在 HTML 里没有任何入链（2026-12-14 体检：606/820 页从首页不可达）。
  // 这里锁住「每个可收录版本都有一个指向它的 <a hreflang>」，模板一退化就会在构建期报红。
  const ownHreflang = LOCALES[lang].htmlLang;
  const expectedAnchors = Object.fromEntries(
    Object.entries(expected).filter(([locale]) => locale !== 'x-default'),
  );
  const footerAnchors = htmlTags(content)
    .filter((tag) => /^<a\b/i.test(tag))
    .map(attributes)
    .filter((attrs) => attrs.hreflang);
  const missingSelfEntry = !(ownHreflang in expectedAnchors);
  if (!missingSelfEntry) delete expectedAnchors[ownHreflang];
  for (const [locale, href] of Object.entries(expectedAnchors)) {
    const relative = href.replace(siteUrl, '');
    const matches = footerAnchors.filter(
      (anchor) => anchor.hreflang === locale && anchor.href === relative,
    );
    if (matches.length !== 1) {
      problems.push(
        `页脚缺少指向 hreflang="${locale}"（${relative}）的 <a> 语言入口（找到 ${matches.length} 个）`,
      );
    }
  }
  const unexpected = footerAnchors.filter((anchor) => !(anchor.hreflang in expectedAnchors));
  if (unexpected.length) {
    problems.push(
      `页脚语言入口多出未声明的 hreflang：${unexpected.map((anchor) => anchor.hreflang).join('、')}`,
    );
  }

  const data = structuredData(content);
  const blocks = data.nodes;
  problems.push(...data.problems, ...auditBreadcrumbs(blocks, canonical, siteUrl));
  const types = blocks.flatMap((block) => Array.isArray(block?.['@type']) ? block['@type'] : [block?.['@type']]);
  const base = stripLanguage(path);
  if (/^\/tools\/[^/]+\/[^/]+\/$/.test(base)) {
    for (const type of ['SoftwareApplication', 'BreadcrumbList']) {
      if (!types.includes(type)) problems.push(`缺少 ${type} JSON-LD`);
    }
    const usage =
      content.match(
        /<ul\b[^>]*class="usage-features"[^>]*>([\s\S]*?)<\/ul>/,
      )?.[1] ?? '';
    if ((usage.match(/<li\b/g) ?? []).length < SEO_LIMITS.featureMin)
      problems.push('「使用说明」功能要点不足');
    if (!content.includes('class="tool-about"'))
      problems.push('缺少「使用说明」区块');
  } else if (/^\/tools\/[^/]+\/$/.test(base)) {
    const list = blocks.find((block) => hasType(block, 'ItemList'));
    const count = (content.match(/class="tool-card"/g) ?? []).length;
    if (!list || list.numberOfItems !== count)
      problems.push('ItemList 工具数量与卡片不一致');
  } else if (base === '/') {
    for (const type of ['WebSite', 'Organization'])
      if (!types.includes(type)) problems.push(`缺少 ${type} JSON-LD`);
    const website = blocks.find((block) => hasType(block, 'WebSite'));
    if (website?.potentialAction?.['@type'] !== 'SearchAction')
      problems.push('WebSite 缺少 SearchAction');
  } else if (/^\/guides\/[^/]+\/$/.test(base)) {
    if (!types.includes('Article') || !types.includes('BreadcrumbList'))
      problems.push('指南缺少 Article / BreadcrumbList JSON-LD');
    const article = blocks.find((block) => hasType(block, 'Article'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(article?.dateModified ?? ''))
      problems.push('指南 dateModified 格式无效');
    if (article?.mainEntityOfPage !== canonical)
      problems.push('指南 mainEntityOfPage 与 canonical 不一致');
    if (article?.inLanguage !== LOCALES[lang].htmlLang)
      problems.push(
        `指南 inLanguage 应为 ${LOCALES[lang].htmlLang}（实际 ${article?.inLanguage ?? ''}）`,
      );
    if (!content.includes('class="article-sources"'))
      problems.push('指南缺少参考来源');
  }
  return problems.map((problem) => `${file}: ${problem}`);
}
