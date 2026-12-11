// Makes an existing account the first owner. Run on YOUR machine with the production DATABASE_URL:
//   DATABASE_URL=... npm run make-admin -- yourusername
// Proof of ownership is access to the database, not a name in a setting. Later admins are granted from inside the app.
import { audit } from '../server/audit.js';
import { Q, setDb } from '../server/db.js';
import { migrate } from '../server/migrations.js';

// A local pglite: URL works too, which is handy for trying the flow before touching production.
if ((process.env.DATABASE_URL ?? '').startsWith('pglite:')) {
  const { pgliteDb } = await import('../server/db-pglite.js');
  setDb(pgliteDb(process.env.DATABASE_URL!.slice('pglite:'.length)));
}
const username = (process.argv[2] ?? '').trim().toLowerCase();
if (!username) {
  console.error('Usage: npm run make-admin -- <username>');
  process.exit(1);
}
await migrate();
const [u] = await Q('select id, u, mfa_enabled from users where u = $1', [username]);
if (!u) {
  console.error(`No account called "${username}". Create it in the app first.`);
  process.exit(1);
}
const had = await Q("select 1 from admin_roles where uid = $1 and role = 'owner'", [u.id]);
if (had.length) {
  console.log(`${username} is already an owner.`);
  process.exit(0);
}
await Q("insert into admin_roles(uid, role, granted_by, granted_at) values($1, 'owner', 'cli', $2)", [u.id, Date.now()]);
await audit({ actor: 'cli', action: 'admin.bootstrap', targetType: 'user', targetId: u.id, after: { role: 'owner' } });
console.log(`${username} is now an owner.`);
if (!u.mfa_enabled) console.log('Next: sign in, open Settings, Security and turn on two-factor sign-in. The Admin area stays closed until you do.');
