// scripts/sheet-import.ts against the local stack, with an invented Sheet export (tests/db/fixtures/sheet).
import { describe, expect, it } from 'vitest';
import { importSheet, profileData, readSheet, verify, type Sheet } from '../../scripts/sheet-import';
import { admin, call, newUser } from './helpers';

/** The fixture, with this run's suffix on the ids and exercise names that are unique across the whole database. */
function fixture(run: string): Sheet {
  const sheet = readSheet('tests/db/fixtures/sheet');
  sheet.Exercises.forEach(r => { if (r[0]) r[0] += ` ${run}`; });
  sheet.Posts.forEach(r => { r[0] += run; });
  sheet.Reactions.forEach(r => { r[0] += run; });
  sheet.Comments.forEach(r => { r[0] += run; r[1] += run; });
  return sheet;
}

describe('sheet import', () => {
  it('copies what the old site showed each profile, and a second run adds nothing', async () => {
    const run = Date.now().toString(36), sheet = fixture(run);
    const alice = await newUser('ia'), copy = await newUser('ic'), bob = await newUser('ib');
    const email = (u: { handle: string }) => `${u.handle}@test.local`;
    const map = { Alice: [email(alice), email(copy)], Bob: [email(bob)] }; // Carol is not in the map

    const dry = await importSheet(admin, sheet, map, true);
    expect(dry.added).toEqual({ lifts: 11, body_weight: 3, workout_items: 7, exercises: 2, posts: 1, reactions: 1, comments: 1 });
    expect((await admin.from('lifts').select('id').eq('user_id', alice.id)).data).toEqual([]); // a dry run writes nothing

    const first = await importSheet(admin, sheet, map);
    expect(first.added).toEqual(dry.added);
    expect(first.lines.join('\n')).toContain('Not in the map (not copied): Carol');

    // The new site shows the same rows the old one did: Alice's 5 readable sets (one date was M/D/YYYY, one row had no
    // set number), the lower-case "alice" row, and her workouts in position order.
    const a = profileData(sheet, 'Alice');
    expect(a.lifts).toHaveLength(5);
    expect(a.lifts[3][0]).toBe('2026-10-03');
    for (const u of [alice, copy]) {
      const state = await call('sync', u, { ops: [] });
      expect(state.lifts).toEqual(a.lifts);
      expect(state.bw).toEqual([['2026-10-01', 180.2]]);
      expect(state.workouts).toEqual([
        { name: 'Push', items: [{ ex: 'Bench Press', sets: 4, tech: [{ t: 'drop', kids: [] }] }, { ex: 'Dips', sets: 3, tech: [] }] },
        { name: 'Pull', items: [{ ex: 'Row', sets: 3, tech: [] }] },
      ]);
    }
    const bobState = await call('sync', bob, { ops: [] });
    expect(bobState.lifts).toEqual([['2026-10-02', 'Legs', 'Squat', 1, 5, 225, '', '', '', '', '', '1-2']]);
    expect(bobState.exercises.filter((x: any) => x.name.endsWith(run)).map((x: any) => [x.name, x.mine])).toEqual([
      [`Fixture Press ${run}`, false], [`Fixture Curl ${run}`, false]]);
    expect((await call('sync', alice, { ops: [] })).exercises.find((x: any) => x.name === `Fixture Press ${run}`).mine).toBe(true);

    // The Feed: Alice's post with its date, Bob's applause and comment; Carol's post and comment are left out.
    const posts = (await admin.from('posts').select('id, user_id, created_at, caption, rpe, notes_on').like('id', `fixturepost%${run}`)).data!;
    expect(posts).toEqual([{ id: `fixturepost1${run}`, user_id: alice.id, created_at: '2026-10-01T18:00:00+00:00', caption: 'Good day', rpe: 8, notes_on: true }]);
    expect((await admin.from('comments').select('id, user_id').eq('post_id', `fixturepost1${run}`)).data).toEqual([{ id: `fixturecomment1${run}`, user_id: bob.id }]);
    expect((await admin.from('reactions').select('user_id').eq('post_id', `fixturepost1${run}`)).data).toEqual([{ user_id: bob.id }]);

    const again = await importSheet(admin, sheet, map);
    expect(Object.values(again.added).every(n => n === 0)).toBe(true);

    const checks = await verify(admin, sheet, map);
    expect(checks.filter(c => c.missing)).toEqual([]);
    expect(checks.find(c => c.email === email(alice) && c.table === 'lifts')).toMatchObject({ sheetRaw: 6, sheet: 5, db: 5, extra: 0 });
  });

  it('makes the account when an email has none, with the old profile name', async () => {
    const run = Date.now().toString(36), sheet = fixture(`n${run}`), email = `new${run}@test.local`, handle = `Bob${run}`.slice(0, 24);
    sheet.Lifts.forEach(r => { if (r[0] === 'Bob') r[0] = handle; });
    await importSheet(admin, { ...sheet, Exercises: [], Posts: [], Reactions: [], Comments: [] }, { [handle]: [email] });
    const { id } = (await admin.from('profiles').select('id').eq('handle', handle).single()).data!;
    const u = (await admin.auth.admin.getUserById(id)).data.user!;
    expect([u.email, !!u.email_confirmed_at]).toEqual([email, true]);
    expect((await admin.from('lifts').select('row_key').eq('user_id', u.id)).data).toHaveLength(1);
  });
});
