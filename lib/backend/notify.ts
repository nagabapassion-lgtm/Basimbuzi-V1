/**
 * Staff notifications — emails one message to every ACTIVE staff account in
 * the given roles (e.g. treasurer alerts on new merch orders). Uses the same
 * dual-provider dispatcher as receipt/OTP email. A failure on one recipient
 * never blocks the rest nor the primary operation.
 *
 * `excludeEmails` suppresses inboxes that ALREADY receive the same event's
 * member-facing email — previously a staff member who ordered with their own
 * email got the member confirmation AND the staff alert ("the order email
 * comes twice"). The member email is the one kept for such inboxes.
 */
import { getDb } from './db';
import { sendViaAnyProvider } from './email';

export interface NotifyResult {
  recipients: number;
  sent: number;
  failed: number;
  errors: string[];
}

const isPlausibleEmail = (email: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export const notifyStaffRoles = async (
  roles: string[],
  subject: string,
  html: string,
  text: string,
  excludeEmails: string[] = []
): Promise<NotifyResult> => {
  const result: NotifyResult = { recipients: 0, sent: 0, failed: 0, errors: [] };
  const excluded = new Set(
    (excludeEmails || [])
      .map(e => String(e || '').trim().toLowerCase())
      .filter(Boolean)
  );
  try {
    const { data, error } = await getDb()
      .from('app_users')
      .select('email, name')
      .in('role', roles)
      .eq('status', 'ACTIVE');
    if (error) {
      result.errors.push(error.message);
      return result;
    }
    const seen = new Set<string>();
    for (const row of data || []) {
      const email = String(row?.email || '').trim().toLowerCase();
      if (!email || !isPlausibleEmail(email) || seen.has(email) || excluded.has(email)) continue;
      seen.add(email);
      result.recipients += 1;
      try {
        const sent = await sendViaAnyProvider({
          to: email,
          toName: String(row?.name || email.split('@')[0]),
          subject,
          html,
          text
        });
        if (sent.status === 'ok') result.sent += 1;
        else {
          result.failed += 1;
          result.errors.push(`${email}: ${sent.detail || sent.reason}`);
        }
      } catch (err) {
        result.failed += 1;
        result.errors.push(`${email}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } catch (err) {
    result.errors.push(err instanceof Error ? err.message : String(err));
  }
  return result;
};
