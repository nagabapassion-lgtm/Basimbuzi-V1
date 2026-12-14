/**
 * Vercel Edge Middleware — per-article WhatsApp/Facebook/Twitter link cards.
 *
 * When a link-preview crawler (WhatsApp is the club's main channel) fetches
 * /news/:id, it must see an OpenGraph card carrying the ARTICLE'S TOP IMAGE —
 * not the generic static index.html whose og:image is always the club logo.
 *
 * - Crawlers: we fetch the public, no-auth /api/public-site JSON on the same
 *   deployment, find the article by id, and answer with a minimal standalone
 *   HTML card (og:image = cover image). No Supabase client or env vars needed
 *   here, so the Edge bundle stays tiny.
 * - Humans: we just pass the request through — the normal vercel.json rewrite
 *   serves the SPA exactly as before.
 *
 * Any error degrades gracefully to the pass-through (static logo card).
 */
import { buildNewsShareCardHtml, extractNewsIdFromPath, LINK_PREVIEW_BOT_REGEX } from './lib/backend/newsShareCard';

export const config = {
  // Only article pages run through this middleware; /api/* subrequests skip it.
  matcher: '/news/:path*'
};

export default async function middleware(request: Request): Promise<Response> {
  const userAgent = request.headers.get('user-agent') || '';

  // Human visitors: straight through to the SPA (static index.html rewrite).
  if (!LINK_PREVIEW_BOT_REGEX.test(userAgent)) {
    return fetch(request);
  }

  const url = new URL(request.url);
  const articleId = extractNewsIdFromPath(url.pathname);
  if (!articleId) return fetch(request);

  try {
    const siteRes = await fetch(`${url.origin}/api/public-site`, {
      headers: { 'user-agent': 'scb-share-card-middleware' }
    });
    if (!siteRes.ok) return fetch(request);

    const payload = await siteRes.json();
    const content = payload?.data?.content;
    const organization = payload?.data?.organization;
    const article = (content?.news || []).find(
      (item: any) => String(item?.id) === articleId && item?.status === 'PUBLISHED'
    );
    // Unknown or DRAFT article: default static card (logo) via pass-through.
    if (!article) return fetch(request);

    const html = buildNewsShareCardHtml({
      origin: url.origin,
      article,
      clubName: organization?.organizationName || 'SC Basimbuzi',
      logoUrl: organization?.logoUrl
    });

    return new Response(html, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        // Short edge cache: WhatsApp hits the link repeatedly during sharing.
        'cache-control': 'public, s-maxage=300, stale-while-revalidate=600'
      }
    });
  } catch {
    // Graceful degradation: normal SPA response (static logo og:image).
    return fetch(request);
  }
}
