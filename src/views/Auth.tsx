import { useState, type ChangeEvent, type FormEvent } from 'react';
import { api, signIn } from '../lib/actions';
import { RecoveryCodes } from '../components/RecoveryCodes';

type Mode = 'login' | 'register' | 'recover';
const TITLE: Record<Mode, string> = { login: 'Welcome back', register: 'Create your account', recover: 'Reset your password' };
const SAMPLE: Array<[string, number]> = [['Jan', 4200], ['Feb', 11800], ['Mar', 3100], ['Apr', -6400], ['May', -17900], ['Jun', -9200]];

// Sign in (with the authenticator code when two-factor is on), create an account, or reset the password with a recovery code.
export default function Auth() {
  const [mode, setMode] = useState<Mode>('login');
  const [s, setS] = useState({ u: '', p: '', code: '', inv: '', sa: '', rc: '' });
  const [needCode, setNeedCode] = useState(false);
  const [useQuestion, setUseQuestion] = useState(false);
  const [question, setQuestion] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [err, setErr] = useState(''), [info, setInfo] = useState('');

  const u = (k: keyof typeof s) => (e: ChangeEvent<HTMLInputElement>) => setS((o) => ({ ...o, [k]: e.target.value }));
  const change = (m: Mode): void => {
    setMode(m);
    setNeedCode(false);
    setUseQuestion(false);
    setQuestion(null);
    setErr('');
    setInfo('');
  };
  const field = (k: keyof typeof s, label: string, type = 'text', extra: Record<string, unknown> = {}) => (
    <label><span>{label}</span><input type={type} value={s[k]} onChange={u(k)} {...extra} /></label>
  );

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    const name = s.u.trim();
    setErr('');
    try {
      if (!name) throw new Error('Enter your username.');
      if (mode === 'login') {
        if (!s.p) throw new Error('Enter your password.');
        const r = await api<{ mfa?: boolean }>('POST', '/auth/login', { u: name, pw: s.p, code: needCode ? s.code.trim() : undefined });
        if (r.mfa) {
          setNeedCode(true);
          setInfo('Enter the 6-digit code from your authenticator app, or one of your recovery codes.');
          return;
        }
        await signIn();
      } else if (mode === 'register') {
        if (!s.p) throw new Error('Choose a password.');
        const r = await api<{ recoveryCodes: string[] }>('POST', '/auth/register', { u: name, pw: s.p, invite: s.inv.trim() || undefined });
        setCodes(r.recoveryCodes); // shown once, before the app opens
      } else {
        if (useQuestion && question === null) {
          const r = await api<{ q: string | null }>('POST', '/auth/recover/question', { u: name });
          if (!r.q) throw new Error('This account has no security question. Use a recovery code.');
          setQuestion(r.q);
          return;
        }
        if (!s.p) throw new Error('Choose a new password.');
        await api('POST', '/auth/recover', useQuestion ? { u: name, sa: s.sa, pw: s.p } : { u: name, code: s.rc.trim(), pw: s.p });
        setS((o) => ({ ...o, p: '', rc: '', sa: '' }));
        change('login');
        setInfo('Password changed. Log in with the new one.');
      }
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    }
  };

  const label = mode === 'login' ? 'Log in' : mode === 'register' ? 'Create account' : useQuestion && question === null ? 'Continue' : 'Set new password';

  return (
    <div className="auth">
      <section className="brand">
        <div className="logo"><i><svg viewBox="0 0 24 24"><path d="M4 17l6-6 4 4 6-8" /></svg></i>Finance Tracker</div>
        <h2>Know if the money covers the month.</h2>
        <p>Record your investments, returns, earning and expenses. Get a cash plan for the next months, and share groups and books with your partners.</p>
        <div>
          <div className="rw">{SAMPLE.map(([m, v]) => <div key={m} className={'rc ' + (v < 0 ? 'neg' : '')}><small>{m}</small><b>{v < 0 ? '−' : ''}{Math.abs(v / 1000).toFixed(1)}k</b></div>)}</div>
          <small>Sample plan: green months have cash, red months are short.</small>
        </div>
      </section>
      <section className="formside">
        {codes ? (
          <div className="fcard">
            <h1>Save your recovery codes</h1>
            <RecoveryCodes codes={codes} onDone={() => void signIn()} doneLabel="Open my account" />
          </div>
        ) : (
          <form className="fcard" onSubmit={(e) => void submit(e)} noValidate>
            <h1>{TITLE[mode]}</h1>
            {mode === 'recover' ? <small>{useQuestion ? 'Older accounts can answer their security question.' : 'Enter one of the recovery codes you saved when you made the account.'}</small> : null}
            {mode === 'recover' ? null : (
              <div className="seg">
                <button type="button" className={mode === 'login' ? 'on' : ''} onClick={() => change('login')}>Log in</button>
                <button type="button" className={mode === 'register' ? 'on' : ''} onClick={() => change('register')}>Create account</button>
              </div>
            )}
            <div className="stack">
              {field('u', 'Username', 'text', { autoCapitalize: 'off', autoComplete: 'username', autoFocus: true, disabled: needCode })}
              {mode === 'recover' && useQuestion && question === null ? null : field('p', mode === 'recover' ? 'New password' : 'Password', 'password', { autoComplete: mode === 'login' ? 'current-password' : 'new-password', placeholder: mode !== 'login' ? 'At least 10 characters. A long phrase is best.' : undefined, disabled: needCode })}
              {mode === 'register' ? field('inv', 'Invite code (optional)', 'text', { placeholder: 'If a partner shared a group with you', autoCapitalize: 'characters' }) : null}
              {mode === 'recover' && !useQuestion ? field('rc', 'Recovery code', 'text', { autoComplete: 'off', placeholder: 'XXXXX-XXXXX' }) : null}
              {mode === 'recover' && useQuestion && question !== null ? <label><span>{question}</span><input autoComplete="off" value={s.sa} onChange={u('sa')} /></label> : null}
              {needCode ? field('code', 'Authenticator or recovery code', 'text', { inputMode: 'numeric', autoComplete: 'one-time-code', autoFocus: true }) : null}
            </div>
            {info ? <div className="note" role="status">{info}</div> : null}
            <div className="err" role="alert">{err}</div>
            <button className="go" type="submit">{label}</button>
            <div className="links">
              {mode === 'recover' ? <button type="button" className="linkbtn" onClick={() => change('login')}>Back to log in</button> : <button type="button" className="linkbtn" onClick={() => change('recover')}>Forgot password?</button>}
              {mode === 'recover' ? <button type="button" className="linkbtn" onClick={() => { setUseQuestion(!useQuestion); setQuestion(null); setErr(''); }}>{useQuestion ? 'Use a recovery code' : 'I have a security question (older account)'}</button> : <span></span>}
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
