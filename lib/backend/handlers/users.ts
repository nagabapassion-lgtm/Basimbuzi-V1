import crypto from 'crypto';
import { getDb } from '../db';
import { requireStaff } from '../auth';
import { resolveUserPermissions } from '../permissions';
import { EMAIL_REGEX, SYSTEM_OWNER_EMAIL, logAudit } from '../store';
import { mapUserRow } from '../map';
import { fail, ok, errorResult } from '../types';
import type { HandlerCtx, HandlerResult } from '../types';
import { findAuthUserByEmail } from './auth';
import { describeEmailFailure, isEmailEnabled, sendStaffInviteEmail } from '../email';
import {
  generateInviteToken,
  hashInviteToken,
  inviteExpiryIso,
  inviteLinkUrl,
  isInviteUsable,
  INVITE_TTL_HOURS,
  roleLabel,
  validateInvitePassword
} from '../invite-logic';

const ALLOWED_ROLES = new Set([
  'OWNER',
  'ADMIN',
  'ISSUER',
  'MEDIA',
  'TREASURER',
  'PROCUREMENT',
  'SECRETARY',
  'PRESIDENT',
  'VICE_PRESIDENT',
  'SPORTS_DIRECTOR'
]);
const ALLOWED_STATUSES = new Set(['ACTIVE', 'INACTIVE']);

const sanitizeUser = (u: any) => {
  if (!u || typeof u !== 'object') return null;
  const email = String(u.email || '').trim().toLowerCase();
  if (!EMAIL_REGEX.test(email) || email.length > 100) return null;
  const name = String(u.name || email.split('@')[0]).trim().slice(0, 100);
  let role = String(u.role || 'ADMIN').trim().toUpperCase();
  if (!ALLOWED_ROLES.has(role)) role = 'ADMIN';
  if (email === SYSTEM_OWNER_EMAIL) role = 'OWNER';
  let status = String(u.status || 'ACTIVE').trim().toUpperCase();
  if (!ALLOWED_STATUSES.has(status)) status = 'ACTIVE';
  if (email === SYSTEM_OWNER_EMAIL) status = 'ACTIVE';
  const password = u.password !== undefined ? String(u.password).trim() : undefined;
  const permissions = u.permissions && typeof u.permissions === 'object' ? u.permissions : null;
  return { name, email, role, status, password, permissions, createdAt: u.createdAt };
};

const upsertAuthUserWithPassword = async (
  email: string,
  password: string
): Promise<{ id: string; created: boolean }> => {
  const existing = await findAuthUserByEmail(email);
  if (existing) {
    const { error } = await getDb().auth.admin.updateUserById(existing.id, {
      password,
      email_confirm: true
    });
    if (error) throw new Error(error.message);
    return { id: existing.id, created: false };
  }
  const { data, error } = await getDb().auth.admin.createUser({
    email,
    password,
    email_confirm: true
  });
  if (error || !data?.user) throw new Error(error?.message || 'Could not create staff auth user');
  return { id: data.user.id, created: true };
};

// GET /api/users
export const listUsers = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;

    const { data, error } = await getDb()
      .from('app_users')
      .select('id, name, email, role, status, permissions, created_at')
      .order('created_at', { ascending: true });
    if (error) throw new Error(error.message);

    return ok({ success: true, data: (data || []).map(mapUserRow) });
  } catch (err) {
    return errorResult(err);
  }
};

// POST /api/users — upsert one ({user}) or many ({users})
export const upsertUsers = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    const operator = auth.user;
    if (!(operator.role === 'OWNER' || operator.permissions.canManageUsers)) {
      return fail(403, {
        success: false,
        error: 'ACCESS DENIED: Managing staff accounts requires the canManageUsers permission.'
      });
    }

    const incoming: any[] = Array.isArray(ctx.body?.users)
      ? ctx.body.users
      : ctx.body?.user
        ? [ctx.body.user]
        : [];
    if (incoming.length === 0) {
      return fail(400, { success: false, error: 'Invalid user payload' });
    }
    if (incoming.length > 50) {
      return fail(400, { success: false, error: 'Exceeded maximum permitted users (50)' });
    }

    const { data: existingRows } = await getDb()
      .from('app_users')
      .select('id, email, role, status, created_at');
    const existingByEmail = new Map<string, any>();
    for (const row of existingRows || []) {
      existingByEmail.set(String(row.email || '').toLowerCase(), row);
    }

    const saved: any[] = [];
    let lastInvite: InviteOutcome | null = null;
    for (const raw of incoming) {
      const sanitized = sanitizeUser(raw);
      if (!sanitized) {
        return fail(400, { success: false, error: 'Invalid user payload' });
      }
      const existing = existingByEmail.get(sanitized.email);
      let authUserId = existing?.id;

      if (sanitized.password) {
        const res = await upsertAuthUserWithPassword(sanitized.email, sanitized.password);
        authUserId = res.id;
      } else if (!authUserId) {
        // New user with no password yet: create a locked auth identity (random
        // password nobody knows) so the app_users FK holds. The staff member
        // then sets their OWN password through the emailed invite link below —
        // the owner never chooses or sees a password.
        const res = await upsertAuthUserWithPassword(
          sanitized.email,
          crypto.randomBytes(24).toString('base64url')
        );
        authUserId = res.id;
      }

      // OWNER accounts cannot be demoted or deactivated through this route.
      const prevRole = String(existing?.role || '').toUpperCase();
      let role = sanitized.role;
      let status = sanitized.status;
      if (existing && prevRole === 'OWNER') {
        role = 'OWNER';
        status = 'ACTIVE';
      }

      const row = {
        id: authUserId,
        email: sanitized.email,
        name: sanitized.name,
        role,
        status,
        permissions: sanitized.permissions,
        created_at: existing?.created_at || sanitized.createdAt || new Date().toISOString()
      };
      const { data, error } = await getDb()
        .from('app_users')
        .upsert(row, { onConflict: 'email' })
        .select()
        .single();
      if (error) throw new Error(error.message);
      saved.push(mapUserRow(data));

      await logAudit({
        user: operator.name,
        userEmail: operator.email,
        action: existing ? 'EDIT_USER' : 'ADD_ADMIN',
        description: `${operator.name} ${existing ? 'updated' : 'added'} staff account ${sanitized.email} (${role}/${status}).`
      });

      // Auto-invite: when a brand-new account is added WITHOUT a password
      // (single-user saves only — bulk imports never mass-email), email the
      // staff member a link to choose their own password.
      if (!existing && !sanitized.password && !Array.isArray(ctx.body?.users)) {
        lastInvite = await createInviteAndEmail({
          email: sanitized.email,
          name: sanitized.name,
          role,
          operatorName: operator.name,
          operatorEmail: operator.email,
          reset: false
        });
      }
    }

    const dataPayload: any = Array.isArray(ctx.body?.users) ? saved : saved[0];
    if (lastInvite) {
      return ok({
        success: true,
        data: dataPayload,
        invite: {
          emailSent: lastInvite.emailSent,
          emailError: lastInvite.emailError,
          inviteUrl: lastInvite.link,
          expiresHours: INVITE_TTL_HOURS
        },
        message: lastInvite.emailSent
          ? `Staff member saved. An invitation email with a set-password link was sent to ${lastInvite.email}.`
          : `Staff member saved. Email sending failed (${lastInvite.emailError}) — copy the setup link below and send it to them.`
      });
    }
    return ok({ success: true, data: dataPayload });
  } catch (err) {
    return errorResult(err);
  }
};

// PATCH /api/users {email, status}
export const patchUserStatus = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    const operator = auth.user;
    if (!(operator.role === 'OWNER' || operator.permissions.canManageUsers)) {
      return fail(403, {
        success: false,
        error: 'ACCESS DENIED: Managing staff accounts requires the canManageUsers permission.'
      });
    }

    const email = String(ctx.body?.email || '').trim().toLowerCase();
    const status = String(ctx.body?.status || '').trim().toUpperCase();
    if (!email || !ALLOWED_STATUSES.has(status)) {
      return fail(400, { success: false, error: 'Email and a valid status are required.' });
    }

    const { data: row } = await getDb()
      .from('app_users')
      .select('id, email, role, status')
      .eq('email', email)
      .maybeSingle();
    if (!row) {
      return fail(404, { success: false, error: 'User not found' });
    }
    if (String(row.role || '').toUpperCase() === 'OWNER' && status !== 'ACTIVE') {
      return fail(403, { success: false, error: 'The system owner account cannot be deactivated.' });
    }

    const { error } = await getDb().from('app_users').update({ status }).eq('email', email);
    if (error) throw new Error(error.message);

    await logAudit({
      user: operator.name,
      userEmail: operator.email,
      action: status === 'ACTIVE' ? 'ACTIVATE_ADMIN' : 'DEACTIVATE_ADMIN',
      description: `${operator.name} set ${email} to ${status}.`
    });

    return ok({ success: true });
  } catch (err) {
    return errorResult(err);
  }
};

// DELETE /api/users?email=...
export const deleteUser = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    const operator = auth.user;
    if (!(operator.role === 'OWNER' || operator.permissions.canManageUsers)) {
      return fail(403, {
        success: false,
        error: 'ACCESS DENIED: Managing staff accounts requires the canManageUsers permission.'
      });
    }

    const email = String(ctx.query.email || '').trim().toLowerCase();
    if (!email) {
      return fail(400, { success: false, error: 'Email query parameter is required.' });
    }

    const { data: row } = await getDb()
      .from('app_users')
      .select('id, email, role, name')
      .eq('email', email)
      .maybeSingle();
    if (!row) {
      return fail(404, { success: false, error: 'User not found' });
    }
    if (String(row.role || '').toUpperCase() === 'OWNER') {
      return fail(403, { success: false, error: 'The system owner account cannot be deleted.' });
    }

    const { error } = await getDb().from('app_users').delete().eq('email', email);
    if (error) throw new Error(error.message);

    if (row.id) {
      const { error: authErr } = await getDb().auth.admin.deleteUser(String(row.id));
      if (authErr) {
        await logAudit({
          user: operator.name,
          userEmail: operator.email,
          action: 'REMOVE_ADMIN',
          description: `${operator.name} removed ${email} from app_users but the auth user delete failed: ${authErr.message}`
        });
      }
    }

    await logAudit({
      user: operator.name,
      userEmail: operator.email,
      action: 'REMOVE_ADMIN',
      description: `${operator.name} removed staff account ${email}.`
    });

    return ok({ success: true });
  } catch (err) {
    return errorResult(err);
  }
};

// POST /api/users/password {email, password}
export const setUserPassword = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    const operator = auth.user;

    const email = String(ctx.body?.email || '').trim().toLowerCase();
    const password = ctx.body?.password !== undefined ? String(ctx.body.password).trim() : '';
    if (!email || !password) {
      return fail(400, { success: false, error: 'Email and password are required' });
    }
    if (password.length < 4) {
      return fail(400, { success: false, error: 'Password must be at least 4 characters' });
    }
    const isSelf = operator.email === email;
    if (!(operator.role === 'OWNER' || operator.permissions.canManageUsers || isSelf)) {
      return fail(403, {
        success: false,
        error: 'ACCESS DENIED: You can only change your own password.'
      });
    }

    const { id } = await upsertAuthUserWithPassword(email, password);

    const { data: existingRow } = await getDb()
      .from('app_users')
      .select('created_at, role')
      .eq('email', email)
      .maybeSingle();
    if (!existingRow) {
      await getDb().from('app_users').upsert(
        {
          id,
          email,
          name: email.split('@')[0],
          role: email === SYSTEM_OWNER_EMAIL ? 'OWNER' : 'ADMIN',
          status: 'ACTIVE',
          permissions: null,
          created_at: new Date().toISOString()
        },
        { onConflict: 'email' }
      );
    }

    await logAudit({
      user: operator.name,
      userEmail: operator.email,
      action: 'EDIT_PERMISSIONS',
      description: `${operator.name} updated the password for ${email}${isSelf ? ' (self)' : ''}.`
    });

    const { data: userRow } = await getDb()
      .from('app_users')
      .select('id, name, email, role, status, permissions, created_at')
      .eq('email', email)
      .maybeSingle();

    return ok({
      success: true,
      message: 'Password updated successfully',
      user: userRow ? mapUserRow(userRow) : undefined
    });
  } catch (err) {
    return errorResult(err);
  }
};

// ---------------------------------------------------------------------------
// STAFF INVITE / SELF-SET PASSWORD (2026-12-07)
//
// The owner adds staff by name + email + role only — no password is chosen or
// seen by the club. The staff member receives a single-use set-password link
// (emailed through the crest-branded dual-provider system; the API response
// also carries the link as a copyable fallback). The token is stored hashed
// (SHA-256), expires after INVITE_TTL_HOURS and is invalidated by any newer
// invite for the same email. Same flow doubles as password reset.
// ---------------------------------------------------------------------------

export interface InviteOutcome {
  email: string;
  link: string;
  emailSent: boolean;
  emailError: string;
}

const createInviteAndEmail = async (opts: {
  email: string;
  name: string;
  role: string;
  operatorName: string;
  operatorEmail: string;
  reset: boolean;
}): Promise<InviteOutcome> => {
  const token = generateInviteToken();
  const tokenHash = hashInviteToken(token);
  const expiresAt = inviteExpiryIso();

  // Only ONE active link per staff email: drop any previous ones.
  await getDb().from('user_invites').delete().eq('email', opts.email);
  const { error } = await getDb().from('user_invites').insert({
    email: opts.email,
    token_hash: tokenHash,
    role: opts.role,
    invited_by: opts.operatorEmail,
    expires_at: expiresAt
  });
  if (error) throw new Error(error.message);

  const link = inviteLinkUrl(token);

  // Email is best-effort: the link is ALSO returned to the admin as a
  // copyable fallback (e.g. WhatsApp) — the staff member still picks the
  // password privately on the public page.
  let emailSent = false;
  let emailError = '';
  if (isEmailEnabled()) {
    const res = await sendStaffInviteEmail(opts.email, {
      name: opts.name,
      roleLabel: roleLabel(opts.role),
      link,
      hours: INVITE_TTL_HOURS,
      reset: opts.reset
    });
    emailSent = res.status === 'ok';
    emailError = res.status === 'error' ? describeEmailFailure(res.reason) : '';
  } else {
    emailError = 'no email provider is configured';
  }

  await logAudit({
    user: opts.operatorName,
    userEmail: opts.operatorEmail,
    action: 'INVITE_SENT',
    description: `${opts.operatorName} sent a ${opts.reset ? 'password-reset' : 'set-password'} link to ${opts.email} (${roleLabel(opts.role)}); email ${emailSent ? 'sent' : `FAILED (${emailError})`}.`
  });

  return { email: opts.email, link, emailSent, emailError };
};

// POST /api/users/invite {email} — email a set-password link to a staff member
export const sendUserInvite = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    const operator = auth.user;
    if (!(operator.role === 'OWNER' || operator.permissions.canManageUsers)) {
      return fail(403, {
        success: false,
        error: 'ACCESS DENIED: Managing staff accounts requires the canManageUsers permission.'
      });
    }

    const email = String(ctx.body?.email || '').trim().toLowerCase();
    if (!email || !EMAIL_REGEX.test(email)) {
      return fail(400, { success: false, error: 'A valid staff email is required.' });
    }

    const { data: row } = await getDb()
      .from('app_users')
      .select('id, name, email, role, status')
      .eq('email', email)
      .maybeSingle();
    if (!row) {
      return fail(404, { success: false, error: 'No staff account exists for that email. Add the staff member first.' });
    }

    const outcome = await createInviteAndEmail({
      email,
      name: String(row.name || ''),
      role: String(row.role || 'ADMIN'),
      operatorName: operator.name,
      operatorEmail: operator.email,
      reset: true
    });

    return ok({
      success: true,
      invite: {
        emailSent: outcome.emailSent,
        emailError: outcome.emailError,
        inviteUrl: outcome.link,
        expiresHours: INVITE_TTL_HOURS
      },
      message: outcome.emailSent
        ? `Password link emailed to ${email}. It works once and expires in ${INVITE_TTL_HOURS} hours.`
        : `Email sending failed (${outcome.emailError}). Copy the link below and send it to ${email} yourself.`
    });
  } catch (err) {
    return errorResult(err);
  }
};

// POST /api/public/accept-invite {token, password} — the staff member sets
// their own password. No sign-in required; the single-use token IS the
// authorization (same pattern as the member claim links).
export const publicAcceptInvite = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const token = String(ctx.body?.token || '').trim();
    if (!token || token.length > 200) {
      return fail(400, { success: false, error: 'This password link is not valid. Ask the club to send a fresh one.' });
    }
    const password = validateInvitePassword(ctx.body?.password);
    if (password.status === 'error') {
      return fail(400, { success: false, error: password.error });
    }

    const tokenHash = hashInviteToken(token);
    const { data: inviteRow } = await getDb()
      .from('user_invites')
      .select('*')
      .eq('token_hash', tokenHash)
      .limit(1)
      .maybeSingle();
    if (!isInviteUsable(inviteRow)) {
      return fail(400, {
        success: false,
        error: 'This password link has already been used or has expired. Ask the club to send a new one.'
      });
    }

    const email = String(inviteRow.email || '').trim().toLowerCase();
    const { data: userRow } = await getDb()
      .from('app_users')
      .select('id, name, email, status')
      .eq('email', email)
      .maybeSingle();
    if (!userRow) {
      return fail(400, { success: false, error: 'This staff account no longer exists. Contact the club owner.' });
    }

    // Set the real password on the Supabase Auth identity (created locked when
    // the account was added). Service-key admin API — never a user session.
    await upsertAuthUserWithPassword(email, password.value);

    // Mark the token used ATOMICALLY — a concurrent double-submit loses.
    const nowIso = new Date().toISOString();
    const { data: usedRows, error: usedErr } = await getDb()
      .from('user_invites')
      .update({ used_at: nowIso })
      .eq('id', inviteRow.id)
      .is('used_at', null)
      .select('id');
    if (usedErr) throw new Error(usedErr.message);
    if (!usedRows || usedRows.length === 0) {
      return fail(409, {
        success: false,
        error: 'This password link was just used. Sign in with the password you set.'
      });
    }
    // Clean up any older links for the same staff email.
    await getDb().from('user_invites').delete().eq('email', email).neq('id', inviteRow.id);

    await logAudit({
      user: String(userRow.name || email),
      userEmail: email,
      action: 'PASSWORD_SET',
      description: `${email} set their own password via a single-use invite link.`
    });

    return ok({ success: true, message: 'Password set. You can sign in now.' });
  } catch (err) {
    return errorResult(err);
  }
};

// Kept for completeness: resolved permissions helper used by tests of this module.
export const resolvePermissionsForRole = resolveUserPermissions;
