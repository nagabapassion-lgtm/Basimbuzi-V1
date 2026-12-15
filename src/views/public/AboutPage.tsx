import React, { useState } from 'react';
import { CheckCircle2, ChevronRight, Mail, MapPin, Phone } from 'lucide-react';
import { PublicOrgProfile, publicSiteService } from '../../services/publicSiteService';
import { CommitteeMember, SupporterInquiry } from '../../types';

interface AboutPageProps {
  clubName: string;
  aboutTitle: string;
  aboutText: string;
  organization: PublicOrgProfile;
  committee: CommitteeMember[];
  /** Tapping a president / vice president card opens the committee page. */
  onOpenCommittee: () => void;
}

const initialsAvatar = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) || '';
  const second = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return `${first}${second}`.toUpperCase() || '?';
};

export const AboutPage: React.FC<AboutPageProps> = ({
  clubName,
  aboutTitle,
  aboutText,
  organization,
  committee,
  onOpenCommittee
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [interest, setInterest] = useState<SupporterInquiry['interest']>('Membership');
  const [message, setMessage] = useState('');
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const submitInquiry = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (phone.trim().length < 7) {
      setError('Please enter a valid phone or WhatsApp number.');
      return;
    }

    setSubmitting(true);
    const result = await publicSiteService.submitInquiry({
      fullName: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      interest,
      message: message.trim(),
      consentAccepted: consent
    });
    setSubmitting(false);

    if (!result.success) {
      setError(result.error || 'Could not submit inquiry. Please try again.');
      return;
    }
    setSubmitted(true);
    setName('');
    setPhone('');
    setEmail('');
    setMessage('');
  };

  const president = (committee || []).find(m => m.seat === 'PRESIDENT');
  const vicePresident = (committee || []).find(m => m.seat === 'VICE_PRESIDENT');
  const leadershipCards = [president, vicePresident].filter(Boolean) as CommitteeMember[];

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-8 py-8 sm:py-12">
      <header className="max-w-3xl mb-10">
        <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 mb-2">About {clubName}</p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950 dark:text-white">
          {aboutTitle}
        </h1>
        <p className="mt-4 text-base text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
          {aboutText}
        </p>
        <div className="mt-6 flex flex-col sm:flex-row flex-wrap gap-x-6 gap-y-3 text-sm text-slate-700 dark:text-slate-300">
          <span className="inline-flex items-center gap-2">
            <MapPin className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <span>P.O Box 218536 Kampala GPO</span>
          </span>
          <a className="inline-flex items-center gap-2 hover:text-blue-700 dark:hover:text-blue-400" href={`tel:${organization.organizationPhone}`}>
            <Phone className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <span>0703643759</span>
          </a>
          <a className="inline-flex items-center gap-2 hover:text-blue-700 dark:hover:text-blue-400" href={`mailto:${organization.organizationEmail}`}>
            <Mail className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <span>sc.basimbuzi1925@gmail.com</span>
          </a>
        </div>
      </header>

      {leadershipCards.length > 0 && (
        <section className="max-w-3xl mb-10">
          <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">Executive Committee</p>
          <h2 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white mt-1">
            Club Leadership
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Tap a leader to meet the full executive committee.
          </p>
          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-5">
            {leadershipCards.map(member => (
              <button
                key={member.id}
                type="button"
                onClick={onOpenCommittee}
                className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex items-center gap-4 hover:border-blue-300 dark:hover:border-blue-700 hover:shadow-md transition-all cursor-pointer"
              >
                {member.photo ? (
                  <img
                    src={member.photo}
                    alt={member.name}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 shrink-0 object-cover rounded-full border-2 border-blue-100 dark:border-blue-900/60"
                  />
                ) : (
                  <div className="w-16 h-16 shrink-0 rounded-full border-2 border-blue-100 dark:border-blue-900/60 bg-gradient-to-tr from-blue-700 to-indigo-600 text-white flex items-center justify-center text-lg font-extrabold">
                    {initialsAvatar(member.name)}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-base font-bold text-slate-950 dark:text-white truncate">{member.name}</div>
                  <div className="text-xs font-bold text-blue-700 dark:text-blue-400 mt-0.5">{member.position}</div>
                  {member.bio && (
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">{member.bio}</div>
                  )}
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-blue-700 dark:group-hover:text-blue-400 group-hover:translate-x-0.5 transition-all shrink-0" />
              </button>
            ))}
          </div>
        </section>
      )}

      <section id="join-club" className="max-w-3xl border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 p-6 sm:p-8">
        <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">Membership &amp; Supporter Desk</p>
        <h2 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white mt-1">
          Join {clubName} or Send an Inquiry
        </h2>

        {submitted ? (
          <div className="mt-6 p-5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-sm text-emerald-900 dark:text-emerald-200">
              <div className="font-bold">Inquiry Received</div>
              <p className="mt-1">Thank you for reaching out to {clubName}. Our administration desk will contact you shortly.</p>
              <button type="button" onClick={() => setSubmitted(false)} className="mt-3 text-xs font-semibold underline">
                Send another message
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={submitInquiry} className="mt-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Full Name *
                <input required value={name} onChange={event => setName(event.target.value)} className="mt-1.5 w-full px-3.5 py-2.5 text-sm font-normal rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600" placeholder="e.g. Sarah Namubiru" />
              </label>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Phone / WhatsApp *
                <input required type="tel" value={phone} onChange={event => setPhone(event.target.value)} className="mt-1.5 w-full px-3.5 py-2.5 text-sm font-normal rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600" placeholder="+256 7XX XXX XXX" />
              </label>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Email Address (Optional)
                <input type="email" value={email} onChange={event => setEmail(event.target.value)} className="mt-1.5 w-full px-3.5 py-2.5 text-sm font-normal rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600" placeholder="name@example.com" />
              </label>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Area of Interest
                <select value={interest} onChange={event => setInterest(event.target.value as SupporterInquiry['interest'])} className="mt-1.5 w-full px-3.5 py-2.5 text-sm font-normal rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600">
                  <option value="Membership">Club Membership</option>
                  <option value="Academy">Youth Academy</option>
                  <option value="Sponsorship">Sponsorship &amp; Partnerships</option>
                  <option value="Merchandise">Kit &amp; Merchandise</option>
                  <option value="General">General Inquiry</option>
                </select>
              </label>
            </div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Message (Optional)
              <textarea rows={3} value={message} onChange={event => setMessage(event.target.value)} className="mt-1.5 w-full px-3.5 py-2.5 text-sm font-normal rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600" placeholder="Tell us how you would like to participate or support the club..." />
            </label>

            {error && <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}

            <label className="flex items-start gap-2.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
              <input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} className="mt-0.5 cursor-pointer" />
              <span>
                I agree to the{' '}
                <a href="/privacy" target="_blank" rel="noopener noreferrer" className="font-semibold text-blue-700 dark:text-blue-400 underline">
                  SC Basimbuzi Privacy Policy
                </a>{' '}
                covering how my contact details are used. 
              </span>
            </label>
            <button type="submit" disabled={submitting || !consent} className="px-6 py-2.5 bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60">
              {submitting ? 'Submitting...' : 'Submit Inquiry'}
            </button>
          </form>
        )}
      </section>
    </main>
  );
};
