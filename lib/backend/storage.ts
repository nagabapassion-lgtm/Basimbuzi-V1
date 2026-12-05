/**
 * PRIVATE Supabase Storage helpers — payment proofs, club documents, supplier
 * invoices. Buckets are private: nothing is ever served by public URL; staff
 * fetch short-lived signed URLs through authorized API routes only.
 */
import { getDb } from './db';

export const BUCKET_PROOFS = 'payment-proofs';
export const BUCKET_DOCUMENTS = 'club-documents';

const ALLOWED_MIMES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf'
};

export interface PrivateUploadResult {
  ok: boolean;
  error?: string;
  path?: string;
  size?: number;
  ext?: string;
}

/**
 * Validates + uploads a data URL into a private bucket.
 * Default cap 4 MB — keeps the request under the Vercel serverless body limit.
 */
export const uploadPrivateFile = async (
  bucket: string,
  folder: string,
  dataUrl: unknown,
  maxBytes = 4 * 1024 * 1024
): Promise<PrivateUploadResult> => {
  const value = String(dataUrl ?? '').trim();
  const match = value.match(/^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    return { ok: false, error: 'Upload a valid JPG, PNG, WEBP image or PDF file.' };
  }
  const mime = match[1].toLowerCase();
  const ext = ALLOWED_MIMES[mime];
  if (!ext) {
    return { ok: false, error: 'Only JPG, PNG, WEBP and PDF files are allowed.' };
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0) return { ok: false, error: 'The selected file is empty.' };
  if (buffer.length > maxBytes) {
    return { ok: false, error: `File must be smaller than ${Math.round(maxBytes / (1024 * 1024))} MB.` };
  }

  const safeBase = String(folder || 'file')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .slice(0, 80);
  const path = `${safeBase}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await getDb()
    .storage.from(bucket)
    .upload(path, buffer, { contentType: mime, upsert: false });
  if (error) return { ok: false, error: error.message };
  return { ok: true, path, size: buffer.length, ext };
};

/** Short-lived signed URL (default 5 minutes) for an authorized fetch. */
export const getPrivateFileUrl = async (
  bucket: string,
  path: string,
  seconds = 300
): Promise<string | null> => {
  if (!path) return null;
  try {
    const { data, error } = await getDb()
      .storage.from(bucket)
      .createSignedUrl(path, seconds);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  } catch {
    return null;
  }
};
