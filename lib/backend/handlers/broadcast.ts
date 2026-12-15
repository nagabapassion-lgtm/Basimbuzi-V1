/**
 * Member broadcasts — email blasts to many members at once, used only for
 * specific club announcements.
 *
 * Deliberate design decisions:
 * - Brevo ONLY. Broadcasts bypass `sendViaAnyProvider()` entirely: they are
 *   capped and chucked through `sendBrevoEmail()` (Brevo free tier 300
 *   emails/day, one API call per recipient so nobody sees anyone else's
 *   address). Every other email in the app (receipts, OTPs, invites, merch
 *   alerts) keeps its existing route — Apps Script Gmail relay first, Brevo
 *   fallback — completely untouched.
 * - Server-authoritative recipients: the composer sends member IDs, the
 *   handler re-resolves them against the `members` table and silently drops
 *   rows without a usable email (reported as `skippedNoEmail`), so the UI's
 *   counts can never drift from what is actually sent.
 * - Permission: role OWNER or per-user `canBroadcastMessages`.
 */
import { getDb } from '../db';
import { requireStaff } from '../auth';
import { getPublicOrgProfile, logAudit } from '../store';
import { fail, ok, errorResult } from '../types';
import type { HandlerCtx, HandlerResult, StaffUser } from '../types';
import { sendBrevoEmail } from '../email';
import { env } from '../env';
import { buildBroadcastEmail } from '../broadcastEmail';
import type { BroadcastAccent } from '../broadcastEmail';

/** Brevo free tier allows 300/day — keep a broadcast well inside one call. */
export const MAX_BROADCAST_RECIPIENTS = 120;
/** Concurrent Brevo API calls per batch (stay well under their rate limits). */
const SEND_CONCURRENCY = 8;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_ACCENTS: BroadcastAccent[] = ['blue', 'navy', 'green', 'red'];

export interface BroadcastRecipient {
  id: string;
  name: string;
  email: string;
}

const canBroadcast = (user: StaffUser): boolean =>
  user.role === 'OWNER' || user.permissions.canBroadcastMessages === true;

const requireBroadcaster = async (
  ctx: HandlerCtx
): Promise<{ ok: true; user: StaffUser } | { ok: false; response: HandlerResult }> => {
  const auth = await requireStaff(ctx);
  if (auth.ok === false) return auth;
  if (!canBroadcast(auth.user)) {
    return {
      ok: false,
      response: fail(403, {
        success: false,
        error: 'Unauthorized: You do not have the broadcast permission. Ask the owner to grant "Can broadcast messages to members".'
      })
    };
  }
  return auth;
};

const cleanId = (value: unknown): string => String(value ?? '').trim();

const parseMemberIds = (raw: unknown): string[] => {
  const list = Array.isArray(raw) ? raw.map(cleanId) : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of list) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
};

/**
 * Resolves member IDs against the members table. Members without a plausible
 * email are returned as matched but skipped (no email) — callers report them
 * separately so nothing is silently dropped.
 */
const resolveRecipients = async (
  memberIds: string[]
): Promise<{ recipients: BroadcastRecipient[]; skippedNoEmail: number; notFound: number }> => {
  if (memberIds.length === 0) {
    return { recipients: [], skippedNoEmail: 0, notFound: 0 };
  }

  // NOTE: members.id IS the member code (SB-M001 / PAYER-0001). The members
  // table has NO member_id column — selecting one fails the whole query with
  // "column members.member_id does not exist". Only reference columns that
  // exist in supabase/schema.sql (guarded by test 15 in
  // scripts/test-broadcast-and-committee.ts).
  const { data, error } = await getDb()
    .from('members')
    .select('id, name, email')
    .limit(20000);
  if (error) throw new Error(error.message);

  const byId = new Map<string, any>();
  for (const row of data || []) {
    byId.set(String(row.id || ''), row);
  }

  const recipients: BroadcastRecipient[] = [];
  const seenEmails = new Set<string>();
  let skippedNoEmail = 0;
  let notFound = 0;

  for (const id of memberIds) {
    const row = byId.get(id);
    if (!row) {
      notFound += 1;
      continue;
    }
    const email = String(row.email || '').trim().toLowerCase();
    const name = String(row.name || '').trim();
    if (!email || !EMAIL_REGEX.test(email)) {
      skippedNoEmail += 1;
      continue;
    }
    if (seenEmails.has(email)) continue; // two member rows, one inbox
    seenEmails.add(email);
    recipients.push({ id: String(row.id || id), name, email });
  }

  return { recipients, skippedNoEmail, notFound };
};

// POST /api/admin/broadcast/preview {memberIds}
// Server-authoritative recipient count for the composer's confirmation step.
export const broadcastPreview = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireBroadcaster(ctx);
    if (auth.ok === false) return auth.response;

    const memberIds = parseMemberIds(ctx.body?.memberIds);
    if (memberIds.length > MAX_BROADCAST_RECIPIENTS) {
      return fail(400, {
        success: false,
        error: `A broadcast can reach at most ${MAX_BROADCAST_RECIPIENTS} members per send. Please deselect some recipients and send the rest as a second broadcast.`
      });
    }

    const { recipients, skippedNoEmail, notFound } = await resolveRecipients(memberIds);
    return ok({
      success: true,
      data: {
        count: recipients.length,
        skippedNoEmail,
        notFound,
        recipients: recipients.map(r => ({ name: r.name, email: r.email }))
      }
    });
  } catch (err) {
    return errorResult(err);
  }
};

// POST /api/admin/broadcast/send {subject, body, accent, greetByName, ctaText, ctaUrl, memberIds}
export const broadcastSend = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireBroadcaster(ctx);
    if (auth.ok === false) return auth.response;
    const operator = auth.user;

    if (!env.BREVO_API_KEY) {
      return fail(503, {
        success: false,
        error:
          'Broadcasts are sent with Brevo, but BREVO_API_KEY is not configured in Vercel. Regular receipt and sign-in emails are unaffected.'
      });
    }

    const subject = String(ctx.body?.subject || '').trim().slice(0, 150);
    const body = String(ctx.body?.body || '').trim().slice(0, 8000);
    const accent: BroadcastAccent = ALLOWED_ACCENTS.includes(ctx.body?.accent) ? ctx.body.accent : 'blue';
    const greetByName = ctx.body?.greetByName === true;
    const ctaText = String(ctx.body?.ctaText || '').trim().slice(0, 60);
    const ctaUrl = String(ctx.body?.ctaUrl || '').trim().slice(0, 500);

    if (!subject) {
      return fail(400, { success: false, error: 'Please write a subject line for the broadcast.' });
    }
    if (!body) {
      return fail(400, { success: false, error: 'Please write the message body before sending.' });
    }

    const memberIds = parseMemberIds(ctx.body?.memberIds);
    if (memberIds.length === 0) {
      return fail(400, { success: false, error: 'Select at least one recipient before sending.' });
    }
    if (memberIds.length > MAX_BROADCAST_RECIPIENTS) {
      return fail(400, {
        success: false,
        error: `A broadcast can reach at most ${MAX_BROADCAST_RECIPIENTS} members per send. Please deselect some recipients and send the rest as a second broadcast.`
      });
    }

    const { recipients, skippedNoEmail, notFound } = await resolveRecipients(memberIds);
    if (recipients.length === 0) {
      return fail(400, {
        success: false,
        error:
          skippedNoEmail > 0
            ? 'None of the selected members has an email address on file, so there is nothing to send.'
            : 'No matching members were found for the selected recipients.'
      });
    }

    const organization = await getPublicOrgProfile();

    // One email per recipient (privacy: no shared To: lines), chunked with
    // bounded concurrency so the whole blast fits inside the function timeout.
    let sent = 0;
    let failed = 0;
    const errors: string[] = [];
    for (let i = 0; i < recipients.length; i += SEND_CONCURRENCY) {
      const chunk = recipients.slice(i, i + SEND_CONCURRENCY);
      await Promise.all(
        chunk.map(async member => {
          try {
            const { html, text } = buildBroadcastEmail({
              clubName: organization.organizationName,
              logoUrl: organization.logoUrl,
              subject,
              markdown: body,
              accent,
              greetByName,
              firstName: member.name,
              ctaText: ctaText || undefined,
              ctaUrl: ctaUrl || undefined
            });
            const result = await sendBrevoEmail({
              to: member.email,
              toName: member.name || undefined,
              subject,
              html,
              text,
              tags: ['member-broadcast']
            });
            if (result.status === 'ok') {
              sent += 1;
            } else {
              failed += 1;
              if (errors.length < 12) {
                errors.push(`${member.email}: ${result.detail || result.reason || 'send failed'}`);
              }
            }
          } catch (err) {
            failed += 1;
            if (errors.length < 12) {
              errors.push(`${member.email}: ${err instanceof Error ? err.message : String(err)}`);
            }
          }
        })
      );
    }

    await logAudit({
      user: operator.name,
      userEmail: operator.email,
      action: 'BROADCAST_SENT',
      description: `${operator.name} sent a member broadcast "${subject}" to ${recipients.length} recipients (sent ${sent}, failed ${failed}${skippedNoEmail ? `, ${skippedNoEmail} skipped without email` : ''}) via Brevo.`
    });

    return ok({
      success: true,
      data: {
        requested: memberIds.length,
        matched: recipients.length,
        sent,
        failed,
        skippedNoEmail,
        notFound,
        errors,
        provider: 'brevo'
      },
      message:
        failed === 0
          ? `Broadcast delivered to ${sent} member${sent === 1 ? '' : 's'} via Brevo.`
          : `Broadcast finished: ${sent} sent, ${failed} failed. Check the error list before retrying.`
    });
  } catch (err) {
    return errorResult(err);
  }
};
