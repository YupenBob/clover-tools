const PINNED = new Date('2026-12-25T22:15:00Z');
const SOURCE = '/tools/dev/symmetric-encrypt/';
const PLAINTEXT = 'AES demo';

const ALT_ENCRYPT = 'The encryption panel has AES, CBC, and Hex selected. The plaintext field shows AES demo, and the output field shows a line of hexadecimal characters.';
const CAPTION_ENCRYPT = 'The encryption panel shows AES, CBC, Hex, and a ciphertext line.';
const ALT_DECRYPT = 'The decryption panel has AES, CBC, and Hex selected. The input field shows a line of hexadecimal characters, and the output field shows AES demo.';
const CAPTION_DECRYPT = 'The decryption panel shows a ciphertext line and the decrypted plaintext.';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: PINNED });
  await page.clock.pauseAt(PINNED);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } finally {
    await cdp.detach();
  }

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
  await shot(workspace, 'aes-cbc-encrypt.jpg', {
    alt: ALT_ENCRYPT,
    caption: CAPTION_ENCRYPT,
    source: SOURCE,
    purpose: CAPTION_ENCRYPT,
  });

  await page.fill('#encInput', ciphertext);
  await page.click('#decBtn');
  await page.waitForFunction((plaintext) =>
    document.querySelector('#encStatus')?.textContent === '解密完成' &&
    document.querySelector('#encOutput')?.value === plaintext,
  PLAINTEXT);
  await shot(workspace, 'aes-cbc-decrypt.jpg', {
    alt: ALT_DECRYPT,
    caption: CAPTION_DECRYPT,
    source: SOURCE,
    purpose: CAPTION_DECRYPT,
  });
}
