/**
 * Executive Summary handler (Phase D) — one aggregated, read-only JSON for
 * the president / vice president (+ owner / admin). Aggregates only: no
 * member contact details leave the server (data minimisation, DPPA 2019).
 */
import { getDb } from '../db';
import { requireStaff } from '../auth';
import { fail, ok, errorResult } from '../types';
import type { HandlerCtx, HandlerResult, StaffUser } from '../types';
import { MERCH_EXPENSE_CATEGORY } from '../merch-logic';

const canViewExec = (user: StaffUser): boolean =>
  ['OWNER', 'ADMIN', 'PRESIDENT', 'VICE_PRESIDENT'].includes(user.role) ||
  user.permissions.canViewExecSummary === true;

// GET /api/admin/exec-summary
export const execSummary = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    if (!canViewExec(auth.user)) {
      return fail(403, {
        success: false,
        error: 'ACCESS DENIED: The executive summary is limited to the president, vice president and administrators.'
      });
    }

    const now = new Date();
    const year = now.toISOString().slice(0, 4);
    const month = now.toISOString().slice(0, 7);
    const monthStart = `${month}-01`;

    const [membersRes, txRes, ordersRes, spendRes, playersRes, injuriesRes, matchesRes, docsRes, inquiriesRes, subsRes, contractsRes] =
      await Promise.all([
        getDb().from('members').select('id, dues_status, country, university, created_at').limit(20000),
        getDb().from('transactions').select('type, date, amount, payment_status, category, receipt_number').limit(20000),
        getDb().from('merch_orders').select('status, price_ugx, created_at').limit(5000),
        getDb().from('transactions').select('date, amount').eq('type', 'OUTFLOW').eq('category', MERCH_EXPENSE_CATEGORY).limit(5000),
        getDb().from('players').select('id, status').limit(1000),
        getDb().from('injuries').select('player_id').eq('status', 'OPEN').limit(500),
        getDb().from('matches').select('id, opponent, kickoff_at, our_score, their_score, status').order('kickoff_at', { ascending: false }).limit(100),
        getDb().from('club_documents').select('id, title, category, uploaded_at').is('deleted_at', null).order('uploaded_at', { ascending: false }).limit(5),
        getDb().from('inquiries').select('id', { count: 'exact', head: true }).eq('status', 'NEW'),
        getDb().from('member_submissions').select('id', { count: 'exact', head: true }).eq('status', 'PENDING'),
        getDb().from('player_contracts').select('player_id, expires_on').limit(2000)
      ]);

    const members = (membersRes.data || []) as any[];
    const txs = (txRes.data || []) as any[];
    const orders = (ordersRes.data || []) as any[];
    const spend = (spendRes.data || []) as any[];
    const players = (playersRes.data || []) as any[];
    const openInjuries = (injuriesRes.data || []) as any[];
    const matches = (matchesRes.data || []) as any[];
    const docs = (docsRes.data || []) as any[];
    const contracts = (contractsRes.data || []) as any[];

    // Membership aggregates
    const uniCounts = new Map<string, number>();
    let diaspora = 0;
    let newThisMonth = 0;
    for (const m of members) {
      const uni = String(m.university || '').trim();
      if (uni) uniCounts.set(uni, (uniCounts.get(uni) || 0) + 1);
      const country = String(m.country || 'Uganda').trim();
      if (country && country !== 'Uganda') diaspora += 1;
      const created = String(m.created_at || '');
      if (created.slice(0, 7) === month) newThisMonth += 1;
    }
    const fullyPaid = members.filter(m => String(m.dues_status || '') === 'Paid').length;
    const pendingTarget = members.filter(m => String(m.dues_status || '') && String(m.dues_status) !== 'Paid').length;

    // Money aggregates (CANCELLED excluded — same rule as the dashboard)
    const bucket = { inflow: 0, outflow: 0 };
    const monthBucket = { inflow: 0, outflow: 0 };
    const expenseByCategory = new Map<string, number>();
    for (const tx of txs) {
      if (String(tx.payment_status || 'COMPLETED').toUpperCase() === 'CANCELLED') continue;
      const type = String(tx.type || 'INFLOW').toUpperCase();
      const amount = Math.max(0, Number(tx.amount) || 0);
      const date = String(tx.date || '');
      if (date.slice(0, 4) !== year) continue;
      if (type === 'INFLOW') {
        bucket.inflow += amount;
        if (date.slice(0, 7) === month) monthBucket.inflow += amount;
      } else {
        bucket.outflow += amount;
        if (date.slice(0, 7) === month) monthBucket.outflow += amount;
        const cat = String(tx.category || 'Other Expenses').trim() || 'Other Expenses';
        expenseByCategory.set(cat, (expenseByCategory.get(cat) || 0) + amount);
      }
    }
    const topExpenseCategories = Array.from(expenseByCategory.entries())
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);

    // Merch aggregates
    const REVENUE = ['PAYMENT_APPROVED', 'READY', 'DELIVERED'];
    const statusCounts: Record<string, number> = {};
    let unitsSold = 0;
    let revenueUgx = 0;
    for (const o of orders) {
      const s = String(o.status || 'PLACED');
      statusCounts[s] = (statusCounts[s] || 0) + 1;
      if (REVENUE.includes(s)) {
        unitsSold += 1;
        revenueUgx += Math.max(0, Number(o.price_ugx) || 0);
      }
    }
    let supplierSpendUgx = 0;
    for (const s of spend) supplierSpendUgx += Math.max(0, Number(s.amount) || 0);

    // Squad aggregates
    const playerCount = players.length;
    const activeCount = players.filter(p => String(p.status || 'ACTIVE') === 'ACTIVE').length;
    const injuredIds = new Set(openInjuries.map(i => String(i.player_id)));
    const injuredCount = players.filter(p => injuredIds.has(String(p.id)) || String(p.status) === 'INJURED').length;
    const completed = matches
      .filter(m => String(m.status) === 'COMPLETED')
      .sort((a, b) => String(b.kickoff_at || '').localeCompare(String(a.kickoff_at || '')));
    const upcoming = matches
      .filter(m => String(m.status) === 'SCHEDULED')
      .sort((a, b) => String(a.kickoff_at || '').localeCompare(String(b.kickoff_at || '')));
    const lastMatchRow = completed[0] || null;
    const nextMatchRow = upcoming[0] || null;

    // Housekeeping
    const namesRes = await getDb().from('players').select('id, full_name').limit(1000);
    const nameById = new Map<string, string>();
    for (const p of namesRes.data || []) nameById.set(String(p.id), String(p.full_name || ''));
    const in60Days = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const expiringContracts = contracts
      .filter(c => c.expires_on && String(c.expires_on) <= in60Days)
      .map(c => ({ playerName: nameById.get(String(c.player_id)) || 'Player', expiresOn: String(c.expires_on) }))
      .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn))
      .slice(0, 6);

    return ok({
      success: true,
      data: {
        generatedAt: now.toISOString(),
        membership: {
          total: members.length,
          newThisMonth,
          fullyPaid,
          pendingTarget,
          diaspora,
          topUniversities: Array.from(uniCounts.entries())
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 6)
        },
        money: {
          ytd: { inflow: bucket.inflow, outflow: bucket.outflow, net: bucket.inflow - bucket.outflow },
          thisMonth: { inflow: monthBucket.inflow, outflow: monthBucket.outflow, net: monthBucket.inflow - monthBucket.outflow },
          topExpenseCategories
        },
        merch: {
          statusCounts,
          unitsSold,
          revenueUgx,
          supplierSpendUgx,
          marginUgx: revenueUgx - supplierSpendUgx
        },
        squad: {
          playerCount,
          activeCount,
          injuredCount,
          lastMatch: lastMatchRow
            ? {
                opponent: String(lastMatchRow.opponent || ''),
                date: String(lastMatchRow.kickoff_at || '').slice(0, 10),
                ourScore: Number(lastMatchRow.our_score ?? 0),
                theirScore: Number(lastMatchRow.their_score ?? 0)
              }
            : null,
          nextMatch: nextMatchRow
            ? { opponent: String(nextMatchRow.opponent || ''), kickoffAt: String(nextMatchRow.kickoff_at || '') }
            : null
        },
        housekeeping: {
          pendingMerchApprovals: statusCounts['PAYMENT_SUBMITTED'] || 0,
          pendingInquiries: inquiriesRes.count || 0,
          pendingSubmissions: subsRes.count || 0,
          expiringContracts,
          latestDocuments: docs.map(d => ({
            id: String(d.id),
            title: String(d.title || ''),
            category: String(d.category || ''),
            uploadedAt: String(d.uploaded_at || '')
          }))
        }
      }
    });
  } catch (err) {
    return errorResult(err);
  }
};
