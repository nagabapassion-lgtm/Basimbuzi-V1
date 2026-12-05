/**
 * Squad management handlers (Phase D) — players, contracts, gameweeks,
 * selection, per-match stats and injuries. All guarded by canManageSquad
 * (sports director / owner / admin).
 */
import { getDb } from '../db';
import { requireStaff } from '../auth';
import { logAudit, nextReceiptNumber, nowDateStr } from '../store';
import { fail, ok, errorResult, getParam } from '../types';
import type { HandlerCtx, HandlerResult, StaffUser } from '../types';

const POSITIONS = new Set(['GK', 'DF', 'MF', 'FW']);
const PLAYER_STATUSES = new Set(['ACTIVE', 'INJURED', 'SUSPENDED', 'LEFT']);
const CONTRACT_KINDS = new Set(['SIGNING', 'TRIAL', 'RENEWAL']);
const SELECTION_ROLES = new Set(['STARTER', 'BENCH', 'RESERVE']);

const requireSquadAccess = async (
  ctx: HandlerCtx
): Promise<{ ok: true; user: StaffUser } | { ok: false; response: HandlerResult }> => {
  const auth = await requireStaff(ctx);
  if (auth.ok === false) return auth;
  const user = auth.user;
  const allowed =
    ['OWNER', 'ADMIN'].includes(user.role) || user.permissions.canManageSquad === true;
  if (!allowed) {
    return {
      ok: false,
      response: fail(403, {
        success: false,
        error: 'ACCESS DENIED: Squad management is limited to the sports director (or administrators).'
      })
    };
  }
  return auth;
};

const playerNameMap = async (): Promise<Map<string, string>> => {
  const { data } = await getDb().from('players').select('id, full_name').limit(2000);
  const map = new Map<string, string>();
  for (const row of data || []) map.set(String(row.id), String(row.full_name || ''));
  return map;
};

const mapPlayerRow = (row: any) => ({
  id: String(row.id || ''),
  memberId: row.member_id ? String(row.member_id) : undefined,
  fullName: String(row.full_name || ''),
  position: String(row.position || ''),
  jerseyNumber: row.jersey_number !== null && row.jersey_number !== undefined ? Number(row.jersey_number) : undefined,
  dob: String(row.dob || ''),
  status: String(row.status || 'ACTIVE'),
  joinedAt: row.joined_at ? String(row.joined_at) : undefined,
  leftAt: row.left_at ? String(row.left_at) : undefined,
  createdAt: String(row.created_at || '')
});

// GET /api/admin/squad/players
export const listPlayers = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireSquadAccess(ctx);
    if (auth.ok === false) return auth.response;
    const { data, error } = await getDb()
      .from('players')
      .select('*')
      .order('full_name', { ascending: true })
      .limit(500);
    if (error) throw new Error(error.message);
    const players = (data || []).map(mapPlayerRow);

    // Career totals from match_stats
    const { data: stats } = await getDb().from('match_stats').select('player_id, goals, assists, yellow, red, minutes').limit(20000);
    const careerMap = new Map<string, { apps: number; goals: number; assists: number; yellow: number; red: number; minutes: number }>();
    for (const s of stats || []) {
      const key = String(s.player_id);
      const bucket = careerMap.get(key) || { apps: 0, goals: 0, assists: 0, yellow: 0, red: 0, minutes: 0 };
      bucket.apps += 1;
      bucket.goals += Math.max(0, Number(s.goals) || 0);
      bucket.assists += Math.max(0, Number(s.assists) || 0);
      bucket.yellow += Math.max(0, Number(s.yellow) || 0);
      bucket.red += Math.max(0, Number(s.red) || 0);
      bucket.minutes += Math.max(0, Number(s.minutes) || 0);
      careerMap.set(key, bucket);
    }

    // Open injuries
    const { data: injuries } = await getDb()
      .from('injuries')
      .select('player_id, description, expected_return_on')
      .eq('status', 'OPEN')
      .limit(500);
    const injuryMap = new Map<string, { description: string; expectedReturnOn: string }>();
    for (const inj of injuries || []) {
      injuryMap.set(String(inj.player_id), {
        description: String(inj.description || ''),
        expectedReturnOn: String(inj.expected_return_on || '')
      });
    }

    // Latest contract per player
    const { data: contracts } = await getDb()
      .from('player_contracts')
      .select('player_id, kind, signed_on, expires_on, created_at')
      .order('created_at', { ascending: false })
      .limit(5000);
    const contractMap = new Map<string, { kind: string; signedOn: string; expiresOn: string }>();
    for (const c of contracts || []) {
      const key = String(c.player_id);
      if (!contractMap.has(key)) {
        contractMap.set(key, { kind: String(c.kind || ''), signedOn: String(c.signed_on || ''), expiresOn: String(c.expires_on || '') });
      }
    }

    return ok({
      success: true,
      data: players.map(p => ({
        ...p,
        career: careerMap.get(p.id) || { apps: 0, goals: 0, assists: 0, yellow: 0, red: 0, minutes: 0 },
        openInjury: injuryMap.get(p.id) || null,
        contract: contractMap.get(p.id) || null
      }))
    });
  } catch (err) {
    return errorResult(err);
  }
};

// POST /api/admin/squad/players {fullName, position, jerseyNumber, dob, memberId?}
export const createPlayer = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireSquadAccess(ctx);
    if (auth.ok === false) return auth.response;
    const user = auth.user;
    const fullName = String(ctx.body?.fullName || '').trim().slice(0, 120);
    if (fullName.length < 2) return fail(400, { success: false, error: 'Enter the player full name.' });
    const position = POSITIONS.has(String(ctx.body?.position || '')) ? String(ctx.body.position) : '';
    const jerseyRaw = String(ctx.body?.jerseyNumber ?? '').trim();
    const jerseyNumber = jerseyRaw && /^\d{1,2}$/.test(jerseyRaw) && Number(jerseyRaw) >= 1 ? Number(jerseyRaw) : null;
    const dob = String(ctx.body?.dob || '').trim().slice(0, 10);
    const memberId = String(ctx.body?.memberId || '').trim();

    if (memberId) {
      const { data: member } = await getDb().from('members').select('id').eq('id', memberId).maybeSingle();
      if (!member) return fail(400, { success: false, error: 'Linked member record not found.' });
    }

    const year = nowDateStr().slice(0, 4);
    const id = await nextReceiptNumber('SB-P');
    const nowIso = new Date().toISOString();
    const row = {
      id,
      member_id: memberId || null,
      full_name: fullName,
      position,
      jersey_number: jerseyNumber,
      dob,
      status: 'ACTIVE',
      joined_at: nowIso,
      created_at: nowIso,
      updated_at: nowIso
    };
    const { error: insErr } = await getDb().from('players').insert(row);
    if (insErr) throw new Error(insErr.message);

    await logAudit({
      user: user.name,
      userEmail: user.email,
      action: 'SQUAD_PLAYER_ADDED',
      receiptNumber: id,
      description: `${user.name} added player ${fullName} (${id}${position ? `, ${position}` : ''}).`
    });
    return ok({ success: true, data: mapPlayerRow(row), message: `Player ${fullName} added to the squad (${id}).` });
  } catch (err) {
    return errorResult(err);
  }
};

// PATCH /api/admin/squad/players/:id
export const updatePlayer = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireSquadAccess(ctx);
    if (auth.ok === false) return auth.response;
    const user = auth.user;
    const playerId = getParam(ctx, 'id').trim();
    const { data: row } = await getDb().from('players').select('*').eq('id', playerId).maybeSingle();
    if (!row) return fail(404, { success: false, error: 'Player not found.' });

    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (ctx.body?.fullName !== undefined) {
      const fullName = String(ctx.body.fullName).trim().slice(0, 120);
      if (fullName.length < 2) return fail(400, { success: false, error: 'Player name is too short.' });
      update.full_name = fullName;
    }
    if (ctx.body?.position !== undefined) {
      const pos = String(ctx.body.position || '');
      if (pos && !POSITIONS.has(pos)) return fail(400, { success: false, error: 'Position must be GK, DF, MF or FW.' });
      update.position = pos;
    }
    if (ctx.body?.jerseyNumber !== undefined) {
      const raw = String(ctx.body.jerseyNumber ?? '').trim();
      update.jersey_number = raw && /^\d{1,2}$/.test(raw) && Number(raw) >= 1 ? Number(raw) : null;
    }
    if (ctx.body?.dob !== undefined) update.dob = String(ctx.body.dob || '').trim().slice(0, 10);
    if (ctx.body?.status !== undefined) {
      const status = String(ctx.body.status || '').toUpperCase();
      if (!PLAYER_STATUSES.has(status)) return fail(400, { success: false, error: 'Status must be ACTIVE, INJURED, SUSPENDED or LEFT.' });
      update.status = status;
      update.left_at = status === 'LEFT' ? new Date().toISOString() : null;
    }

    const { error } = await getDb().from('players').update(update).eq('id', playerId);
    if (error) throw new Error(error.message);
    await logAudit({
      user: user.name,
      userEmail: user.email,
      action: 'SQUAD_PLAYER_UPDATED',
      receiptNumber: playerId,
      description: `${user.name} updated player ${String(row.full_name || playerId)} (${JSON.stringify(Object.keys(update))}).`
    });
    return ok({ success: true, message: 'Player updated.' });
  } catch (err) {
    return errorResult(err);
  }
};

// POST /api/admin/squad/players/:id/contracts {kind, signedOn, expiresOn, notes}
export const addPlayerContract = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireSquadAccess(ctx);
    if (auth.ok === false) return auth.response;
    const user = auth.user;
    const playerId = getParam(ctx, 'id').trim();
    const { data: row } = await getDb().from('players').select('id, full_name').eq('id', playerId).maybeSingle();
    if (!row) return fail(404, { success: false, error: 'Player not found.' });
    const kind = CONTRACT_KINDS.has(String(ctx.body?.kind || '')) ? String(ctx.body.kind) : 'SIGNING';
    const signedOn = String(ctx.body?.signedOn || '').trim().slice(0, 10);
    const expiresOn = String(ctx.body?.expiresOn || '').trim().slice(0, 10);
    const notes = String(ctx.body?.notes || '').trim().slice(0, 300);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(signedOn)) return fail(400, { success: false, error: 'Signing date must be YYYY-MM-DD.' });
    if (expiresOn && !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) return fail(400, { success: false, error: 'Expiry date must be YYYY-MM-DD (or blank).' });

    const { data, error } = await getDb()
      .from('player_contracts')
      .insert({ player_id: playerId, kind, signed_on: signedOn, expires_on: expiresOn, notes, created_at: new Date().toISOString() })
      .select()
      .single();
    if (error) throw new Error(error.message);

    await logAudit({
      user: user.name,
      userEmail: user.email,
      action: 'SQUAD_CONTRACT_ADDED',
      receiptNumber: playerId,
      description: `${user.name} recorded a ${kind} contract for ${String(row.full_name || playerId)} (signed ${signedOn}${expiresOn ? `, expires ${expiresOn}` : ''}).`
    });
    return ok({ success: true, data, message: 'Contract recorded.' });
  } catch (err) {
    return errorResult(err);
  }
};

// GET /api/admin/squad/matches
export const listMatches = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireSquadAccess(ctx);
    if (auth.ok === false) return auth.response;
    const { data, error } = await getDb()
      .from('matches')
      .select('*')
      .order('kickoff_at', { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    const matches = (data || []).map((row: any) => ({
      id: String(row.id || ''),
      gameweek: row.gameweek !== null && row.gameweek !== undefined ? Number(row.gameweek) : undefined,
      opponent: String(row.opponent || ''),
      competition: String(row.competition || ''),
      kickoffAt: row.kickoff_at ? String(row.kickoff_at) : undefined,
      venue: String(row.venue || ''),
      ourScore: row.our_score !== null && row.our_score !== undefined ? Number(row.our_score) : undefined,
      theirScore: row.their_score !== null && row.their_score !== undefined ? Number(row.their_score) : undefined,
      status: String(row.status || 'SCHEDULED'),
      createdAt: String(row.created_at || '')
    }));
    return ok({ success: true, data: matches });
  } catch (err) {
    return errorResult(err);
  }
};

// POST /api/admin/squad/matches {opponent, competition, kickoffAt, venue, gameweek}
export const createMatch = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireSquadAccess(ctx);
    if (auth.ok === false) return auth.response;
    const user = auth.user;
    const opponent = String(ctx.body?.opponent || '').trim().slice(0, 120);
    if (opponent.length < 2) return fail(400, { success: false, error: 'Enter the opponent name.' });
    const competition = String(ctx.body?.competition || '').trim().slice(0, 80);
    const kickoffAt = String(ctx.body?.kickoffAt || '').trim();
    const venue = String(ctx.body?.venue || '').trim().slice(0, 120);
    const gameweekRaw = String(ctx.body?.gameweek ?? '').trim();
    const gameweek = gameweekRaw && /^\d{1,3}$/.test(gameweekRaw) ? Number(gameweekRaw) : null;

    const year = nowDateStr().slice(0, 4);
    const id = await nextReceiptNumber(`MT-${year}`);
    const row = {
      id,
      gameweek,
      opponent,
      competition,
      kickoff_at: kickoffAt || null,
      venue,
      our_score: null,
      their_score: null,
      status: 'SCHEDULED',
      created_by: user.email,
      created_at: new Date().toISOString()
    };
    const { error } = await getDb().from('matches').insert(row);
    if (error) throw new Error(error.message);
    await logAudit({
      user: user.name,
      userEmail: user.email,
      action: 'SQUAD_MATCH_CREATED',
      receiptNumber: id,
      description: `${user.name} created gameweek fixture ${id}: vs ${opponent}.`
    });
    return ok({
      success: true,
      data: row,
      message: `Fixture ${id} created — select the squad for it in the Matches list.`
    });
  } catch (err) {
    return errorResult(err);
  }
};

// PATCH /api/admin/squad/matches/:id {ourScore, theirScore, status}
export const updateMatch = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireSquadAccess(ctx);
    if (auth.ok === false) return auth.response;
    const user = auth.user;
    const matchId = getParam(ctx, 'id').trim();
    const { data: row } = await getDb().from('matches').select('*').eq('id', matchId).maybeSingle();
    if (!row) return fail(404, { success: false, error: 'Fixture not found.' });

    const update: Record<string, unknown> = {};
    if (ctx.body?.ourScore !== undefined && ctx.body.ourScore !== '') {
      update.our_score = Math.max(0, Number(ctx.body.ourScore) || 0);
    }
    if (ctx.body?.theirScore !== undefined && ctx.body.theirScore !== '') {
      update.their_score = Math.max(0, Number(ctx.body.theirScore) || 0);
    }
    if (ctx.body?.status !== undefined) {
      const status = String(ctx.body.status).toUpperCase();
      if (!['SCHEDULED', 'COMPLETED', 'CANCELLED'].includes(status)) {
        return fail(400, { success: false, error: 'Status must be SCHEDULED, COMPLETED or CANCELLED.' });
      }
      update.status = status;
    }
    if (ctx.body?.kickoffAt !== undefined) update.kickoff_at = String(ctx.body.kickoffAt || '') || null;
    if (Object.keys(update).length === 0) return fail(400, { success: false, error: 'Nothing to update.' });

    const { error } = await getDb().from('matches').update(update).eq('id', matchId);
    if (error) throw new Error(error.message);
    await logAudit({
      user: user.name,
      userEmail: user.email,
      action: 'SQUAD_MATCH_UPDATED',
      receiptNumber: matchId,
      description: `${user.name} updated fixture ${matchId}: ${JSON.stringify(update)}.`
    });
    return ok({ success: true, message: 'Fixture updated.' });
  } catch (err) {
    return errorResult(err);
  }
};

// GET /api/admin/squad/matches/:id → fixture + selection + stats
export const matchDetail = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireSquadAccess(ctx);
    if (auth.ok === false) return auth.response;
    const matchId = getParam(ctx, 'id').trim();
    const { data: match } = await getDb().from('matches').select('*').eq('id', matchId).maybeSingle();
    if (!match) return fail(404, { success: false, error: 'Fixture not found.' });

    const { data: players } = await getDb()
      .from('players')
      .select('id, full_name, position, status, jersey_number')
      .order('full_name', { ascending: true })
      .limit(500);
    const playerById = new Map<string, any>();
    for (const p of players || []) playerById.set(String(p.id), p);

    const { data: selection } = await getDb().from('match_selections').select('*').eq('match_id', matchId);
    const { data: stats } = await getDb().from('match_stats').select('*').eq('match_id', matchId);
    const { data: injuries } = await getDb().from('injuries').select('player_id, description, expected_return_on').eq('status', 'OPEN');

    const injuredIds = new Set((injuries || []).map((i: any) => String(i.player_id)));

    return ok({
      success: true,
      data: {
        match: {
          id: String(match.id),
          gameweek: match.gameweek !== null && match.gameweek !== undefined ? Number(match.gameweek) : undefined,
          opponent: String(match.opponent || ''),
          competition: String(match.competition || ''),
          kickoffAt: match.kickoff_at ? String(match.kickoff_at) : undefined,
          venue: String(match.venue || ''),
          ourScore: match.our_score !== null && match.our_score !== undefined ? Number(match.our_score) : undefined,
          theirScore: match.their_score !== null && match.their_score !== undefined ? Number(match.their_score) : undefined,
          status: String(match.status || 'SCHEDULED')
        },
        selection: (selection || []).map((s: any) => ({
          playerId: String(s.player_id),
          role: String(s.role || 'BENCH'),
          playerName: String(playerById.get(String(s.player_id))?.full_name || ''),
          position: String(playerById.get(String(s.player_id))?.position || ''),
          playerStatus: String(playerById.get(String(s.player_id))?.status || '')
        })),
        stats: (stats || []).map((s: any) => ({
          playerId: String(s.player_id),
          playerName: String(playerById.get(String(s.player_id))?.full_name || ''),
          goals: Math.max(0, Number(s.goals) || 0),
          assists: Math.max(0, Number(s.assists) || 0),
          yellow: Math.max(0, Number(s.yellow) || 0),
          red: Math.max(0, Number(s.red) || 0),
          minutes: Math.max(0, Number(s.minutes) || 0),
          note: String(s.note || '')
        })),
        squad: (players || []).map((p: any) => ({
          id: String(p.id),
          fullName: String(p.full_name || ''),
          position: String(p.position || ''),
          status: String(p.status || 'ACTIVE'),
          jerseyNumber: p.jersey_number !== null && p.jersey_number !== undefined ? Number(p.jersey_number) : undefined,
          injured: injuredIds.has(String(p.id))
        }))
      }
    });
  } catch (err) {
    return errorResult(err);
  }
};

// POST /api/admin/squad/matches/:id/selection {entries: [{playerId, role}]}
export const saveMatchSelection = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireSquadAccess(ctx);
    if (auth.ok === false) return auth.response;
    const user = auth.user;
    const matchId = getParam(ctx, 'id').trim();
    const { data: match } = await getDb().from('matches').select('id').eq('id', matchId).maybeSingle();
    if (!match) return fail(404, { success: false, error: 'Fixture not found.' });

    const entries = Array.isArray(ctx.body?.entries) ? ctx.body.entries : [];
    if (entries.length > 30) return fail(400, { success: false, error: 'A matchday squad can have at most 30 players.' });
    const seen = new Set<string>();
    const rows: Array<{ match_id: string; player_id: string; role: string }> = [];
    for (const entry of entries) {
      const playerId = String(entry?.playerId || '').trim();
      const role = SELECTION_ROLES.has(String(entry?.role || '')) ? String(entry.role) : 'BENCH';
      if (!playerId || seen.has(playerId)) continue;
      seen.add(playerId);
      rows.push({ match_id: matchId, player_id: playerId, role });
    }

    const { error: delErr } = await getDb().from('match_selections').delete().eq('match_id', matchId);
    if (delErr) throw new Error(delErr.message);
    if (rows.length > 0) {
      const { error: insErr } = await getDb().from('match_selections').insert(rows);
      if (insErr) throw new Error(insErr.message);
    }
    await logAudit({
      user: user.name,
      userEmail: user.email,
      action: 'SQUAD_SELECTION_SAVED',
      receiptNumber: matchId,
      description: `${user.name} saved the matchday squad for ${matchId} (${rows.length} players).`
    });
    return ok({ success: true, message: `Matchday squad saved (${rows.length} players).` });
  } catch (err) {
    return errorResult(err);
  }
};

// POST /api/admin/squad/matches/:id/stats {entries: [{playerId, goals, assists, yellow, red, minutes, note}]}
export const saveMatchStats = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireSquadAccess(ctx);
    if (auth.ok === false) return auth.response;
    const user = auth.user;
    const matchId = getParam(ctx, 'id').trim();
    const { data: match } = await getDb().from('matches').select('id').eq('id', matchId).maybeSingle();
    if (!match) return fail(404, { success: false, error: 'Fixture not found.' });

    const entries = Array.isArray(ctx.body?.entries) ? ctx.body.entries : [];
    const rows = entries.map((e: any) => ({
      match_id: matchId,
      player_id: String(e?.playerId || '').trim(),
      goals: Math.max(0, Math.min(20, Number(e?.goals) || 0)),
      assists: Math.max(0, Math.min(20, Number(e?.assists) || 0)),
      yellow: Math.max(0, Math.min(2, Number(e?.yellow) || 0)),
      red: Math.max(0, Math.min(1, Number(e?.red) || 0)),
      minutes: Math.max(0, Math.min(130, Number(e?.minutes) || 0)),
      note: String(e?.note || '').trim().slice(0, 200)
    })).filter((r: any) => r.player_id);
    if (rows.length > 30) return fail(400, { success: false, error: 'Stats can cover at most 30 players.' });

    const { error: delErr } = await getDb().from('match_stats').delete().eq('match_id', matchId);
    if (delErr) throw new Error(delErr.message);
    if (rows.length > 0) {
      const { error: insErr } = await getDb().from('match_stats').insert(rows);
      if (insErr) throw new Error(insErr.message);
    }
    await logAudit({
      user: user.name,
      userEmail: user.email,
      action: 'SQUAD_STATS_SAVED',
      receiptNumber: matchId,
      description: `${user.name} saved post-match stats for ${matchId} (${rows.length} players).`
    });
    return ok({ success: true, message: 'Post-match stats saved.' });
  } catch (err) {
    return errorResult(err);
  }
};

// GET /api/admin/squad/injuries
export const listInjuries = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireSquadAccess(ctx);
    if (auth.ok === false) return auth.response;
    const { data, error } = await getDb()
      .from('injuries')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(300);
    if (error) throw new Error(error.message);
    const names = await playerNameMap();
    const injuries = (data || []).map((row: any) => ({
      id: String(row.id || ''),
      playerId: String(row.player_id || ''),
      playerName: names.get(String(row.player_id)) || '',
      description: String(row.description || ''),
      startedOn: String(row.started_on || ''),
      expectedReturnOn: String(row.expected_return_on || ''),
      clearedOn: row.cleared_on ? String(row.cleared_on) : undefined,
      status: String(row.status || 'OPEN')
    }));
    return ok({ success: true, data: injuries });
  } catch (err) {
    return errorResult(err);
  }
};

// POST /api/admin/squad/injuries {playerId, description, startedOn, expectedReturnOn}
export const createInjury = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireSquadAccess(ctx);
    if (auth.ok === false) return auth.response;
    const user = auth.user;
    const playerId = String(ctx.body?.playerId || '').trim();
    const description = String(ctx.body?.description || '').trim().slice(0, 300);
    const startedOn = String(ctx.body?.startedOn || '').trim().slice(0, 10) || nowDateStr();
    const expectedReturnOn = String(ctx.body?.expectedReturnOn || '').trim().slice(0, 10);
    if (!playerId) return fail(400, { success: false, error: 'Select the injured player.' });
    if (description.length < 3) return fail(400, { success: false, error: 'Describe the injury.' });
    const { data: player } = await getDb().from('players').select('id, full_name').eq('id', playerId).maybeSingle();
    if (!player) return fail(404, { success: false, error: 'Player not found.' });

    const { data, error } = await getDb()
      .from('injuries')
      .insert({
        player_id: playerId,
        description,
        started_on: startedOn,
        expected_return_on: expectedReturnOn,
        cleared_on: null,
        status: 'OPEN',
        created_at: new Date().toISOString()
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    await getDb().from('players').update({ status: 'INJURED', updated_at: new Date().toISOString() }).eq('id', playerId);
    await logAudit({
      user: user.name,
      userEmail: user.email,
      action: 'SQUAD_INJURY_RECORDED',
      description: `${user.name} recorded an injury for ${String(player.full_name || playerId)}: ${description}.`
    });
    return ok({ success: true, data, message: 'Injury recorded — the player is flagged as unavailable.' });
  } catch (err) {
    return errorResult(err);
  }
};

// PATCH /api/admin/squad/injuries/:id {status: 'CLEARED', clearedOn}
export const updateInjury = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireSquadAccess(ctx);
    if (auth.ok === false) return auth.response;
    const user = auth.user;
    const injuryId = getParam(ctx, 'id').trim();
    const { data: row } = await getDb().from('injuries').select('*').eq('id', injuryId).maybeSingle();
    if (!row) return fail(404, { success: false, error: 'Injury record not found.' });
    const clearing = String(ctx.body?.status || '').toUpperCase() === 'CLEARED';
    const { error } = await getDb()
      .from('injuries')
      .update(
        clearing
          ? { status: 'CLEARED', cleared_on: nowDateStr() }
          : { description: String(ctx.body?.description || row.description).slice(0, 300) }
      )
      .eq('id', injuryId);
    if (error) throw new Error(error.message);
    if (clearing) {
      const { data: otherOpen } = await getDb()
        .from('injuries')
        .select('id')
        .eq('player_id', String(row.player_id))
        .eq('status', 'OPEN')
        .limit(1);
      if (!otherOpen || otherOpen.length === 0) {
        await getDb().from('players').update({ status: 'ACTIVE', updated_at: new Date().toISOString() }).eq('id', String(row.player_id));
      }
      await logAudit({
        user: user.name,
        userEmail: user.email,
        action: 'SQUAD_INJURY_CLEARED',
        description: `${user.name} cleared the injury of player ${String(row.player_id)}.`
      });
    }
    return ok({ success: true, message: clearing ? 'Injury cleared — player available again.' : 'Injury record updated.' });
  } catch (err) {
    return errorResult(err);
  }
};
