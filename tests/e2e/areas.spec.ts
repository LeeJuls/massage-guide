import { expect, test, type Page } from '@playwright/test';
import { open, s, SIZES } from './helpers';

/** People know big units, not muscles; and the face they point at must stay in view. */
test.use({ locale: 'ko-KR', viewport: SIZES.desktop });
const name = (id: string) => s('ko', `region.${id}.name`);
const ids = ['head', 'jaw', 'neck-front', 'neck-back', 'shoulder-top', 'shoulder-front', 'shoulder-back', 'chest', 'upper-back', 'mid-back', 'low-back', 'abdomen', 'side-trunk', 'hip-front', 'buttock', 'hip-side', 'thigh-front', 'thigh-inner', 'thigh-outer', 'thigh-back', 'knee', 'shin', 'lower-leg-outer', 'calf', 'foot', 'upper-arm-front', 'upper-arm-back', 'forearm-inner', 'forearm-outer', 'hand'];
const settle = (page: Page) => page.waitForTimeout(1400);
const tip = async (page: Page, x: number, y: number) => {
  await page.mouse.move(x, y);
  return page.evaluate(() => new Promise<string[]>((r) => requestAnimationFrame(() => requestAnimationFrame(() => { const e = document.querySelector<HTMLElement>('.tip')!; r(e.dataset.on === 'true' ? [...e.querySelectorAll('strong, span')].map((n) => n.textContent!) : []); }))));
};
/** Every name that a coarse sweep over the body meets, with the places where it was met. */
async function sweep(page: Page, step = 22): Promise<Map<string, { x: number; y: number }[]>> {
  const box = (await page.locator('.stage canvas').boundingBox())!;
  const seen = new Map<string, { x: number; y: number }[]>();
  for (let y = box.y + 8; y < box.y + box.height - 60; y += step) for (let x = box.x + box.width * 0.25; x < box.x + box.width * 0.75; x += step) {
    const names = await tip(page, x, y);
    if (names.length) seen.set(names[0]!, [...(seen.get(names[0]!) ?? []), { x, y }]);
    if (names[1]) expect(names[1]).toMatch(/뼈 \d+번/);
  }
  return seen;
}

const turnTo = async (page: Page, view: string) => { await page.getByRole('button', { name: s('ko', `body.view.${view}`), exact: true }).click(); await settle(page); };

for (const view of ['front', 'back'] as const) {
  test(`from the ${view}, only everyday areas answer the pointer`, async ({ page }) => {
    test.setTimeout(90_000);
    await open(page);
    await turnTo(page, view);
    const seen = await sweep(page);
    const known = new Set(ids.map(name));
    expect([...seen.keys()].filter((n) => !known.has(n))).toEqual([]);
    for (const id of view === 'front' ? ['abdomen', 'chest', 'thigh-front', 'hand', 'foot'] : ['low-back', 'buttock', 'calf', 'hand', 'foot']) expect([...seen.keys()]).toContain(name(id));
  });

  // Beside a hand the thigh or the buttock is seen. The shin is only seen from the front; the calf shows from both sides.
  for (const [part, front, behind] of [['hand', 'thigh-front', 'buttock'], ['foot', 'shin', 'calf']] as const) test(`a ${part} touched from the ${view} keeps that face in view`, async ({ page }) => {
    const errors = await open(page);
    await turnTo(page, view);
    const box = (await page.locator('.stage canvas').boundingBox())!;
    const from = part === 'hand' ? 0.5 : 0.86;
    let spot: { x: number; y: number } | null = null;
    for (let y = box.y + box.height * from; y < box.y + box.height * (from + 0.12) && !spot; y += 12) for (let x = box.x + box.width * 0.5; x < box.x + box.width * 0.75 && !spot; x += 10) if ((await tip(page, x, y))[0] === name(part)) spot = { x: x + 6, y: y + 6 };
    await page.mouse.click(spot!.x, spot!.y);
    await expect(page.locator('.trail')).toContainText(name(part));
    await expect(page.locator('.trail small')).toHaveCount(0);
    await settle(page);
    const after = await sweep(page, 50), size = (q: string) => after.get(name(q))?.length ?? 0;
    const share = size(front) / (size(front) + size(behind));
    if (view === 'front') expect(share).toBeGreaterThan(0.25); else expect(share).toBeLessThan(0.1);
    expect(errors).toEqual([]);
  });
}

test('a near miss beside a finger still finds the hand', async ({ page }) => {
  await page.setViewportSize(SIZES.phone);
  await open(page);
  const box = (await page.locator('.stage canvas').boundingBox())!;
  // Walk in from the outside until the hand answers a mouse, then touch a little further out.
  let edge = 0;
  const y = box.y + box.height * 0.45;
  for (let dy = 0; dy < box.height * 0.2 && !edge; dy += 4) for (let x = box.x + box.width * 0.75; x > box.x + box.width / 2 && !edge; x -= 3) if ((await tip(page, x, y + dy))[0] === name('hand')) {
    edge = x;
    const e = { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientX: x + 8, clientY: y + dy };
    await page.locator('.stage canvas').dispatchEvent('pointerdown', e);
    await page.locator('.stage canvas').dispatchEvent('pointerup', e);
  }
  expect(edge).toBeGreaterThan(0);
  await expect(page.locator('.trail')).toContainText(name('hand'));
});

test('the plan lists areas, each with its methods, and names no muscle', async ({ page }) => {
  await open(page);
  await page.locator(`.areas button:text-is("${name('foot')}")`).click();
  await page.locator('[data-pain=ache]').click();
  await page.locator('[data-screen=safety] .guide .primary').click();
  const areas = await page.locator('.plan > li').evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.area));
  expect(new Set(areas).size).toBe(areas.length);
  await expect(page.locator('.body-mark')).toHaveCount(areas.length);
  expect(await page.locator('.plan button').count()).toBeGreaterThan(areas.length);
  await expect(page.locator('.plan')).not.toContainText(/[가-힣]근\(/);
  // The medical name is there for who wants to look it up.
  await page.locator('.plan button').first().click();
  await expect(page.locator('.why .term')).toContainText(s('ko', 'muscle.plantar-fascia.name'));
});

test('single muscles are named only once someone asks to see them', async ({ page }) => {
  await open(page);
  const box = (await page.locator('.stage canvas').boundingBox())!;
  const at = [box.x + box.width / 2 - 45, box.y + box.height * 0.55] as const;
  expect(await tip(page, ...at)).toEqual([name('thigh-front')]);
  await page.getByRole('button', { name: s('ko', 'body.depth') }).click();
  const names = await tip(page, at[0], at[1] + 1);
  expect(names[0]).toBe(name('thigh-front'));
  expect(names[1]).toMatch(/근/);
});
