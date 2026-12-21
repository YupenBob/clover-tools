const ROUTE = '/tools/daily/sensitive-check/';

export default async function ({ page, base }) {
  await page.goto(new URL(ROUTE, base).href, { waitUntil: 'load' });
  await page.locator('#scCustom').fill('risk');
  await page.locator('#scInput').fill('ｒｉｓｋ');
  await page.locator('#scBtn').click();
  await page.locator('#scResult').getByText('No sensitive words detected', { exact: true }).waitFor();
  await page.locator('#scInput').fill('risk');
  await page.locator('#scBtn').click();
  await page.locator('#scResult').getByText('Total hits: 1', { exact: false }).waitFor();
}
