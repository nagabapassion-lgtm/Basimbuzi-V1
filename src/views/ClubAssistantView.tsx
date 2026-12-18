import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { renderMarkdownLite } from '../utils/broadcastMarkdown';
import {
  Sparkles,
  Loader2,
  AlertTriangle,
  ShieldCheck,
  Send
} from 'lucide-react';

/**
 * Club Assistant — read-only AI questions about the club's own data (Phase A).
 * The backend gathers a fixed, read-only snapshot (members, ledger, fixtures,
 * news, committee, merch) and sends ONE Gemini request per question. The
 * assistant can NEVER change anything — there is no write path at all.
 */
interface AssistantTurn {
  question: string;
  answer: string;
  model: string;
  at: string;
}

const EXAMPLES: string[] = [
  'How much have we collected in total, and what are the biggest contributions?',
  'Which members have not finished paying their dues?',
  'Summarize the last month: inflows, outflows and the net position.',
  'How many members do we have, and how are they spread across countries and schools?',
  'What fixtures and results do we have stored?',
  'Give me a short brief I can read at the next executive meeting.'
];

const MAX_QUESTION = 600;

export const ClubAssistantView: React.FC = () => {
  const { currentUser, userPermissions } = useApp();
  const [question, setQuestion] = useState('');
  const [thread, setThread] = useState<AssistantTurn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canUse =
    currentUser?.role === 'OWNER' || Boolean(userPermissions.canUseAiAssistant);

  const lastUsed = thread.length > 0 ? thread[0] : null;

  const ask = async () => {
    const q = question.trim();
    if (!q || busy) return;
    setBusy(true);
    setError(null);
    const res = await api.adminAction('admin/ai/ask', 'POST', { question: q });
    setBusy(false);
    if (res?.success && res.data) {
      setThread(t => [
        {
          question: q,
          answer: String(res.data.answer || ''),
          model: String(res.data.model || ''),
          at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        },
        ...t
      ]);
      setQuestion('');
    } else {
      setError(res?.error || 'The assistant could not answer just now. Please try again.');
    }
  };

  const placeholder = useMemo(
    () => `e.g. ${EXAMPLES[0]}`,
    []
  );

  if (!canUse) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8">
          <Sparkles className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Club Assistant Restricted</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            This tab is reserved for club leadership. Ask the owner to grant you the
            &ldquo;Can use the AI Club Assistant&rdquo; permission in the Administrators tab.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6">
        <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400">
          <Sparkles className="w-4 h-4" />
          <span>Read &amp; analyze only — it can never change club data</span>
        </div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">Club Assistant</h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
          Ask anything about the club's own records — the ledger, members, dues, fixtures, news,
          committee and merch. It sees names and numbers, answers from the stored data only, and
          every question is recorded in the audit log.
        </p>
        <div className="mt-3 flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2">
          <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
          <span>
            Safety rails: read-only by design (no write path exists), staff sign-in details and
            member claim tokens are never included, answers come only from the stored snapshot,
            soft limit of 15 questions per day. AI answers can be wrong — double-check important
            numbers in the ledger.
          </span>
        </div>
      </div>

      {/* Composer */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          Ask a question
        </label>
        <textarea
          value={question}
          maxLength={MAX_QUESTION}
          onChange={e => setQuestion(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              ask();
            }
          }}
          rows={3}
          placeholder={placeholder}
          className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 resize-y"
        />
        <div className="flex flex-wrap items-center gap-2">
          {EXAMPLES.map(ex => (
            <button
              key={ex}
              type="button"
              onClick={() => setQuestion(ex)}
              disabled={busy}
              className="text-[11px] px-2.5 py-1.5 rounded-full border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors disabled:opacity-50"
            >
              {ex.length > 58 ? `${ex.slice(0, 58)}…` : ex}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-400">
            {MAX_QUESTION - question.length} characters left · Ctrl+Enter to ask
          </span>
          <button
            type="button"
            onClick={ask}
            disabled={busy || !question.trim()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:cursor-not-allowed text-white text-sm font-bold transition-colors"
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            {busy ? 'Thinking…' : 'Ask the Assistant'}
          </button>
        </div>
        <p className="text-[11px] text-slate-400">
          The free AI tier can be slow — an answer may take up to about a minute and a half.
          Please keep this screen open until it arrives.
        </p>
        {error && (
          <div className="flex items-start gap-2 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Answers */}
      <section className="space-y-4">
        {thread.map((turn, idx) => (
          <div
            key={`${turn.at}-${idx}`}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
          >
            <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span className="text-slate-400">Q · </span>
                {turn.question}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                {turn.model || 'gemini'} · {turn.at}
              </div>
            </div>
            <div className="px-5 py-4">
              <div
                className="text-sm text-slate-700 dark:text-slate-200 [&_p]:mb-3 [&_p]:leading-relaxed [&_h1]:text-base [&_h1]:font-bold [&_h1]:mb-2 [&_h2]:text-[15px] [&_h2]:font-bold [&_h2]:mb-2 [&_h2]:mt-3 [&_h3]:text-sm [&_h3]:font-bold [&_h3]:mb-1.5 [&_ul]:mb-3 [&_ul]:pl-5 [&_ul]:list-disc [&_ol]:mb-3 [&_ol]:pl-5 [&_ol]:list-decimal [&_li]:mb-1 [&_strong]:font-bold [&_em]:italic [&_hr]:my-3 [&_a]:text-blue-700 [&_a]:underline"
                dangerouslySetInnerHTML={{ __html: renderMarkdownLite(turn.answer) }}
              />
            </div>
          </div>
        ))}
        {thread.length === 0 && !busy && (
          <div className="text-center text-sm text-slate-400 py-8">
            No questions yet — try one of the examples above.
          </div>
        )}
        {lastUsed && (
          <p className="text-[10px] text-slate-400 text-center">
            Answers stay on this screen only (nothing is stored) and disappear when you refresh.
          </p>
        )}
      </section>
    </div>
  );
};
