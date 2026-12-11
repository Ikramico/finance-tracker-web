import { Fragment, useEffect, useState } from 'react';
import { SIGNED_IN, ME, ui, useStore, hasWorkspace } from './lib/state';
import { limits } from './lib/plan';
import { restoreSession, signOut } from './lib/actions';
import { go, openAdd, closeAdd } from './lib/nav';
import Auth from './views/Auth';
import Dashboard from './views/Dashboard';
import Earning from './views/Earning';
import Expense from './views/Expense';
import Loans from './views/Loans';
import BDApps from './views/BDApps';
import Plan from './views/Plan';
import Agency from './views/Agency';
import Settings from './views/Settings';
import Admin from './views/Admin';
import { Sheet } from './components/Forms';

const IC: Record<string, string> = {
  dash: '<path d="M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z"/>',
  loans: '<path d="M3 10l9-6 9 6M5 10v9M9 10v9M15 10v9M19 10v9M3 21h18"/>',
  plan: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  bd: '<rect x="6" y="2" width="12" height="20" rx="2" /><path d="M11 18h2"/>',
  other: '<path d="M3 7h15a3 3 0 0 1 3 3v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7l11-4v4M16 14h3"/>',
  exp: '<path d="M12 3v14M6 11l6 6 6-6M4 21h16"/>',
  agency: '<rect x="2" y="7" width="20" height="14" rx="2" /><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/>',
  admin: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  set: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
};
type Tab = [key: string, title: string, View: () => JSX.Element];
const TABS: Tab[] = [['dash', 'Dashboard', Dashboard], ['other', 'Money in', Earning], ['exp', 'Money out', Expense], ['loans', 'Loans', Loans], ['bd', 'Investments', BDApps], ['plan', 'Plan', Plan], ['agency', 'Agency', Agency], ['set', 'Settings', Settings]];
const ADMIN_TAB: Tab = ['admin', 'Admin', Admin]; // shown only when the server reports an admin role for this account

export default function App() {
  useStore(); // redraw whenever the shared state changes
  const [checking, setChecking] = useState(true); // asking the server whether the session cookie is still good
  useEffect(() => {
    void restoreSession().finally(() => setChecking(false));
    const esc = (e: KeyboardEvent): void => void (e.key === 'Escape' && closeAdd());
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (checking) return <div className="splash"><div className="spin"></div></div>;
  if (!SIGNED_IN) return <Auth />;
  if (!hasWorkspace()) return <div className="splash"><div className="spin"></div><p>Loading your finances…</p></div>;
  const tabs = ME.roles.length ? [...TABS, ADMIN_TAB] : TABS;
  const [, title, View] = tabs.find((x) => x[0] === ui.tab) || tabs[0]!;
  return (
    <div className="app">
      <aside className="side">
        <div className="logo"><i><svg viewBox="0 0 24 24"><path d="M4 17l6-6 4 4 6-8" /></svg></i>Finance Tracker</div>
        {tabs.map(([k, v]) => (
          <Fragment key={k}>
            {k === 'dash' ? <div className="navlabel">Menu</div> : k === 'agency' ? <div className="navlabel">Manage</div> : null}
            <button className={'nb ' + (ui.tab === k ? 'on' : '')} onClick={() => go(k)}>
              <svg viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: IC[k] ?? '' }} /><span>{v}</span>
            </button>
          </Fragment>
        ))}
        <button className="nb" onClick={() => go('set')} title="Your plan"><svg viewBox="0 0 24 24"><path d="M12 2l3 7 7 .6-5.3 4.8 1.6 7-6.3-3.8L5.7 21.4l1.6-7L2 9.6 9 9z" /></svg><span>{limits().name} plan · {ME.u}</span></button>
        <button className="nb out" onClick={() => void signOut()}>
          <svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg><span>Log out</span>
        </button>
      </aside>
      <div className="main">
        <div className="pg">
          <div className="top"><div><h1>{title}</h1><small>{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</small></div></div>
          <View />
        </div>
        {ui.tab === 'set' || ui.tab === 'admin' ? null : <button className="fab" onClick={() => openAdd()} aria-label="Add an entry" title="Add an entry">+</button>}
      </div>
      <Sheet />
    </div>
  );
}
