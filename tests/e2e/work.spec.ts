import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { Routine } from '../../src/domain/schema';
import { expectNoOverflow, feel, LANGS, LOCALE, open, s, SIZES } from './helpers';

/** The way home and the standing stretches, with the released files. */
const [routine] = JSON.parse(readFileSync(new URL('../../data/routines.json', import.meta.url), 'utf8')) as [Routine];
const turns = routine.moves.flatMap((m) => (m.sides ? ['L', 'R'] : ['C']).map((side) => ({ id: m.techniqueId, side })));
const texts = JSON.parse(readFileSync(new URL('../../locales/ko/content-work.json', import.meta.url), 'utf8')) as Record<string, string>;
const name = (id: string) => texts[`technique.${id}.name`]!;
const screen = (page: Page) => page.locator('.app');
const start = async (page: Page) => { await page.locator('.routine-card').click(); await page.locator('.routine > .primary').click(); };

for (const lang of LANGS) for (const [size, viewport] of Object.entries({ ...SIZES, small: { width: 360, height: 640 } })) test.describe(`${lang} ${size}`, () => {
  test.use({ locale: LOCALE[lang], viewport });
  test('every turn can be reached, fits the screen, and home leads back to the start', async ({ page }) => {
    const errors = await open(page);
    await expect(page.locator('.home')).toHaveCount(0);
    await page.locator('.routine-card').click();
    await expectNoOverflow(page);
    await page.locator('.routine > .primary').click();
    for (const [i, turn] of turns.entries()) {
      await expect(page.locator('.turn-side')).toHaveCount(turn.side === 'C' ? 0 : 1);
      if (turn.side !== 'C') await expect(page.locator('.turn-side')).toHaveText(s(lang, `routine.side.${turn.side}`));
      await expect(page.locator('.turn-place')).toContainText(String(routine.moves.findIndex((m) => m.techniqueId === turn.id) + 1));
      await expect(page.locator('.turn-controls .primary')).toBeInViewport({ ratio: 1 });
      await expectNoOverflow(page);
      if (i < turns.length - 1) await page.locator('.turn-controls .quiet').last().click();
    }
    await page.locator('.turn-controls .quiet').last().click();
    await expect(screen(page)).toHaveAttribute('data-screen', 'finish');
    await page.locator('.home').click();
    await expect(screen(page)).toHaveAttribute('data-screen', 'pick');
    await expect(page.locator('.home')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test.describe('on a low phone', () => {
  test.use({ locale: LOCALE.ko, viewport: { width: 393, height: 695 } });
  test('the stretches are seen on the first screen without scrolling', async ({ page }) => {
    await open(page);
    await expect(page.locator('.routine-card')).toBeInViewport({ ratio: 1 });
    const covered = await page.locator('.routine-card').evaluate((el) => el.getBoundingClientRect().bottom - document.querySelector('.disclaimer')!.getBoundingClientRect().top);
    expect(covered).toBeLessThanOrEqual(0);
  });
  test('home closes the widened text and stands the body up again', async ({ page }) => {
    await open(page);
    await page.locator('.areas button').filter({ hasText: s('ko', 'region.low-back.name') }).click();
    await feel(page, 'ache');
    await page.locator('.plan button').first().click();
    await page.locator('.sheet-handle').click();
    await expect(screen(page)).toHaveAttribute('data-tall', 'true');
    await page.locator('.home').click();
    await expect(screen(page)).toHaveAttribute('data-tall', 'false');
    await expect(screen(page)).toHaveAttribute('data-screen', 'pick');
    await expect(page.locator('.demo-bar, .overlay')).toHaveCount(0);
  });
});

test.describe('the clock', () => {
  test.use({ locale: LOCALE.ko, viewport: SIZES.phone });
  test('counts down to the start, waits while paused, and hands over by itself to the end', async ({ page }) => {
    // The clock jumps: running it would draw every frame of six minutes.
    await page.clock.install();
    await open(page);
    await start(page);
    const face = page.locator('.timer-time'), said = page.locator('.timer-face [role=status]');
    await expect(said).toHaveText(s('ko', 'routine.ready'));
    await page.clock.fastForward(9_000);
    await expect(said).toHaveText(s('ko', 'routine.go'));
    await page.locator('.turn-controls .primary').click();
    const stood = await face.textContent();
    await page.clock.fastForward(30_000);
    await expect(face).toHaveText(stood!);
    await expect(said).toHaveText(s('ko', 'routine.paused'));
    await page.locator('.turn-controls .primary').click();
    await page.clock.fastForward(21_000);
    await expect(page.locator('.turn-side')).toHaveText(s('ko', 'routine.side.R'));
    for (const { id, side } of turns.slice(1)) {
      await expect(page.locator('.turn h1')).toContainText(name(id));
      if (side !== 'C') await expect(page.locator('.turn-side')).toHaveText(s('ko', `routine.side.${side}`));
      await page.clock.fastForward(60_000);
    }
    await expect(screen(page)).toHaveAttribute('data-screen', 'finish');
  });
});
