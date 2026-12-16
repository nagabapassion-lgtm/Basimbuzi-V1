import React from 'react';
import { CommitteeMember } from '../types';

interface CommitteePortraitCardProps {
  member: CommitteeMember;
  featured?: boolean;
  onClick?: () => void;
  showBio?: boolean;
}

const initialsAvatar = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) || '';
  const second = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return `${first}${second}`.toUpperCase() || '?';
};

export const CommitteePortraitCard: React.FC<CommitteePortraitCardProps> = ({
  member,
  featured = false,
  onClick,
  showBio = true
}) => {
  const cardClassName = `h-full w-full rounded-3xl border p-3 sm:p-5 text-center shadow-sm transition-all ${
    featured
      ? 'border-blue-200 dark:border-blue-900/70 bg-white dark:bg-slate-900'
      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
  } ${
    onClick
      ? 'cursor-pointer hover:border-blue-300 dark:hover:border-blue-700 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600'
      : 'hover:shadow-md'
  }`;

  const content = (
    <>
      <div
        className={`w-full aspect-[4/5] overflow-hidden rounded-2xl border ${
          featured
            ? 'border-blue-100 dark:border-blue-900/60'
            : 'border-slate-200 dark:border-slate-700'
        }`}
      >
        {member.photo ? (
          <img
            src={member.photo}
            alt={member.name}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-tr from-blue-700 to-indigo-600 text-white flex items-center justify-center text-3xl font-extrabold">
            {initialsAvatar(member.name)}
          </div>
        )}
      </div>
      <h3 className={`mt-3 sm:mt-4 font-extrabold tracking-tight text-slate-950 dark:text-white ${
        featured ? 'text-sm sm:text-xl' : 'text-sm sm:text-base'
      }`}>
        {member.name}
      </h3>
      <p className={`mt-1 font-bold text-blue-700 dark:text-blue-400 ${
        featured ? 'text-xs sm:text-sm' : 'text-xs'
      }`}>
        {member.position}
      </p>
      {showBio && member.bio && (
        <p className={`mt-2.5 text-slate-600 dark:text-slate-300 leading-relaxed ${
          featured ? 'text-sm' : 'text-xs'
        }`}>
          {member.bio}
        </p>
      )}
    </>
  );

  return onClick ? (
    <button type="button" onClick={onClick} className={cardClassName}>
      {content}
    </button>
  ) : (
    <article className={cardClassName}>{content}</article>
  );
};
