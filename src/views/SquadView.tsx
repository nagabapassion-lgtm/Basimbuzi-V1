import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { SquadInjury, SquadMatch, SquadPlayer } from '../types';
import {
  Activity,
  CalendarDays,
  Check,
  ClipboardList,
  Loader2,
  Plus,
  RefreshCw,
  ShieldPlus,
  UserX
} from 'lucide-react';

const POSITION_OPTIONS = ['GK', 'DF', 'MF', 'FW'];
const PLAYER_STATUS_META: Record<string, { label: string; chip: string }> = {
  ACTIVE: { label: 'Available', chip: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' },
  INJURED: { label: 'Injured', chip: 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800' },
  SUSPENDED: { label: 'Suspended', chip: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800' },
  LEFT: { label: 'Left club', chip: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700' }
};

const inputCls =
  'w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white';
const btnPrimary =
  'inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer';
const btnGhost =
  'inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-slate-400 cursor-pointer';

export const SquadView: React.FC = () => {
  const { addToast } = useApp();
  const [section, setSection] = useState<'players' | 'matches' | 'injuries'>('players');
  const [loading, setLoading] = useState(true);
  const [players, setPlayers] = useState<SquadPlayer[]>([]);
  const [matches, setMatches] = useState<SquadMatch[]>([]);
  const [injuries, setInjuries] = useState<SquadInjury[]>([]);
  const [busy, setBusy] = useState('');

  // Add player / contract modals
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const [playerForm, setPlayerForm] = useState({ fullName: '', position: '', jerseyNumber: '', dob: '', memberId: '' });
  const [contractFor, setContractFor] = useState<SquadPlayer | null>(null);
  const [contractForm, setContractForm] = useState({ kind: 'SIGNING', signedOn: '', expiresOn: '', notes: '' });

  // Match create + detail (selection/stats)
  const [showAddMatch, setShowAddMatch] = useState(false);
  const [matchForm, setMatchForm] = useState({ opponent: '', competition: '', kickoffAt: '', venue: '', gameweek: '' });
  const [openMatchId, setOpenMatchId] = useState('');
  const [matchDetail, setMatchDetail] = useState<any | null>(null);
  const [selectionDraft, setSelectionDraft] = useState<Record<string, string>>({});
  const [statsDraft, setStatsDraft] = useState<Record<string, { goals: string; assists: string; yellow: string; red: string; minutes: string }>>({});
  const [matchScores, setMatchScores] = useState({ ourScore: '', theirScore: '' });

  const emptyStatRow = { goals: '', assists: '', yellow: '', red: '', minutes: '' };

  // Injury form
  const [showAddInjury, setShowAddInjury] = useState(false);
  const [injuryForm, setInjuryForm] = useState({ playerId: '', description: '', startedOn: '', expectedReturnOn: '' });

  const loadAll = useCallback(async () => {
    setLoading(true);
    const [p, m, i] = await Promise.all([
      api.adminGet<SquadPlayer[]>('admin/squad/players'),
      api.adminGet<SquadMatch[]>('admin/squad/matches'),
      api.adminGet<SquadInjury[]>('admin/squad/injuries')
    ]);
    if (p && (p as any).success) setPlayers((p as any).data || []);
    if (m && (m as any).success) setMatches((m as any).data || []);
    if (i && (i as any).success) setInjuries((i as any).data || []);
    const firstErr = [p, m, i].find(r => r && !(r as any).success) as any;
    if (firstErr) addToast(firstErr.error || 'Could not load squad data.', 'error');
    setLoading(false);
  }, [addToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const run = async (key: string, fn: () => Promise<any>, successMsg?: string) => {
    setBusy(key);
    try {
      const res = await fn();
      if (res && res.success) {
        if (successMsg || res.message) addToast(res.message || successMsg!, 'success');
        await loadAll();
        return true;
      }
      addToast((res && res.error) || 'Action failed.', 'error');
      return false;
    } catch (err: any) {
      addToast(err?.message || 'Action failed.', 'error');
      return false;
    } finally {
      setBusy('');
    }
  };

  const openMatch = async (matchId: string) => {
    if (openMatchId === matchId) {
      setOpenMatchId('');
      setMatchDetail(null);
      return;
    }
    setOpenMatchId(matchId);
    setMatchDetail(null);
    const res = await api.adminGet<any>(`admin/squad/matches/${encodeURIComponent(matchId)}`);
    if (res && (res as any).success) {
      const data = (res as any).data;
      setMatchDetail(data);
      const sel: Record<string, string> = {};
      for (const s of data.selection || []) sel[s.playerId] = s.role;
      setSelectionDraft(sel);
      const stats: Record<string, { goals: string; assists: string; yellow: string; red: string; minutes: string }> = {};
      for (const s of data.stats || []) {
        stats[s.playerId] = { goals: String(s.goals || ''), assists: String(s.assists || ''), yellow: String(s.yellow || ''), red: String(s.red || ''), minutes: String(s.minutes || '') };
      }
      setStatsDraft(stats);
      setMatchScores({ ourScore: data.match.ourScore !== undefined ? String(data.match.ourScore) : '', theirScore: data.match.theirScore !== undefined ? String(data.match.theirScore) : '' });
    } else {
      addToast((res as any)?.error || 'Could not open the fixture.', 'error');
    }
  };

  const saveSelection = async (matchId: string) => {
    const entries = Object.entries(selectionDraft).map(([playerId, role]) => ({ playerId, role }));
    await run(`sel-${matchId}`, () => api.adminAction(`admin/squad/matches/${encodeURIComponent(matchId)}/selection`, 'POST', { entries }));
  };

  const saveStats = async (matchId: string) => {
    type StatRow = { goals: string; assists: string; yellow: string; red: string; minutes: string };
    const draft = statsDraft as Record<string, StatRow>;
    const entries = Object.entries(draft)
      .filter(([, v]) => Object.values(v).some(x => String(x).trim() !== ''))
      .map(([playerId, v]: [string, StatRow]) => ({
        playerId,
        goals: Number(v.goals) || 0,
        assists: Number(v.assists) || 0,
        yellow: Number(v.yellow) || 0,
        red: Number(v.red) || 0,
        minutes: Number(v.minutes) || 0
      }));
    await run(`stats-${matchId}`, () => api.adminAction(`admin/squad/matches/${encodeURIComponent(matchId)}/stats`, 'POST', { entries }));
  };

  const saveResult = async (matchId: string) => {
    await run(
      `res-${matchId}`,
      () =>
        api.adminAction(`admin/squad/matches/${encodeURIComponent(matchId)}`, 'PATCH', {
          ourScore: matchScores.ourScore,
          theirScore: matchScores.theirScore,
          status: matchScores.ourScore !== '' && matchScores.theirScore !== '' ? 'COMPLETED' : undefined
        })
    );
    await openMatchRefresh(matchId);
  };

  const openMatchRefresh = async (matchId: string) => {
    const res = await api.adminGet<any>(`admin/squad/matches/${encodeURIComponent(matchId)}`);
    if (res && (res as any).success) setMatchDetail((res as any).data);
  };

  const selectionCount = useMemo(() => Object.values(selectionDraft).filter(Boolean).length, [selectionDraft]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">Technical Area</p>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white mt-1">Squad Management</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Players and contracts, gameweek selection, goals and injuries — all in one place.
          </p>
        </div>
        <button type="button" onClick={loadAll} className={btnGhost}>
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="flex gap-1.5">
        {([
          ['players', 'Players', ClipboardList],
          ['matches', 'Gameweeks', CalendarDays],
          ['injuries', 'Injuries', Activity]
        ] as Array<[typeof section, string, any]>).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSection(key)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
              section === key
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-slate-900 dark:border-white'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
            {key === 'injuries' && injuries.filter(i => i.status === 'OPEN').length > 0 && (
              <span className="ml-1 px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold">
                {injuries.filter(i => i.status === 'OPEN').length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* PLAYERS */}
      {section === 'players' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button type="button" onClick={() => setShowAddPlayer(true)} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" /> Add player
            </button>
          </div>
          <div className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden">
            {loading ? (
              <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-500">
                <Loader2 className="w-5 h-5 animate-spin text-blue-600" /> Loading squad…
              </div>
            ) : players.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <ShieldPlus className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-sm text-slate-500 dark:text-slate-400">No players yet — add the first squad member.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Player</th>
                      <th className="px-4 py-3 font-semibold">Position / #</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold">Contract</th>
                      <th className="px-4 py-3 font-semibold text-center">Apps</th>
                      <th className="px-4 py-3 font-semibold text-center">Goals</th>
                      <th className="px-4 py-3 font-semibold text-center">Assists</th>
                      <th className="px-4 py-3 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {players.map(p => (
                      <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-white">{p.fullName}</div>
                          <div className="text-[11px] font-mono text-slate-400">{p.id}</div>
                          {p.openInjury && (
                            <div className="text-[11px] text-red-600 dark:text-red-400 font-medium mt-0.5">
                              Injured: {p.openInjury.description}{p.openInjury.expectedReturnOn ? ` (return ~${p.openInjury.expectedReturnOn})` : ''}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                          {p.position || '—'}{p.jerseyNumber ? ` · #${p.jerseyNumber}` : ''}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-1 rounded-md text-[11px] font-semibold border ${(PLAYER_STATUS_META[p.status] || PLAYER_STATUS_META.ACTIVE).chip}`}>
                            {(PLAYER_STATUS_META[p.status] || PLAYER_STATUS_META.ACTIVE).label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                          {p.contract ? `${p.contract.kind}${p.contract.expiresOn ? ` · exp ${p.contract.expiresOn}` : ''}` : 'No contract recorded'}
                        </td>
                        <td className="px-4 py-3 text-center tabular-nums text-slate-800 dark:text-slate-200">{p.career?.apps ?? 0}</td>
                        <td className="px-4 py-3 text-center tabular-nums text-slate-800 dark:text-slate-200">{p.career?.goals ?? 0}</td>
                        <td className="px-4 py-3 text-center tabular-nums text-slate-800 dark:text-slate-200">{p.career?.assists ?? 0}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button type="button" onClick={() => { setContractFor(p); setContractForm({ kind: 'SIGNING', signedOn: '', expiresOn: '', notes: '' }); }} className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                              Contract
                            </button>
                            {p.status !== 'LEFT' && (
                              <button
                                type="button"
                                disabled={busy === p.id}
                                onClick={() => run(p.id, () => api.adminAction(`admin/squad/players/${encodeURIComponent(p.id)}`, 'PATCH', { status: p.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' }))}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 disabled:opacity-50 cursor-pointer"
                                title={p.status === 'ACTIVE' ? 'Suspend' : 'Re-activate'}
                              >
                                <UserX className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MATCHES */}
      {section === 'matches' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button type="button" onClick={() => setShowAddMatch(true)} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" /> New gameweek fixture
            </button>
          </div>
          {matches.length === 0 ? (
            <div className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 py-16 text-center space-y-2">
              <CalendarDays className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm text-slate-500 dark:text-slate-400">No fixtures yet — create the first gameweek.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {matches.map(match => (
                <div key={match.id} className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => openMatch(match.id)}
                    className="w-full px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[11px] text-slate-400">{match.id}</span>
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        SC Basimbuzi vs {match.opponent}
                      </span>
                      {match.gameweek ? <span className="text-[11px] font-semibold text-slate-500">GW{match.gameweek}</span> : null}
                      {match.competition && <span className="text-[11px] text-slate-500">{match.competition}</span>}
                    </div>
                    <div className="flex items-center gap-3">
                      {match.status === 'COMPLETED' ? (
                        <span className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-white">
                          {match.ourScore ?? 0} – {match.theirScore ?? 0}
                        </span>
                      ) : (
                        <span className={`px-2 py-1 rounded-md text-[11px] font-semibold border ${match.status === 'SCHEDULED' ? 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'}`}>
                          {match.status}
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400">{match.kickoffAt ? String(match.kickoffAt).slice(0, 16).replace('T', ' ') : 'Date TBC'}</span>
                    </div>
                  </button>

                  {openMatchId === match.id && (
                    <div className="border-t border-slate-100 dark:border-slate-800 p-4 space-y-5 bg-slate-50/60 dark:bg-slate-800/30">
                      {!matchDetail ? (
                        <div className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading fixture…</div>
                      ) : (
                        <>
                          {/* Result entry */}
                          <div className="flex flex-wrap items-end gap-3">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Our score</label>
                              <input type="number" min="0" value={matchScores.ourScore} onChange={e => setMatchScores(s => ({ ...s, ourScore: e.target.value }))} className={`${inputCls} w-24`} />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Their score</label>
                              <input type="number" min="0" value={matchScores.theirScore} onChange={e => setMatchScores(s => ({ ...s, theirScore: e.target.value }))} className={`${inputCls} w-24`} />
                            </div>
                            <button type="button" disabled={busy === `res-${match.id}`} onClick={() => saveResult(match.id)} className={btnPrimary}>
                              {busy === `res-${match.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                              Save result
                            </button>
                          </div>

                          {/* Selection */}
                          <div>
                            <div className="flex items-center justify-between mb-2">
                              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                                Matchday squad ({selectionCount} selected) — injured players flagged red
                              </div>
                              <button type="button" disabled={busy === `sel-${match.id}`} onClick={() => saveSelection(match.id)} className={btnPrimary}>
                                {busy === `sel-${match.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                Save squad
                              </button>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-1.5">
                              {(matchDetail.squad || []).map((p: any) => {
                                const role = selectionDraft[p.id] || '';
                                const disabled = p.injured || p.status === 'LEFT' || p.status === 'SUSPENDED';
                                return (
                                  <div
                                    key={p.id}
                                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-xs ${
                                      disabled
                                        ? 'border-red-200 dark:border-red-900 bg-red-50/60 dark:bg-red-950/20 opacity-80'
                                        : role
                                          ? 'border-blue-300 dark:border-blue-700 bg-blue-50/60 dark:bg-blue-950/30'
                                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">{p.fullName}</div>
                                      <div className="text-[10px] text-slate-400">
                                        {p.position || '—'}{p.jerseyNumber ? ` · #${p.jerseyNumber}` : ''}
                                        {p.injured ? ' · INJURED' : p.status !== 'ACTIVE' ? ` · ${p.status}` : ''}
                                      </div>
                                    </div>
                                    <select
                                      value={role}
                                      disabled={disabled}
                                      onChange={e => setSelectionDraft(prev => ({ ...prev, [p.id]: e.target.value }))}
                                      className="px-1.5 py-1 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                                    >
                                      <option value="">Not in squad</option>
                                      <option value="STARTER">Starter</option>
                                      <option value="BENCH">Bench</option>
                                      <option value="RESERVE">Reserve</option>
                                    </select>
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          {/* Post-match stats */}
                          <div>
                            <div className="flex items-center justify-between mb-2">
                              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Post-match stats (squad members only)</div>
                              <button type="button" disabled={busy === `stats-${match.id}`} onClick={() => saveStats(match.id)} className={btnPrimary}>
                                {busy === `stats-${match.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                Save stats
                              </button>
                            </div>
                            <div className="space-y-1.5">
                              {(matchDetail.selection || []).map((s: any) => {
                                const v = statsDraft[s.playerId] || emptyStatRow;
                                const set = (patch: Record<string, string>) => setStatsDraft(prev => ({ ...prev, [s.playerId]: { ...(prev[s.playerId] || emptyStatRow), ...patch } }));
                                return (
                                  <div key={s.playerId} className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs">
                                    <span className="font-semibold text-slate-800 dark:text-slate-100 w-36 truncate">{s.playerName || s.playerId}</span>
                                    {([['goals', 'Goals'], ['assists', 'Assists'], ['yellow', 'Yellow'], ['red', 'Red'], ['minutes', 'Mins']] as Array<[string, string]>).map(([field, label]) => (
                                      <label key={field} className="flex items-center gap-1">
                                        <span className="text-[10px] text-slate-400">{label}</span>
                                        <input
                                          type="number"
                                          min="0"
                                          value={v[field as keyof typeof v]}
                                          onChange={e => set({ [field]: e.target.value })}
                                          className="w-12 px-1.5 py-1 rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 text-center tabular-nums"
                                        />
                                      </label>
                                    ))}
                                  </div>
                                );
                              })}
                              {(matchDetail.selection || []).length === 0 && (
                                <div className="text-[11px] text-slate-400">Save the matchday squad first — stats are entered per selected player.</div>
                              )}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* INJURIES */}
      {section === 'injuries' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button type="button" onClick={() => setShowAddInjury(true)} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" /> Record injury
            </button>
          </div>
          <div className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden">
            {injuries.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <Activity className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-sm text-slate-500 dark:text-slate-400">No injuries recorded. Long may it continue.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Player</th>
                      <th className="px-4 py-3 font-semibold">Injury</th>
                      <th className="px-4 py-3 font-semibold">Started</th>
                      <th className="px-4 py-3 font-semibold">Expected return</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {injuries.map(inj => (
                      <tr key={inj.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{inj.playerName || inj.playerId}</td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{inj.description}</td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{inj.startedOn || '—'}</td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{inj.expectedReturnOn || '—'}</td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-1 rounded-md text-[11px] font-semibold border ${inj.status === 'OPEN' ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800' : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'}`}>
                            {inj.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {inj.status === 'OPEN' && (
                            <button
                              type="button"
                              disabled={busy === inj.id}
                              onClick={() => run(inj.id, () => api.adminAction(`admin/squad/injuries/${encodeURIComponent(inj.id)}`, 'PATCH', { status: 'CLEARED' }), 'Injury cleared — player available again.')}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                            >
                              {busy === inj.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                              Clear
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add player modal */}
      {showAddPlayer && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4" onClick={() => setShowAddPlayer(false)}>
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-6 space-y-4 max-h-[90vh] overflow-auto" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Add player to squad</h3>
            <div className="space-y-3">
              <input type="text" value={playerForm.fullName} onChange={e => setPlayerForm({ ...playerForm, fullName: e.target.value })} placeholder="Player full name *" className={inputCls} />
              <div className="grid grid-cols-2 gap-3">
                <select value={playerForm.position} onChange={e => setPlayerForm({ ...playerForm, position: e.target.value })} className={inputCls}>
                  <option value="">Position…</option>
                  {POSITION_OPTIONS.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
                <input type="number" min="1" max="99" value={playerForm.jerseyNumber} onChange={e => setPlayerForm({ ...playerForm, jerseyNumber: e.target.value })} placeholder="Shirt #" className={inputCls} />
              </div>
              <input type="date" value={playerForm.dob} onChange={e => setPlayerForm({ ...playerForm, dob: e.target.value })} className={inputCls} />
              <input type="text" value={playerForm.memberId} onChange={e => setPlayerForm({ ...playerForm, memberId: e.target.value })} placeholder="Link a member ID (optional, e.g. SB-M-0042)" className={inputCls} />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAddPlayer(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">Cancel</button>
              <button
                type="button"
                disabled={busy === 'add-player' || playerForm.fullName.trim().length < 2}
                onClick={async () => {
                  const okDone = await run('add-player', () =>
                    api.adminAction('admin/squad/players', 'POST', {
                      fullName: playerForm.fullName.trim(),
                      position: playerForm.position,
                      jerseyNumber: playerForm.jerseyNumber,
                      dob: playerForm.dob,
                      memberId: playerForm.memberId.trim()
                    })
                  );
                  if (okDone) {
                    setShowAddPlayer(false);
                    setPlayerForm({ fullName: '', position: '', jerseyNumber: '', dob: '', memberId: '' });
                  }
                }}
                className={btnPrimary}
              >
                {busy === 'add-player' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Add player
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Contract modal */}
      {contractFor && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4" onClick={() => setContractFor(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-6 space-y-4 max-h-[90vh] overflow-auto" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Contract — {contractFor.fullName}</h3>
            <div className="space-y-3">
              <select value={contractForm.kind} onChange={e => setContractForm({ ...contractForm, kind: e.target.value })} className={inputCls}>
                <option value="SIGNING">Signing</option>
                <option value="TRIAL">Trial</option>
                <option value="RENEWAL">Renewal</option>
              </select>
              <label className="block text-[11px] font-semibold text-slate-500">Signed on *</label>
              <input type="date" value={contractForm.signedOn} onChange={e => setContractForm({ ...contractForm, signedOn: e.target.value })} className={inputCls} />
              <label className="block text-[11px] font-semibold text-slate-500">Expires on (optional)</label>
              <input type="date" value={contractForm.expiresOn} onChange={e => setContractForm({ ...contractForm, expiresOn: e.target.value })} className={inputCls} />
              <input type="text" value={contractForm.notes} onChange={e => setContractForm({ ...contractForm, notes: e.target.value })} placeholder="Notes (optional)" className={inputCls} />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setContractFor(null)} className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">Cancel</button>
              <button
                type="button"
                disabled={busy === 'add-contract' || !contractForm.signedOn}
                onClick={async () => {
                  const okDone = await run('add-contract', () =>
                    api.adminAction(`admin/squad/players/${encodeURIComponent(contractFor.id)}/contracts`, 'POST', {
                      kind: contractForm.kind,
                      signedOn: contractForm.signedOn,
                      expiresOn: contractForm.expiresOn,
                      notes: contractForm.notes
                    })
                  );
                  if (okDone) setContractFor(null);
                }}
                className={btnPrimary}
              >
                {busy === 'add-contract' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                Record contract
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add match modal */}
      {showAddMatch && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4" onClick={() => setShowAddMatch(false)}>
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-6 space-y-4 max-h-[90vh] overflow-auto" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">New gameweek fixture</h3>
            <div className="space-y-3">
              <input type="text" value={matchForm.opponent} onChange={e => setMatchForm({ ...matchForm, opponent: e.target.value })} placeholder="Opponent *" className={inputCls} />
              <input type="text" value={matchForm.competition} onChange={e => setMatchForm({ ...matchForm, competition: e.target.value })} placeholder="Competition (e.g. NLL, Friendly)" className={inputCls} />
              <div className="grid grid-cols-2 gap-3">
                <input type="number" min="1" value={matchForm.gameweek} onChange={e => setMatchForm({ ...matchForm, gameweek: e.target.value })} placeholder="Gameweek #" className={inputCls} />
                <input type="text" value={matchForm.venue} onChange={e => setMatchForm({ ...matchForm, venue: e.target.value })} placeholder="Venue" className={inputCls} />
              </div>
              <label className="block text-[11px] font-semibold text-slate-500">Kick-off</label>
              <input type="datetime-local" value={matchForm.kickoffAt} onChange={e => setMatchForm({ ...matchForm, kickoffAt: e.target.value })} className={inputCls} />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAddMatch(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">Cancel</button>
              <button
                type="button"
                disabled={busy === 'add-match' || matchForm.opponent.trim().length < 2}
                onClick={async () => {
                  const okDone = await run('add-match', () =>
                    api.adminAction('admin/squad/matches', 'POST', {
                      opponent: matchForm.opponent.trim(),
                      competition: matchForm.competition.trim(),
                      kickoffAt: matchForm.kickoffAt,
                      venue: matchForm.venue.trim(),
                      gameweek: matchForm.gameweek
                    })
                  );
                  if (okDone) {
                    setShowAddMatch(false);
                    setMatchForm({ opponent: '', competition: '', kickoffAt: '', venue: '', gameweek: '' });
                  }
                }}
                className={btnPrimary}
              >
                {busy === 'add-match' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Create fixture
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add injury modal */}
      {showAddInjury && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4" onClick={() => setShowAddInjury(false)}>
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-6 space-y-4 max-h-[90vh] overflow-auto" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Record injury</h3>
            <div className="space-y-3">
              <select value={injuryForm.playerId} onChange={e => setInjuryForm({ ...injuryForm, playerId: e.target.value })} className={inputCls}>
                <option value="">Select player…</option>
                {players.filter(p => p.status !== 'LEFT').map(p => (
                  <option key={p.id} value={p.id}>{p.fullName}{p.jerseyNumber ? ` (#${p.jerseyNumber})` : ''}</option>
                ))}
              </select>
              <input type="text" value={injuryForm.description} onChange={e => setInjuryForm({ ...injuryForm, description: e.target.value })} placeholder="Injury description * (e.g. hamstring strain)" className={inputCls} />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Started on</label>
                  <input type="date" value={injuryForm.startedOn} onChange={e => setInjuryForm({ ...injuryForm, startedOn: e.target.value })} className={inputCls} />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Expected return</label>
                  <input type="date" value={injuryForm.expectedReturnOn} onChange={e => setInjuryForm({ ...injuryForm, expectedReturnOn: e.target.value })} className={inputCls} />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAddInjury(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">Cancel</button>
              <button
                type="button"
                disabled={busy === 'add-injury' || !injuryForm.playerId || injuryForm.description.trim().length < 3}
                onClick={async () => {
                  const okDone = await run('add-injury', () =>
                    api.adminAction('admin/squad/injuries', 'POST', {
                      playerId: injuryForm.playerId,
                      description: injuryForm.description.trim(),
                      startedOn: injuryForm.startedOn,
                      expectedReturnOn: injuryForm.expectedReturnOn
                    })
                  );
                  if (okDone) {
                    setShowAddInjury(false);
                    setInjuryForm({ playerId: '', description: '', startedOn: '', expectedReturnOn: '' });
                  }
                }}
                className={btnPrimary}
              >
                {busy === 'add-injury' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Record injury
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
