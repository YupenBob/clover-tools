const ROUTE = '/tools/daily/image-convert/';
const PINNED = new Date('2026-12-12T18:00:00Z');
const CAPTION_REJECTED = '原图栏显示「未选择」，结果栏显示「尚未转换」，中间显示不支持动画或序列的提示。';
const ALT_REJECTED = CAPTION_REJECTED;
const CAPTION_RESULT = '红底 A、蓝底 B 与蓝底 B 的 JPG 预览并排显示，转换区有 PNG 原图、JPG 结果和「下载图片」。';
const ALT_RESULT = CAPTION_RESULT;

// Generated and checked by the draft's node-evidence.mjs.
const SAMPLE_GIF = 'R0lGODlheABQAIEAAP///74jIwAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQEPAAAACwAAAAAeABQAAAI/wADCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatzIsaPHjyBDihxJsqTJkyhTqlzJsqXLlzBjypxJs6bNgQBy6tzJs6fOmyl9Ch0KFOXQozyLnkTKFIBSk02RPi0Z9ehUklWJXhWZVehWjVkRhv0KcaxBs2QboiW4Nq3CtgLhuj0oV+7cgnWr3mWYN+rehX2b/n2rl27hwYb9JhaMeDFTsYcbs408WbHkyozPUr4c+PFlzJ41W/4coLNU0nG7qt6JOvXq1a1Lv4bdejZt1LZVx87ddTfvzZJ/A29s2mrt4XYHF9eKG/lwxMu9Hh8N+nRz6jifK3eOPTj3zKSj+0703V12eejfQ4dPb319+eR/xfckD7668ev1s5/f/l57fPb3uZefawMSByBzAqpnH4KfyZfUdAXCF9uEFFZo4YUYZqjhhhx26OGHIIa4V0AAIfkEBVoAAgAsAAAAAHgAUACB////I0vDAAAAAAAACP8AAwgcSLCgwYMIEypcyLChw4cQI0qcSLGixYsYM2rcyLGjx48gQ4ocSbKkyZMoU6pcybKly5cwY8qcSbNmTAA4c+IUwLOnz59Ae9oUqVNn0KNIh4YsmhOp059KQTLd+bRq1I9TAVS1erVj1q1Pu3qdCtapWI5fyx49u1EtQrdsI8I1ODeuw7oE8dpdqFdg371vywYGC/iu4IN/Cxf8m1jxQMaHHSeETFjy5MiLMVvOXJmu5s2PP/sVDZryVtCISTeWbJor6ryqSW9Wu/r1aNqnbfPFnVv3Zd5hff8GnlT4YOJrjadGnlw5Z+ZAnXvu/Ny17tbBfWM3K3x7ce2xqdtr9t78evje5sWHVo+afFDj7qN3P299PP3s6dHDZl/6Pnfw/NWmWHxQzQdWWvJJt95WCBao4G0MkvXegxBW1aBPFFb41IVCZagWhzxlGMCHEib4IIlMlSfiiiy26OKLMMYo44w01mjjjTh2FRAAOw==';
const FRAME_A = 'iVBORw0KGgoAAAANSUhEUgAAAHgAAABQCAYAAADSm7GJAAABDElEQVR4nO3cwQnDMBAAwTikE7uRNO404l6SEvwwwsoyU4AQLPcQHFr2df0+yHrefQHGEjhO4DiB4wSOEzhO4DiB4wSOEzhO4LjX3Re46n0cQ8//bNvQ80czwXECxwkcJ3CcwHECxwkct8y+k3X1nXv2jh19/t1McJzAcQLHCRwncJzAcQLHCRwncJzAcQLHCRwncJzAcQLH/f1e9JnRe9OzM8FxAscJHCdwnMBxAscJHJd/B4/ei56dCY4TOE7gOIHjBI4TOE7gOIHjBI4TOE7gOIHjBI4TOE7gOIHjBI4TOE7gOIHjBI4TOE7guOn/i+YaExwncJzAcQLHCRwncJzAcQLHCRwncJzAcT8dtxSmtNevmgAAAABJRU5ErkJggg==';
const FRAME_B = 'iVBORw0KGgoAAAANSUhEUgAAAHgAAABQCAYAAADSm7GJAAABFElEQVR4nO3awQ3CMBAAQYLoJJRBB1AuHYQy6CWU4EeEHK1mvnnE0uoeJ3tZn9t+Ies6+wD8l8BxAscJHCdwnMBxAscJHCdwnMBxAsfdZh9g5Pt+TP3//fWZ+v+jTHCcwHECxwkcJ3CcwHECx51+Dz5qtMeO9uzR97PvySY4TuA4geMEjhM4TuA4geMEjhM4TuA4geMEjhM4TuA4gePy98FH31Wf/b53xATHCRwncJzAcQLHCRwncFx+D/YumjSB4wSOEzhO4DiB4wSOEzhO4DiB4wSOEzhO4DiB4wSOy98HexdNmsBxAscJHCdwnMBxAsct63PbZx+C/zHBcQLHCRwncJzAcQLHCRwncJzAcQLHCRz3A3W2GglqrYQvAAAAAElFTkSuQmCC';

export default async function ({ page, base, shot }) {
  const ic = name => page.locator('#ic' + name);
  const workspace = page.locator('#imageConvert');
  const waitProcess = state => page.locator(`#imageConvert[data-process="${state}"]`).waitFor();

  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.setFixedTime(PINNED);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } catch (error) {
    if (await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone) !== 'UTC') throw error;
  } finally {
    await cdp.detach();
  }

  await page.goto(base + ROUTE, { waitUntil: 'load' });
  if (!await ic('Pick').isVisible()) await ic('Exit').click();
  await page.waitForFunction(() => !document.querySelector('#icFormat').disabled);
  await workspace.evaluate((element, encoded) => {
    const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([bytes], 'red-blue.gif', { type: 'image/gif' }));
    element.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
  }, SAMPLE_GIF);
  await workspace.and(page.locator('[data-error-code="animated"]')).waitFor();
  await ic('Status').waitFor();
  await shot(workspace, 'gif-input-rejected.jpg', {
    alt: ALT_REJECTED, caption: CAPTION_REJECTED, source: ROUTE,
    purpose: '展示直接拖入 GIF 后的提示以及原图和结果状态。',
  });

  await ic('File').setInputFiles({ name: 'frame-B.png', mimeType: 'image/png', buffer: Buffer.from(FRAME_B, 'base64') });
  await waitProcess('ready');
  await ic('Format').selectOption('jpg');
  await ic('Convert').click();
  await waitProcess('success');
  await ic('Download').waitFor();

  // Display the decoded source frames beside a copy of the tool's actual result preview.
  await ic('Reveal').evaluate(async (container, sourceFrames) => {
    const strip = document.createElement('div');
    strip.id = 'gifFrameComparison';
    strip.style.cssText = 'display:flex; justify-content:center; flex-wrap:wrap; gap:1rem; margin:0 0 1rem; text-align:center';
    const cards = [
      ['原 GIF 第一帧', 'data:image/png;base64,' + sourceFrames[0]],
      ['原 GIF 第二帧', 'data:image/png;base64,' + sourceFrames[1]],
      ['JPG 结果预览', document.querySelector('#icResultPreview').href],
    ];
    for (const [label, url] of cards) {
      const figure = document.createElement('figure');
      figure.style.margin = '0';
      const image = new Image(180, 120);
      image.src = url;
      await image.decode();
      const caption = document.createElement('figcaption');
      caption.textContent = label;
      figure.append(image, caption);
      strip.append(figure);
    }
    container.prepend(strip);
  }, [FRAME_A, FRAME_B]);

  await shot(workspace, 'gif-frame-jpg-result.jpg', {
    alt: ALT_RESULT, caption: CAPTION_RESULT, source: ROUTE,
    purpose: '对照原 GIF 的两帧与本站实际导出的蓝 B JPG。',
  });
}
