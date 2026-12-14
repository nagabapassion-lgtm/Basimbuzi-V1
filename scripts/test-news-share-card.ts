/**
 * Local verification of the news share-card helpers (no DB needed).
 * Run: npx tsx scripts/test-news-share-card.ts
 */
import {
  buildNewsShareCardHtml,
  extractNewsIdFromPath,
  resolveShareImageUrl,
  LINK_PREVIEW_BOT_REGEX
} from '../lib/backend/newsShareCard';

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
  const pass = actual === expected;
  if (!pass) failures += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : ` — got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`}`);
};

const origin = 'https://www.scbasimbuzi.site';

// 1. Article id extraction
check('extract /news/news-1', extractNewsIdFromPath('/news/news-1'), 'news-1');
check('extract encoded id', extractNewsIdFromPath('/news/my%20post'), 'my post');
check('reject /news list page', extractNewsIdFromPath('/news'), '');
check('reject other paths', extractNewsIdFromPath('/about'), '');

// 2. Image resolution
check('preset matchday', resolveShareImageUrl(origin, 'preset:matchday'), `${origin}/presets/matchday.webp`);
check('preset hero', resolveShareImageUrl(origin, 'preset:hero'), `${origin}/presets/hero.webp`);
check('legacy src asset', resolveShareImageUrl(origin, '/src/assets/images/news_matchday_action_1795277903178.jpg'), `${origin}/presets/matchday.webp`);
check('absolute supabase url', resolveShareImageUrl(origin, 'https://oyuzefarbssrezozenhd.supabase.co/storage/v1/object/public/site-media/club-1.jpg'), 'https://oyuzefarbssrezozenhd.supabase.co/storage/v1/object/public/site-media/club-1.jpg');
check('site-relative upload', resolveShareImageUrl(origin, '/uploads/photo.jpg'), `${origin}/uploads/photo.jpg`);
check('empty -> logo', resolveShareImageUrl(origin, ''), `${origin}/logo.png`);
check('garbage -> logo', resolveShareImageUrl(origin, 'not a url'), `${origin}/logo.png`);

// 3. Bot detection
check('whatsapp ua detected', LINK_PREVIEW_BOT_REGEX.test('WhatsApp/2.23.24.14 A'), true);
check('facebook ua detected', LINK_PREVIEW_BOT_REGEX.test('facebookexternalhit/1.1'), true);
check('human chrome ua ignored', LINK_PREVIEW_BOT_REGEX.test('Mozilla/5.0 (Windows NT 10.0) Chrome/120.0'), false);

// 4. Card HTML carries the top image
const article = {
  id: 'news-1',
  title: 'First Team Opens With 3-1 Win',
  category: 'Match Report',
  summary: 'A disciplined second-half display <sealed> the win.',
  coverImage: 'preset:matchday',
  extraImages: ['https://oyuzefarbssrezozenhd.supabase.co/storage/v1/object/public/site-media/club-2.jpg'],
  author: 'Media Desk',
  status: 'PUBLISHED'
};
const html = buildNewsShareCardHtml({ origin, article, clubName: 'SC Basimbuzi' });
check('card og:image is top image', /property="og:image" content="https:\/\/www\.scbasimbuzi\.site\/presets\/matchday\.webp"/.test(html), true);
check('card twitter:image', /name="twitter:image" content="https:\/\/www\.scbasimbuzi\.site\/presets\/matchday\.webp"/.test(html), true);
check('card escapes html in summary', html.includes('A disciplined second-half display &lt;sealed&gt; the win.'), true);
check('card title contains club', /content="First Team Opens With 3-1 Win — SC Basimbuzi"/.test(html), true);
check('card og:type article', /property="og:type" content="article"/.test(html), true);
check('card meta refresh target has loop guard', /http-equiv="refresh" content="0;url=\/news\/news-1\?from=card"/.test(html), true);
check('card og:url stays canonical (no from param)', /property="og:url" content="https:\/\/www\.scbasimbuzi\.site\/news\/news-1"/.test(html), true);
check('card canonical link matches og:url', /rel="canonical" href="https:\/\/www\.scbasimbuzi\.site\/news\/news-1"/.test(html), true);
check('card does NOT leak extra image', !html.includes('club-2.jpg'), true);

// 5. Extra images are never used for the share card (top image only)
const uploadArticle = { ...article, coverImage: 'https://example.com/top-photo.webp' };
const html2 = buildNewsShareCardHtml({ origin, article: uploadArticle });
check('uploaded cover used as og:image', /property="og:image" content="https:\/\/example\.com\/top-photo\.webp"/.test(html2), true);

// 6. Generic card (unknown article / DB failure) falls back to the club logo
const html3 = buildNewsShareCardHtml({ origin, article: { id: 'news-unknown', title: 'Club News', category: 'Club News', summary: 'Read the latest stories from the club.', coverImage: '' } });
check('generic card og:image is club logo', /property="og:image" content="https:\/\/www\.scbasimbuzi\.site\/logo\.png"/.test(html3), true);

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
