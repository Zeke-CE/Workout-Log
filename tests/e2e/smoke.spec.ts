import { test, expect } from '@playwright/test';

const today = () => {
  const d = new Date(), p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

test('browser-only mode: every tab draws, and a session saves and shows in History', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

  await page.goto('./');
  await expect(page.locator('#vTrends')).toBeVisible();
  await expect(page.locator('#demo')).toBeVisible(); // first run seeds example history
  await expect(page.locator('#moved')).toBeHidden(); // the "moved to failmr.com" notice is only for the old github.io address
  await expect(page.locator('footer.credits a[href="https://repdb.co"]')).toHaveText('RepDB (repdb.co)'); // RepDB license term 2

  for (const tab of ['Train', 'Build', 'History', 'Feed', 'Trends']) {
    await page.locator(`#tab${tab}`).click();
    await expect(page.locator(`#v${tab}`)).toBeVisible();
  }

  await page.locator('#tabTrain').click();
  await page.locator('#tworkout').selectOption('Push');
  await page.locator('#t0w0').fill('100');
  await page.locator('#t0r0').fill('8');
  await page.locator('#t0w1').fill('100');
  await page.locator('#t0r1').fill('7');
  await page.locator('#tbody').fill('180');
  await page.locator('#tsave').click();
  await expect(page.locator('#tstatus')).toHaveText(`Saved 2 set(s) and sub-set(s) and body weight for ${today()}.`);

  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('workoutlog.v5') || 'null'));
  expect(saved.demo).toBe(false);
  expect(saved.lifts).toEqual([
    [today(), 'Push', 'Barbell Bench Press - Medium Grip', 1, 8, 100, ''],
    [today(), 'Push', 'Barbell Bench Press - Medium Grip', 2, 7, 100, ''],
  ]);
  expect(saved.bw).toEqual([[today(), 180]]);

  await page.locator('#tabHistory').click();
  await expect(page.locator('#hdays')).toContainText('Barbell Bench Press - Medium Grip');

  // A reload restores the saved data, and the next session shows it as the target.
  await page.reload();
  await page.locator('#tabTrain').click();
  await page.locator('#tworkout').selectOption('Push');
  await expect(page.locator('#vTrain .target').first()).toContainText('Best 100 × 8');

  expect(errors).toEqual([]);
  await expect(page.locator('#warn')).not.toContainText('App error');
});
