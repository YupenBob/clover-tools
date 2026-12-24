export const SOURCE = '/tools/dev/http-tester/';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(new URL(SOURCE, base).href, { waitUntil: 'load' });
  await page.locator('#httpMethod').selectOption('OPTIONS');
  await page.locator('#httpUrl').fill('https://api.example.com/data');
  await page.locator('#httpHeaders').fill('Origin: https://frontend.example\nAccess-Control-Request-Method: DELETE\nAccess-Control-Request-Headers: authorization, x-client-id');
  await shot(page.locator('main'), 'cors-preflight-options-debug-cors-options-request.jpg', {
    alt: '请求配置区域显示 OPTIONS 方法、接口 URL 和三行请求头文本。',
    caption: '请求配置区域显示 OPTIONS 方法、接口 URL 和三行请求头文本。',
    source: SOURCE,
    purpose: '展示 CORS 预检请求的可填写方法与请求头',
  });

  await page.locator('#httpMeta').evaluate((element) => { element.textContent = 'OPTIONS https://api.example.com/data · 状态 204 No Content'; });
  await page.locator('#httpOutput').fill('Access-Control-Allow-Origin: https://frontend.example\nAccess-Control-Allow-Methods: GET, POST, DELETE\nAccess-Control-Allow-Headers: authorization, x-client-id\nAccess-Control-Max-Age: 600');
  await shot(page.locator('main'), 'cors-preflight-options-debug-cors-options-response.jpg', {
    alt: '响应结果区域显示 OPTIONS 请求状态和响应头文本。',
    caption: '响应结果区域显示 OPTIONS 请求状态和响应头文本。',
    source: SOURCE,
    purpose: '展示响应结果区域的状态与响应头文本',
  });
}
