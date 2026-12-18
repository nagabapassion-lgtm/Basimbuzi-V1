import type { HandlerCtx, HandlerResult } from './types';
import type { Handler } from './vercel';
import { check, login, sendOtp, verifyOtpHandler } from './handlers/auth';
import { deleteUser, listUsers, patchUserStatus, sendUserInvite, setUserPassword, upsertUsers } from './handlers/users';
import { createTransaction, deleteTransaction, historicalTransactions, resendReceipt } from './handlers/transactions';
import { addAudit, bootstrap, exportLedgerCsv, health, listAudit } from './handlers/misc';
import { getSettingsHandler, saveSettingsHandler } from './handlers/settings';
import { getPublicSite, listInquiries, newsShareCardHandler, savePublicSite, submitInquiry, updateInquiryStatus, uploadImage } from './handlers/publicSite';
import { claimLink, importCsv, listMembers, mergeMembers, reconcileLedger, reviewSubmission, upsertMember } from './handlers/members';
import { meClaimLookup, meClaimSubmit, mePayments, meSendCode, meUpdateProfile, meVerifyCode, meVerifyReceipt } from './handlers/me';
import { fail } from './types';
import {
  adminApproveOrder,
  adminCancelOrder,
  adminDeliverOrder,
  adminListOrders,
  adminMerchAnalytics,
  adminOrderDetail,
  adminProofUrl,
  adminReadyOrder,
  adminRejectOrder,
  adminSupplierPayment,
  meCancelOrder,
  meCreateOrder,
  meListMyOrders,
  meUploadProof,
  publicCreateGuestOrder
} from './handlers/merch';
import { publicAcceptInvite } from './handlers/users';
import { deleteDocument, documentFileUrl, listDocuments, uploadDocument } from './handlers/documents';
import {
  addPlayerContract,
  createInjury,
  createMatch,
  createPlayer,
  listInjuries,
  listMatches,
  listPlayers,
  matchDetail,
  saveMatchSelection,
  saveMatchStats,
  updateInjury,
  updateMatch,
  updatePlayer
} from './handlers/squad';
import { execSummary } from './handlers/exec';
import { broadcastPreview, broadcastSend } from './handlers/broadcast';
import { aiAsk } from './handlers/ai';

/**
 * Central API route table.
 *
 * Vercel's Hobby plan allows at most 12 Serverless Functions per deployment,
 * so instead of one function file per endpoint, ALL /api/* traffic is routed
 * to the single generated `api/router.js` function (bundled by `npm run build`
 * from `lib/backend/vercel-entry.ts`) via a rewrite in vercel.json
 * (`/api/(.*)` -> `/api/router?_route=$1`), and dispatched here.
 *
 * Each entry mirrors exactly the wrapper file it replaced (same handler, same
 * method branching, same parameter names), so request URLs and behavior are
 * unchanged for the browser client and for the Express server in server.ts.
 */
interface RouteDef {
  /** Path segments after /api/. ':name' captures a path parameter. */
  segments: string[];
  handle: Handler;
}

const routes: RouteDef[] = [
  // --- misc ---------------------------------------------------------------
  { segments: ['health'], handle: health },
  { segments: ['bootstrap'], handle: bootstrap },
  { segments: ['export', 'ledger.csv'], handle: exportLedgerCsv },
  { segments: ['audit'], handle: async ctx => (ctx.method === 'POST' ? addAudit(ctx) : listAudit(ctx)) },

  // --- auth ---------------------------------------------------------------
  { segments: ['auth', 'login'], handle: login },
  { segments: ['auth', 'check'], handle: check },
  { segments: ['auth', 'send-otp'], handle: sendOtp },
  { segments: ['auth', 'verify-otp'], handle: verifyOtpHandler },

  // --- staff users --------------------------------------------------------
  {
    segments: ['users'],
    handle: async ctx => {
      switch (ctx.method) {
        case 'POST':
          return upsertUsers(ctx);
        case 'PATCH':
          return patchUserStatus(ctx);
        case 'DELETE':
          return deleteUser(ctx);
        default:
          return listUsers(ctx);
      }
    }
  },
  { segments: ['users', 'password'], handle: setUserPassword },
  { segments: ['users', 'invite'], handle: sendUserInvite },
  { segments: ['public', 'accept-invite'], handle: publicAcceptInvite },

  // --- transactions / ledger ----------------------------------------------
  { segments: ['transactions'], handle: createTransaction },
  { segments: ['transactions', ':receipt'], handle: deleteTransaction },
  { segments: ['transactions', ':receipt', 'resend'], handle: resendReceipt },
  { segments: ['historical-transactions'], handle: historicalTransactions },
  // Legacy alias kept for the pre-migration client: DELETE /api/historical-transactions/:receiptNumber
  { segments: ['historical-transactions', ':receipt'], handle: deleteTransaction },

  // --- settings ------------------------------------------------------------
  { segments: ['settings'], handle: async ctx => (ctx.method === 'POST' ? saveSettingsHandler(ctx) : getSettingsHandler(ctx)) },

  // --- members admin --------------------------------------------------------
  { segments: ['admin', 'members'], handle: async ctx => (ctx.method === 'POST' ? upsertMember(ctx) : listMembers(ctx)) },
  { segments: ['admin', 'members', 'import-csv'], handle: importCsv },
  { segments: ['admin', 'members', 'merge'], handle: mergeMembers },
  { segments: ['admin', 'members', 'reconcile-ledger'], handle: reconcileLedger },
  { segments: ['admin', 'members', ':id', 'claim-link'], handle: claimLink },
  { segments: ['admin', 'members', 'submissions', ':submissionId', 'review'], handle: reviewSubmission },

  // --- public website --------------------------------------------------------
  { segments: ['public-site'], handle: async ctx => (ctx.method === 'POST' ? savePublicSite(ctx) : getPublicSite(ctx)) },
  { segments: ['public-site', 'upload-image'], handle: uploadImage },
  { segments: ['public-inquiries'], handle: async ctx => (ctx.method === 'POST' ? submitInquiry(ctx) : listInquiries(ctx)) },
  { segments: ['public-inquiries', ':id'], handle: updateInquiryStatus },
  // Link-preview cards for /news/:id (served via a vercel.json rewrite for
  // crawler user-agents; see the rewrite's comment for the full story).
  { segments: ['news-share-card', ':id'], handle: newsShareCardHandler },

  // --- member portal --------------------------------------------------------
  { segments: ['me', 'payments'], handle: mePayments },
  { segments: ['me', 'profile'], handle: meUpdateProfile },
  { segments: ['me', 'send-code'], handle: meSendCode },
  { segments: ['me', 'verify-code'], handle: meVerifyCode },
  { segments: ['me', 'verify-receipt'], handle: meVerifyReceipt },
  { segments: ['me', 'claim', ':token'], handle: async ctx => (ctx.method === 'POST' ? meClaimSubmit(ctx) : meClaimLookup(ctx)) },

  // --- member merch orders (Phase D) ----------------------------------------
  { segments: ['me', 'merch-orders'], handle: async ctx => (ctx.method === 'POST' ? meCreateOrder(ctx) : meListMyOrders(ctx)) },
  { segments: ['me', 'merch-orders', ':id', 'proof'], handle: meUploadProof },
  { segments: ['me', 'merch-orders', ':id', 'cancel'], handle: meCancelOrder },

  // --- guest merch orders (public, no sign-in; stage updates go out by EMAIL —
  // there is deliberately NO public order search/track endpoint) --------------
  { segments: ['public', 'merch-orders'], handle: publicCreateGuestOrder },

  // --- merch admin (Phase D) -----------------------------------------------
  { segments: ['admin', 'merch', 'orders'], handle: adminListOrders },
  { segments: ['admin', 'merch', 'analytics'], handle: adminMerchAnalytics },
  { segments: ['admin', 'merch', 'supplier-payment'], handle: adminSupplierPayment },
  { segments: ['admin', 'merch', 'orders', ':id'], handle: adminOrderDetail },
  { segments: ['admin', 'merch', 'orders', ':id', 'proof'], handle: adminProofUrl },
  { segments: ['admin', 'merch', 'orders', ':id', 'approve'], handle: adminApproveOrder },
  { segments: ['admin', 'merch', 'orders', ':id', 'reject'], handle: adminRejectOrder },
  { segments: ['admin', 'merch', 'orders', ':id', 'ready'], handle: adminReadyOrder },
  { segments: ['admin', 'merch', 'orders', ':id', 'deliver'], handle: adminDeliverOrder },
  { segments: ['admin', 'merch', 'orders', ':id', 'cancel'], handle: adminCancelOrder },

  // --- club documents (Phase D) ----------------------------------------------
  { segments: ['admin', 'documents'], handle: async ctx => (ctx.method === 'POST' ? uploadDocument(ctx) : listDocuments(ctx)) },
  { segments: ['admin', 'documents', ':id', 'file'], handle: documentFileUrl },
  { segments: ['admin', 'documents', ':id', 'delete'], handle: deleteDocument },

  // --- squad management (Phase D) -------------------------------------------
  { segments: ['admin', 'squad', 'players'], handle: async ctx => (ctx.method === 'POST' ? createPlayer(ctx) : listPlayers(ctx)) },
  { segments: ['admin', 'squad', 'players', ':id'], handle: async ctx => (ctx.method === 'PATCH' ? updatePlayer(ctx) : fail(405, { success: false, error: 'Use PATCH to update a player.' })) },
  { segments: ['admin', 'squad', 'players', ':id', 'contracts'], handle: addPlayerContract },
  { segments: ['admin', 'squad', 'matches'], handle: async ctx => (ctx.method === 'POST' ? createMatch(ctx) : listMatches(ctx)) },
  { segments: ['admin', 'squad', 'matches', ':id'], handle: async ctx => (ctx.method === 'PATCH' ? updateMatch(ctx) : matchDetail(ctx)) },
  { segments: ['admin', 'squad', 'matches', ':id', 'selection'], handle: saveMatchSelection },
  { segments: ['admin', 'squad', 'matches', ':id', 'stats'], handle: saveMatchStats },
  { segments: ['admin', 'squad', 'injuries'], handle: async ctx => (ctx.method === 'POST' ? createInjury(ctx) : listInjuries(ctx)) },
  { segments: ['admin', 'squad', 'injuries', ':id'], handle: updateInjury },

  // --- executive summary (Phase D) ------------------------------------------
  { segments: ['admin', 'exec-summary'], handle: execSummary },

  // --- member broadcasts (Brevo-only pipeline; see handlers/broadcast.ts) ----
  { segments: ['admin', 'broadcast', 'preview'], handle: broadcastPreview },
  { segments: ['admin', 'broadcast', 'send'], handle: broadcastSend },

  // --- club assistant (READ-ONLY AI; see handlers/ai.ts) ----------------------
  { segments: ['admin', 'ai', 'ask'], handle: aiAsk }
];

export interface MatchedRoute {
  handle: Handler;
  params: Record<string, string>;
}

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/**
 * Pure path matcher — resolves `segments` against the route table.
 * Each segment is percent-decoded once before comparison (receipt numbers
 * and tokens may arrive URL-encoded). Literal segments take precedence over
 * ':param' captures at the same position, and parameter names match the
 * dynamic api directories they replaced ([receipt], [token], [id],
 * [submissionId]).
 */
export const matchRoute = (segments: string[]): MatchedRoute | null => {
  const decoded = segments.map(safeDecode);
  for (const route of routes) {
    if (route.segments.length !== decoded.length) continue;
    const params: Record<string, string> = {};
    let matched = true;
    for (let i = 0; i < route.segments.length; i++) {
      const pattern = route.segments[i];
      const actual = decoded[i];
      if (pattern.startsWith(':')) {
        params[pattern.slice(1)] = actual;
      } else if (pattern !== actual) {
        matched = false;
        break;
      }
    }
    if (matched) return { handle: route.handle, params };
  }
  return null;
};

/**
 * Full dispatch: match the raw api path and run the handler.
 * `apiPath` is the request path with the leading /api/ already removed.
 */
export const routeApiRequest = async (apiPath: string, ctx: HandlerCtx): Promise<HandlerResult> => {
  const matched = matchRoute(apiPath.split('/').filter(Boolean));
  if (!matched) {
    return {
      status: 404,
      body: { success: false, error: `API route not found: /api/${apiPath}` }
    };
  }
  ctx.params = matched.params;
  return matched.handle(ctx);
};
