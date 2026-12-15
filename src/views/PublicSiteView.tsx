import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { HARDCODED_LOGO_URL } from '../assets/brandLogo';
import { resolveClubImageUrl } from '../assets/clubImages';
import {
  DEFAULT_PUBLIC_SITE_CONTENT,
  PublicOrgProfile,
  publicSiteService
} from '../services/publicSiteService';
import { ClubNewsPost, NewsCategory, PublicSiteContent } from '../types';
import { selectHomeFixture } from '../utils/fixtureSelection';
import { openWhatsAppChat } from '../utils/whatsappReceipt';
import {
  copyArticleImageToClipboard,
  fetchImageAsPngBlob,
  shareArticleWithTopImage,
  toAbsoluteMediaUrl
} from '../utils/shareImage';
import { ArticleSlideshow } from '../components/ArticleSlideshow';
import { FixturesPage } from './public/FixturesPage';
import { MerchandisePage } from './public/MerchandisePage';
import { MemberPortalPage } from './public/MemberPortalPage';
import { NewsPage } from './public/NewsPage';
import { AboutPage } from './public/AboutPage';
import { CommitteePage } from './public/CommitteePage';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Home as HomeIcon,
  Info,
  Lock,
  Menu,
  Moon,
  Newspaper,
  ShoppingBag,
  Share2,
  Sun,
  User,
  X
} from 'lucide-react';

interface PublicSiteViewProps {
  onNavigateAdmin: () => void;
}

type PublicPageRoute =
  | { page: 'home' }
  | { page: 'news' }
  | { page: 'about' }
  | { page: 'committee' }
  | { page: 'news-detail'; articleId: string }
  | { page: 'fixtures' }
  | { page: 'merchandise' }
  | { page: 'me' };

const NEWS_FILTERS: Array<'All' | NewsCategory> = [
  'All',
  'Match Report',
  'Club Notice',
  'Community',
  'Academy',
  'Transfer'
];

const getPublicRouteFromPath = (): PublicPageRoute => {
  if (typeof window === 'undefined') return { page: 'home' };
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const newsMatch = path.match(/^\/news\/([^/]+)$/i);
  if (newsMatch) {
    return { page: 'news-detail', articleId: decodeURIComponent(newsMatch[1]) };
  }
  if (/^\/news$/i.test(path)) {
    return { page: 'news' };
  }
  if (/^\/about$/i.test(path)) {
    return { page: 'about' };
  }
  if (/^\/committee$/i.test(path)) {
    return { page: 'committee' };
  }
  if (/^\/fixtures$/i.test(path)) {
    return { page: 'fixtures' };
  }
  if (/^\/merchandise$/i.test(path)) {
    return { page: 'merchandise' };
  }
  if (/^\/me$/i.test(path)) {
    return { page: 'me' };
  }
  return { page: 'home' };
};

const PUBLIC_NEWS_CAT_KEY = 'scb_public_news_category_v1';

export const PublicSiteView: React.FC<PublicSiteViewProps> = ({ onNavigateAdmin }) => {
  const { theme, toggleTheme, settings } = useApp();

  const [siteContent, setSiteContent] = useState<PublicSiteContent>(
    () => publicSiteService.getCachedPublicSite(false) || DEFAULT_PUBLIC_SITE_CONTENT
  );
  const [orgProfile, setOrgProfile] = useState<PublicOrgProfile>({
    organizationName: settings.organizationName || 'SC Basimbuzi',
    organizationEmail: settings.organizationEmail || 'sc.basimbuzi1925@gmail.com',
    organizationPhone: settings.organizationPhone || '0703643759',
    organizationAddress: settings.organizationAddress || 'Kampala, Uganda',
    logoUrl: settings.logoUrl || HARDCODED_LOGO_URL
  });
  const [isLoadingSite, setIsLoadingSite] = useState(true);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [newsCategory, setNewsCategory] = useState<'All' | NewsCategory>(() => {
    if (typeof window === 'undefined') return 'All';
    try {
      const saved = window.localStorage.getItem(PUBLIC_NEWS_CAT_KEY) as ('All' | NewsCategory) | null;
      return saved && NEWS_FILTERS.includes(saved) ? saved : 'All';
    } catch {
      return 'All';
    }
  });
  const [route, setRoute] = useState<PublicPageRoute>(() => getPublicRouteFromPath());
  const [copiedArticleId, setCopiedArticleId] = useState<string | null>(null);
  const [articleShareNote, setArticleShareNote] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(PUBLIC_NEWS_CAT_KEY, newsCategory);
    } catch {}
  }, [newsCategory]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      setIsLoadingSite(true);
      const payload = await publicSiteService.fetchPublicSite(false);
      if (mounted) {
        setSiteContent(payload.content);
        setOrgProfile(payload.organization);
        setIsLoadingSite(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Sync browser Back/Forward for public routes & secretive Ctrl/Cmd+Shift+A staff shortcut
  useEffect(() => {
    const handlePopState = () => {
      setRoute(getPublicRouteFromPath());
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        onNavigateAdmin();
      }
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onNavigateAdmin]);

  const publishedNews = useMemo(() => {
    return (siteContent.news || [])
      .filter(n => n.status === 'PUBLISHED')
      .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  }, [siteContent.news]);

  const activeArticle = useMemo(() => {
    if (route.page !== 'news-detail') return null;
    return publishedNews.find(n => n.id === route.articleId) || null;
  }, [publishedNews, route]);

  // Synchronize document title across public pages
  useEffect(() => {
    const clubName = orgProfile.organizationName || 'SC Basimbuzi';
    if (route.page === 'news-detail' && activeArticle) {
      document.title = `${activeArticle.title} | ${clubName}`;
    } else if (route.page === 'news') {
      document.title = `News | ${clubName}`;
    } else if (route.page === 'about') {
      document.title = `About & Join | ${clubName}`;
    } else if (route.page === 'committee') {
      document.title = `Executive Committee | ${clubName}`;
    } else if (route.page === 'fixtures') {
      document.title = `Fixtures & Results | ${clubName}`;
    } else if (route.page === 'merchandise') {
      document.title = `Official Merchandise | ${clubName}`;
    } else if (route.page === 'me') {
      document.title = `Me — Member Login | ${clubName}`;
    } else {
      document.title = `${clubName} — Official Club Website`;
    }
  }, [orgProfile.organizationName, route, activeArticle]);

  const filteredNews = useMemo(() => {
    if (newsCategory === 'All') return publishedNews;
    return publishedNews.filter(n => n.category === newsCategory);
  }, [publishedNews, newsCategory]);

  const homeFixtureSelection = useMemo(
    () => selectHomeFixture(siteContent.fixtures || []),
    [siteContent.fixtures]
  );
  const featuredFixture = homeFixtureSelection.fixture;
  const isUpcomingFixture = homeFixtureSelection.isUpcoming;
  const formatReadableDate = (dateStr?: string) => {
    if (!dateStr) return '';
    const parsed = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return dateStr;
    return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const navigateToPublicPath = (path: string, anchor?: string) => {
    setMobileMenuOpen(false);
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', path);
    }
    setRoute(getPublicRouteFromPath());

    if (anchor) {
      setTimeout(() => {
        const el = document.getElementById(anchor);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth' });
        } else {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }, 60);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const openArticlePage = (article: ClubNewsPost) => {
    navigateToPublicPath(`/news/${encodeURIComponent(article.id)}`);
  };

  const showArticleShareNote = (note: string) => {
    setArticleShareNote(note);
    setTimeout(() => setArticleShareNote(current => (current === note ? null : current)), 4000);
  };

  const handleCopyArticle = async (article: ClubNewsPost) => {
    const articleUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/news/${encodeURIComponent(article.id)}`
        : '';
    const text = `${article.title}\n\n${article.summary}${articleUrl ? `\n\nRead full story: ${articleUrl}` : ''}\n— ${orgProfile.organizationName}`;
    // Best-effort: put the top photo AND the text on the clipboard together,
    // so the pasted story carries the image. Falls back to text only.
    let imageCopied = false;
    try {
      if (typeof ClipboardItem === 'function' && article.coverImage) {
        const absolute = toAbsoluteMediaUrl(resolveClubImageUrl(article.coverImage, 'preset:matchday'));
        const pngBlob = await fetchImageAsPngBlob(absolute);
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': new Blob([text], { type: 'text/plain' }),
            'image/png': pngBlob
          })
        ]);
        imageCopied = true;
      }
    } catch {
      imageCopied = false;
    }
    if (!imageCopied) {
      try {
        await navigator.clipboard.writeText(text);
      } catch {}
      imageCopied = await copyArticleImageToClipboard(article.coverImage);
    }
    setCopiedArticleId(article.id);
    showArticleShareNote(
      imageCopied
        ? 'Link, summary and the top photo were copied — paste into any chat.'
        : 'Link and summary copied.'
    );
    setTimeout(() => setCopiedArticleId(null), 2000);
  };

  const handleShareArticleWhatsApp = async (article: ClubNewsPost) => {
    const articleUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/news/${encodeURIComponent(article.id)}`
        : '';
    const msgBody = `*${article.title}*\n_${article.category} · ${formatReadableDate(article.publishedAt)} · By ${article.author}_\n\n${article.summary}`;
    // The article link is added exactly ONCE: inside the text for the
    // wa.me fallback, and as the Web Share `url` field for the native share
    // sheet. Passing BOTH (text containing the URL + url field) made
    // WhatsApp render the link twice.
    const msg = `${msgBody}${articleUrl ? `\n\nRead full story: ${articleUrl}` : ''}`;
    const topImage = resolveClubImageUrl(article.coverImage, 'preset:matchday');

    // The share must carry the article's top image: attach it via the native
    // share sheet (mobile) or copy it for pasting (desktop) before opening.
    try {
      const outcome = await shareArticleWithTopImage(topImage, {
        title: `${article.title} — ${orgProfile.organizationName || 'SC Basimbuzi'}`,
        text: msgBody,
        url: articleUrl || undefined
      });
      if (outcome === 'shared') {
        showArticleShareNote('Shared with the article photo attached.');
        return;
      }
      if (outcome === 'cancelled') {
        return;
      }
      if (outcome === 'copied') {
        showArticleShareNote('Top photo copied — paste it into the WhatsApp chat.');
      }
    } catch {}
    openWhatsAppChat('', msg);
  };

  const clubName = orgProfile.organizationName || 'SC Basimbuzi';
  const clubLogo = orgProfile.logoUrl || HARDCODED_LOGO_URL;
  const homeTeamName = featuredFixture
    ? featuredFixture.isHome ? clubName : featuredFixture.opponent
    : '';
  const awayTeamName = featuredFixture
    ? featuredFixture.isHome ? featuredFixture.opponent : clubName
    : '';
  const isHomeTab =
    route.page === 'home' ||
    route.page === 'news' ||
    route.page === 'news-detail' ||
    route.page === 'fixtures';

  return (
    <div className="public-site-root min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 antialiased selection:bg-blue-700 selection:text-white transition-colors duration-200 flex flex-col">
      <header className="sticky top-0 z-40 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 min-h-16 flex flex-wrap items-center justify-between gap-x-6">
          <a
            href="/"
            onClick={e => {
              e.preventDefault();
              navigateToPublicPath('/');
            }}
            className="flex items-center gap-3 text-lg font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            <img
              src={clubLogo}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = HARDCODED_LOGO_URL;
              }}
              alt={clubName}
              className="w-8 h-8 object-contain rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-0.5 shrink-0"
            />
            <span>{clubName}</span>
          </a>

          <nav
            aria-label="Main site sections"
            className="hidden items-center gap-1 md:order-2 md:flex md:flex-1 md:justify-center"
          >
            <a
              href="/"
              onClick={e => {
                e.preventDefault();
                navigateToPublicPath('/');
              }}
              aria-current={isHomeTab ? 'page' : undefined}
              className={`px-3 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                isHomeTab
                  ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Home
            </a>
            <a
              href="/merchandise"
              onClick={e => {
                e.preventDefault();
                navigateToPublicPath('/merchandise');
              }}
              aria-current={route.page === 'merchandise' ? 'page' : undefined}
              className={`px-3 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                route.page === 'merchandise'
                  ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Merchandise
            </a>
            <a
              href="/about"
              onClick={e => {
                e.preventDefault();
                navigateToPublicPath('/about');
              }}
              aria-current={route.page === 'about' ? 'page' : undefined}
              className={`px-3 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                route.page === 'about'
                  ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              About
            </a>
          </nav>

          <div className="order-2 ml-auto flex items-center gap-2 shrink-0 md:order-3 md:ml-0 md:gap-3">
            <a
              href="/me"
              onClick={e => {
                e.preventDefault();
                navigateToPublicPath('/me');
              }}
              className={`inline-flex items-center gap-2 px-3 sm:px-4 py-2 text-xs font-semibold text-white rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                route.page === 'me'
                  ? 'bg-blue-800 dark:bg-blue-500 ring-2 ring-blue-300 dark:ring-blue-700'
                  : 'bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Member Portal</span>
            </a>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(prev => !prev)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
              className="md:hidden p-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-4 py-3 space-y-1">
            <a
              href="/news"
              onClick={e => {
                e.preventDefault();
                navigateToPublicPath('/news');
              }}
              className="block py-2.5 px-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-400"
            >
              News
            </a>
            <a
              href="/fixtures"
              onClick={e => {
                e.preventDefault();
                navigateToPublicPath('/fixtures');
              }}
              className="block py-2.5 px-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-400"
            >
              Fixtures &amp; Results
            </a>
          </div>
        )}
      </header>

      <div className="flex-1">
        {route.page === 'news' && (
          <NewsPage
            articles={filteredNews}
            isLoading={isLoadingSite}
            category={newsCategory}
            onCategoryChange={setNewsCategory}
            onOpenArticle={openArticlePage}
            formatDate={formatReadableDate}
          />
        )}

        {route.page === 'about' && (
          <AboutPage
            clubName={clubName}
            aboutTitle={siteContent.aboutTitle}
            aboutText={siteContent.aboutText}
            organization={orgProfile}
            committee={siteContent.committee || []}
            onOpenCommittee={() => navigateToPublicPath('/committee')}
          />
        )}

        {/* Standalone executive committee roster (/committee) — committee only,
            no other sections, reached from the About page leadership cards. */}
        {route.page === 'committee' && (
          <CommitteePage
            clubName={clubName}
            members={siteContent.committee || []}
            onBack={() => navigateToPublicPath('/about')}
          />
        )}

        {/* ROUTE 1: DEDICATED FIXTURES PAGE (/fixtures) */}
        {route.page === 'fixtures' && (
          <FixturesPage
            clubName={clubName}
            fixtures={siteContent.fixtures || []}
            onBackHome={() => navigateToPublicPath('/')}
            onGoJoinClub={() => navigateToPublicPath('/about#join-club', 'join-club')}
          />
        )}

        {/* ROUTE 2: DEDICATED MERCHANDISE STORE (/merchandise) */}
        {route.page === 'merchandise' && (
          <MerchandisePage
            clubName={clubName}
            clubPhone={orgProfile.organizationPhone}
            clubEmail={orgProfile.organizationEmail}
            merch={siteContent.merch || []}
            merchPaymentInfo={(siteContent as any).merchPaymentInfo || ''}
            onBackHome={() => navigateToPublicPath('/')}
          />
        )}

        {/* ROUTE 3: DEDICATED MEMBER LOGIN PORTAL (/me) */}
        {route.page === 'me' && (
          <MemberPortalPage
            clubName={clubName}
            clubEmail={orgProfile.organizationEmail}
            clubPhone={orgProfile.organizationPhone}
            onBackHome={() => navigateToPublicPath('/')}
          />
        )}

        {/* ROUTE 4: DEDICATED FULL-PAGE ARTICLE READER (/news/:id) */}
        {route.page === 'news-detail' && (
          <main className="max-w-4xl mx-auto px-4 sm:px-8 py-10 sm:py-14">
            <button
              type="button"
              onClick={() => navigateToPublicPath('/news')}
              className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline mb-8 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to All Club News</span>
            </button>

            {isLoadingSite && !activeArticle ? (
              <div className="py-16 text-center text-sm text-slate-500">Loading story...</div>
            ) : !activeArticle ? (
              <div className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 p-10 text-center space-y-3">
                <Newspaper className="w-10 h-10 text-slate-400 mx-auto" />
                <h1 className="text-xl font-bold text-slate-950 dark:text-white">Story Not Found</h1>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  This club update may have been moved or saved as a draft.
                </p>
                <button
                  type="button"
                  onClick={() => navigateToPublicPath('/news')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Return to Club News
                </button>
              </div>
            ) : (
              <article className="space-y-8">
                <header className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-blue-700 dark:text-blue-400">{activeArticle.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatReadableDate(activeArticle.publishedAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-200">
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      Published by {activeArticle.author}
                    </span>
                  </div>

                  <h1
                    className="font-extrabold tracking-tight text-slate-950 dark:text-white leading-[1.1] text-balance"
                    style={{ fontSize: 'clamp(1.85rem, 3.6vw, 3rem)' }}
                  >
                    {activeArticle.title}
                  </h1>

                  <p className="text-lg text-slate-600 dark:text-slate-300 leading-relaxed">
                    {activeArticle.summary}
                  </p>
                </header>

                {(() => {
                  const articleImages = [
                    activeArticle.coverImage,
                    ...(Array.isArray(activeArticle.extraImages) ? activeArticle.extraImages : [])
                  ]
                    .filter(Boolean)
                    .map(raw => resolveClubImageUrl(raw, 'preset:matchday'))
                    .filter((url, position, all) => all.indexOf(url) === position);
                  return <ArticleSlideshow images={articleImages} alt={activeArticle.title} />;
                })()}

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-10 space-y-6">
                  <div className="text-base sm:text-[17px] text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line max-w-3xl">
                    {activeArticle.content || activeArticle.summary}
                  </div>

                  <div className="pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleShareArticleWhatsApp(activeArticle)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Share on WhatsApp</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyArticle(activeArticle)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{copiedArticleId === activeArticle.id ? 'Link & Summary Copied' : 'Copy Story Link'}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => navigateToPublicPath('/news')}
                      className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Browse All News
                    </button>
                  </div>

                  {articleShareNote && (
                    <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-lg px-3 py-2">
                      {articleShareNote}
                    </p>
                  )}
                </div>

                {publishedNews.filter(n => n.id !== activeArticle.id).length > 0 && (
                  <section className="pt-8 border-t border-slate-200 dark:border-slate-800 space-y-5">
                    <h2 className="text-lg font-bold text-slate-950 dark:text-white">More from {clubName}</h2>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                      {publishedNews
                        .filter(n => n.id !== activeArticle.id)
                        .slice(0, 3)
                        .map(other => (
                          <article
                            key={other.id}
                            onClick={() => openArticlePage(other)}
                            className="group cursor-pointer border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                          >
                            <div className="aspect-[16/10] bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <img
                                src={resolveClubImageUrl(other.coverImage, 'preset:hero')}
                                alt={other.title}
                                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                              />
                            </div>
                            <div className="p-4 space-y-1.5">
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                <span className="font-semibold text-blue-700 dark:text-blue-400">{other.category}</span>
                                <span className="mx-1.5">·</span>
                                <span className="tabular-nums">{formatReadableDate(other.publishedAt)}</span>
                              </div>
                              <h3 className="text-sm font-bold text-slate-950 dark:text-white group-hover:text-blue-700 dark:group-hover:text-blue-400 leading-snug">
                                {other.title}
                              </h3>
                            </div>
                          </article>
                        ))}
                    </div>
                  </section>
                )}
              </article>
            )}
          </main>
        )}

        {/* ROUTE 5: HOME PAGE (/) */}
        {route.page === 'home' && (
          <main id="top">
            <section className="relative isolate overflow-hidden bg-slate-950 text-white">
              <img
                src={resolveClubImageUrl(siteContent.heroImageUrl, 'preset:hero')}
                alt={`${clubName} club photo`}
                referrerPolicy="no-referrer"
                className="absolute inset-0 -z-10 h-full w-full object-cover"
              />
              <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-slate-950/95 via-slate-950/70 to-slate-950/20" />
              <div className="relative mx-auto grid max-w-7xl grid-cols-1 items-center gap-8 px-4 py-12 sm:px-8 sm:py-16 lg:min-h-[470px] lg:grid-cols-[1.15fr_0.85fr]">
                <div>
                  <h1 className="max-w-3xl text-balance text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
                    {siteContent.heroHeadline}
                  </h1>
                </div>

                <aside className="rounded-2xl border border-white/20 bg-slate-900/45 p-4 shadow-2xl backdrop-blur-xl sm:p-5">
                  {featuredFixture ? (
                    <>
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-white">
                          {isUpcomingFixture ? 'Next fixture' : 'Latest result'} · {formatReadableDate(featuredFixture.date)}
                        </p>
                        <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${
                          isUpcomingFixture
                            ? 'border-blue-300/30 bg-blue-400/15 text-blue-200'
                            : 'border-emerald-300/30 bg-emerald-400/15 text-emerald-200'
                        }`}>
                          {isUpcomingFixture
                            ? featuredFixture.status === 'POSTPONED' ? 'Postponed' : 'Up next'
                            : 'FT'}
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                        <div className="min-w-0 text-center">
                          <span className="line-clamp-2 text-[13px] font-sans font-semibold uppercase leading-tight text-slate-200">{homeTeamName}</span>
                        </div>

                        <div className="min-w-[80px] text-center">
                          <p className="font-mono text-2xl font-extrabold tabular-nums tracking-tight text-white sm:text-3xl">
                            {isUpcomingFixture ? 'VS' : `${featuredFixture.homeScore ?? '-'} - ${featuredFixture.awayScore ?? '-'}`}
                          </p>
                          <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-300">
                            {isUpcomingFixture ? `${featuredFixture.time} EAT` : 'Full time'}
                          </p>
                        </div>

                        <div className="min-w-0 text-center">
                          <span className="line-clamp-2 text-[13px] font-sans font-semibold uppercase leading-tight text-slate-200">{awayTeamName}</span>
                        </div>
                      </div>

                    </>
                  ) : (
                    <>
                      <p className="text-xs font-bold uppercase tracking-[0.16em] text-amber-300">Matchday</p>
                      <h2 className="mt-5 text-2xl font-bold tracking-tight">Fixture updates coming soon</h2>
                      <p className="mt-2 text-sm leading-relaxed text-slate-300">Check the fixtures page for the latest results and upcoming match announcements.</p>
                    </>
                  )}
                  <a
                    href="/fixtures"
                    onClick={e => {
                      e.preventDefault();
                      navigateToPublicPath('/fixtures');
                    }}
                    className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-white transition-colors hover:text-slate-200"
                  >
                    {isUpcomingFixture ? 'All fixtures' : 'Match report & fixtures'} <ArrowRight className="h-4 w-4" />
                  </a>
                </aside>
              </div>
            </section>

            <section id="news" className="bg-white py-12 dark:bg-slate-900/40 sm:py-16">
              <div className="mx-auto max-w-7xl px-4 sm:px-8">
                <div className="mb-7 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <p className="mb-2 text-xs font-semibold text-blue-700 dark:text-blue-400">Club updates &amp; match reports</p>
                    <h2 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">Latest from {clubName}</h2>
                  </div>
                  <a
                    href="/news"
                    onClick={e => {
                      e.preventDefault();
                      navigateToPublicPath('/news');
                    }}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
                  >
                    All news <ArrowRight className="h-4 w-4" />
                  </a>
                </div>

                {isLoadingSite && publishedNews.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 py-12 text-center text-sm text-slate-500 dark:border-slate-800">Loading club news...</div>
                ) : publishedNews.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 px-6 py-12 text-center dark:border-slate-800">
                    <Newspaper className="mx-auto mb-2 h-8 w-8 text-slate-400" />
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Club stories will appear here when published.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                    {publishedNews.slice(0, 3).map(article => (
                      <a
                        key={article.id}
                        href={`/news/${encodeURIComponent(article.id)}`}
                        onClick={e => {
                          e.preventDefault();
                          openArticlePage(article);
                        }}
                        className="group overflow-hidden rounded-xl border border-slate-200 bg-white transition-colors hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-700"
                      >
                        <div className="aspect-[16/10] overflow-hidden bg-slate-200 dark:bg-slate-800">
                          <img
                            src={resolveClubImageUrl(article.coverImage, 'preset:matchday')}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        </div>
                        <div className="p-5">
                          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-semibold text-blue-700 dark:text-blue-400">{article.category}</span>
                            <span aria-hidden="true">|</span>
                            <span className="tabular-nums">{formatReadableDate(article.publishedAt)}</span>
                          </div>
                          <h3 className="text-base font-bold leading-snug text-slate-950 transition-colors group-hover:text-blue-700 dark:text-white dark:group-hover:text-blue-400">{article.title}</h3>
                          <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{article.summary}</p>
                          <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400">Read story <ArrowRight className="h-3.5 w-3.5" /></span>
                        </div>
                      </a>
                    ))}
                  </div>
                )}

                <div className="mt-8 flex flex-col gap-5 rounded-2xl bg-slate-900 p-6 text-white dark:bg-slate-800 sm:flex-row sm:items-center sm:justify-between sm:p-8">
                  <div>
                    <h3 className="text-lg font-bold">Get to know {clubName}</h3>
                    <p className="mt-1 text-sm text-slate-300">Explore the club, its story, and ways to get involved.</p>
                  </div>
                  <a
                    href="/about"
                    onClick={e => {
                      e.preventDefault();
                      navigateToPublicPath('/about');
                    }}
                    className="inline-flex shrink-0 items-center gap-2 self-start rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 sm:self-auto"
                  >
                    About {clubName} <ArrowRight className="h-4 w-4" />
                  </a>
                </div>
              </div>
            </section>
          </main>
        )}
      </div>

      {/* Quiet Footer (Secretive admin portal access via Ctrl+Shift+A, /admin URL, or double-clicking footer emblem) */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 py-10 pb-24 md:pb-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 space-y-6">
          {/* Personal sign in block removed per request */}

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-900">
            <div className="flex items-center gap-3">
              <img
                src={clubLogo}
                onDoubleClick={onNavigateAdmin}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = HARDCODED_LOGO_URL;
                }}
                alt={clubName}
                className="w-8 h-8 object-contain rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-white dark:bg-slate-900 select-none"
              />
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">{clubName}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  &copy; {new Date().getFullYear()} {clubName}. All rights reserved.
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
            </button>
          </div>
        </div>
      </footer>

      <nav
        aria-label="Mobile site sections"
        className="fixed inset-x-0 bottom-0 z-40 px-3 pt-2 md:hidden"
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto grid max-w-md grid-cols-3 rounded-2xl border border-white/50 bg-white/75 shadow-2xl backdrop-blur-xl dark:border-white/10 dark:bg-slate-950/75">
          {[
            { label: 'Home', href: '/', active: isHomeTab, Icon: HomeIcon },
            { label: 'Merchandise', href: '/merchandise', active: route.page === 'merchandise', Icon: ShoppingBag },
            { label: 'About', href: '/about', active: route.page === 'about', Icon: Info }
          ].map(({ label, href, active, Icon }) => (
            <a
              key={label}
              href={href}
              onClick={e => {
                e.preventDefault();
                navigateToPublicPath(href);
              }}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl py-2 text-[10px] font-medium transition-colors ${
                active
                  ? 'text-blue-700 dark:text-blue-400'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
              <span className={`h-1 w-1 rounded-full ${active ? 'bg-blue-600 dark:bg-blue-400' : 'bg-transparent'}`} />
            </a>
          ))}
        </div>
      </nav>
    </div>
  );
};
