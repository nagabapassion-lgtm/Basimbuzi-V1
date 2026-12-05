/**
 * Club Documents handlers (Phase D) — meeting minutes, contracts, policies,
 * finance records. Private storage bucket + short-lived signed URLs.
 * Write access: canManageDocuments (secretary / owner / admin).
 * Read access: secretary, president, vice president, owner, admin (or the
 * matching permission flags) — the general secretary owns record-keeping.
 */
import { getDb } from '../db';
import { requireStaff } from '../auth';
import { uploadPrivateFile, getPrivateFileUrl, BUCKET_DOCUMENTS } from '../storage';
import { logAudit, nextReceiptNumber, nowDateStr } from '../store';
import { fail, ok, errorResult, getParam } from '../types';
import type { HandlerCtx, HandlerResult, StaffUser } from '../types';

const DOC_CATEGORIES = new Set(['MINUTES', 'CONTRACT', 'POLICY', 'FINANCE', 'OTHER']);

const canReadDocuments = (user: StaffUser): boolean =>
  ['OWNER', 'ADMIN', 'SECRETARY', 'PRESIDENT', 'VICE_PRESIDENT'].includes(user.role) ||
  user.permissions.canManageDocuments === true ||
  user.permissions.canViewExecSummary === true;

const canWriteDocuments = (user: StaffUser): boolean =>
  ['OWNER', 'ADMIN'].includes(user.role) || user.permissions.canManageDocuments === true;

const mapDocRow = (row: any) => ({
  id: String(row.id || ''),
  title: String(row.title || ''),
  category: String(row.category || 'OTHER'),
  meetingDate: String(row.meeting_date || ''),
  fileName: String(row.file_name || ''),
  fileSize: Math.max(0, Number(row.file_size) || 0),
  notes: String(row.notes || ''),
  uploadedBy: String(row.uploaded_by || ''),
  uploadedAt: String(row.uploaded_at || '')
});

// GET /api/admin/documents
export const listDocuments = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    if (!canReadDocuments(auth.user)) {
      return fail(403, {
        success: false,
        error: 'ACCESS DENIED: Club Documents is limited to the general secretary, president, vice president and administrators.'
      });
    }
    const { data, error } = await getDb()
      .from('club_documents')
      .select('*')
      .is('deleted_at', null)
      .order('uploaded_at', { ascending: false })
      .limit(1000);
    if (error) throw new Error(error.message);
    const docs = (data || []).map(mapDocRow);
    const counts: Record<string, number> = {};
    for (const d of docs) counts[d.category] = (counts[d.category] || 0) + 1;
    return ok({
      success: true,
      data: {
        documents: docs,
        categoryCounts: counts,
        canManage: canWriteDocuments(auth.user)
      }
    });
  } catch (err) {
    return errorResult(err);
  }
};

// POST /api/admin/documents {title, category, meetingDate, notes, dataUrl, fileName}
export const uploadDocument = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    const user = auth.user;
    if (!canWriteDocuments(user)) {
      return fail(403, {
        success: false,
        error: 'ACCESS DENIED: Uploading club documents requires the general secretary (or an administrator).'
      });
    }
    const title = String(ctx.body?.title || '').trim().slice(0, 160);
    if (title.length < 2) return fail(400, { success: false, error: 'Enter a document title.' });
    const category = DOC_CATEGORIES.has(String(ctx.body?.category || '')) ? String(ctx.body.category) : 'OTHER';
    const meetingDate = String(ctx.body?.meetingDate || '').trim().slice(0, 10);
    if (meetingDate && !/^\d{4}-\d{2}-\d{2}$/.test(meetingDate)) {
      return fail(400, { success: false, error: 'Meeting date must be YYYY-MM-DD (or left blank).' });
    }
    const notes = String(ctx.body?.notes || '').trim().slice(0, 500);

    const upload = await uploadPrivateFile(BUCKET_DOCUMENTS, 'docs', ctx.body?.dataUrl);
    if (!upload.ok) return fail(400, { success: false, error: upload.error });

    const year = nowDateStr().slice(0, 4);
    const docId = await nextReceiptNumber(`DOC-${year}`);
    const fileName = String(ctx.body?.fileName || `${docId}.${upload.ext}`).trim().slice(0, 160);
    const nowIso = new Date().toISOString();
    const row = {
      id: docId,
      title,
      category,
      meeting_date: meetingDate,
      file_path: upload.path,
      file_name: fileName,
      file_size: upload.size || 0,
      notes,
      uploaded_by: user.email,
      uploaded_at: nowIso,
      deleted_at: null
    };
    const { error: insErr } = await getDb().from('club_documents').insert(row);
    if (insErr) throw new Error(insErr.message);

    await logAudit({
      user: user.name,
      userEmail: user.email,
      action: 'DOC_UPLOADED',
      receiptNumber: docId,
      description: `${user.name} uploaded club document ${docId} (${category}): ${title}.`
    });

    return ok({
      success: true,
      data: mapDocRow(row),
      message: `Document ${docId} uploaded.`
    });
  } catch (err) {
    return errorResult(err);
  }
};

// POST /api/admin/documents/:id/delete (soft delete, undo-able by re-upload)
export const deleteDocument = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    const user = auth.user;
    if (!canWriteDocuments(user)) {
      return fail(403, {
        success: false,
        error: 'ACCESS DENIED: Deleting club documents requires the general secretary (or an administrator).'
      });
    }
    const docId = getParam(ctx, 'id').trim();
    const { data: updated, error } = await getDb()
      .from('club_documents')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', docId)
      .is('deleted_at', null)
      .select()
      .single();
    if (error || !updated) return fail(404, { success: false, error: 'Document not found (or already deleted).' });

    await logAudit({
      user: user.name,
      userEmail: user.email,
      action: 'DOC_DELETED',
      receiptNumber: docId,
      description: `${user.name} deleted club document ${docId} (${String(updated.title || '')}).`
    });
    return ok({ success: true, message: `Document ${docId} removed from the list.` });
  } catch (err) {
    return errorResult(err);
  }
};

// GET /api/admin/documents/:id/file → {url} (5-min signed URL)
export const documentFileUrl = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    if (!canReadDocuments(auth.user)) {
      return fail(403, { success: false, error: 'ACCESS DENIED: You cannot open club documents.' });
    }
    const docId = getParam(ctx, 'id').trim();
    const { data: row } = await getDb()
      .from('club_documents')
      .select('*')
      .eq('id', docId)
      .is('deleted_at', null)
      .maybeSingle();
    if (!row) return fail(404, { success: false, error: 'Document not found.' });
    const url = await getPrivateFileUrl(BUCKET_DOCUMENTS, String(row.file_path), 300);
    if (!url) return fail(502, { success: false, error: 'Could not create a secure download link. Try again shortly.' });
    await logAudit({
      user: auth.user.name,
      userEmail: auth.user.email,
      action: 'DOC_DOWNLOADED',
      receiptNumber: docId,
      description: `${auth.user.name} opened club document ${docId} (${String(row.title || '')}).`
    });
    return ok({ success: true, data: { url, fileName: String(row.file_name || docId) } });
  } catch (err) {
    return errorResult(err);
  }
};
