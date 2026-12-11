import { useState } from 'react';
import { toast } from '../lib/actions';

/** Shows the one-time recovery codes. They are not shown again, so the person must confirm they saved them. */
export function RecoveryCodes({ codes, onDone, doneLabel = 'Continue' }: { codes: string[]; onDone: () => void; doneLabel?: string }) {
  const [saved, setSaved] = useState(false);
  const text = codes.join('\n');
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied');
    } catch {
      toast('Copy did not work here. Use Download instead.');
    }
  };
  const download = (): void => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`Finance Tracker recovery codes\nEach code works once.\n\n${text}\n`], { type: 'text/plain' }));
    a.download = 'finance-tracker-recovery-codes.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  return (
    <div className="stack">
      <small>
        If you forget your password or lose your phone, a recovery code is the only way back into your account. Each code works once. Keep them somewhere safe and
        private (a password manager, or on paper). They are not shown again.
      </small>
      <div className="codes">{codes.map((c) => <code key={c}>{c}</code>)}</div>
      <div>
        <button type="button" className="g" onClick={() => void copy()}>Copy</button> <button type="button" className="g" onClick={download}>Download</button>
      </div>
      <label className="ck"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I have saved these codes</label>
      <button type="button" className="go" disabled={!saved} onClick={onDone}>{doneLabel}</button>
    </div>
  );
}
