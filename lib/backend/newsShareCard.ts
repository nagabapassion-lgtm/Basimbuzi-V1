/**
 * News article share-card helpers — shared by:
 *   - server.ts (dev/local OG injection for /news/:id)
 *   - middleware.ts (Vercel Edge Middleware: WhatsApp/Facebook/Twitter crawler
 *     gets a per-article OpenGraph card so the SHARED LINK carries the
 *     article's TOP IMAGE instead of the generic club logo).
 *
 * Pure string/url logic only: no Supabase import, no fs — safe to bundle in
 * the Edge runtime and into dist/server.cjs.
 */

/** Crawlers that render link previews (WhatsApp is the primary one for the club). */
export const LINK_PREVIEW_BOT_REGEX =
  /whatsapp|telegrambot|facebookexternalhit|facebot|twitterbot|slackbot|discordbot|applebot|linkedinbot|embedly|quora\s?link\s?preview|pinterest|vkshare/i;

/**
 * Stable, hashed-name-free public paths for the four club preset photos.
 * The real files live in `public/presets/*.webp` (copied from
 * src/assets/images) so BOTH dev (Vite public dir) and production (Vercel
 * static layer) can serve them at the same absolute URL — link-preview
 * crawlers need a stable https URL, not a Vite-hashed bundle path.
 */
export const PRESET_SHARE_PATHS: Record<string, string> = {
  'preset:hero': '/presets/hero.webp',
  'preset:matchday': '/presets/matchday.webp',
  'preset:supporters': '/presets/supporters.webp',
  'preset:jersey': '/presets/jersey.webp'
};

/** Legacy seeded articles reference /src/assets/images/... — map by file base. */
const LEGACY_ASSET_SHARE_PATHS: Array<{ match: string; path: string }> = [
  { match: 'hero_club_pitch', path: '/presets/hero.webp' },
  { match: 'news_matchday_action', path: '/presets/matchday.webp' },
  { match: 'news_community_supporters', path: '/presets/supporters.webp' },
  { match: 'merch_home_jersey', path: '/presets/jersey.webp' }
];

/**
 * Resolves a stored article image reference to an ABSOLUTE https URL that a
 * link-preview crawler can fetch. Falls back to the club logo when the value
 * is not recognisable.
 */
export const resolveShareImageUrl = (origin: string, raw: unknown): string => {
  const cleanOrigin = (origin || '').replace(/\/+$/, '');
  const val = String(raw || '').trim();
  const logo = `${cleanOrigin}/logo.png`;

  if (!val) return logo;

  // Preset key -> stable /presets/ path.
  if (PRESET_SHARE_PATHS[val]) return `${cleanOrigin}${PRESET_SHARE_PATHS[val]}`;

  // Absolute URL (Supabase storage uploads land here): use as-is.
  if (/^https?:\/\//i.test(val)) return val;

  // Legacy /src/assets/... paths -> stable preset path.
  if (val.startsWith('/src/assets/images/')) {
    for (const entry of LEGACY_ASSET_SHARE_PATHS) {
      if (val.includes(entry.match)) return `${cleanOrigin}${entry.path}`;
    }
  }

  // Any other site-relative path (e.g. /uploads/...) — best effort.
  if (val.startsWith('/') && !val.startsWith('//')) {
    if (/\.(png|jpe?g|webp|gif)$/i.test(val)) return `${cleanOrigin}${val}`;
    return logo;
  }

  return logo;
};

/** Extracts the article id from a /news/:id path, or '' when not a match. */
export const extractNewsIdFromPath = (pathname: string): string => {
  const match = String(pathname || '').match(/^\/news\/([^/?#]+)$/i);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
};

const escapeHtml = (text: string): string =>
  String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export interface NewsShareCardArticle {
  id: string;
  title: string;
  category: string;
  summary: string;
  coverImage?: string;
  extraImages?: string[];
  author?: string;
  publishedAt?: string;
}

export interface NewsShareCardInput {
  origin: string;
  article: NewsShareCardArticle;
  clubName?: string;
  logoUrl?: string;
}

/**
 * Minimal standalone HTML document for link-preview crawlers. It carries the
 * article's TOP image as og:image / twitter:image and immediately forwards
 * human visitors (meta refresh) to the real SPA route — crawlers do not
 * follow it, they only read the OG tags.
 */
export const buildNewsShareCardHtml = ({ origin, article, clubName, logoUrl }: NewsShareCardInput): string => {
  const cleanOrigin = (origin || '').replace(/\/+$/, '');
  const club = escapeHtml(clubName || 'SC Basimbuzi');
  const title = escapeHtml(`${article.title} — ${club}`);
  const description = escapeHtml(
    `${article.summary || article.title}${article.author ? ` · By ${article.author}` : ''}`.slice(0, 300)
  );
  // Top image = coverImage (slot 1). extraImages[0] etc. are slideshow slots.
  const imageUrl = resolveShareImageUrl(cleanOrigin, article.coverImage);
  const articleUrl = `${cleanOrigin}/news/${encodeURIComponent(article.id)}`;
  const logo = resolveShareImageUrl(cleanOrigin, logoUrl);
  // Humans who accidentally receive this card are sent back to the SPA WITH
  // ?from=card: the vercel.json bot rewrite carries a "missing: from=card"
  // condition, so the redirect cannot re-enter the card and loop.
  const target = `/news/${encodeURIComponent(article.id)}?from=card`;
  const category = escapeHtml(article.category || 'Club News');
  const author = escapeHtml(article.author || club);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>
    <meta name="description" content="${description}" />
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="${club}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:url" content="${articleUrl}" />
    <link rel="canonical" href="${articleUrl}" />
    <meta property="og:image" content="${imageUrl}" />
    <meta property="og:image:secure_url" content="${imageUrl}" />
    <meta property="og:image:alt" content="${escapeHtml(article.title)}" />
    <meta property="article:section" content="${category}" />
    <meta property="article:author" content="${author}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${imageUrl}" />
    <meta name="twitter:image:src" content="${imageUrl}" />
    <link rel="image_src" href="${imageUrl}" />
    <meta name="thumbnail" content="${imageUrl}" />
    <meta http-equiv="refresh" content="0;url=${target}" />
  </head>
  <body>
    <p><a href="${target}">${escapeHtml(article.title)}</a></p>
    <p>${description}</p>
    <p><img src="${imageUrl}" alt="${escapeHtml(article.title)}" /></p>
    <noscript><p>Opening ${escapeHtml(article.title)}…</p></noscript>
    <script>window.location.replace(${JSON.stringify(target)});</script>
    <!-- fallback logo: ${logo} -->
  </body>
</html>`;
};
