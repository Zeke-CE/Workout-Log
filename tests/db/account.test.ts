// Sign-up checks and deleting an account.
import { describe, expect, it } from 'vitest';
import { admin, anon, call, newUser } from './helpers';

describe('handle_available', () => {
  it('says whether a profile name is free, ignoring case, before signing in', async () => {
    const u = await newUser('h');
    expect((await anon.rpc('handle_available', { handle: u.handle.toUpperCase() })).data).toBe(false);
    expect((await anon.rpc('handle_available', { handle: `${u.handle}zz` })).data).toBe(true);
  });
});

describe('account', () => {
  it('deletes the account and every row it owns, and keeps exercises it added', async () => {
    const u = await newUser('del'), other = await newUser('keep'), name = `Gone Lift ${u.handle}`, pid = `post${u.id.replace(/-/g, '')}`.slice(0, 40);
    const res = await call('sync', u, { ops: [
      { t: 'lifts', rows: [['2026-11-02', 'Push', 'Bench', 1, 8, 100, '']] }, { t: 'bw', rows: [['2026-11-02', 180]] },
      { t: 'workouts', workouts: [{ name: 'Push', items: [{ ex: 'Bench', sets: 3 }] }] },
      { t: 'exercise', ex: { name, primary: ['chest'], secondary: [], equipment: 'cable', mechanic: '' } },
      { t: 'post', id: pid, date: '2026-11-02', workout: 'Push', caption: '', rpe: '', notes_on: false, stats: { sets: 1, sub: 0, load: 800, bests: 0, hi: [], mus: [] } },
    ] });
    expect(res.rejected).toEqual([]);
    await call('sync', other, { ops: [{ t: 'react', id: pid, on: true }] });

    expect((await call('account', u, { action: 'nope' })).error).toBe('Unknown request.');
    expect(await call('account', u, { action: 'delete' })).toMatchObject({ ok: true, deleted: true });

    for (const table of ['profiles', 'lifts', 'body_weight', 'workout_items', 'posts']) {
      const col = table === 'profiles' ? 'id' : 'user_id';
      expect((await admin.from(table).select('*').eq(col, u.id)).data, table).toEqual([]);
    }
    expect((await admin.from('reactions').select('*').eq('post_id', pid)).data).toEqual([]);
    expect((await admin.from('exercises').select('added_by').eq('name', name)).data).toEqual([{ added_by: null }]);
    expect((await call('sync', u, { ops: [] })).status).toBe(401); // the old sign-in no longer works
  });
});
