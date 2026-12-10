import React from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';

/**
 * Public /privacy page — the plain-language privacy notice required at the
 * point of collection by Uganda's Data Protection and Privacy Act, 2019
 * (s.7 information duty): what we collect, why, who runs it, who sees it,
 * how long we keep it, your rights, and how to contact us.
 */

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-2">
    <h2 className="text-base font-bold text-slate-950 dark:text-white">{title}</h2>
    <div className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed space-y-2">{children}</div>
  </section>
);

export const PrivacyPage: React.FC = () => {
  const goHome = () => {
    if (typeof window !== 'undefined') window.location.href = '/';
  };

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-8 py-10 sm:py-14 space-y-8">
      <div>
        <button
          type="button"
          onClick={goHome}
          className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Club Home</span>
        </button>
      </div>

      <header className="space-y-3">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
          <ShieldCheck className="w-4 h-4" />
          <span>Privacy Notice · SC Basimbuzi</span>
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white">
          How SC Basimbuzi handles your personal data
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          This notice explains what we collect when you register as a member, order club merchandise or contact
          the club, why we collect it, and the rights you have. We handle your data under Uganda's
          Data Protection and Privacy Act, 2019 and the Computer Misuse Act.
        </p>
      </header>

      <div className="space-y-7">
        <Section title="Who collects your data (the data controller)">
          <p>
            SC Basimbuzi (the club), through its officials, operates this website and the member portal.
            You can reach the club at <span className="font-semibold">sc.basimbuzi1925@gmail.com</span> for any
            privacy question or request.
          </p>
        </Section>

        <Section title="What we collect and why">
          <ul className="list-disc pl-5 space-y-1.5">
            <li><span className="font-semibold">Membership records:</span> your name, phone/WhatsApp number, email, address, gender, former school and house, university/chapter, and country of residence — to run the membership register, track season contributions and communicate club matters.</li>
            <li><span className="font-semibold">Payment records:</span> receipts of your contributions (amount, date, purpose) — so both you and the club have a proof of payment.</li>
            <li><span className="font-semibold">Merchandise orders:</span> your item, size, shirt name/number, delivery location, and a screenshot of your payment confirmation — to verify your payment and deliver your kit.</li>
            <li><span className="font-semibold">Messages:</span> what you send us through the Join the Club form or by email.</li>
          </ul>
        </Section>

        <Section title="Whether providing data is mandatory">
          <p>
            Contact details are needed for membership and orders — without them we cannot register you, issue
            receipts or deliver merchandise. Everything else is optional. If you choose not to provide required
            details, we simply cannot complete that service.
          </p>
        </Section>

        <Section title="Who can see your data">
          <p>
            Access is limited to authorized club officials on a need-to-know basis: the secretariat and treasury
            see membership and finance records; the treasurer verifies payments; procurement sees your order and
            delivery details; the executive sees aggregate statistics only. No member can see another member's
            records. We never sell or rent your data to anyone.
          </p>
        </Section>

        <Section title="Where your data is stored and for how long">
          <p>
            Data is stored in a secured, access-controlled cloud database (Supabase, hosted in the European
            Union) and is transmitted over encrypted connections. Payment screenshots are deleted 12 months
            after your order is delivered; supporter inquiries are deleted 6 months after handling; membership
            records are kept while you remain an active member and for up to 24 months after your last activity.
          </p>
        </Section>

        <Section title="Your rights">
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Ask what data we hold about you and get a copy.</li>
            <li>Ask us to correct or update anything inaccurate.</li>
            <li>Ask us to delete your data when there is no legal or accounting reason to keep it.</li>
            <li>Withdraw consent for optional communications at any time.</li>
          </ul>
          <p>
            Email <span className="font-semibold">sc.basimbuzi1925@gmail.com</span> to exercise any of these rights —
            we respond within 30 days.
          </p>
        </Section>

        <Section title="Security & questions">
          <p>
            Staff accounts are individual, role-limited and audited; every access to sensitive records is logged.
            If you have a concern about how your data is handled, contact the club first — and you may also lodge
            a complaint with Uganda's Personal Data Protection Office (PDPO).
          </p>
        </Section>
      </div>

      <footer className="pt-6 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-400">
        Last updated: December 2026 · SC Basimbuzi, Kampala, Uganda
      </footer>
    </main>
  );
};
