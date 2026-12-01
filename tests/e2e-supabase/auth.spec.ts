import { execSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const status = JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const MAIL = status.MAILPIT_URL || 'http://127.0.0.1:54324';

/** The link in the newest email to `to` whose subject matches, waiting for it to arrive. */
async function link(to: string, subject: RegExp) {
  for (let i = 0; i < 40; i++) {
    const list = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json();
    const msg = (list.messages || []).find((m: any) => subject.test(m.Subject));
    if (msg) {
      const full = await (await fetch(`${MAIL}/api/v1/message/${msg.ID}`)).json();
      const href = /href="([^"]+)"/.exec(full.HTML)?.[1];
      if (href) return href.replace(/&amp;/g, '&');
    }
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error(`No "${subject}" email for ${to}`);
}

const signOut = async (page: Page) => {
  await page.locator('#who').click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.locator('#vGate')).toBeVisible();
};

test('sign up, confirm by email, log, sign out, reset the password, sign in, delete the account', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => { errors.push(e.message); console.log('PAGEERROR', e.stack); });
  const handle = `e2e${Date.now().toString(36)}`, email = `${handle}@test.local`;

  await page.goto('./');
  await expect(page.locator('#vGate')).toBeVisible();
  await expect(page.locator('#gform')).not.toContainText('null');
  await page.getByRole('button', { name: 'Create account' }).first().click();
  await expect(page.locator('#gform')).not.toContainText('null');
  await expect(page.locator('#gemail')).toHaveAttribute('autocomplete', 'username'); // password managers save the email
  await page.locator('#gemail').fill(email);
  await page.locator('#gpass').fill('first-pass-123');
  await page.locator('#gname').fill(handle);
  await page.locator('#ggo').click();
  await expect(page.locator('#gstatus')).toContainText(`we sent a confirmation link to ${email}`);

  // Signing in before confirming is refused, with a way to resend the email.
  await page.locator('#gpass').fill('first-pass-123');
  await page.locator('#ggo').click();
  await expect(page.locator('#gstatus')).toContainText('not confirmed yet');
  await expect(page.getByRole('button', { name: 'Send the confirmation email again' })).toBeVisible();

  // The emailed link confirms the account and signs in.
  await page.goto(await link(email, /confirm/i));
  await expect(page.locator('#who')).toHaveText(handle);
  await expect(page).toHaveURL(/127\.0\.0\.1:4180\/$/); // the tokens are cleared from the address

  // Log a one-off session with a set and a body weight; both reach the database.
  await page.locator('#tabTrain').click();
  await page.locator('#tworkout').selectOption('+');
  await page.locator('#tname').fill('Quick check');
  await page.locator('#tadd').click();
  await page.locator('#adq').fill('squat');
  await page.locator('#sheetBody button.pick').first().click();
  await page.locator('#t0w0').fill('225');
  await page.locator('#t0r0').fill('5');
  await page.locator('#tbody').fill('181.5');
  await page.locator('#tsave').click();
  await expect(page.locator('#tstatus')).toContainText('Saved 1 set(s)');
  await expect(page.locator('#sync')).toContainText('Saved to the database');
  const { data: users } = await admin.from('profiles').select('id').eq('handle', handle);
  const uid = users![0].id;
  expect((await admin.from('body_weight').select('weight').eq('user_id', uid)).data).toEqual([{ weight: 181.5 }]);
  expect((await admin.from('lifts').select('workout, set_no, reps, weight').eq('user_id', uid)).data)
    .toEqual([{ workout: 'Quick check', set_no: 1, reps: 5, weight: 225 }]);

  // A reload stays signed in.
  await page.reload();
  await expect(page.locator('#who')).toHaveText(handle);
  await signOut(page);

  // Forgot password: the emailed link opens a form for a new one, which signs in.
  await page.getByRole('button', { name: 'Forgot your password?' }).click();
  await page.locator('#gemail').fill(email);
  await page.locator('#ggo').click();
  await expect(page.locator('#gstatus')).toContainText('a link to set a new password is on its way');
  await page.goto(await link(email, /reset/i));
  await expect(page.locator('#gpass')).toBeVisible();
  await page.locator('#gpass').fill('second-pass-456');
  await page.locator('#ggo').click();
  await expect(page.locator('#who')).toHaveText(handle);
  await signOut(page);

  // The old password no longer works; the new one does.
  await page.locator('#gemail').fill(email);
  await page.locator('#gpass').fill('first-pass-123');
  await page.locator('#ggo').click();
  await expect(page.locator('#gstatus')).toContainText('That email or password is not right.');
  await page.locator('#gpass').fill('second-pass-456');
  await page.locator('#ggo').click();
  await expect(page.locator('#who')).toHaveText(handle);

  // A taken profile name is refused at sign-up.
  await signOut(page);
  await page.getByRole('button', { name: 'Create account' }).first().click();
  await page.locator('#gemail').fill(`other${email}`);
  await page.locator('#gpass').fill('other-pass-123');
  await page.locator('#gname').fill(handle.toUpperCase());
  await page.locator('#ggo').click();
  await expect(page.locator('#gstatus')).toContainText('is taken');

  // Delete the account.
  await page.getByRole('button', { name: 'Sign in' }).first().click();
  await page.locator('#gemail').fill(email);
  await page.locator('#gpass').fill('second-pass-456');
  await page.locator('#ggo').click();
  await page.locator('#who').click();
  await page.locator('summary', { hasText: 'Delete my account' }).click();
  await page.locator('#sheetBody').getByRole('button', { name: 'Delete my account' }).click();
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.locator('#gstatus')).toHaveText('Your account and everything in it are deleted.');
  expect((await admin.from('body_weight').select('*').eq('user_id', uid)).data).toEqual([]);
  expect((await admin.auth.admin.getUserById(uid)).data.user).toBeNull();

  expect(errors).toEqual([]);
});
