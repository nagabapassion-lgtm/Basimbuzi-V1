import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { ExecSummary } from '../types';
import { ClipboardList, Loader2, Printer, RefreshCw } from 'lucide-react';

const formatUgx = (value: unknown): string => `UGX ${Math.round(Number(value) || 0).toLocaleString('en-US')}`;

const Card: React.FC<{ title: string; value: string; sub?: string; tone?: 'default' | 'good' | 'bad' }> = ({ title, value, sub, tone = 'default' }) => (
  <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{title}</div>
    <div
      className={`text-xl font-extrabold mt-1 tabular-nums ${
        tone === 'good' ? 'text-emerald-700 dark:text-emerald-400' : tone === 'bad' ? 'text-red-700 dark:text-red-400' : 'text-slate-900 dark:text-white'
      }`}
    >
      {value}
    </div>
    {sub && <div className="text-[11px] text-slate-400 mt-0.5">{sub}</div>}
  </div>
);

export const ExecSummaryView: React.FC = () => {
  const { addToast } = useApp();
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<ExecSummary | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await api.adminGet<ExecSummary>('admin/exec-summary');
    if (res && (res as any).success) {
      setSummary((res as any).data);
    } else {
      addToast((res as any)?.error || 'Could not load the executive summary.', 'error');
    }
    setLoading(false);
  }, [addToast]);

  useEffect(() => {
    load();
  }, [load]);

  const monthLabel = new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6 exec-summary-root">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 print:hidden">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">Executive</p>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white mt-1">
            Executive Summary
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Read-only club overview for the president &amp; vice president — aggregated figures, no personal contact details.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={load} className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-slate-400 cursor-pointer">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer">
            <Printer className="w-3.5 h-3.5" /> Print board pack
          </button>
        </div>
      </div>

      {loading ? (
        <div className="py-20 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-blue-600" /> Preparing the club snapshot…
        </div>
      ) : !summary ? (
        <div className="py-16 text-center text-sm text-slate-500">No summary available right now. Try Refresh.</div>
      ) : (
        <div className="space-y-8">
          <div className="text-[11px] text-slate-400">Snapshot generated {new Date(summary.generatedAt).toLocaleString()} · {monthLabel}</div>

          {/* Membership */}
          <section className="space-y-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-300">Membership</h2>
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <Card title="Total members" value={String(summary.membership.total)} />
              <Card title={`New in ${monthLabel}`} value={String(summary.membership.newThisMonth)} />
              <Card title="Fully paid" value={String(summary.membership.fullyPaid)} tone="good" />
              <Card title="Target pending" value={String(summary.membership.pendingTarget)} />
              <Card title="Diaspora members" value={String(summary.membership.diaspora)} />
            </div>
            {summary.membership.topUniversities.length > 0 && (
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-3">Members by university / chapter</div>
                <div className="space-y-2">
                  {summary.membership.topUniversities.map(u => {
                    const pct = summary.membership.total > 0 ? Math.round((u.count / summary.membership.total) * 100) : 0;
                    return (
                      <div key={u.name} className="flex items-center gap-3 text-xs">
                        <span className="w-56 truncate font-medium text-slate-700 dark:text-slate-200">{u.name}</span>
                        <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div className="h-full rounded-full bg-blue-600" style={{ width: `${Math.max(4, pct)}%` }} />
                        </div>
                        <span className="tabular-nums font-semibold text-slate-600 dark:text-slate-300 w-8 text-right">{u.count}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Money */}
          <section className="space-y-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-300">Club finances (aggregate)</h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Card title={`Received ${new Date().getFullYear()} YTD`} value={formatUgx(summary.money.ytd.inflow)} tone="good" />
              <Card title={`Spent ${new Date().getFullYear()} YTD`} value={formatUgx(summary.money.ytd.outflow)} tone="bad" />
              <Card title="Net balance YTD" value={formatUgx(summary.money.ytd.net)} tone={summary.money.ytd.net >= 0 ? 'good' : 'bad'} />
              <Card
                title={`This month (${monthLabel})`}
                value={`+${formatUgx(summary.money.thisMonth.inflow)} / −${formatUgx(summary.money.thisMonth.outflow)}`}
                sub={`net ${formatUgx(summary.money.thisMonth.net)}`}
              />
            </div>
            {summary.money.topExpenseCategories.length > 0 && (
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-3">Top expense categories ({new Date().getFullYear()})</div>
                <div className="flex flex-wrap gap-2">
                  {summary.money.topExpenseCategories.map(c => (
                    <span key={c.name} className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                      {c.name} · <span className="tabular-nums">{formatUgx(c.amount)}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Merch */}
          <section className="space-y-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-300">Merchandise</h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Card title="Kits sold (paid)" value={String(summary.merch.unitsSold)} />
              <Card title="Revenue received" value={formatUgx(summary.merch.revenueUgx)} tone="good" />
              <Card title="Paid to producers" value={formatUgx(summary.merch.supplierSpendUgx)} tone="bad" />
              <Card title="Merch margin" value={formatUgx(summary.merch.marginUgx)} tone={summary.merch.marginUgx >= 0 ? 'good' : 'bad'} />
            </div>
            <div className="flex flex-wrap gap-2">
              {Object.entries(summary.merch.statusCounts).map(([status, count]) => (
                <span key={status} className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                  {status.replaceAll('_', ' ')} · {count}
                </span>
              ))}
            </div>
          </section>

          {/* Squad */}
          <section className="space-y-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-300">Squad</h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Card title="Squad size" value={String(summary.squad.playerCount)} />
              <Card title="Available" value={String(summary.squad.activeCount)} tone="good" />
              <Card title="Injured" value={String(summary.squad.injuredCount)} tone={summary.squad.injuredCount > 0 ? 'bad' : 'good'} />
              <Card
                title="Last result"
                value={summary.squad.lastMatch ? `${summary.squad.lastMatch.ourScore} – ${summary.squad.lastMatch.theirScore}` : '—'}
                sub={summary.squad.lastMatch ? `vs ${summary.squad.lastMatch.opponent} (${summary.squad.lastMatch.date || 'date TBC'})` : 'No completed match yet'}
              />
            </div>
            {summary.squad.nextMatch && (
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Next fixture: <span className="font-semibold text-slate-800 dark:text-slate-200">vs {summary.squad.nextMatch.opponent}</span>
                {summary.squad.nextMatch.kickoffAt ? ` — ${String(summary.squad.nextMatch.kickoffAt).slice(0, 16).replace('T', ' ')}` : ''}
              </div>
            )}
          </section>

          {/* Housekeeping */}
          <section className="space-y-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-300">Housekeeping</h2>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <Card title="Payments awaiting treasurer" value={String(summary.housekeeping.pendingMerchApprovals)} />
              <Card title="New supporter inquiries" value={String(summary.housekeeping.pendingInquiries)} />
              <Card title="Pending profile submissions" value={String(summary.housekeeping.pendingSubmissions)} />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {summary.housekeeping.expiringContracts.length > 0 && (
                <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">Player contracts expiring within 60 days</div>
                  <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                    {summary.housekeeping.expiringContracts.map(c => (
                      <li key={`${c.playerName}-${c.expiresOn}`} className="flex justify-between gap-2">
                        <span className="font-semibold">{c.playerName}</span>
                        <span className="tabular-nums">{c.expiresOn}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {summary.housekeeping.latestDocuments.length > 0 && (
                <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">Latest club documents</div>
                  <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                    {summary.housekeeping.latestDocuments.map(d => (
                      <li key={d.id} className="flex justify-between gap-2">
                        <span className="font-semibold truncate">{d.title}</span>
                        <span className="text-slate-400 whitespace-nowrap">{d.category} · {String(d.uploadedAt).slice(0, 10)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </section>

          <div className="flex items-center gap-2 text-[11px] text-slate-400 print:hidden">
            <ClipboardList className="w-3.5 h-3.5" />
            Aggregated for the executive committee. Member contact details remain with the secretariat and treasurer only.
          </div>
        </div>
      )}
    </div>
  );
};
