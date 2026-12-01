// sync: applies the changes the page queued (at most MAX.ops), then sends back the person's whole data set.
// The same contract as sync() in backend/Code.gs: a change that fails its checks comes back in `rejected` (with the reason)
// and is skipped, so it can't block the changes queued behind it. Any other failure is a server error and the page retries.
import { MAX } from '../../../shared/constants.ts';
import { cleanBw, cleanExercise, cleanLift, cleanPost, cleanRows, cleanWorkouts, fail, isDate, label, ValidationError } from '../../../shared/validate.ts';
import { ID } from '../../../shared/constants.ts';
import type { BwRow, LiftRow } from '../../../shared/types.ts';
import { iso, LIFT_FIELDS, liftRecord, liftRow, must, readAll, serve, type LiftRecord, type SupabaseClient } from '../_lib/server.ts';

serve(async (req, db, me) => {
  const ops = Array.isArray(req.ops) ? req.ops : [];
  if (ops.length > MAX.ops) throw fail('Too many changes in one request.');

  // Lift rows the person already has on a day a 'post' change names (to check there is something to share).
  const logged = async (date: string, workout: string) =>
    (must(await db.from('lifts').select('id').eq('user_id', me).eq('date', date).eq('workout', workout).limit(1)) ?? []).length > 0;

  /** Stores rows that are not stored yet (row_key is unique per person), 1000 at a time. */
  const addRows = async (table: 'lifts' | 'body_weight', records: Record<string, unknown>[]) => {
    for (let i = 0; i < records.length; i += 1000) {
      must(await db.from(table).upsert(records.slice(i, i + 1000), { onConflict: 'user_id,row_key', ignoreDuplicates: true }));
    }
  };

  const apply: Record<string, (op: Record<string, any>) => Promise<void>> = {
    lifts: op => addRows('lifts', cleanRows(op.rows, cleanLift).map(r => liftRecord(r, me))),
    bw: op => addRows('body_weight', cleanRows(op.rows, cleanBw).map(r => ({ user_id: me, date: r[0], weight: r[1], row_key: JSON.stringify(r) }))),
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
  const [profile, lifts, bw, items, exercises] = await Promise.all([
    db.from('profiles').select('handle').eq('id', me).single().then(must),
    readAll<LiftRecord>((a, b) => db.from('lifts').select(LIFT_FIELDS).eq('user_id', me).order('date').order('id').range(a, b)),
    readAll<{ date: string; weight: number | string }>((a, b) => db.from('body_weight').select('date, weight').eq('user_id', me).order('date').order('id').range(a, b)),
    readAll<{ workout: string; exercise: string; sets: number; techniques: unknown }>((a, b) =>
      db.from('workout_items').select('workout, exercise, sets, techniques').eq('user_id', me).order('id').range(a, b)),
    readAll<Record<string, any>>((a, b) => db.from('exercises').select('*').order('id').range(a, b)),
  ]);

  // Saved workouts, in the order they were saved; each one's exercises in position order (rows were stored that way).
  const workouts: { name: string; items: { ex: string; sets: number; tech: unknown }[] }[] = [];
  for (const it of items) {
    let w = workouts.find(x => x.name.toLowerCase() === it.workout.toLowerCase());
    if (!w) workouts.push(w = { name: it.workout, items: [] });
    w.items.push({ ex: it.exercise, sets: it.sets, tech: it.techniques });
  }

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
    lifts: lifts.map(liftRow) as LiftRow[],
    bw: bw.map(r => [r.date, Number(r.weight)] as BwRow),
  };
}
