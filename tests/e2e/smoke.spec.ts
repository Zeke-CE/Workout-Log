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

  for (const tab of ['Train', 'Build', 'History', 'Feed', 'Partners', 'Trends']) {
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

test('Train: exercises move up and down, and keep the new order across a reload', async ({ page }) => {
  await page.goto('./');
  await page.locator('#tabTrain').click();
  await page.locator('#tworkout').selectOption('Push');
  const names = () => page.locator('#tex h3').allTextContents();
  const first = (await names())[0], second = (await names())[1];
  await expect(page.getByRole('button', { name: `Move ${first} up` })).toBeDisabled();
  await page.locator('#t0w0').fill('100'); // what was typed moves with its exercise
  await page.getByRole('button', { name: `Move ${first} down` }).click();
  expect((await names()).slice(0, 2)).toEqual([second, first]);
  await expect(page.locator('#t1w0')).toHaveValue('100');

  await page.reload(); // the draft keeps the order
  await page.locator('#tabTrain').click();
  expect((await names()).slice(0, 2)).toEqual([second, first]);
  await page.getByRole('button', { name: `Move ${first} up` }).click();
  expect((await names()).slice(0, 2)).toEqual([first, second]);
  await expect(page.locator('#t0w0')).toHaveValue('100');
});

test('browser-only mode: the Partners tab says partners need an account', async ({ page }) => {
  await page.goto('./');
  await page.locator('#tabPartners').click();
  await expect(page.locator('#pintro')).toContainText('need an account');
  await expect(page.locator('#pform')).toBeHidden();
});

test('Train: a picked workout with nothing typed survives a reload and reopens on Train', async ({ page }) => {
  await page.goto('./');
  await page.locator('#tabTrain').click();
  await page.locator('#tworkout').selectOption('Push');
  const names = await page.locator('#tex h3').allTextContents();
  await page.reload();
  await expect(page.locator('#vTrain')).toBeVisible();
  await expect(page.locator('#tworkout')).toHaveValue('Push');
  expect(await page.locator('#tex h3').allTextContents()).toEqual(names);
});

test('History: Edit reopens a session on Train, and saving changes it instead of logging another', async ({ page }) => {
  await page.goto('./');
  await page.locator('#tabTrain').click();
  await page.locator('#tworkout').selectOption('Push');
  await page.locator('#t0w0').fill('100');
  await page.locator('#t0r0').fill('8');
  await page.locator('#t0w1').fill('100');
  await page.locator('#t0r1').fill('7');
  await page.locator('#tsave').click();
  await expect(page.locator('#tstatus')).toContainText('Saved 2 set(s)');

  await page.locator('#tabHistory').click();
  await page.getByRole('button', { name: `Edit Push from ${today()}` }).click();
  await expect(page.locator('#vTrain')).toBeVisible();
  await expect(page.locator('#tedit')).toBeVisible();
  await expect(page.locator('#teditText')).toContainText('Editing');
  await expect(page.locator('#tdate')).toBeDisabled();
  await expect(page.locator('#tworkout')).toBeDisabled();
  await expect(page.locator('#tbodyWrap')).toBeHidden();
  await expect(page.locator('#tsave')).toHaveText('Save changes');
  await expect(page.locator('#t0w0')).toHaveValue('100');
  await expect(page.locator('#t0r1')).toHaveValue('7');

  await page.reload(); // an edit in progress survives a reload too
  await expect(page.locator('#tedit')).toBeVisible();
  await page.locator('#t0w1').fill('105');
  await page.locator('#tsave').click();
  await expect(page.locator('#vHistory')).toBeVisible();
  await expect(page.locator('#hstatus')).toContainText('Updated Push');

  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('workoutlog.v5') || 'null'));
  expect(saved.lifts).toEqual([
    [today(), 'Push', 'Barbell Bench Press - Medium Grip', 1, 8, 100, ''],
    [today(), 'Push', 'Barbell Bench Press - Medium Grip', 2, 7, 105, ''],
  ]);
  await page.locator('#tabTrain').click();
  await expect(page.locator('#tedit')).toBeHidden();
  await expect(page.locator('#tsave')).toHaveText('Save workout');
});
