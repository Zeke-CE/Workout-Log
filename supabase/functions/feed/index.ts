// feed: everyone's shared sessions, newest first, MAX.feed at a time, read while the Feed tab is open.
// The same contract as feed() in backend/Code.gs. req.before = the `created` of the last post already shown;
// req.week = the page's Monday (yyyy-mm-dd), for the "this week" summary. Set notes are sent only when the post shares
// them, and body weight never is (feed_sets in the migration enforces both).
import { MAX } from '../../../shared/constants.ts';
import { isDate } from '../../../shared/validate.ts';
import { iso, liftRow, must, serve, type LiftRecord } from '../_lib/server.ts';

serve(async (req, db) => {
  const before = typeof req.before === 'string' && !isNaN(Date.parse(req.before)) ? iso(req.before.slice(0, 40)) : null;
  let q = db.from('posts').select('*').order('created_at', { ascending: false }).order('id').limit(MAX.feed + 1);
  if (before) q = q.lt('created_at', before);
  const rows = must(await q) ?? [];
  const page = rows.slice(0, MAX.feed), ids = page.map(p => p.id);

  const [profiles, reactions, comments, sets, week] = await Promise.all([
    db.from('profiles').select('id, handle').then(must),
    ids.length ? db.from('reactions').select('post_id, user_id').in('post_id', ids).order('created_at').then(must) : [],
    ids.length ? db.from('comments').select('id, post_id, user_id, text, created_at').in('post_id', ids).order('created_at').order('id').then(must) : [],
    ids.length ? db.rpc('feed_sets', { post_ids: ids }).then(must) : [],
    isDate(req.week) ? db.rpc('feed_week', { week: req.week }).single().then(must) : null,
  ]);
  const handle = new Map((profiles ?? []).map(p => [p.id, p.handle] as const));
  const name = (id: string) => handle.get(id) ?? '';

  const posts = page.map(p => ({
    id: p.id, profile: name(p.user_id), date: p.date, workout: p.workout, created: iso(p.created_at), caption: p.caption,
    rpe: p.rpe ?? '', notes_on: p.notes_on, stats: p.stats,
    reactions: (reactions ?? []).filter(r => r.post_id === p.id).map(r => name(r.user_id)),
    comments: (comments ?? []).filter(c => c.post_id === p.id).map(c => ({ id: c.id, profile: name(c.user_id), created: iso(c.created_at), text: c.text })),
    sets: ((sets ?? []) as (LiftRecord & { post_id: string })[]).filter(s => s.post_id === p.id).map(liftRow),
  }));
  const w = week as { trained: number; sessions: number; people: number } | null;
  return {
    posts,
    more: rows.length > page.length,
    week: w ? { trained: Number(w.trained), sessions: Number(w.sessions), people: Number(w.people) } : null,
  };
});
