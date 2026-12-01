// account: changes to the signed-in person's account. { action: 'delete' } deletes the account; the database then removes
// every row that belongs to it (on delete cascade), and exercises they added stay with no owner.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { fail } from '../../../shared/validate.ts';
import { serve } from '../_lib/server.ts';

serve(async (req, _db, me) => {
  if (req.action !== 'delete') throw fail('Unknown request.');
  // Deleting a sign-in needs the service key; it is used for this one call, for the person who is signed in.
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { error } = await admin.auth.admin.deleteUser(me);
  if (error) throw new Error(error.message);
  return { deleted: true };
});
