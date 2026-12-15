import React from 'react';
import { ArrowLeft, Crown, UsersRound } from 'lucide-react';
import { CommitteeMember, CommitteeSeat } from '../../types';

interface CommitteePageProps {
  clubName: string;
  members: CommitteeMember[];
  onBack: () => void;
}

const initialsAvatar = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) || '';
  const second = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return `${first}${second}`.toUpperCase() || '?';
};

const ORDER: Record<CommitteeSeat, number> = {
  PRESIDENT: 0,
  VICE_PRESIDENT: 1,
  MEMBER: 2
};

/**
 * Standalone executive committee page (/committee).
 * Shows ONLY the committee roster — no join form, no other sections — per the
 * owner's instruction. Reached by tapping the president / vice president
 * cards on the About page.
 */
export const CommitteePage: React.FC<CommitteePageProps> = ({ clubName, members, onBack }) => {
  const sorted = [...(members || [])].sort(
    (a, b) => (ORDER[a.seat] ?? 2) - (ORDER[b.seat] ?? 2)
  );
  const president = sorted.find(m => m.seat === 'PRESIDENT');
  const vicePresident = sorted.find(m => m.seat === 'VICE_PRESIDENT');
  const featureCards = [president, vicePresident].filter(Boolean) as CommitteeMember[];
  const others = sorted.filter(m => m.seat === 'MEMBER');

  const FeatureCard: React.FC<{ member: CommitteeMember }> = ({ member }) => (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-7 text-center shadow-xs">
      {member.photo ? (
        <img
          src={member.photo}
          alt={member.name}
          referrerPolicy="no-referrer"
          className="w-24 h-24 sm:w-28 sm:h-28 mx-auto object-cover rounded-full border-4 border-blue-100 dark:border-blue-900/60 shadow-md"
        />
      ) : (
        <div className="w-24 h-24 sm:w-28 sm:h-28 mx-auto rounded-full border-4 border-blue-100 dark:border-blue-900/60 bg-gradient-to-tr from-blue-700 to-indigo-600 text-white flex items-center justify-center text-2xl font-extrabold shadow-md">
          {initialsAvatar(member.name)}
        </div>
      )}
      <h2 className="mt-4 text-lg sm:text-xl font-extrabold tracking-tight text-slate-950 dark:text-white">
        {member.name}
      </h2>
      <p className="mt-1 text-sm font-bold text-blue-700 dark:text-blue-400">{member.position}</p>
      {member.bio && (
        <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{member.bio}</p>
      )}
    </div>
  );

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-8 py-8 sm:py-12">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Back to About</span>
      </button>

      <header className="mt-4 max-w-3xl">
        <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 mb-2">About {clubName}</p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950 dark:text-white">
          Executive Committee
        </h1>
        <p className="mt-3 text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          The team leading {clubName} on and off the pitch.
        </p>
      </header>

      {sorted.length === 0 ? (
        <div className="mt-10 py-12 px-6 border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 text-center">
          <UsersRound className="w-9 h-9 text-slate-400 mx-auto mb-3" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            The committee roster will be published here soon.
          </p>
        </div>
      ) : (
        <div className="mt-8 space-y-10">
          {featureCards.length > 0 && (
            <section>
              <div className="flex items-center gap-2 mb-4">
                <Crown className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Club Leadership
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                {featureCards.map(member => (
                  <FeatureCard key={member.id} member={member} />
                ))}
              </div>
            </section>
          )}

          {others.length > 0 && (
            <section>
              <div className="flex items-center gap-2 mb-4">
                <UsersRound className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Committee Members
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {others.map(member => (
                  <div
                    key={member.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 text-center"
                  >
                    {member.photo ? (
                      <img
                        src={member.photo}
                        alt={member.name}
                        referrerPolicy="no-referrer"
                        className="w-16 h-16 mx-auto object-cover rounded-full border-2 border-slate-200 dark:border-slate-700"
                      />
                    ) : (
                      <div className="w-16 h-16 mx-auto rounded-full border-2 border-slate-200 dark:border-slate-700 bg-gradient-to-tr from-blue-600 to-indigo-500 text-white flex items-center justify-center text-base font-extrabold">
                        {initialsAvatar(member.name)}
                      </div>
                    )}
                    <h3 className="mt-3 text-sm font-bold text-slate-950 dark:text-white">{member.name}</h3>
                    <p className="mt-0.5 text-xs font-semibold text-blue-700 dark:text-blue-400">{member.position}</p>
                    {member.bio && (
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{member.bio}</p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </main>
  );
};
