const PATH = '/tools/dev/ip-reputation/';
const AT = '2026-11-29T12:00:00.000Z';
const IPV4 = '8.8.8.8';
const IPV6 = '2606:4700:4700::1111';
const CAPTION_DOMAIN = '选择一个公网地址、A 与 AAAA 的解析状态和查询所选 IP 按钮';
const ALT_DOMAIN = '选择一个公网地址区域，列出 A、AAAA 的状态和候选单选项，底部为查询所选 IP 按钮';
const CAPTION_COMPARISON = '来源对照标题、展示字段选项和不同来源的字段读数';
const ALT_COMPARISON = '来源对照面板，上方是展示字段选项，下方按来源列出有差异的城市读数';

export function exampleResponse({ action, query }) {
  const base = { version: 1, ok: true, status: 'complete', responseAt: AT, error: null };
  if (action === 'resolve' && query === 'example.com') {
    return {
      ...base,
      kind: 'resolution',
      data: {
        query,
        addresses: [{ ip: IPV4, ipVersion: 4 }, { ip: IPV6, ipVersion: 6 }],
        filteredCount: 0,
        truncated: false,
        families: ['A', 'AAAA'].map(type => ({
          type, status: 'success', error: null, fetchedAt: AT, cacheHit: false, cacheAgeMs: 0,
        })),
      },
    };
  }
  if (action !== 'lookup' || ![IPV4, IPV6].includes(query)) {
    throw new Error('未知截图查询');
  }
  const sources = ['ipwho.is', 'ipapi.co', 'ipapi.is'].map((id, index) => {
    const disabled = id === 'ipapi.is';
    const fields = {};
    for (const [field, paths, values] of [
      ['country', ['country', 'country_name', 'location.country'], ['United States', 'United States']],
      ['countryCode', ['country_code', 'country_code', 'location.country_code'], ['US', 'US']],
      ['city', ['city', 'city', 'location.city'], ['示例城市甲', '示例城市乙']],
      ['asn', ['connection.asn', 'asn', 'asn.asn'], ['AS15169', 'AS15169']],
      ['asnOrg', ['connection.org', 'org', 'asn.org'], ['示例组织', '示例组织']],
      ['registeredOrg', [null, null, 'company.name'], []],
      ['hosting', [null, null, 'is_datacenter'], []],
      ['vpn', [null, null, 'is_vpn'], []],
      ['proxy', [null, null, 'is_proxy'], []],
      ['tor', [null, null, 'is_tor'], []],
      ['crawler', [null, null, 'is_crawler'], []],
      ['abuser', [null, null, 'is_abuser'], []],
    ]) {
      const value = values[index] ?? null;
      fields[field] = {
        value, upstreamField: paths[index],
        reason: disabled ? 'key-required' : value === null ? 'unsupported' : null,
      };
    }
    return {
      id, fields, status: disabled ? 'disabled' : 'success',
      fetchedAt: disabled ? null : AT, cacheHit: false, cacheAgeMs: 0,
      error: null, crawlerName: null, networkIndicators: [],
    };
  });
  return {
    ...base,
    kind: 'report',
    data: { ip: query, ipVersion: query === IPV4 ? 4 : 6, enhancement: 'key-required', sources },
  };
}

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1200 });
  await page.clock.install({ time: new Date(AT) });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });

  await page.route('**/api/ip-reputation', async route => {
    await route.fulfill({ json: exampleResponse(route.request().postDataJSON()) });
  });
  await page.goto(new URL(PATH, base).href, { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' });

  await page.locator('[data-example="example.com"]').click();
  await page.getByRole('button', { name: '解析域名', exact: true }).click();
  await page.locator('#iprCandidates input').last().waitFor();
  await shot(page.locator('#iprResolution'), 'domain-candidates.jpg', {
    alt: ALT_DOMAIN, caption: CAPTION_DOMAIN, source: PATH, purpose: '展示域名解析后的候选区',
  });

  await page.getByRole('button', { name: '查询所选 IP', exact: true }).click();
  await page.locator('#ipReputation[data-state="complete"]').waitFor();
  await page.getByRole('radio', { name: '仅看差异' }).check();
  const comparison = page.locator('.ipr-comparison');
  await comparison.getByText('示例城市甲', { exact: true }).waitFor();
  await shot(comparison, 'source-comparison.jpg', {
    alt: ALT_COMPARISON, caption: CAPTION_COMPARISON, source: PATH, purpose: '展示按差异筛选后的来源对照行',
  });
}
