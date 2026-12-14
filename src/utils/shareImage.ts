/**
 * Article photo sharing helpers — make sure a shared article CARRIES its top
 * image:
 *   1. Mobile (Web Share API level 2): the photo is attached as a real file
 *      straight into WhatsApp together with the pre-written message.
 *   2. Desktop / unsupported: the photo is copied to the clipboard as a PNG
 *      so the sender just pastes it (Ctrl+V) into the WhatsApp chat.
 *   3. If the browser refuses both, we still share the text (previous
 *      behaviour) — and the link preview card carries the photo anyway.
 */

/** Prefixes site-relative asset URLs (presets, /src/assets/...) with the origin. */
export const toAbsoluteMediaUrl = (rawUrl: string): string => {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean) || clean.startsWith('data:')) return clean;
  if (typeof window === 'undefined') return clean;
  return `${window.location.origin}${clean.startsWith('/') ? '' : '/'}${clean}`;
};

/** Fetches an image and converts it to a PNG blob (canvas avoids webp/taint issues). */
export const fetchImageAsPngBlob = async (url: string): Promise<Blob> => {
  const response = await fetch(url, { mode: 'cors', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error(`Image fetch failed (${response.status})`);
  const blob = await response.blob();
  if (blob.type === 'image/png') return blob;

  const bitmapUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = bitmapUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(img, 0, 0);
    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('PNG encode failed');
    return png;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
};

/**
 * Best-effort: copies the article's top photo to the clipboard as PNG.
 * Returns true when the image really landed on the clipboard.
 */
export const copyArticleImageToClipboard = async (rawUrl: string): Promise<boolean> => {
  if (typeof navigator === 'undefined' || !navigator.clipboard || !('write' in navigator.clipboard)) {
    return false;
  }
  try {
    const absolute = toAbsoluteMediaUrl(rawUrl);
    if (!absolute) return false;
    const pngBlob = await fetchImageAsPngBlob(absolute);
    const item = new ClipboardItem({ 'image/png': pngBlob });
    await navigator.clipboard.write([item]);
    return true;
  } catch {
    return false;
  }
};

/**
 * Shares the article with its top photo. Returns 'shared' when the photo was
 * attached via the Web Share sheet, 'copied' when the photo was put on the
 * clipboard (caller then opens WhatsApp for pasting), or 'text' when only
 * the message could be delivered.
 */
export const shareArticleWithTopImage = async (
  rawUrl: string,
  shareData: { title: string; text: string; url?: string }
): Promise<'shared' | 'copied' | 'cancelled' | 'text'> => {
  const absolute = toAbsoluteMediaUrl(rawUrl);

  // Path 1: native share sheet with the image file attached (mobile).
  if (absolute && typeof navigator !== 'undefined' && 'share' in navigator) {
    try {
      const blob = await fetchImageAsPngBlob(absolute);
      const file = new File([blob], 'article-photo.png', { type: 'image/png' });
      const canShareFiles =
        typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
      if (canShareFiles) {
        await navigator.share({ ...shareData, files: [file] });
        return 'shared';
      }
    } catch (err) {
      // User closed the share sheet — nothing was shared, do not fall through.
      if (err instanceof Error && err.name === 'AbortError') return 'cancelled';
      // Otherwise continue to the clipboard fallback below.
    }
  }

  // Path 2: copy photo to clipboard, then open the WhatsApp chat.
  if (absolute && (await copyArticleImageToClipboard(absolute))) {
    return 'copied';
  }

  return 'text';
};
