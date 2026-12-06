import React from 'react';
import { ClubNewsPost, NewsCategory } from '../../types';
import { Newspaper } from 'lucide-react';
import { resolveClubImageUrl } from '../../assets/clubImages';

const NEWS_FILTERS: Array<'All' | NewsCategory> = [
  'All',
  'Match Report',
  'Club Notice',
  'Community',
  'Academy',
  'Transfer'
];

interface NewsPageProps {
  articles: ClubNewsPost[];
  isLoading: boolean;
  category: 'All' | NewsCategory;
  onCategoryChange: (category: 'All' | NewsCategory) => void;
  onOpenArticle: (article: ClubNewsPost) => void;
  formatDate: (date?: string) => string;
}

export const NewsPage: React.FC<NewsPageProps> = ({
  articles,
  isLoading,
  category,
  onCategoryChange,
  onOpenArticle,
  formatDate
}) => (
  <main className="max-w-7xl mx-auto px-4 sm:px-8 py-8 sm:py-12 space-y-8">
    <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-5">
      <div>
        <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 mb-2">
          Club Updates &amp; Match Reports
        </p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950 dark:text-white">
          Club News
        </h1>
      </div>
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
        {NEWS_FILTERS.map(filter => (
          <button
            key={filter}
            type="button"
            onClick={() => onCategoryChange(filter)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              category === filter
                ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            {filter}
          </button>
        ))}
      </div>
    </header>

    {isLoading && articles.length === 0 ? (
      <div className="py-12 text-center text-sm text-slate-500">Loading club news...</div>
    ) : articles.length === 0 ? (
      <div className="py-12 px-6 border border-slate-200 dark:border-slate-800 rounded-xl text-center">
        <Newspaper className="w-8 h-8 text-slate-400 mx-auto mb-2" />
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
          No published stories found in the {category} category yet.
        </p>
      </div>
    ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {articles.map(article => (
          <article
            key={article.id}
            onClick={() => onOpenArticle(article)}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onOpenArticle(article);
              }
            }}
            role="button"
            tabIndex={0}
            className="group cursor-pointer border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
          >
            <div className="aspect-[16/10] w-full overflow-hidden bg-slate-200 dark:bg-slate-800">
              <img
                src={resolveClubImageUrl(article.coverImage, 'preset:matchday')}
                alt={article.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
              />
            </div>
            <div className="p-5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-2">
                <span className="font-semibold text-blue-700 dark:text-blue-400">{article.category}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{formatDate(article.publishedAt)}</span>
              </div>
              <h2 className="text-lg font-bold text-slate-950 dark:text-white group-hover:text-blue-700 dark:group-hover:text-blue-400 leading-snug">
                {article.title}
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 line-clamp-3">
                {article.summary}
              </p>
            </div>
          </article>
        ))}
      </div>
    )}
  </main>
);
