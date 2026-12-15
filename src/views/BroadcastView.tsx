import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { Member } from '../types';
import { renderMarkdownLite } from '../utils/broadcastMarkdown';
import { Modal, ModalBody, ModalFooter } from '../components/ui/Modal';
import {
  AlertTriangle,
  Bold,
  CheckCircle2,
  Heading2,
  Italic,
  Link2,
  List,
  Loader2,
  Mail,
  Megaphone,
  Minus,
  Search,
  Send,
  Sparkles,
  Users
} from 'lucide-react';

type AccentKey = 'blue' | 'navy' | 'green' | 'red';

interface BroadcastSendResult {
  requested: number;
  matched: number;
  sent: number;
  failed: number;
  skippedNoEmail: number;
  notFound: number;
  errors: string[];
  provider: string;
}

const ACCENTS: Array<{ key: AccentKey; label: string; swatch: string; ring: string; heading: string; pill: string; button: string }> = [
  { key: 'blue', label: 'Club Blue', swatch: 'bg-blue-600', ring: 'ring-blue-500', heading: 'text-blue-700 dark:text-blue-300', pill: 'bg-blue-600', button: 'bg-blue-600' },
  { key: 'navy', label: 'Navy & Gold', swatch: 'bg-[#1e2a5e]', ring: 'ring-[#1e2a5e]', heading: 'text-[#1e2a5e] dark:text-[#b9c4f2]', pill: 'bg-[#1e2a5e]', button: 'bg-[#1e2a5e]' },
  { key: 'green', label: 'Emerald', swatch: 'bg-emerald-700', ring: 'ring-emerald-600', heading: 'text-emerald-700 dark:text-emerald-300', pill: 'bg-emerald-700', button: 'bg-emerald-700' },
  { key: 'red', label: 'Crimson', swatch: 'bg-red-700', ring: 'ring-red-600', heading: 'text-red-700 dark:text-red-300', pill: 'bg-red-700', button: 'bg-red-700' }
];

const SUBJECT_MAX = 150;
const BODY_MAX = 8000;

/**
 * Member Broadcast composer — sends club-wide email announcements through
 * Brevo ONLY (regular receipt/OTP emails keep their own Apps Script-first
 * route). Recipients: quick filters + manual picking; the final member list
 * is re-verified on the server before anything is sent.
 */
export const BroadcastView: React.FC = () => {
  const { currentUser, userPermissions, addToast } = useApp();

  const canBroadcast =
    currentUser?.role === 'OWNER' || Boolean(userPermissions.canBroadcastMessages);

  const [members, setMembers] = useState<Member[]>([]);
  const [isLoadingMembers, setIsLoadingMembers] = useState(true);
  const [membersError, setMembersError] = useState<string | null>(null);

  // --- compose state ---
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [accent, setAccent] = useState<AccentKey>('blue');
  const [greetByName, setGreetByName] = useState(true);
  const [ctaText, setCtaText] = useState('');
  const [ctaUrl, setCtaUrl] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // --- recipients state ---
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');

  // --- send state ---
  const [verified, setVerified] = useState<{ count: number; skippedNoEmail: number; notFound: number } | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [sendResult, setSendResult] = useState<BroadcastSendResult | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  const operatorEmail = currentUser?.email || '';

  useEffect(() => {
    if (!canBroadcast || !operatorEmail) {
      setIsLoadingMembers(false);
      return;
    }
    let mounted = true;
    (async () => {
      setIsLoadingMembers(true);
      const res = await api.getDirectoryMembers(operatorEmail);
      if (!mounted) return;
      if (res.success && res.data?.members) {
        setMembers(res.data.members);
        setMembersError(null);
      } else {
        setMembersError(res.error || 'Could not load the members directory.');
      }
      setIsLoadingMembers(false);
    })();
    return () => {
      mounted = false;
    };
  }, [canBroadcast, operatorEmail]);

  const withEmail = useMemo(() => members.filter(m => (m.email || '').trim()), [members]);
  const withoutEmail = useMemo(() => members.filter(m => !(m.email || '').trim()), [members]);
  const selectedWithEmail = useMemo(
    () => [...selectedIds].filter(id => (members.find(m => (m.id || m.memberId) === id)?.email || '').trim()).length,
    [selectedIds, members]
  );

  // --- filter groups: clicking a chip adds (or removes) every matching member ---
  const uniqSorted = (values: string[], max = 8): string[] =>
    [...new Set(values.filter(v => v && v.trim()))].sort((a, b) => a.localeCompare(b)).slice(0, max);

  const filterGroups = useMemo(() => {
    const group = (label: string, match: (m: Member) => boolean): { label: string; ids: string[] } => ({
      label,
      ids: members.filter(match).map(m => m.id || m.memberId || '').filter(Boolean)
    });
    return [
      { title: 'Dues status', chips: [
        group('Paid', m => m.duesStatus === 'Paid'),
        group('Partial', m => m.duesStatus === 'Partial'),
        group('Overdue', m => m.duesStatus === 'Overdue'),
        group('Pending Target', m => m.duesStatus === 'Pending Target')
      ] },
      { title: 'Gender', chips: [
        group('Male', m => m.gender === 'Male'),
        group('Female', m => m.gender === 'Female')
      ] },
      { title: 'Profile', chips: [
        group('Complete profiles', m => m.profileStatus === 'COMPLETE'),
        group('Incomplete profiles', m => m.profileStatus === 'INCOMPLETE')
      ] },
      { title: 'Country', chips: uniqSorted(members.map(m => m.country || '')).map(c => group(c, m => (m.country || '').trim() === c)) },
      { title: 'School', chips: uniqSorted(members.map(m => m.school || '')).map(s => group(s, m => (m.school || '').trim() === s)) }
    ];
  }, [members]);

  const toggleMember = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setVerified(null);
  };

  const setMany = (ids: string[], select: boolean) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      ids.forEach(id => (select ? next.add(id) : next.delete(id)));
      return next;
    });
    setVerified(null);
  };

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = members;
    if (!q) return base;
    return base.filter(
      m =>
        (m.name || '').toLowerCase().includes(q) ||
        (m.email || '').toLowerCase().includes(q) ||
        (m.phone || '').includes(q)
    );
  }, [members, search]);

  const filteredIds = filteredMembers.map(m => m.id || m.memberId || '').filter(Boolean);
  const allFilteredSelected = filteredIds.length > 0 && filteredIds.every(id => selectedIds.has(id));

  // --- markdown toolbar: wraps the textarea selection ---
  const wrapSelection = (before: string, after: string = '', blockPrefix: string = '') => {
    const ta = textareaRef.current;
    if (!ta) return;
    const start = ta.selectionStart ?? body.length;
    const end = ta.selectionEnd ?? body.length;
    const selected = body.slice(start, end) || (blockPrefix ? `${blockPrefix} ` : 'text');
    const next = `${body.slice(0, start)}${before}${selected}${after}${body.slice(end)}`;
    if (next.length > BODY_MAX) {
      addToast('Message is at the 8,000-character limit.', 'error');
      return;
    }
    setBody(next);
    requestAnimationFrame(() => {
      ta.focus();
      const caret = start + before.length + selected.length + after.length;
      ta.setSelectionRange(caret, caret);
    });
  };

  const insertAtCursor = (snippet: string) => {
    const ta = textareaRef.current;
    if (!ta) {
      setBody(b => `${b}${snippet}`);
      return;
    }
    const start = ta.selectionStart ?? body.length;
    const next = `${body.slice(0, start)}${snippet}${body.slice(ta.selectionEnd ?? start)}`;
    if (next.length > BODY_MAX) {
      addToast('Message is at the 8,000-character limit.', 'error');
      return;
    }
    setBody(next);
    requestAnimationFrame(() => {
      ta.focus();
      const caret = start + snippet.length;
      ta.setSelectionRange(caret, caret);
    });
  };

  // Preview greeting name: the real email greets each recipient by their own
  // first name (buildBroadcastEmail). The preview mirrors that using the FIRST
  // SELECTED recipient; when nothing is selected yet it shows a sample name so
  // the layout is still visible. {{name}} tokens in the body are substituted
  // the same way the backend does (firstName || 'member').
  const previewFirstName = useMemo(() => {
    if (selectedIds.size === 0) return 'Aisha';
    const first = members.find(m => selectedIds.has(m.id || m.memberId || ''));
    const name = String(first?.name || '').trim();
    return name ? name.split(/\s+/)[0] : 'member';
  }, [members, selectedIds]);
  const previewHtml = useMemo(
    () => renderMarkdownLite(body.split('{{name}}').join(previewFirstName)),
    [body, previewFirstName]
  );
  const accentStyle = ACCENTS.find(a => a.key === accent) || ACCENTS[0];
  const ctaReady = ctaText.trim().length > 0 && /^https?:\/\//i.test(ctaUrl.trim());

  // --- server verification + send ---
  const verifyOnServer = async () => {
    if (selectedIds.size === 0) {
      addToast('Select at least one recipient first.', 'error');
      return;
    }
    setIsVerifying(true);
    const res = await api.adminAction('admin/broadcast/preview', 'POST', { memberIds: [...selectedIds] });
    setIsVerifying(false);
    if (res?.success && res.data) {
      setVerified({ count: res.data.count, skippedNoEmail: res.data.skippedNoEmail, notFound: res.data.notFound });
    } else {
      addToast(res?.error || 'Could not verify recipients on the server.', 'error');
    }
  };

  const sendBroadcast = async () => {
    setConfirmOpen(false);
    setIsSending(true);
    setSendError(null);
    setSendResult(null);
    const res = await api.adminAction('admin/broadcast/send', 'POST', {
      subject: subject.trim(),
      body: body.trim(),
      accent,
      greetByName,
      ctaText: ctaText.trim() || undefined,
      ctaUrl: ctaReady ? ctaUrl.trim() : undefined,
      memberIds: [...selectedIds]
    });
    setIsSending(false);
    if (res?.success && res.data) {
      setSendResult(res.data as BroadcastSendResult);
      addToast(res.message || 'Broadcast sent.', 'success');
    } else {
      setSendError(res?.error || 'The broadcast could not be sent. Please try again.');
    }
  };

  const resetComposer = () => {
    setSubject('');
    setBody('');
    setGreetByName(true);
    setCtaText('');
    setCtaUrl('');
    setSelectedIds(new Set());
    setVerified(null);
    setSendResult(null);
    setSendError(null);
    setAccent('blue');
  };

  if (!canBroadcast) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8">
          <Megaphone className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Broadcast Restricted</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            This tab is reserved for special club announcements. Ask the owner to grant you the
            &ldquo;Can broadcast messages to members&rdquo; permission in the Administrators tab.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6">
        <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400">
          <Megaphone className="w-4 h-4" />
          <span>Member Broadcasts — use only for special club announcements</span>
        </div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">Broadcast a Message to Members</h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
          Delivered by Brevo, one personal email per member — recipients never see each other's addresses.
          Regular receipt and sign-in emails keep using the club's own Gmail relay as before.
        </p>
      </div>

      {/* STEP 1 — Compose */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">1</span>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Compose the message</h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Editor column */}
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Subject * <span className="font-normal text-slate-400">({SUBJECT_MAX - subject.length} left)</span>
              </label>
              <input
                type="text"
                value={subject}
                maxLength={SUBJECT_MAX}
                onChange={e => setSubject(e.target.value)}
                placeholder="e.g. Club Update: New Training Schedule Starts Monday"
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Message * <span className="font-normal text-slate-400">({BODY_MAX - body.length} left)</span>
                </label>
                <div className="flex items-center gap-1">
                  {[
                    { icon: Bold, title: 'Bold (**text**)', run: () => wrapSelection('**', '**') },
                    { icon: Italic, title: 'Italic (_text_)', run: () => wrapSelection('_', '_') },
                    { icon: Heading2, title: 'Heading (## text)', run: () => insertAtCursor('\n## ') },
                    { icon: List, title: 'Bullet list (- item)', run: () => insertAtCursor('\n- ') },
                    { icon: Link2, title: 'Link [label](url)', run: () => wrapSelection('[', '](https://)', 'label') },
                    { icon: Minus, title: 'Divider (---)', run: () => insertAtCursor('\n\n---\n\n') }
                  ].map(btn => (
                    <button
                      key={btn.title}
                      type="button"
                      title={btn.title}
                      onClick={btn.run}
                      className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <btn.icon className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                ref={textareaRef}
                rows={10}
                value={body}
                maxLength={BODY_MAX}
                onChange={e => setBody(e.target.value)}
                placeholder={'Write the announcement here.\n\n## Today\u2019s highlights\n- **Bold** and _italic_ text\n- [Links](https://example.com) are clickable\n- Type {{name}} where each member\u2019s first name should appear'}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 leading-relaxed"
              />
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                Formatting: <code>**bold**</code>, <code>_italic_</code>, <code>## heading</code>, <code>- bullet</code>,{' '}
                <code>[label](https://link)</code>, <code>---</code> divider, <code>&#123;&#123;name&#125;&#125;</code> for each
                member's first name.
              </p>
            </div>

            {/* Style controls */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Message style</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENTS.map(a => (
                  <button
                    key={a.key}
                    type="button"
                    onClick={() => setAccent(a.key)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition ${
                      accent === a.key
                        ? `border-slate-300 dark:border-slate-600 ring-2 ${a.ring}`
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className={`w-3 h-3 rounded-full ${a.swatch}`} />
                    <span className="text-slate-700 dark:text-slate-200">{a.label}</span>
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input type="checkbox" checked={greetByName} onChange={e => setGreetByName(e.target.checked)} className="cursor-pointer" />
                <span>Start each email with &ldquo;Dear &lt;first name&gt;,&rdquo;</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Button label <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={ctaText}
                    maxLength={60}
                    onChange={e => setCtaText(e.target.value)}
                    placeholder="e.g. View the full fixtures"
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Button link <span className="font-normal text-slate-400">(https://…)</span>
                  </label>
                  <input
                    type="url"
                    value={ctaUrl}
                    onChange={e => setCtaUrl(e.target.value)}
                    placeholder="https://www.scbasimbuzi.site/fixtures"
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              </div>
              {ctaText.trim() && !ctaReady && (
                <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                  The button only appears when the link is a valid http(s) URL.
                </p>
              )}
            </div>
          </div>

          {/* Live preview column */}
          <div>
            <div className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">Live preview</div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#eef1f6] p-4 overflow-hidden">
              <div className="rounded-xl overflow-hidden border border-slate-200 bg-white shadow-sm max-h-[520px] overflow-y-auto">
                <div className="py-5 text-center" style={{ background: '#15204a' }}>
                  <div className={`inline-block text-[9px] font-bold tracking-widest text-white uppercase rounded-full px-3 py-1 ${accentStyle.pill}`}>
                    Member Broadcast
                  </div>
                </div>
                <div className="px-5 py-4">
                  <div className={`text-[15px] font-bold ${accentStyle.heading}`}>{subject || 'Your subject line'}</div>
                  <div className="border-t-2 my-3" style={{ borderColor: accent === 'navy' ? '#f0b429' : '#e2e8f0' }} />
                  {greetByName && <p className="text-sm text-slate-700 leading-relaxed mb-3">Dear <span className="font-semibold">{previewFirstName},</span></p>}
                  <div
                    className="text-sm text-slate-700 [&_p]:mb-3 [&_p]:leading-relaxed [&_h2]:text-[15px] [&_h2]:font-bold [&_h2]:mb-2 [&_h2]:mt-3 [&_ul]:mb-3 [&_ul]:pl-5 [&_ul]:list-disc [&_li]:mb-1 [&_a]:text-blue-700 [&_a]:underline [&_strong]:font-bold [&_em]:italic [&_hr]:my-3"
                    dangerouslySetInnerHTML={{ __html: previewHtml }}
                  />
                  {ctaReady && (
                    <span className={`inline-block mt-3 px-5 py-2.5 rounded-lg text-white text-xs font-bold ${accentStyle.button}`}>
                      {ctaText}
                    </span>
                  )}
                </div>
                <div className="px-5 py-3 border-t border-slate-100 text-[10px] text-slate-500 leading-relaxed">
                  You are receiving this message as a registered member of the club.
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* STEP 2 — Recipients */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">2</span>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Choose recipients</h2>
        </div>

        {isLoadingMembers ? (
          <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading members directory...</span>
          </div>
        ) : membersError ? (
          <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{membersError}</span>
          </div>
        ) : (
          <>
            {/* Quick filters */}
            <div className="space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-200">Quick add with filters <span className="font-normal text-slate-400">— tap once to add, tap again to remove</span></div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMany(withEmail.map(m => m.id || m.memberId || ''), true)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Select everyone with an email ({withEmail.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setMany([...selectedIds], false)}
                    disabled={selectedIds.size === 0}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer disabled:opacity-50"
                  >
                    Clear selection
                  </button>
                </div>
              </div>
              {filterGroups.map(group => (
                <div key={group.title} className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider w-20 shrink-0">{group.title}</span>
                  {group.chips.map(chip => {
                    const allSelected = chip.ids.length > 0 && chip.ids.every(id => selectedIds.has(id));
                    const someSelected = chip.ids.some(id => selectedIds.has(id));
                    return (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() => setMany(chip.ids, !allSelected)}
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition cursor-pointer ${
                          allSelected
                            ? 'bg-blue-600 text-white border-blue-600'
                            : someSelected
                              ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        {chip.label} ({chip.ids.length})
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>

            {/* Manual pick */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-200">Manual pick <span className="font-normal text-slate-400">— search and tick members one by one</span></div>
                <button
                  type="button"
                  onClick={() => setMany(filteredIds, !allFilteredSelected)}
                  disabled={filteredIds.length === 0}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  {allFilteredSelected ? 'Unselect all shown' : 'Select all shown'}
                </button>
              </div>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search by name, email, or phone..."
                  className="w-full pl-9 pr-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                {filteredMembers.slice(0, 300).map(m => {
                  const id = m.id || m.memberId || '';
                  const selected = selectedIds.has(id);
                  const hasEmail = Boolean((m.email || '').trim());
                  return (
                    <label
                      key={id || m.name}
                      className={`flex items-center gap-3 px-3.5 py-2.5 cursor-pointer transition ${selected ? 'bg-blue-50/60 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'}`}
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleMember(id)}
                        className="cursor-pointer shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {m.name}
                          {!hasEmail && (
                            <span className="ml-2 text-[10px] font-bold uppercase tracking-wide text-amber-600 dark:text-amber-400">
                              no email — will be skipped
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {m.email || m.phone || 'no contact on file'}
                          {m.duesStatus ? ` · ${m.duesStatus}` : ''}
                        </div>
                      </div>
                    </label>
                  );
                })}
                {filteredMembers.length === 0 && (
                  <div className="px-4 py-6 text-center text-xs text-slate-500">No members match the search.</div>
                )}
              </div>
            </div>

            {/* Selection summary */}
            <div className="rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>
                  {selectedIds.size} selected · {selectedWithEmail} will be emailed
                  {selectedIds.size - selectedWithEmail > 0 && ` · ${selectedIds.size - selectedWithEmail} skipped (no email)`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={verifyOnServer}
                  disabled={isVerifying || selectedIds.size === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-300 dark:border-blue-800 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100/60 dark:hover:bg-blue-900/40 cursor-pointer disabled:opacity-50"
                >
                  {isVerifying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>Verify on server</span>
                </button>
                {verified && (
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    Server confirmed: {verified.count} recipients{verified.notFound ? `, ${verified.notFound} unknown` : ''}
                  </span>
                )}
              </div>
            </div>
          </>
        )}
      </section>

      {/* STEP 3 — Review & send */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">3</span>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Review &amp; send</h2>
        </div>

        {sendResult ? (
          <div className="space-y-4">
            <div className={`p-5 rounded-xl border flex items-start gap-3 ${sendResult.failed === 0 ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800' : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800'}`}>
              {sendResult.failed === 0 ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              )}
              <div className="text-sm">
                <div className="font-bold text-slate-900 dark:text-white">
                  {sendResult.sent} of {sendResult.matched} emails sent via {sendResult.provider}
                  {sendResult.failed > 0 && ` — ${sendResult.failed} failed`}
                </div>
                <div className="text-slate-600 dark:text-slate-300 mt-1">
                  {sendResult.skippedNoEmail > 0 && `${sendResult.skippedNoEmail} selected members were skipped (no email on file). `}
                  {sendResult.notFound > 0 && `${sendResult.notFound} selected entries were not found in the members database. `}
                  The send is recorded in the audit log.
                </div>
              </div>
            </div>
            {sendResult.errors.length > 0 && (
              <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800">
                <div className="text-xs font-bold text-red-700 dark:text-red-300 mb-2">Failed deliveries:</div>
                <ul className="text-xs text-red-600 dark:text-red-400 space-y-1 list-disc pl-4">
                  {sendResult.errors.map((err, i) => (
                    <li key={i} className="break-words">{err}</li>
                  ))}
                </ul>
              </div>
            )}
            <button
              type="button"
              onClick={resetComposer}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl cursor-pointer"
            >
              Compose another broadcast
            </button>
          </div>
        ) : sendError ? (
          <div className="p-5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="flex-1">
              <div className="font-bold">Broadcast not sent</div>
              <p className="mt-1">{sendError}</p>
              <button
                type="button"
                onClick={() => setSendError(null)}
                className="mt-3 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                Back to review
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Subject</div>
                <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">{subject || '—'}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Recipients</div>
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  {selectedIds.size > 0 ? `${selectedIds.size} selected${verified ? ` (${verified.count} verified)` : ''}` : '—'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Delivery</div>
                <div className="font-semibold text-slate-800 dark:text-slate-100">Brevo · one email per member</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl">
                Sends cannot be undone. Members without an email address are skipped automatically and counted in the result.
              </p>
              <button
                type="button"
                onClick={() => {
                  if (!subject.trim() || !body.trim()) {
                    addToast('Write a subject and a message before sending.', 'error');
                    return;
                  }
                  if (selectedIds.size === 0) {
                    addToast('Select at least one recipient before sending.', 'error');
                    return;
                  }
                  setConfirmOpen(true);
                }}
                disabled={isSending}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold rounded-xl transition cursor-pointer disabled:opacity-60"
              >
                {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{isSending ? 'Sending via Brevo...' : 'Send Broadcast'}</span>
              </button>
            </div>
          </>
        )}
      </section>

      {/* Confirm dialog */}
      {confirmOpen && (
        <Modal onClose={() => setConfirmOpen(false)} title="Confirm broadcast" size="sm">
          <ModalBody className="p-6 space-y-4">
            <div className="flex items-start gap-3">
              <Mail className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <p className="text-sm text-slate-700 dark:text-slate-200">
                Send <span className="font-bold">&ldquo;{subject.trim()}&rdquo;</span> to{' '}
                <span className="font-bold">{selectedIds.size}</span> selected member{selectedIds.size === 1 ? '' : 's'} via Brevo?
              </p>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {selectedIds.size - selectedWithEmail > 0 &&
                `${selectedIds.size - selectedWithEmail} of them have no email on file and will be skipped automatically. `}
              This action is logged in the audit log and cannot be undone.
            </p>
          </ModalBody>
          <ModalFooter className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={sendBroadcast}
              className="inline-flex items-center gap-1.5 px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send now</span>
            </button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
};
