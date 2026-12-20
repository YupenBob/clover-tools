// Color converter screenshots for android-css-alpha-order.
// Show RGB-only values because the tool does not accept 8-digit Alpha values.
export default async function ({ page, base, shot }) {
  await page.goto(`${base}/tools/dev/color-convert/`);
  await page.waitForSelector('#colorHex');

  const workspace = page.locator('.tool-workspace');
  await page.fill('#colorHex', '#ff0000');
  await page.dispatchEvent('#colorHex', 'input');
  await shot(workspace, 'android-order.jpg', {
    alt: 'The color converter shows #ff0000 in the HEX field with a red preview and RGB and HSL values.',
    caption: 'The HEX field shows #ff0000 and the preview is red, with RGB and HSL values below.',
    source: '/tools/dev/color-convert/',
    purpose: 'Show the RGB-only value after extracting Alpha from the Android value.',
  });

  await page.fill('#colorHex', '#3366cc');
  await page.dispatchEvent('#colorHex', 'input');
  await shot(workspace, 'alpha-order.jpg', {
    alt: 'The color converter shows #3366cc in the HEX field with a blue preview and RGB and HSL values.',
    caption: 'The HEX field shows #3366cc and the preview is blue, with RGB and HSL values below.',
    source: '/tools/dev/color-convert/',
    purpose: 'Show the RGB-only value after extracting Alpha from the CSS value.',
  });
}
