const PINNED = new Date('2026-12-24T04:00:00Z');
const SOURCE = '/tools/dev/symmetric-encrypt/';
const PLAINTEXT = 'AES demo';

const ALT_INPUTS = 'The AES and CBC options are selected. The input field contains AES demo, the status says encryption completed, and the output field contains hexadecimal ciphertext.';
const CAPTION_INPUTS = 'AES and CBC are selected. The input is AES demo, encryption completes, and the output field shows hexadecimal ciphertext.';
const ALT_FAILURE = 'The AES and CBC options are selected. The input field contains hexadecimal ciphertext, the status says decryption failed, and the output field still contains hexadecimal text.';
const CAPTION_FAILURE = 'The AES and CBC tool displays a decryption failure while the output field retains hexadecimal text.';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: PINNED });
  await page.clock.pauseAt(PINNED);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  await page.goto(new URL(SOURCE, base).href, { waitUntil: 'load' });
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' });

  const workspace = page.locator('.tool-workspace');
  await page.selectOption('#encAlgo', 'AES');
  await page.selectOption('#encMode', 'CBC');
  await page.selectOption('#encOut', 'hex');
  await page.fill('#encKey', 'clover-secret');
  await page.fill('#encIv', 'a'.repeat(32));
  await page.fill('#encInput', PLAINTEXT);
  await page.click('#encBtn');
  await page.waitForFunction(() =>
    document.querySelector('#encStatus')?.textContent === '加密完成' &&
    /^[0-9a-f]+$/.test(document.querySelector('#encOutput')?.value ?? ''),
  );
  const ciphertext = await page.inputValue('#encOutput');
  await shot(workspace, 'tool-inputs.jpg', { alt: ALT_INPUTS, caption: CAPTION_INPUTS, source: SOURCE, purpose: 'Show AES-CBC input and successful encryption output' });

  await page.fill('#encInput', ciphertext.slice(0, -2) + '00');
  await page.click('#decBtn');
  await page.waitForFunction(() => document.querySelector('#encStatus')?.textContent === '解密失败');
  await shot(workspace, 'tool-result.jpg', { alt: ALT_FAILURE, caption: CAPTION_FAILURE, source: SOURCE, purpose: 'Show the tool status after a changed ciphertext is decrypted' });
}
