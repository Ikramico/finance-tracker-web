import { useState } from 'react';
import { api, signIn } from '../lib/actions.js';

// Sign in, create an account, or reset the password with the security question.
export default function Auth() {
  const [am, setAm] = useState('login'), [recQ, setRecQ] = useState(null), [err, setErr] = useState('');
  const [s, setS] = useState({ u: '', p: '', sq: '', sa: '', inv: '' });
  const u = (k) => (e) => setS((o) => ({ ...o, [k]: e.target.value }));
  const sample = [['Jan', 4200], ['Feb', 11800], ['Mar', 3100], ['Apr', -6400], ['May', -17900], ['Jun', -9200]];
  const title = { login: 'Welcome back', register: 'Create your account', recover: 'Reset your password' }[am];
  const mode = (m) => { setAm(m); setRecQ(null); setErr(''); };
  const field = (k, label, type = 'text', extra = {}) => <label><span>{label}</span><input type={type} value={s[k]} onChange={u(k)} {...extra} /></label>;

  const go = async (e) => {
    e.preventDefault();
    const name = s.u.trim();
    try {
      if (!name) return setErr('Enter your username.');
      let j;
      if (am === 'recover') {
        if (!recQ) {
          setRecQ((await api('POST', '/recover', { u: name })).q);
          return setErr('');
        }
        j = await api('POST', '/recover', { u: name, sa: s.sa, pw: s.p });
      } else {
        if (!s.p) return setErr('Enter your password.');
        j = await api('POST', '/' + am, { u: name, pw: s.p, sq: am === 'register' ? s.sq : '', sa: am === 'register' ? s.sa : '', invite: am === 'register' ? s.inv : '' });
      }
      await signIn(j.token, name);
    } catch (x) {
      setErr(x.message);
    }
  };

  return (
    <div className="auth">
      <section className="brand">
        <div className="logo"><i><svg viewBox="0 0 24 24"><path d="M4 17l6-6 4 4 6-8" /></svg></i>Finance Tracker</div>
        <h2>Know if the money covers the month.</h2>
        <p>Record your investments, returns, earning and expenses. Get a cash plan for the next months, and share groups and books with your partners.</p>
        <div>
          <div className="rw">{sample.map(([m, v]) => <div key={m} className={'rc ' + (v < 0 ? 'neg' : '')}><small>{m}</small><b>{v < 0 ? '−' : ''}{Math.abs(v / 1000).toFixed(1)}k</b></div>)}</div>
          <small>Sample plan: green months have cash, red months are short.</small>
        </div>
      </section>
      <section className="formside">
        <form className="fcard" onSubmit={go} noValidate>
          <h1>{title}</h1>
          {am === 'recover' ? <small>Answer your security question to set a new password.</small> : null}
          {am === 'recover' ? null : (
            <div className="seg">
              <button type="button" className={am === 'login' ? 'on' : ''} onClick={() => mode('login')}>Log in</button>
              <button type="button" className={am === 'register' ? 'on' : ''} onClick={() => mode('register')}>Create account</button>
            </div>
          )}
          <div className="stack">
            {field('u', 'Username', 'text', { autoCapitalize: 'off', autoComplete: 'username', autoFocus: true })}
            {am === 'recover' && !recQ ? null : field('p', am === 'recover' ? 'New password' : 'Password', 'password', { autoComplete: am === 'login' ? 'current-password' : 'new-password', placeholder: am !== 'login' ? 'At least 8 characters' : undefined })}
            {am === 'register' ? <>{field('sq', 'Security question', 'text', { placeholder: 'Used if you forget your password' })}{field('sa', 'Security answer')}{field('inv', 'Invite code (optional)', 'text', { placeholder: 'If a partner shared a group with you', autoCapitalize: 'characters' })}</> : null}
            {am === 'recover' && recQ ? <label><span>{recQ}</span><input autoComplete="off" value={s.sa} onChange={u('sa')} /></label> : null}
          </div>
          <div className="err" role="alert">{err}</div>
          <button className="go" type="submit">{{ login: 'Log in', register: 'Create account', recover: recQ ? 'Set new password' : 'Continue' }[am]}</button>
          <div className="links">
            {am === 'recover' ? <button type="button" className="linkbtn" onClick={() => mode('login')}>Back to log in</button> : <button type="button" className="linkbtn" onClick={() => mode('recover')}>Forgot password?</button>}
            <span></span>
          </div>
        </form>
      </section>
    </div>
  );
}
