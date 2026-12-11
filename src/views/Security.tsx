import { useEffect, useState } from 'react';
import { ME, logout } from '../lib/state';
import { api, refreshMe, run, toast } from '../lib/actions';
import { RecoveryCodes } from '../components/RecoveryCodes';

interface SessionRow { pid: string; created: number; lastSeen: number; ua: string | null; current: boolean }
interface Activity { ts: number; action: string }

const WHAT: Record<string, string> = {
  'auth.register': 'Account created',
  'auth.login': 'Signed in',
  'auth.login_failed': 'Wrong password tried',
  'auth.mfa_failed': 'Wrong authenticator code tried',
  'auth.login_recovery_code': 'Signed in with a recovery code',
  'auth.password_recovered': 'Password reset with a recovery code',
  'auth.session_revoked': 'A device was signed out',
  'auth.logout_all': 'Signed out everywhere',
  'user.password_changed': 'Password changed',
  'user.mfa_enabled': 'Two-factor sign-in turned on',
  'user.mfa_disabled': 'Two-factor sign-in turned off',
  'user.recovery_codes_regenerated': 'New recovery codes made',
  'admin.user_suspended': 'Account suspended by an administrator',
  'admin.user_restored': 'Account restored by an administrator',
  'admin.sessions_revoked': 'All devices signed out by an administrator',
};
const when = (ms: number): string => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const device = (ua: string | null): string => {
  const s = ua || '';
  const os = /Android/i.test(s) ? 'Android' : /iPhone|iPad/i.test(s) ? 'iPhone/iPad' : /Windows/i.test(s) ? 'Windows' : /Mac OS/i.test(s) ? 'Mac' : /Linux/i.test(s) ? 'Linux' : 'Unknown device';
  const br = /Edg\//.test(s) ? 'Edge' : /Chrome\//.test(s) ? 'Chrome' : /Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : 'browser';
  return `${br} on ${os}`;
};

/** Two-factor sign-in: scan a QR code, confirm with a code, save recovery codes. */
function TwoFactor() {
  const [step, setStep] = useState<'idle' | 'scan' | 'codes'>('idle');
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState(''), [pw, setPw] = useState(''), [codes, setCodes] = useState<string[]>([]);
  const isStaff = ME.roles.length > 0;

  const begin = run(async () => {
    setSetup(await api('POST', '/auth/mfa/begin'));
    setStep('scan');
  });
  const enable = run(async () => {
    const r = await api<{ recoveryCodes: string[] }>('POST', '/auth/mfa/enable', { code: code.trim() });
    setCodes(r.recoveryCodes);
    setCode('');
    setStep('codes');
    await refreshMe();
  });
  const disable = run(async () => {
    if (!confirm('Turn off two-factor sign-in? Your account will be protected by the password alone.')) return;
    await api('POST', '/auth/mfa/disable', { pw, code: code.trim() });
    setPw('');
    setCode('');
    await refreshMe();
    toast('Two-factor sign-in is off');
  });

  if (step === 'codes') {
    return (
      <div className="c"><b>Save your recovery codes</b>
        <RecoveryCodes codes={codes} onDone={() => setStep('idle')} doneLabel="Done" />
      </div>
    );
  }
  if (step === 'scan' && setup) {
    return (
      <div className="c"><b>Turn on two-factor sign-in</b>
        <p><small>1. Open an authenticator app (Google Authenticator, Microsoft Authenticator, Authy, 1Password…). 2. Scan this code, or type the key. 3. Enter the 6-digit code it shows.</small></p>
        <img className="qr" src={setup.qr} alt="QR code for your authenticator app" width={200} height={200} />
        <p className="secret">{setup.secret}</p>
        <div className="form"><label>6-digit code<input value={code} inputMode="numeric" autoComplete="one-time-code" onChange={(e) => setCode(e.target.value)} /></label></div>
        <button onClick={() => void enable()}>Confirm and turn on</button> <button className="g" onClick={() => setStep('idle')}>Cancel</button>
      </div>
    );
  }
  return (
    <div className="c"><b>Two-factor sign-in</b> <span className="tag">{ME.mfa ? 'On' : 'Off'}</span>
      {ME.mfa ? (
        <>
          <p><small>Signing in needs your password and a code from your authenticator app. {ME.recoveryLeft} recovery code{ME.recoveryLeft === 1 ? '' : 's'} left.</small></p>
          {isStaff ? <p><small>Administrators must keep this on.</small></p> : (
            <>
              <div className="form">
                <label>Password<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" /></label>
                <label>Authenticator code<input value={code} inputMode="numeric" onChange={(e) => setCode(e.target.value)} /></label>
              </div>
              <button className="d" onClick={() => void disable()}>Turn off</button>
            </>
          )}
        </>
      ) : (
        <>
          <p><small>Adds a code from your phone to every sign-in, so a stolen password alone is not enough. Needed to share groups or Agency books.</small></p>
          <button onClick={() => void begin()}>Turn on</button>
        </>
      )}
    </div>
  );
}

function RecoveryCard() {
  const [pw, setPw] = useState(''), [code, setCode] = useState(''), [codes, setCodes] = useState<string[] | null>(null);
  const make = run(async () => {
    if (ME.recoveryLeft > 0 && !confirm('This replaces your current recovery codes. The old ones stop working. Continue?')) return;
    const r = await api<{ recoveryCodes: string[] }>('POST', '/auth/recovery-codes', { pw, code: code.trim() });
    setCodes(r.recoveryCodes);
    setPw('');
    setCode('');
    await refreshMe();
  });
  if (codes) return <div className="c"><b>Your new recovery codes</b><RecoveryCodes codes={codes} onDone={() => setCodes(null)} doneLabel="Done" /></div>;
  return (
    <div className="c"><b>Recovery codes</b> <span className="tag">{ME.recoveryLeft} left</span>
      <p><small>{ME.legacyRecovery ? 'Your account still uses a security question. Make recovery codes so you can get back in if you forget your password.' : 'Each code can reset your password or sign you in once, if you lose your phone or password.'}</small></p>
      <div className="form">
        <label>Password<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" /></label>
        {ME.mfa ? <label>Authenticator code<input value={code} inputMode="numeric" onChange={(e) => setCode(e.target.value)} /></label> : null}
      </div>
      <button onClick={() => void make()}>{ME.recoveryLeft ? 'Make new codes' : 'Make recovery codes'}</button>
    </div>
  );
}

function PasswordCard() {
  const [pw, setPw] = useState(''), [np, setNp] = useState(''), [code, setCode] = useState('');
  const save = run(async () => {
    await api('POST', '/auth/password', { pw, newPw: np, code: code.trim() });
    setPw('');
    setNp('');
    setCode('');
    toast('Password changed. Other devices were signed out.');
  });
  return (
    <div className="c"><b>Change password</b>
      <div className="form">
        <label>Current password<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" /></label>
        <label>New password<input type="password" value={np} onChange={(e) => setNp(e.target.value)} autoComplete="new-password" placeholder="At least 10 characters" /></label>
        {ME.mfa ? <label>Authenticator code<input value={code} inputMode="numeric" onChange={(e) => setCode(e.target.value)} /></label> : null}
      </div>
      <button onClick={() => void save()}>Change password</button>
    </div>
  );
}

function Devices() {
  const [rows, setRows] = useState<SessionRow[] | null>(null);
  const load = run(async () => setRows(await api('GET', '/auth/sessions')));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const out = (pid: string) => run(async () => {
    await api('DELETE', '/auth/sessions/' + pid);
    await load();
  })();
  const all = run(async () => {
    if (!confirm('Sign out of every device, including this one?')) return;
    await api('POST', '/auth/logout-all');
    logout();
  });
  return (
    <div className="c"><b>Devices signed in</b>
      <table className="n"><tbody>
        {(rows ?? []).map((s) => (
          <tr key={s.pid}><td>{device(s.ua)}{s.current ? <> <span className="tag">This device</span></> : null}</td><td>{when(s.lastSeen)}</td><td>{s.current ? null : <button className="g" onClick={() => void out(s.pid)}>Sign out</button>}</td></tr>
        ))}
      </tbody></table>
      <button className="g" onClick={() => void all()}>Sign out everywhere</button>
    </div>
  );
}

function RecentActivity() {
  const [rows, setRows] = useState<Activity[] | null>(null);
  useEffect(() => { void run(async () => setRows(await api('GET', '/auth/activity')))(); }, []);
  if (!rows?.length) return null;
  return (
    <div className="c"><b>Recent activity</b>
      <p><small>If you see something here that was not you, change your password and sign out everywhere.</small></p>
      <table className="n"><tbody>{rows.map((r, i) => <tr key={i}><td>{when(r.ts)}</td><td>{WHAT[r.action] ?? r.action}</td></tr>)}</tbody></table>
    </div>
  );
}

function DeleteAccount() {
  const [pw, setPw] = useState(''), [code, setCode] = useState('');
  const del = run(async () => {
    if (!confirm('Delete your account and all your personal data? This cannot be undone.')) return;
    await api('DELETE', '/auth/account', { pw, code: code.trim() });
    logout();
  });
  return (
    <div className="c"><b>Delete my account</b>
      <p><small>Removes your personal data and your access to shared groups. If you own a shared group or Agency book, delete it or hand it over first.</small></p>
      <div className="form">
        <label>Password<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" /></label>
        {ME.mfa ? <label>Authenticator code<input value={code} inputMode="numeric" onChange={(e) => setCode(e.target.value)} /></label> : null}
      </div>
      <button className="d" onClick={() => void del()}>Delete account</button>
    </div>
  );
}

export default function Security() {
  return (
    <div className="cols">
      <TwoFactor />
      <RecoveryCard />
      <PasswordCard />
      <Devices />
      <RecentActivity />
      <DeleteAccount />
    </div>
  );
}
