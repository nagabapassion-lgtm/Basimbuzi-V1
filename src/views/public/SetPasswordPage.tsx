import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import { publicSiteService } from '../../services/publicSiteService';

/**
 * Public /set-password page — the second half of the staff invite flow.
 * An OWNER/admin adds a staff member without choosing a password; the staff
 * member receives a single-use, expiring link (emailed from the club's real
 * Gmail) that lands HERE. They pick their own password; the club never sees
 * it. No sign-in is required — the one-time token in the URL IS the
 * authorization, and it is burned the moment the password is saved.
 */
export const SetPasswordPage: React.FC = () => {
  const token = React.useMemo(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    return (params.get('token') || '').trim();
  }, []);

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const goHome = () => {
    if (typeof window !== 'undefined') window.location.href = '/';
  };
  const goSignIn = () => {
    if (typeof window !== 'undefined') window.location.href = '/admin';
  };

  const rulesOk = (value: string): boolean =>
    value.length >= 8 && /[A-Za-z]/.test(value) && /\d/.test(value);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!token) {
      setError('This link is missing its security token. Use the link exactly as it arrived in your email.');
      return;
    }
    if (!rulesOk(password)) {
      setError('Your password needs at least 8 characters, including a letter and a number.');
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    const res = await publicSiteService.acceptStaffInvite(token, password);
    setBusy(false);
    if (res && res.success) {
      setDone(true);
    } else {
      setError((res && (res.error || res.message)) || 'Could not set the password. Ask the club to send a fresh link.');
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-3">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-gradient-to-tr from-blue-700 via-blue-600 to-indigo-500 text-white flex items-center justify-center font-black text-xl shadow-lg shadow-blue-600/25 border border-white/20">
            SB
          </div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
            <ShieldCheck className="w-4 h-4" />
            <span>Staff account · SC Basimbuzi</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-sm">
          {done ? (
            <div className="space-y-4 text-center">
              <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
              <h1 className="text-lg font-bold text-slate-950 dark:text-white">Password set</h1>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Your password is saved and nobody else knows it. You can sign in to the admin portal now.
              </p>
              <button
                type="button"
                onClick={goSignIn}
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold cursor-pointer transition"
              >
                Go to sign in
              </button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-lg font-bold text-slate-950 dark:text-white">Choose your password</h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Set the password for your SC Basimbuzi staff account. The club does not see it.
                  </p>
                </div>
              </div>

              {!token && (
                <div className="flex gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    This page needs the personal link that was emailed to you (it starts with
                    {' '}basimbuziv1.vercel.app/set-password?token=…). Use that exact link.
                  </span>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">New password</label>
                <div className="relative">
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="At least 8 characters — a letter and a number"
                    className="w-full px-3 py-2.5 pr-10 text-sm rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw(v => !v)}
                    title={showPw ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Confirm password</label>
                <input
                  type={showPw ? 'text' : 'password'}
                  value={confirm}
                  onChange={e => setConfirm(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Type the same password again"
                  className="w-full px-3 py-2.5 text-sm rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>

              {error && (
                <div className="flex gap-2 p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy || !token}
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-bold cursor-pointer transition inline-flex items-center justify-center gap-2"
              >
                {busy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving…</span>
                  </>
                ) : (
                  <span>Save my password</span>
                )}
              </button>

              <p className="text-[11px] text-slate-400 dark:text-slate-500 text-center leading-relaxed">
                Password links work once and expire after 72 hours. If yours has expired or was already used,
                ask the club to send a fresh one.
              </p>
            </form>
          )}
        </div>

        <div className="text-center">
          <button
            type="button"
            onClick={goHome}
            className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Club Home</span>
          </button>
        </div>
      </div>
    </main>
  );
};
