import { useState } from 'react';
import { bind } from '../../lib/form';
import { W, SHARED, ME } from '../../lib/state';
import { api, run, reloadWs, toast } from '../../lib/actions';

// Share a group of apps and its money with partners and investors: they see the same forecast, investments and payments.
const ROLES: Record<string, string> = { owner: 'Owner', editor: 'Can add and change', viewer: 'Can only view' };

export default function SharePanel({ g }: { g: string }) {
  const gc = W.cfg.groups[g]!, sh = SHARED.find((x) => Object.keys(x.cfg.groups)[0] === g);
  const [s, setS] = useState({ u: '', who: '', role: 'editor' }), [code, setCode] = useState('');
  const u = bind(setS);
  const names = sh ? [...new Set([...(sh.cfg.groups[g].investors || []), ...(sh.cfg.groups[g].partners || []).map((p) => p[0])])] : [];

  if (!gc.shared) {
    const share = run(async () => {
      if (!confirm(`Share "${g}"? Its apps, daily revenue, forecast and money entries move into a shared group that you own. You can then invite partners. Your cash and expenses stay private.`)) return;
      await api('POST', `/ws/${W.id}/share-group`, { group: g });
      await reloadWs();
      toast('Group is now shareable');
    });
    return (
      <div className="note" style={{ marginTop: 10 }}>
        <b>Sharing</b> <small>Only you see this group. Share it to let a partner or investor see the same forecast, investments and payments.</small><br />
        <button onClick={share}>Share this group</button>
      </div>
    );
  }
  const mine = gc.owner, gid = gc.shared;
  const add = run(async () => {
    await api('POST', `/ws/${gid}/members`, { u: s.u, who: s.who, role: s.role });
    setS({ u: '', who: '', role: 'editor' });
    await reloadWs();
    toast('Added');
  });
  const invite = run(async () => {
    const j = await api('POST', `/ws/${gid}/invite`, { who: s.who, role: s.role });
    setCode(j.code);
  });
  const change = (m: { u: string }, role: string) => run(async () => { await api('PUT', `/ws/${gid}/members/${m.u}`, { role }); await reloadWs(); })();
  const remove = (m: { u: string }) => run(async () => {
    if (!confirm(m.u === 'me' ? 'Leave this group?' : `Remove ${m.u} from this group?`)) return;
    await api('DELETE', `/ws/${gid}/members/${m.u}`);
    await reloadWs();
  })();
  const leave = run(async () => {
    if (!confirm(`Leave "${g}"? You will no longer see its data.`)) return;
    await api('DELETE', `/ws/${gid}/members/${encodeURIComponent(ME.u)}`);
    await reloadWs();
  });
  const del = run(async () => {
    if (!confirm(`Delete the shared group "${g}" for everyone? Its apps, revenue and money entries are deleted. This cannot be undone.`)) return;
    await api('DELETE', `/ws/${gid}`);
    await reloadWs();
  });
  return (
    <div className="note" style={{ marginTop: 10 }}>
      <b>Shared with</b> <small>{mine ? 'You own this group.' : `You are “${gc.who}” in this group (${ROLES[gc.role ?? 'viewer']}).`}</small>
      <table><tbody>
        <tr><th>Person</th><th>Name in the group</th><th>Access</th><th></th></tr>
        {(gc.members ?? []).map((m) => (
          <tr key={m.u}>
            <td>{m.u}{m.owner ? <> <span className="tag">Owner</span></> : null}</td><td>{m.who}</td>
            <td>{mine && !m.owner ? <select value={m.role} onChange={(e) => change(m, e.target.value)}><option value="editor">{ROLES.editor}</option><option value="viewer">{ROLES.viewer}</option></select> : ROLES[m.owner ? 'owner' : m.role]}</td>
            <td style={{ textAlign: 'right' }}>{mine && !m.owner ? <button className="d" onClick={() => remove(m)}>Remove</button> : null}</td>
          </tr>
        ))}
      </tbody></table>
      {mine ? (
        <>
          <div className="form" style={{ marginTop: 10 }}>
            <label>Username (if they have an account)<input autoCapitalize="off" value={s.u} onChange={u('u')} /></label>
            <label>Their name in this group<input list={'who-' + gid} value={s.who} onChange={u('who')} placeholder="e.g. Other investor" /></label>
            <datalist id={'who-' + gid}>{names.map((n) => <option key={n} value={n} />)}</datalist>
            <label>Access<select value={s.role} onChange={u('role')}><option value="editor">{ROLES.editor}</option><option value="viewer">{ROLES.viewer}</option></select></label>
          </div>
          <button onClick={add}>Give access</button> <button className="g" onClick={invite}>Make an invite code</button>
          {code ? <p>Invite code: <b style={{ letterSpacing: 2 }}>{code}</b> <small>Give it to them. They enter it when they sign up or under Settings › Join. It works once.</small></p> : null}
          <p><small>The name must match how they appear in the investor and partner lists below, so their money is counted as theirs. Everyone sees every entry, and who added it.</small></p>
          <button className="d" onClick={del}>Delete this shared group</button>
        </>
      ) : <button className="g" onClick={leave}>Leave this group</button>}
    </div>
  );
}
