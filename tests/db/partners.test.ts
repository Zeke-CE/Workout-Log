// Training partners and sent workouts through the sync function, and the row-level security behind them.
import { beforeAll, describe, expect, it } from 'vitest';
import { applyOp, reindex } from '../../src/ops';
import { S, blank, setS } from '../../src/state';
import { call, newUser, type User } from './helpers';

const BENCH = 'Barbell Bench Press - Medium Grip';
const push = { name: 'Push Day', items: [{ ex: BENCH, sets: 3, tech: [{ t: 'drop', kids: [] }] }, { ex: 'Dips', sets: 2, tech: [] }] };
const sync = (who: User, ...ops: unknown[]) => call('sync', who, { ops });
let k = 0;
const id = () => `s${Date.now().toString(36)}${k++}`.padEnd(8, '0');

describe('training partners', () => {
  let a: User, b: User, c: User;
  beforeAll(async () => { [a, b, c] = await Promise.all([newUser('pa'), newUser('pb'), newUser('pc')]); });

  it('asks, then becomes partners when the other person adds back (ignoring case)', async () => {
    let res = await sync(a, { t: 'partner', handle: b.handle.toUpperCase(), on: true });
    expect(res.rejected).toEqual([]);
    expect(res.partners).toEqual([{ handle: b.handle, state: 'out' }]);
    expect((await sync(b)).partners).toEqual([{ handle: a.handle, state: 'in' }]);
    res = await sync(b, { t: 'partner', handle: a.handle, on: true }, { t: 'partner', handle: a.handle, on: true }); // a retry adds nothing
    expect(res.rejected).toEqual([]);
    expect(res.partners).toEqual([{ handle: a.handle, state: 'both' }]);
    expect((await sync(a)).partners).toEqual([{ handle: b.handle, state: 'both' }]);
  });

  it('refuses an unknown name and your own', async () => {
    const res = await sync(a, { t: 'partner', handle: 'nobody_here_1', on: true }, { t: 'partner', handle: a.handle, on: true });
    expect(res.rejected).toEqual([
      { i: 0, why: 'No one has the profile name "nobody_here_1".' },
      { i: 1, why: 'That is your own profile name.' },
    ]);
  });

  it('sends a workout once, which the recipient sees in their inbox, and ends like applyOp', async () => {
    const sid = id(), op = { t: 'share', id: sid, to: b.handle, workout: push, note: ' Try this ' };
    let res = await sync(a, op, op);
    expect(res.rejected).toEqual([]);
    expect(res.sent).toHaveLength(1);
    expect(res.sent[0]).toMatchObject({ id: sid, to: b.handle, workout: push, note: 'Try this' });
    expect((await sync(c)).inbox).toEqual([]); // a third person sees nothing

    res = await sync(b);
    expect(res.inbox).toEqual([{ id: sid, from: a.handle, workout: push, note: 'Try this', at: res.inbox[0].at }]);
    expect(res.sent).toEqual([]);

    // Accepting is two ops: add it to your workouts, take it out of the inbox.
    const accept = [{ t: 'workouts', workouts: [push] }, { t: 'unshare', id: sid }];
    setS({ ...blank(), inbox: res.inbox });
    reindex();
    accept.forEach(op => applyOp(op));
    res = await sync(b, ...accept);
    expect(res.rejected).toEqual([]);
    expect(res.workouts).toEqual(S.workouts);
    expect(res.inbox).toEqual(S.inbox);
    expect((await sync(a)).sent).toEqual([]);
  });

  it('sends only to partners', async () => {
    const res = await sync(a, { t: 'share', id: id(), to: c.handle, workout: push, note: '' });
    expect(res.rejected).toEqual([{ i: 0, why: `${c.handle} is not your training partner, so "Push Day" was not sent.` }]);
    await sync(a, { t: 'partner', handle: c.handle, on: true }); // asking is not enough
    expect((await sync(a, { t: 'share', id: id(), to: c.handle, workout: push, note: '' })).rejected).toHaveLength(1);
  });

  it('lets the sender withdraw, and nobody else take it', async () => {
    const sid = id();
    await sync(a, { t: 'share', id: sid, to: b.handle, workout: push, note: '' });
    await sync(c, { t: 'unshare', id: sid });
    expect((await sync(b)).inbox.map((x: any) => x.id)).toEqual([sid]);
    await sync(a, { t: 'unshare', id: sid });
    expect((await sync(b)).inbox).toEqual([]);
  });

  it('removing a partner ends it for both and removes workouts still waiting', async () => {
    await sync(a, { t: 'share', id: id(), to: b.handle, workout: push, note: '' });
    await sync(b, { t: 'share', id: id(), to: a.handle, workout: push, note: '' });
    const res = await sync(b, { t: 'partner', handle: a.handle, on: false });
    expect(res.partners).toEqual([]);
    expect([res.inbox, res.sent]).toEqual([[], []]);
    const ra = await sync(a);
    expect(ra.partners).toEqual([{ handle: c.handle, state: 'out' }]);
    expect([ra.inbox, ra.sent]).toEqual([[], []]);
  });

  it('declining removes the request', async () => {
    expect((await sync(c)).partners).toEqual([{ handle: a.handle, state: 'in' }]);
    await sync(c, { t: 'partner', handle: a.handle, on: false });
    expect((await sync(a)).partners).toEqual([]);
  });
});

describe('partners row-level security', () => {
  let a: User, b: User, c: User;
  beforeAll(async () => {
    [a, b, c] = await Promise.all([newUser('ra'), newUser('rb'), newUser('rc')]);
    await sync(a, { t: 'partner', handle: b.handle, on: true });
    await sync(b, { t: 'partner', handle: a.handle, on: true });
  });

  it('hides other people\'s partners and sent workouts', async () => {
    await sync(a, { t: 'share', id: id(), to: b.handle, workout: push, note: 'private' });
    expect((await c.db.from('partners').select('*')).data).toEqual([]);
    expect((await c.db.from('shared_workouts').select('*')).data).toEqual([]);
  });

  it('refuses adding a partner as someone else, or sending outside a partnership directly', async () => {
    expect((await c.db.from('partners').insert({ user_id: a.id, partner_id: b.id })).error).not.toBeNull();
    // c asks a; a never accepted, so c still can't send.
    expect((await c.db.from('partners').insert({ partner_id: a.id })).error).toBeNull();
    const sent = await c.db.from('shared_workouts').insert({ id: id(), to_id: a.id, name: 'X', items: push.items });
    expect(sent.error).not.toBeNull();
    expect((await c.db.from('shared_workouts').insert({ id: id(), from_id: a.id, to_id: b.id, name: 'X', items: push.items })).error).not.toBeNull();
  });

  it('does not let a third person delete a partnership', async () => {
    await c.db.from('partners').delete().eq('user_id', a.id).eq('partner_id', b.id);
    expect((await sync(a)).partners.find((p: any) => p.handle === b.handle)).toEqual({ handle: b.handle, state: 'both' });
  });
});
