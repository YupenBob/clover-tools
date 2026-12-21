const ROUTE = '/tools/dev/http-status/';

const CAPTURES = [
  {
    code: '415',
    title: '415 Unsupported Media Type',
    name: 'status-415-media-type.jpg',
    alt: '状态码详情：不支持的媒体类型 · 4xx 客户端错误，列出含义、常见场景、常见原因和排查建议。',
  },
  {
    code: '400',
    title: '400 Bad Request',
    name: 'status-400-request.jpg',
    alt: '状态码详情：错误请求 · 4xx 客户端错误，列出含义、常见场景、常见原因和排查建议。',
  },
];

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(new URL(ROUTE, base).href, { waitUntil: 'load' });
  await page.waitForFunction(() => {
    const state = document.querySelector('#hsReference')?.getAttribute('data-presentation-state');
    return state === 'primary' || state === 'reveal';
  });
  if (!(await page.locator('#hsSearch').isVisible())) {
    await page.locator('#hsExit').focus();
    await page.keyboard.press('Enter');
  }

  const detail = page.locator('#hsDetail');
  for (const item of CAPTURES) {
    await page.locator('#hsSearch').fill(item.code);
    await page.locator('#hsConfirm').click();
    await detail.getByRole('heading', { name: item.title, exact: true }).waitFor();
    await page.waitForFunction(expected => location.hash === '#' + expected, item.code);
    await shot(detail, item.name, {
      alt: item.alt,
      caption: item.alt,
      source: ROUTE,
      purpose: '展示 HTTP 状态码详情',
    });
  }
}
