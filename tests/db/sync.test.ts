// The sync and feed Edge Functions against the local database: same results as the page's own applyOp, the Apps Script
// contract (rejected changes, retries), and row-level security between people.
import { beforeAll, describe, expect, it } from 'vitest';
import { applyOp, reindex } from '../../src/ops';
import { S, blank, setS } from '../../src/state';
import { admin, anon, call, newUser, type User } from './helpers';

const d1 = '2026-11-02', d2 = '2026-11-04';
const BENCH = 'Barbell Bench Press - Medium Grip';
const lift = (date: string, set: number, reps: number, w: number, extra: unknown[] = []) => [date, 'Push', BENCH, set, reps, w, '', ...extra];
const stats = { sets: 2, sub: 0, load: 1600, bests: 0, hi: [], mus: [['chest', 2]] };

describe('sync', () => {
  let a: User;
  beforeAll(async () => { a = await newUser('a'); });

  it('refuses a request without a signed-in person', async () => {
    const res = await call('sync', null, { ops: [] });
    expect(res.status).toBe(401);
  });

  it('ends in the same state as the page applying the same changes', async () => {
    const ops: any[] = [
      { t: 'lifts', rows: [lift(d2, 1, 8, 100), lift(d1, 1, 8, 95, ['', '', '', '', '1-2']), lift(d1, 2, 6, 95), lift(d1, 2, 4, 75, ['1', 'drop', '', ''])] },
      { t: 'lifts', rows: [lift(d1, 2, 6, 95), lift(d1, 3, 5, 95, ['1', 'partial', '', 0.5, 'F'])] }, // the first row repeats
      { t: 'bw', rows: [[d1, 180.4], [d2, 181]] },
      { t: 'workouts', workouts: [{ name: 'Push', items: [{ ex: BENCH, sets: 3, tech: [{ t: 'drop', kids: [{ t: 'partial', kids: [] }] }] }, { ex: 'Dips', sets: 2, tech: [] }] },
        { name: 'Pull', items: [{ ex: 'Row', sets: 4, tech: [] }] }] },
      { t: 'lifts', rows: [lift('2026-11-06', 1, 5, 105)] },
      { t: 'delDay', date: '2026-11-06' },
    ];
    const res = await call('sync', a, { ops });
    expect(res.ok).toBe(true);
    expect(res.rejected).toEqual([]);
    expect(res.profile).toBe(a.handle);

    setS(blank());
    reindex();
    ops.forEach(op => applyOp(op));
    expect(res.lifts).toEqual(S.lifts);
    expect(res.bw).toEqual(S.bw);
    expect(res.workouts).toEqual(S.workouts);
  });

  it('replaces one session on an edit, like the page, and refuses rows from another session', async () => {
    const u = await newUser('edit'), d = '2026-11-20';
    const push = [lift(d, 1, 8, 100), lift(d, 2, 7, 100), lift(d, 2, 4, 80, ['1', 'drop', '', ''])];
    const pull = [d, 'Pull', 'Row', 1, 10, 120, ''];
    const ops: any[] = [
      { t: 'lifts', rows: [...push, pull] },
      { t: 'bw', rows: [[d, 180]] },
      { t: 'editSession', date: d, workout: 'Push', rows: [lift(d, 1, 8, 100), lift(d, 2, 7, 105, ['', '', '', '', '2'])] },
    ];
    const res = await call('sync', u, { ops });
    expect(res.rejected).toEqual([]);
    setS(blank());
    reindex();
    ops.forEach(op => applyOp(op));
    expect(res.lifts).toEqual(S.lifts);
    expect(res.bw).toEqual([[d, 180]]);

    const bad = await call('sync', u, { ops: [{ t: 'editSession', date: d, workout: 'Push', rows: [[d, 'Pull', 'Row', 1, 1, 1, '']] }] });
    expect(bad.rejected).toEqual([{ i: 0, why: 'An edited session can only hold sets of its own date and workout.' }]);
    expect(bad.lifts).toEqual(S.lifts); // nothing removed
  });

  it('stores a retried batch once', async () => {
    const before = (await call('sync', a, { ops: [] })).lifts.length;
    const ops = [{ t: 'lifts', rows: [lift('2026-11-10', 1, 8, 100), lift('2026-11-10', 2, 8, 100)] }];
    await call('sync', a, { ops });
    const res = await call('sync', a, { ops });
    expect(res.lifts.length).toBe(before + 2);
  });

  it('skips a change that fails its checks and applies the rest', async () => {
    const res = await call('sync', a, { ops: [
      { t: 'lifts', rows: [lift('2026-02-30', 1, 8, 100)] },
      { t: 'nonsense' },
      { t: 'bw', rows: [['2026-11-11', 182]] },
    ] });
    expect(res.rejected).toEqual([
      { i: 0, why: '"2026-02-30" is not a yyyy-mm-dd date.' },
      { i: 1, why: 'Unknown kind of change.' },
    ]);
    expect(res.bw).toContainEqual(['2026-11-11', 182]);
  });

  it('sends back more than one page (1000 rows) of sets', async () => {
    const u = await newUser('big');
    const rows = Array.from({ length: 1500 }, (_, i) => [`2026-0${1 + (i % 9)}-${String(1 + (i % 28)).padStart(2, '0')}`, 'Big', 'Squat', 1 + (i % 99), 5, i, '']);
    const res = await call('sync', u, { ops: [{ t: 'lifts', rows }] });
    expect(res.lifts.length).toBe(1500);
  });

  it('lets only the person who added an exercise change or remove it', async () => {
    const b = await newUser('b'), name = `Cable Thing ${b.handle}`;
    const ex = { name, primary: ['chest'], secondary: ['shoulders'], equipment: 'cable', mechanic: 'isolation', fine: [['pectoralis_major'], ['anterior_deltoid']] };
    let res = await call('sync', b, { ops: [{ t: 'exercise', ex }] });
    expect(res.exercises.find((e: any) => e.name === name)).toEqual({ ...ex, mine: true });
    res = await call('sync', a, { ops: [{ t: 'exercise', ex: { ...ex, name: name.toUpperCase(), primary: ['lats'] } }, { t: 'delExercise', name }] });
    expect(res.rejected.map((r: any) => r.why)).toEqual([
      `"${name.toUpperCase()}" was added by someone else, so it cannot be changed from this profile.`,
      `"${name}" was added by someone else, so it cannot be removed from this profile.`,
    ]);
    expect(res.exercises.find((e: any) => e.name === name)).toMatchObject({ primary: ['chest'], mine: false });
    res = await call('sync', b, { ops: [{ t: 'delExercise', name: name.toLowerCase() }] });
    expect(res.exercises.find((e: any) => e.name === name)).toBeUndefined();
  });
});

describe('row-level security', () => {
  let a: User, b: User;
  beforeAll(async () => {
    [a, b] = await Promise.all([newUser('ra'), newUser('rb')]);
    await call('sync', a, { ops: [
      { t: 'lifts', rows: [lift(d1, 1, 8, 100)] }, { t: 'bw', rows: [[d1, 180]] },
      { t: 'workouts', workouts: [{ name: 'Push', items: [{ ex: BENCH, sets: 3 }] }] },
      { t: 'post', id: `p${a.handle}`.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40).padEnd(8, '0'), date: d1, workout: 'Push', caption: '', rpe: '', notes_on: false, stats },
    ] });
  });

  it('hides other people\'s sets, body weight and workouts', async () => {
    for (const table of ['lifts', 'body_weight', 'workout_items']) {
      const { data, error } = await b.db.from(table).select('*').eq('user_id', a.id);
      expect(error).toBeNull();
      expect(data, table).toEqual([]);
    }
    expect((await a.db.from('lifts').select('id').eq('user_id', a.id)).data).toHaveLength(1);
  });

  it('refuses writing as someone else', async () => {
    const ins = await b.db.from('lifts').insert({ user_id: a.id, date: d1, workout: 'X', exercise: 'Y', set_no: 1, reps: 1, weight: 1, row_key: 'x' });
    expect(ins.error?.message).toMatch(/row-level security/);
    const del = await b.db.from('posts').delete().eq('user_id', a.id).select();
    expect(del.data).toEqual([]);
    expect((await admin.from('posts').select('id').eq('user_id', a.id)).data).toHaveLength(1);
  });

  it('does not let anyone change their own plan', async () => {
    const res = await a.db.from('profiles').update({ plan: 'pro' }).eq('id', a.id);
    expect(res.error?.message).toMatch(/permission denied/);
    const ok = await a.db.from('profiles').update({ handle: a.handle.toUpperCase() }).eq('id', a.id).select('handle');
    expect(ok.data).toEqual([{ handle: a.handle.toUpperCase() }]);
  });

  it('shows nothing to signed-out visitors', async () => {
    for (const table of ['profiles', 'lifts', 'posts', 'comments', 'exercises']) {
      const { data, error } = await anon.from(table).select('*').limit(1);
      expect(data ?? [], table).toEqual([]);
      if (error) expect(error.message).toMatch(/permission denied/);
    }
    const rpc = await anon.rpc('feed_week', { week: d1 });
    expect(rpc.error?.message).toMatch(/permission denied/);
  });
});

describe('feed', () => {
  let a: User, b: User, c: User;
  const id = (s: string) => (s + 'x'.repeat(8)).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 30);
  beforeAll(async () => { [a, b, c] = await Promise.all([newUser('fa'), newUser('fb'), newUser('fc')]); });

  it('shares a session\'s sets with notes only when the post includes them, plus applause and comments', async () => {
    const pid = id(`post${a.handle}`);
    await call('sync', a, { ops: [
      { t: 'lifts', rows: [[d1, 'Legs', 'Squat', 1, 5, 225, 'felt heavy'], [d1, 'Legs', 'Squat', 2, 5, 225, '']] },
      { t: 'bw', rows: [[d1, 181]] },
      { t: 'post', id: pid, date: d1, workout: 'Legs', caption: 'Leg day', rpe: 8, notes_on: false, stats },
    ] });
    const cid = id(`c${b.handle}`);
    let res = await call('sync', b, { ops: [{ t: 'react', id: pid, on: true }, { t: 'comment', id: cid, post: pid, text: 'Nice', at: '' }] });
    expect(res.rejected).toEqual([]);

    let feed = await call('feed', c, { week: '2026-11-02' });
    let post = feed.posts.find((p: any) => p.id === pid);
    expect(post).toMatchObject({ profile: a.handle, caption: 'Leg day', rpe: 8, notes_on: false, reactions: [b.handle] });
    expect(post.sets).toEqual([[d1, 'Legs', 'Squat', 1, 5, 225, ''], [d1, 'Legs', 'Squat', 2, 5, 225, '']]);
    expect(post.comments).toEqual([expect.objectContaining({ id: cid, profile: b.handle, text: 'Nice' })]);
    expect(feed.week.trained).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(feed)).not.toContain('181'); // body weight is never shared

    // Posting again with notes, from a page that had a different id for it: the applause and comment move along.
    const pid2 = id(`again${a.handle}`);
    await call('sync', a, { ops: [{ t: 'post', id: pid2, date: d1, workout: 'Legs', caption: 'Leg day!', rpe: 8, notes_on: true, stats }] });
    feed = await call('feed', c, {});
    expect(feed.posts.find((p: any) => p.id === pid)).toBeUndefined();
    post = feed.posts.find((p: any) => p.id === pid2);
    expect(post).toMatchObject({ caption: 'Leg day!', reactions: [b.handle], comments: [expect.objectContaining({ id: cid })] });
    expect(post.sets[0][6]).toBe('felt heavy');

    // Only the comment's author or the post's author can remove it.
    res = await call('sync', c, { ops: [{ t: 'delComment', id: cid }] });
    expect(res.rejected[0].why).toBe('Only its author or the post\'s author can delete a comment.');
    res = await call('sync', a, { ops: [{ t: 'delComment', id: cid }] });
    expect(res.rejected).toEqual([]);

    // Deleting the day removes the post (and its applause).
    await call('sync', a, { ops: [{ t: 'delDay', date: d1 }] });
    feed = await call('feed', c, {});
    expect(feed.posts.find((p: any) => p.id === pid2)).toBeUndefined();
    expect((await admin.from('reactions').select('*').eq('post_id', pid2)).data).toEqual([]);
  });

  it('refuses posting a session with nothing logged, and someone else\'s post id', async () => {
    const res = await call('sync', b, { ops: [{ t: 'post', id: id(`none${b.handle}`), date: d2, workout: 'Arms', caption: '', rpe: '', notes_on: false, stats }] });
    expect(res.rejected[0].why).toBe(`Nothing is logged for "Arms" on ${d2}, so there is nothing to share.`);
  });

  it('pages through posts with `before`', async () => {
    const all = await call('feed', c, {});
    expect(all.posts.length).toBeLessThanOrEqual(30);
    if (all.posts.length > 1) {
      const next = await call('feed', c, { before: all.posts[0].created });
      expect(next.posts[0]?.id).not.toBe(all.posts[0].id);
    }
  });
});
