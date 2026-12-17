// sync: applies the changes the page queued (at most MAX.ops), then sends back the person's whole data set.
// A change that fails its checks comes back in `rejected` (with the reason)
// and is skipped, so it can't block the changes queued behind it. Any other failure is a server error and the page retries.
import { MAX } from '../../../shared/constants.ts';
import { cleanBw, cleanExercise, cleanHandle, cleanLift, cleanPost, cleanRows, cleanShare, cleanWorkouts, fail, isDate, label, ValidationError } from '../../../shared/validate.ts';
import { ID } from '../../../shared/constants.ts';
import type { BwRow, LiftRow, Partner, Shared } from '../../../shared/types.ts';
import { bwRecord, liftRecord } from '../../../shared/rows.ts';
import { iso, LIFT_FIELDS, liftRow, must, readAll, serve, type LiftRecord, type SupabaseClient } from '../_lib/server.ts';

serve(async (req, db, me) => {
  const ops = Array.isArray(req.ops) ? req.ops : [];
  if (ops.length > MAX.ops) throw fail('Too many changes in one request.');

  // Lift rows the person already has on a day a 'post' change names (to check there is something to share).
  const logged = async (date: string, workout: string) =>
    (must(await db.from('lifts').select('id').eq('user_id', me).eq('date', date).eq('workout', workout).limit(1)) ?? []).length > 0;

  /** The person with this profile name (ignoring case). `_` is a wildcard in ilike, so it is escaped. */
  const named = async (v: unknown) => {
    const handle = cleanHandle(v);
    const p = must(await db.from('profiles').select('id, handle').ilike('handle', handle.replace(/_/g, '\\_')).maybeSingle());
    if (!p) throw fail('No one has the profile name "' + handle + '".');
    if (p.id === me) throw fail('That is your own profile name.');
    return p as { id: string; handle: string };
  };
  const asked = async (from: string, to: string) =>
    !!must(await db.from('partners').select('user_id').eq('user_id', from).eq('partner_id', to).maybeSingle());
  const count = async (q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const { count: n, error } = await q;
    if (error) throw new Error(error.message);
    return n ?? 0;
  };

  /** Stores rows that are not stored yet (row_key is unique per person), 1000 at a time. */
  const addRows = async (table: 'lifts' | 'body_weight', records: Record<string, unknown>[]) => {
    for (let i = 0; i < records.length; i += 1000) {
      must(await db.from(table).upsert(records.slice(i, i + 1000), { onConflict: 'user_id,row_key', ignoreDuplicates: true }));
    }
  };

  const apply: Record<string, (op: Record<string, any>) => Promise<void>> = {
    lifts: op => addRows('lifts', cleanRows(op.rows, cleanLift).map(r => liftRecord(r, me))),
    bw: op => addRows('body_weight', cleanRows(op.rows, cleanBw).map(r => bwRecord(r, me))),
    workouts: async op => {
      const ws = cleanWorkouts(op.workouts);
      must(await db.from('workout_items').delete().eq('user_id', me));
      const rows = ws.flatMap(w => w.items.map((it, i) => ({ user_id: me, workout: w.name, position: i + 1, exercise: it.ex, sets: it.sets, techniques: it.tech })));
      if (rows.length) must(await db.from('workout_items').insert(rows));
    },
    exercise: async op => {
      const x = cleanExercise(op.ex);
      const was = must(await db.from('exercises').select('id, added_by').eq('name_key', x.name.toLowerCase()).maybeSingle());
      if (was && was.added_by !== me) throw fail('"' + x.name + '" was added by someone else, so it cannot be changed from this profile.');
      const row = { name: x.name, primary_groups: x.primary, secondary_groups: x.secondary, equipment: x.equipment === 'none listed' ? '' : x.equipment,
        mechanic: x.mechanic, fine_primary: x.fine ? x.fine[0] : [], fine_secondary: x.fine ? x.fine[1] : [], added_by: me };
      if (was) must(await db.from('exercises').delete().eq('id', was.id)); // re-added at the end, as the Sheet did
      must(await db.from('exercises').insert(row));
    },
    delExercise: async op => {
      const name = label(op.name, 'Exercise name', MAX.name, true);
      const was = must(await db.from('exercises').select('id, added_by').eq('name_key', name.toLowerCase()).maybeSingle());
      if (!was) return;
      if (was.added_by !== me) throw fail('"' + name + '" was added by someone else, so it cannot be removed from this profile.');
      must(await db.from('exercises').delete().eq('id', was.id));
    },
    delDay: async op => {
      if (!isDate(op.date)) throw fail('"' + op.date + '" is not a yyyy-mm-dd date.');
      must(await db.from('lifts').delete().eq('user_id', me).eq('date', op.date));
      must(await db.from('body_weight').delete().eq('user_id', me).eq('date', op.date));
      must(await db.from('posts').delete().eq('user_id', me).eq('date', op.date)); // reactions and comments go with them
    },
    // Replaces one session's sets (an edit from History). Everything is checked before anything is removed; if the insert
    // fails after the delete, the page keeps the change queued and the retry does both again.
    editSession: async op => {
      if (!isDate(op.date)) throw fail('"' + op.date + '" is not a yyyy-mm-dd date.');
      const workout = label(op.workout, 'Workout name', MAX.name); // blank on some old sessions
      const rows = cleanRows(op.rows, cleanLift);
      if (rows.some(r => r[0] !== op.date || r[1] !== workout)) throw fail('An edited session can only hold sets of its own date and workout.');
      must(await db.from('lifts').delete().eq('user_id', me).eq('date', op.date).eq('workout', workout));
      await addRows('lifts', rows.map(r => liftRecord(r, me)));
    },
    // Feed. One post per person, date and workout: posting again replaces it and keeps its date, reactions and comments
    // (a page that had not loaded the Feed may send a new id for it; the reactions and comments move to that id).
    post: async op => {
      const p = cleanPost(op);
      const was = must(await db.from('posts').select('id, user_id').eq('id', p.id).maybeSingle());
      if (was && was.user_id !== me) throw fail('That post belongs to someone else.');
      if (!(await logged(p.date, p.workout))) throw fail('Nothing is logged for "' + p.workout + '" on ' + p.date + ', so there is nothing to share.');
      const older = must(await db.from('posts').select('id').eq('user_id', me).eq('date', p.date).eq('workout', p.workout).neq('id', p.id).maybeSingle());
      const fields = { date: p.date, workout: p.workout, caption: p.caption, rpe: p.rpe === '' ? null : p.rpe, notes_on: p.notes_on, stats: p.stats };
      if (older && was) {
        // Both exist: fold the older one's applause and comments into this one, then remove it.
        must(await db.rpc('move_replies', { from_id: older.id, to_id: p.id }));
        must(await db.from('posts').delete().eq('id', older.id));
      }
      if (was) must(await db.from('posts').update(fields).eq('id', p.id));
      else if (older) must(await db.from('posts').update({ id: p.id, ...fields }).eq('id', older.id)); // the id change carries its replies
      else must(await db.from('posts').insert({ id: p.id, user_id: me, ...fields }));
    },
    delPost: async op => {
      must(await db.from('posts').delete().eq('id', String(op.id)).eq('user_id', me));
    },
    react: async op => {
      const id = String(op.id);
      if (!must(await db.from('posts').select('id').eq('id', id).maybeSingle())) throw fail('That post has been deleted.');
      must(await db.from('reactions').delete().eq('post_id', id).eq('user_id', me));
      if (op.on === true) must(await db.from('reactions').insert({ post_id: id, user_id: me }));
    },
    comment: async op => {
      const id = String(op.id), post = String(op.post), text = label(op.text, 'Comment', MAX.comment, true);
      if (!ID.test(id)) throw fail('A comment id is not valid.');
      if (!must(await db.from('posts').select('id').eq('id', post).maybeSingle())) throw fail('That post has been deleted, so the comment was not added.');
      if (must(await db.from('comments').select('id').eq('id', id).maybeSingle())) return; // already added by an earlier try
      must(await db.from('comments').insert({ id, post_id: post, user_id: me, text }));
    },
    delComment: async op => {
      // Your own comment, or any comment on your own post.
      const id = String(op.id), c = must(await db.from('comments').select('user_id, post_id').eq('id', id).maybeSingle());
      if (!c) return;
      const onMine = !!must(await db.from('posts').select('id').eq('id', c.post_id).eq('user_id', me).maybeSingle());
      if (c.user_id !== me && !onMine) throw fail('Only its author or the post\'s author can delete a comment.');
      must(await db.from('comments').delete().eq('id', id));
    },
    // Training partners. Adding someone who already added you accepts their request. on: false withdraws a request,
    // declines one, or ends a partnership, and removes any workouts the two sent each other that are still waiting.
    partner: async op => {
      if (op.on !== true) {
        let them;
        try {
          them = await named(op.handle);
        } catch (err) {
          if (err instanceof ValidationError) return; // renamed or deleted: there is nothing left to remove
          throw err;
        }
        for (const [a, b] of [[me, them.id], [them.id, me]]) {
          must(await db.from('partners').delete().eq('user_id', a).eq('partner_id', b));
          must(await db.from('shared_workouts').delete().eq('from_id', a).eq('to_id', b));
        }
        return;
      }
      const them = await named(op.handle);
      if (await asked(me, them.id)) return;
      if (await count(db.from('partners').select('user_id', { count: 'exact', head: true }).eq('user_id', me)) >= MAX.partners) {
        throw fail('You can have up to ' + MAX.partners + ' training partners and requests.');
      }
      must(await db.from('partners').insert({ user_id: me, partner_id: them.id }));
    },
    share: async op => {
      const s = cleanShare(op);
      const was = must(await db.from('shared_workouts').select('from_id').eq('id', s.id).maybeSingle());
      if (was) {
        if (was.from_id !== me) throw fail('A sent workout id is not valid.');
        return; // already sent by an earlier try
      }
      const them = await named(s.to);
      if (!(await asked(me, them.id)) || !(await asked(them.id, me))) throw fail(them.handle + ' is not your training partner, so "' + s.workout.name + '" was not sent.');
      if (await count(db.from('shared_workouts').select('id', { count: 'exact', head: true }).eq('from_id', me).eq('to_id', them.id)) >= MAX.pending) {
        throw fail(them.handle + ' already has ' + MAX.pending + ' workouts from you waiting. "' + s.workout.name + '" was not sent.');
      }
      must(await db.from('shared_workouts').insert({ id: s.id, to_id: them.id, name: s.workout.name, items: s.workout.items, note: s.note }));
    },
    // Withdraw one you sent, or take one out of your inbox (after accepting or dismissing it). RLS limits it to those two.
    unshare: async op => {
      must(await db.from('shared_workouts').delete().eq('id', String(op.id)));
    },
  };

  const rejected: { i: number; why: string }[] = [];
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    try {
      if (!op || typeof op !== 'object' || !Object.hasOwn(apply, op.t)) throw fail('Unknown kind of change.');
      await apply[op.t](op);
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err;
      rejected.push({ i, why: err.userMessage });
    }
  }

  return { ...(await state(db, me, req.seen)), rejected };
});

/** Everything the page keeps for this person, in the shapes it uses. */
async function state(db: SupabaseClient, me: string, seen: unknown) {
  const [profile, lifts, bw, items, exercises, pairs, shares] = await Promise.all([
    db.from('profiles').select('handle').eq('id', me).single().then(must),
    readAll<LiftRecord>((a, b) => db.from('lifts').select(LIFT_FIELDS).eq('user_id', me).order('date').order('id').range(a, b)),
    readAll<{ date: string; weight: number | string }>((a, b) => db.from('body_weight').select('date, weight').eq('user_id', me).order('date').order('id').range(a, b)),
    readAll<{ workout: string; exercise: string; sets: number; techniques: unknown }>((a, b) =>
      db.from('workout_items').select('workout, exercise, sets, techniques').eq('user_id', me).order('id').range(a, b)),
    readAll<Record<string, any>>((a, b) => db.from('exercises').select('*').order('id').range(a, b)),
    // Row-level security returns only the rows from or to this person.
    readAll<{ user_id: string; partner_id: string }>((a, b) => db.from('partners').select('user_id, partner_id').order('created_at').order('user_id').range(a, b)),
    readAll<{ id: string; from_id: string; to_id: string; name: string; items: Shared['workout']['items']; note: string; created_at: string }>((a, b) =>
      db.from('shared_workouts').select('id, from_id, to_id, name, items, note, created_at').order('created_at').order('id').range(a, b)),
  ]);

  // Saved workouts, in the order they were saved; each one's exercises in position order (rows were stored that way).
  const workouts: { name: string; items: { ex: string; sets: number; tech: unknown }[] }[] = [];
  for (const it of items) {
    let w = workouts.find(x => x.name.toLowerCase() === it.workout.toLowerCase());
    if (!w) workouts.push(w = { name: it.workout, items: [] });
    w.items.push({ ex: it.exercise, sets: it.sets, tech: it.techniques });
  }

  // Partners and sent workouts name the other person by their current profile name.
  const others = [...new Set([...pairs.map(p => (p.user_id === me ? p.partner_id : p.user_id)), ...shares.map(x => (x.from_id === me ? x.to_id : x.from_id))])];
  const names = new Map((others.length ? must(await db.from('profiles').select('id, handle').in('id', others)) ?? [] : []).map(p => [p.id, p.handle] as const));
  const handle = (id: string) => names.get(id) ?? '';
  const partners: Partner[] = others.filter(o => pairs.some(p => p.user_id === o || p.partner_id === o)).map(o => {
    const out = pairs.some(p => p.user_id === me && p.partner_id === o), back = pairs.some(p => p.user_id === o && p.partner_id === me);
    return { handle: handle(o), state: out && back ? 'both' : out ? 'out' : 'in' } as Partner;
  }).filter(p => p.handle).sort((a, b) => a.handle.toLowerCase().localeCompare(b.handle.toLowerCase()));
  const shared = (x: typeof shares[number]): Shared => ({ id: x.id, workout: { name: x.name, items: x.items }, note: x.note, at: iso(x.created_at) });

  // How many posts by others are newer than the last one this device has seen on the Feed tab (the tab's badge).
  const since = typeof seen === 'string' && !isNaN(Date.parse(seen)) ? iso(seen.slice(0, 40)) : null;
  let fresh = db.from('posts').select('id', { count: 'exact', head: true }).neq('user_id', me);
  if (since) fresh = fresh.gt('created_at', since);
  const { count, error } = await fresh;
  if (error) throw new Error(error.message);

  return {
    profile: profile.handle,
    fresh: count ?? 0,
    exercises: exercises.map(r => ({
      ...(r.fine_primary.length ? { fine: [r.fine_primary, r.fine_secondary] } : {}),
      name: r.name, primary: r.primary_groups, secondary: r.secondary_groups,
      equipment: r.equipment || 'none listed', mechanic: r.mechanic, mine: r.added_by === me,
    })),
    workouts,
    partners,
    inbox: shares.filter(x => x.to_id === me).map(x => ({ ...shared(x), from: handle(x.from_id) })),
    sent: shares.filter(x => x.from_id === me).map(x => ({ ...shared(x), to: handle(x.to_id) })),
    lifts: lifts.map(liftRow) as LiftRow[],
    bw: bw.map(r => [r.date, Number(r.weight)] as BwRow),
  };
}
