import { expect, test } from '@playwright/test';
import { expectNoOverflow, feel, open, s } from './helpers';

test.use({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
const area = (name: string) => `.areas button:text-is("${name}")`;

test('a click on the body selects the muscle, its side and its area', async ({ page }) => {
  await open(page);
  // The camera is behind the body, so the body's left is on the left of the screen.
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.waitForTimeout(1300);
  const box = (await page.locator('.stage canvas').boundingBox())!;
  // Walk outwards from the spine at lower-back height until something is under the pointer.
  let tip = '';
  let at = { x: 0, y: 0 };
  for (let dx = 12; dx < 90 && !tip; dx += 6) {
    at = { x: box.x + box.width / 2 - dx, y: box.y + box.height * 0.43 };
    await page.mouse.move(at.x, at.y);
    await page.waitForTimeout(60);
    tip = (await page.locator('.tip[data-on=true] span').textContent({ timeout: 100 }).catch(() => '')) ?? '';
  }
  expect(tip).not.toBe('');
  await page.mouse.click(at.x, at.y);
  await expect(page.locator('.trail small')).toHaveText(tip);
  await expect(page.getByRole('radio', { name: 'Your left' })).toBeChecked();
});

test('dragging turns the body and selects nothing', async ({ page }) => {
  await open(page);
  const box = (await page.locator('.stage canvas').boundingBox())!;
  const mid = { x: box.x + box.width / 2, y: box.y + box.height * 0.4 };
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.down();
  await page.mouse.move(mid.x + 120, mid.y, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Where does it hurt?');
});

test('spreading pain shows the warning signs first, and a yes replaces the guidance', async ({ page }) => {
  await open(page);
  await page.locator(area('Lower back')).click();
  await page.locator('[data-pain=radiating]').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check these first');
  await expect(page.locator('.plan, .video, .body-mark')).toHaveCount(0);
  await expect(page.locator('.flags h2')).toHaveText([s('en', 'safety.emergency'), s('en', 'safety.urgent'), s('en', 'safety.doctor')]);
  await expect(page.locator('.flags button').first()).toContainText('fixture-emergency');
  await page.locator('.flags button').first().click();
  await expect(page.getByRole('alert')).toContainText('Get emergency help now');
  await expect(page.locator('.plan, .video, .body-mark')).toHaveCount(0);
  await page.getByRole('button', { name: 'I chose this by mistake' }).click();
  await page.getByRole('button', { name: 'None of these fit me' }).click();
  await expect(page.locator('.plan > li')).toHaveCount(1);
  // Videos may press harder than this pain allows.
  await expect(page.locator('.video')).toContainText('Most videos show firm pressing');
  await expect(page.locator('.video-face')).toHaveCount(0);
});

test('each urgency has its own stop screen, before the plan and from the plan', async ({ page }) => {
  await open(page);
  await page.locator(area('Lower back')).click();
  await page.locator('[data-pain=ache]').click();
  for (const from of ['check', 'plan']) for (const level of ['emergency', 'urgent', 'doctor'] as const) {
    if (from === 'plan') {
      await page.getByRole('button', { name: 'None of these fit me' }).click();
      await page.locator('.notice summary').click();
    }
    await page.locator(`.flags-${level} button`).click();
    await expect(page.getByRole('alert')).toContainText(s('en', `stop.${level}.title`));
    await expect(page.getByRole('alert')).toContainText(s('en', `stop.${level}.body`));
    await expect(page.locator('.plan, .video')).toHaveCount(0);
    await page.getByRole('button', { name: 'I chose this by mistake' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check these first');
  }
});

test('every kind of pain is checked first, and once is enough for the same area', async ({ page }) => {
  await open(page);
  const heading = page.getByRole('heading', { level: 1 });
  for (const pain of ['stiff', 'ache', 'sharp', 'radiating']) {
    await page.locator(area('Lower back')).click();
    await page.locator(`[data-pain=${pain}]`).click();
    await expect(heading).toHaveText('Check these first');
    await expect(page.locator('.plan, .video, .body-mark, .steps')).toHaveCount(0);
    await page.locator('.trail button').first().click();
  }
  await page.locator(area('Lower back')).click();
  await feel(page, 'stiff');
  await page.locator('.trail li').nth(1).getByRole('button').click();
  await page.locator('[data-pain=ache]').click();
  await expect(heading).toHaveText('Work on these, in this order');
  // Another side is another place.
  await page.locator('.trail li').nth(1).getByRole('button').click();
  await page.locator('.guide .segmented label').first().click();
  await page.locator('[data-pain=ache]').click();
  await expect(heading).toHaveText('Check these first');
});

test('cautions stand above the steps, and nothing is rated where nothing is pressed', async ({ page }) => {
  await open(page);
  await page.locator(area('Lower back')).click();
  await feel(page, 'ache');
  const pull = s('en', 'method.pressurePull');
  for (const [muscle, rated] of [['rectus-femoris', true], ['lumbar-erectors', false]] as const) {
    await page.locator(`.plan [data-muscle=${muscle}]`).click();
    const y = async (q: string) => (await page.locator(q).boundingBox())!.y;
    expect(await y('.cautions')).toBeLessThan(await y('.steps'));
    expect(await y('.cautions')).toBeLessThan(await y('.timer'));
    await expect(page.locator('.pressure ol')).toHaveCount(rated ? 1 : 0);
    await expect(page.getByText(pull)).toHaveCount(rated ? 0 : 1);
    await page.locator('.back').click();
  }
});

test('no method is invented when none fits, and an area without a guide says so', async ({ page }) => {
  await open(page);
  await page.locator(area('Lower back')).click();
  await page.locator('[data-pain=sharp]').click();
  await page.getByRole('button', { name: 'None of these fit me' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('No self-massage for this kind of pain');
  await expect(page.locator('.video')).toHaveCount(0);
  await page.getByRole('button', { name: 'Change: Lower back' }).click();
  await page.locator(area('Chest')).click();
  await page.locator('[data-pain=ache]').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The guide for this area is not ready');
});

test('the language changes in place, keeps the answers and is remembered; other choices are not', async ({ page }) => {
  await open(page);
  const loaded: string[] = [];
  page.on('request', (r) => loaded.push(r.url()));
  await page.locator(area('Lower back')).click();
  await feel(page, 'ache');
  await page.getByRole('radio', { name: '한국어' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(s('ko', 'plan.title'));
  await expect(page.locator('.plan > li').nth(2)).toContainText(s('ko', 'region.thigh-front.name'));
  await expect(page).toHaveTitle(s('ko', 'app.title'));
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie + location.search + location.hash)).toBe('{"massage-guide.lang":"ko"}{}');
  expect(loaded.every((u) => u.startsWith('http://localhost'))).toBe(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(s('ko', 'pick.title'));
});

test('works when storage is blocked', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }));
  const errors = await open(page);
  await page.getByRole('radio', { name: '日本語' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(s('ja', 'pick.title'));
  expect(errors).toEqual([]);
});

test('the whole flow works from the keyboard alone', async ({ page }) => {
  await open(page);
  const tabTo = async (selector: string) => {
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate((q) => !!document.activeElement?.matches(q), selector)) return;
    }
    throw new Error(`Tab never reached ${selector}`);
  };
  await tabTo('#search');
  await page.keyboard.type('calf');
  await page.keyboard.press('Enter');
  await tabTo('[data-pain=ache]');
  await page.keyboard.press('Enter');
  await tabTo('.guide .primary');
  await page.keyboard.press('Enter');
  await tabTo('[data-muscle=plantar-fascia]');
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
  expect(outline).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.locator('.steps li')).toHaveCount(3);
});

test('a video is loaded only after play, from the no-cookie address', async ({ page }) => {
  await page.route(/youtube/, (r) => r.fulfill({ contentType: 'text/html', body: 'player' }));
  await open(page);
  await page.locator(area('Lower back')).click();
  await feel(page, 'ache');
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.locator('.videos button').first().click();
  await expect(page.locator('iframe')).toHaveAttribute('src', /^https:\/\/www\.youtube-nocookie\.com\/embed\/en-fixture1\?/);
  // A video that may not be embedded is a link even here.
  await expect(page.locator('.videos a.video-face').first()).toHaveAttribute('href', /youtube\.com\/watch/);
});

test('says so before it shows videos in other languages only', async ({ page }) => {
  await open(page);
  await page.locator(area('Lower back')).click();
  await feel(page, 'ache');
  await expect(page.locator('.videos')).toBeVisible();
  await expect(page.locator('.video')).not.toContainText('in other languages');
  // The fixture has one calf video, in Korean.
  await page.locator('.trail button').first().click();
  await page.locator(area('Calf')).click();
  await feel(page, 'ache');
  await expect(page.locator('.video')).toContainText('There is no video in English here yet.');
});

test('without the model the list still leads to the guidance', async ({ page }) => {
  await page.route('**/body.glb', (r) => r.fulfill({ status: 404 }));
  await page.goto('/');
  await expect(page.locator('.stage')).toHaveAttribute('data-status', 'failed');
  await expect(page.getByRole('alert')).toContainText('The body model did not arrive');
  await page.locator(area('Lower back')).click();
  await feel(page, 'ache');
  await expect(page.locator('.plan > li')).toHaveCount(4);
  await page.unroute('**/body.glb');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.stage')).toHaveAttribute('data-status', 'ready');
  await expect(page.locator('.body-mark')).toHaveCount(4);
});

test('without WebGL the message says so', async ({ page }) => {
  await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('This browser cannot draw 3D graphics');
});

test('nothing is drawn while nothing changes', async ({ page }) => {
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    (window as unknown as { frames: number }).frames = 0;
    window.requestAnimationFrame = (f) => { (window as unknown as { frames: number }).frames++; return raf(f); };
  });
  await open(page);
  await page.waitForTimeout(1500);
  const before = await page.evaluate(() => (window as unknown as { frames: number }).frames);
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as unknown as { frames: number }).frames)).toBe(before);
  // The connection path plays once and then rests.
  await page.locator(area('Lower back')).click();
  await feel(page, 'ache');
  await expect(page.locator('.body-mark[data-coming]')).toHaveCount(0);
  await page.waitForTimeout(1200);
  const rest = await page.evaluate(() => (window as unknown as { frames: number }).frames);
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => (window as unknown as { frames: number }).frames)).toBe(rest);
});

test('with reduced motion the finished path is there at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await page.locator(area('Lower back')).click();
  await feel(page, 'ache');
  await expect(page.locator('.body-mark')).toHaveCount(4);
  expect(await page.locator('.body-mark[data-coming]').count()).toBe(0);
  await expect(page.locator('.link-line').first()).toHaveAttribute('d', /L/);
});

test('the depth control is folded away until it is asked for', async ({ page }) => {
  await open(page);
  await expect(page.locator('.depth')).toHaveCount(0);
  await page.getByRole('button', { name: 'Muscle depth' }).click();
  await page.locator('.depth label').last().click();
  await expect(page.getByRole('radio', { name: 'Deep' })).toBeChecked();
});

test('data-theme wins over the system theme, for the page and for the body', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page);
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const dark = await bg();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  expect(await bg()).toBe('rgb(255, 255, 255)');
  expect(dark).not.toBe('rgb(255, 255, 255)');
});

for (const width of [360, 1100]) test(`nothing overflows at ${width} px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 740 });
  await open(page);
  await expectNoOverflow(page);
  await page.locator(area('Lower back')).click();
  await expectNoOverflow(page);
  await feel(page, 'ache');
  await expectNoOverflow(page);
  // Video sits below the guidance.
  const [guide, video] = [await page.locator('.guide').boundingBox(), await page.locator('.video').boundingBox()];
  expect(video!.y).toBeGreaterThanOrEqual(guide!.y + guide!.height - 1);
  await page.locator('.plan button').first().click();
  await expectNoOverflow(page);
});

test('controls are at least 44 px and text contrast is AA in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const small = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, summary, .segmented label, input[type=text]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 43.5 || r.width < 43.5); }).map((e) => `${e.className} ${e.textContent}`));
  const faint = () => page.evaluate(() => {
    const parse = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => [r!, g!, b!].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i]!, 0);
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('.top *, .panel *, .disclaimer, .legend *, .stage-tools *')) {
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) || !el.getBoundingClientRect().width || el.closest('.sr-only')) continue;
      let host: HTMLElement | null = el, bg = [0, 0, 0, 0];
      while (host) { bg = parse(getComputedStyle(host).backgroundColor); if (bg.length < 4 || bg[3]! > 0) break; host = host.parentElement; }
      const [a, b] = [lum(parse(getComputedStyle(el).color)), lum(bg)].sort((x, y) => y - x) as [number, number];
      const ratio = (a + 0.05) / (b + 0.05);
      if (ratio < 4.5) out.push(`${ratio.toFixed(2)} ${el.className || el.tagName} ${el.textContent!.slice(0, 30)}`);
    }
    return out;
  });
  const check = async () => { for (const scheme of ['light', 'dark'] as const) { await page.emulateMedia({ colorScheme: scheme }); expect(await faint()).toEqual([]); } expect(await small()).toEqual([]); };
  await check();
  await page.locator(area('Lower back')).click(); await check();
  await feel(page, 'ache'); await check();
  await page.locator('.plan button').nth(1).click(); await check();
});

test('the credits name the model, its licence and the studies', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Credits' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Z-Anatomy');
  await expect(dialog).toContainText('CC BY-SA 4.0');
  await expect(dialog.locator('.sources a')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
