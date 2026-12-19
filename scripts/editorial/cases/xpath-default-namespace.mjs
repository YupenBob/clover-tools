// xpath-default-namespace ガイド用例：XML フォーマッターでデフォルト名前空間のサンプルと検証結果を表示する。
export default async function ({ page, base, shot }) {
  await page.goto(`${base}/ja/tools/dev/xml-formatter/`);
  await page.waitForSelector('#xmlInput');

  const workspace = page.locator('.tool-workspace');
  await page.fill(
    '#xmlInput',
    '<feed xmlns="http://www.w3.org/2005/Atom"><entry id="post-7"><title>更新记录</title></entry></feed>',
  );
  await page.click('#xmlCheck');
  await page.waitForFunction(() => document.querySelector('#xmlStatus')?.textContent?.includes('XML は有効です'));
  await shot(workspace, 'default-namespace.jpg', {
    alt: '入力欄にデフォルト xmlns を含む Atom feed のサンプルが表示され、ステータス欄に XML は有効です と表示される',
    caption: 'デフォルト名前空間を使う Atom feed と、XML フォーマッターの検証結果',
    source: '/ja/tools/dev/xml-formatter/',
    purpose: 'デフォルト名前空間を含む XML サンプルが構文検証に通ることを示す',
  });
}
