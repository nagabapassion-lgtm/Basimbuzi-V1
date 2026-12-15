import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { CLUB_PRESET_IMAGES, resolveClubImageUrl } from '../assets/clubImages';
import { DEFAULT_PUBLIC_SITE_CONTENT, publicSiteService } from '../services/publicSiteService';
import { ClubFixture, ClubMerchItem, ClubNewsPost, CommitteeMember, CommitteeSeat, NewsCategory, PublicSiteContent, SupporterInquiry } from '../types';
import { openWhatsAppChat } from '../utils/whatsappReceipt';
import { Modal, ModalBody, ModalFooter } from '../components/ui/Modal';
import {
  Calendar,
  CheckCircle2,
  Crown,
  Edit3,
  ExternalLink,
  Globe,
  Loader2,
  Mail,
  MessageSquare,
  Newspaper,
  Phone,
  Plus,
  Save,
  ShoppingBag,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  User as UserIcon,
  UsersRound,
  Wallet
} from 'lucide-react';

interface WebsiteCmsViewProps {
  onPreviewPublicSite?: () => void;
}

type CmsSection = 'news' | 'committee' | 'fixtures' | 'merch' | 'profile' | 'inquiries';

const NEWS_CATEGORIES: NewsCategory[] = ['Match Report', 'Club Notice', 'Community', 'Academy', 'Transfer'];

const CMS_SECTION_STORAGE_KEY = 'scb_cms_active_section_v1';
const VALID_CMS_SECTIONS: CmsSection[] = ['news', 'committee', 'fixtures', 'merch', 'profile', 'inquiries'];

export const WebsiteCmsView: React.FC<WebsiteCmsViewProps> = ({ onPreviewPublicSite }) => {
  const { currentUser, userPermissions, users, addToast } = useApp();

  const canManageWebsite =
    currentUser?.role === 'OWNER' ||
    currentUser?.role === 'ADMIN' ||
    currentUser?.role === 'MEDIA' ||
    Boolean(userPermissions.canManageWebsite);

  const [section, setSection] = useState<CmsSection>(() => {
    if (typeof window === 'undefined') return 'news';
    try {
      const saved = window.localStorage.getItem(CMS_SECTION_STORAGE_KEY) as CmsSection | null;
      return saved && VALID_CMS_SECTIONS.includes(saved) ? saved : 'news';
    } catch {
      return 'news';
    }
  });
  const [content, setContent] = useState<PublicSiteContent>(
    () => publicSiteService.getCachedPublicSite(true) || DEFAULT_PUBLIC_SITE_CONTENT
  );
  const [inquiries, setInquiries] = useState<SupporterInquiry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [uploadingTarget, setUploadingTarget] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(CMS_SECTION_STORAGE_KEY, section);
    } catch {}
  }, [section]);

  // News Editor Modal State
  const [editingPost, setEditingPost] = useState<ClubNewsPost | null>(null);
  const [isNewPost, setIsNewPost] = useState(false);

  // Fixture Editor Modal State
  const [editingFixture, setEditingFixture] = useState<ClubFixture | null>(null);
  const [isNewFixture, setIsNewFixture] = useState(false);

  // Committee Editor Modal State
  const [editingMember, setEditingMember] = useState<CommitteeMember | null>(null);
  const [isNewMember, setIsNewMember] = useState(false);

  const operatorEmail = currentUser?.email || '';

  const handleUploadPhoto = async (
    targetKey: string,
    file: File | undefined,
    onSuccess: (url: string) => void
  ) => {
    if (!file || !operatorEmail) return;
    setUploadingTarget(targetKey);
    const res = await publicSiteService.uploadImage(file, operatorEmail);
    setUploadingTarget(null);
    if (res.success && res.url) {
      onSuccess(res.url);
      addToast('Photo uploaded and attached. Remember to save changes.', 'success');
    } else {
      addToast(res.error || 'Could not upload photo', 'error');
    }
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      setIsLoading(true);
      const [siteRes, inqRes] = await Promise.all([
        publicSiteService.fetchPublicSite(true, operatorEmail),
        operatorEmail ? publicSiteService.fetchInquiries(operatorEmail) : Promise.resolve({ success: false, data: [] })
      ]);
      if (mounted) {
        setContent(siteRes.content);
        if (inqRes.success && Array.isArray(inqRes.data)) {
          setInquiries(inqRes.data);
        }
        setIsLoading(false);
        if (siteRes.restoredFromLocalCache && operatorEmail && canManageWebsite) {
          const syncRes = await publicSiteService.savePublicSite(siteRes.content, operatorEmail);
          if (mounted && syncRes.success && syncRes.data) {
            setContent(syncRes.data);
          }
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [operatorEmail, canManageWebsite]);

  const persistContent = async (nextContent: PublicSiteContent, successMsg = 'Public club website updated') => {
    if (!operatorEmail) return;
    setIsSaving(true);
    const res = await publicSiteService.savePublicSite(nextContent, operatorEmail);
    setIsSaving(false);

    if (res.success && res.data) {
      setContent(res.data);
      addToast(successMsg, 'success');
    } else {
      addToast(res.error || 'Failed to save changes', 'error');
    }
  };

  // --- News Actions ---
  const handleOpenNewPost = () => {
    setIsNewPost(true);
    setEditingPost({
      id: `news-${Date.now()}`,
      title: '',
      category: 'Club Notice',
      summary: '',
      content: '',
      coverImage: 'preset:matchday',
      extraImages: [],
      author: currentUser?.name || 'SC Basimbuzi Media',
      publishedAt: new Date().toISOString().slice(0, 10),
      featured: false,
      status: 'PUBLISHED'
    });
  };

  const handleSavePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPost || !editingPost.title.trim()) return;

    // Photos: coverImage is slot 1; extraImages adds slots 2-3 (max 3 total).
    const cleanExtraImages = (editingPost.extraImages || [])
      .map(img => String(img || '').trim())
      .filter(Boolean)
      .slice(0, 2);
    const postToSave: ClubNewsPost = { ...editingPost, extraImages: cleanExtraImages };

    let nextNews = [...(content.news || [])];
    if (postToSave.featured) {
      nextNews = nextNews.map(n => ({ ...n, featured: false }));
    }

    if (isNewPost) {
      nextNews = [postToSave, ...nextNews];
    } else {
      nextNews = nextNews.map(n => (n.id === postToSave.id ? postToSave : n));
    }

    const nextContent = { ...content, news: nextNews };
    setEditingPost(null);
    await persistContent(nextContent, isNewPost ? 'News article published' : 'News article updated');
  };

  const handleDeletePost = async (id: string) => {
    const nextContent = {
      ...content,
      news: (content.news || []).filter(n => n.id !== id)
    };
    await persistContent(nextContent, 'Article removed from public site');
  };

  const handleTogglePostStatus = async (post: ClubNewsPost) => {
    const nextStatus: 'PUBLISHED' | 'DRAFT' = post.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED';
    const nextNews = (content.news || []).map(n => (n.id === post.id ? { ...n, status: nextStatus } : n));
    await persistContent({ ...content, news: nextNews }, `Article marked as ${nextStatus.toLowerCase()}`);
  };

  // --- Fixture Actions ---
  const handleOpenNewFixture = () => {
    setIsNewFixture(true);
    setEditingFixture({
      id: `fix-${Date.now()}`,
      opponent: '',
      competition: 'Regional League',
      date: new Date().toISOString().slice(0, 10),
      time: '16:00',
      venue: content.homeGround || 'Basimbuzi Community Ground',
      isHome: true,
      status: 'UPCOMING',
      featured: false
    });
  };

  const handleSaveFixture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFixture || !editingFixture.opponent.trim()) return;

    const currentFixtures = content.fixtures || [];
    let nextFixtures = isNewFixture
      ? [editingFixture, ...currentFixtures]
      : currentFixtures.map(f => (f.id === editingFixture.id ? editingFixture : f));
    if (editingFixture.featured) {
      nextFixtures = nextFixtures.map(f =>
        f.id === editingFixture.id ? editingFixture : { ...f, featured: false }
      );
    }

    setEditingFixture(null);
    await persistContent({ ...content, fixtures: nextFixtures }, isNewFixture ? 'Fixture added' : 'Fixture updated');
  };

  const handleDeleteFixture = async (id: string) => {
    const nextFixtures = (content.fixtures || []).filter(f => f.id !== id);
    await persistContent({ ...content, fixtures: nextFixtures }, 'Fixture removed');
  };

  // --- Committee Actions ---
  const SEAT_ORDER: Record<CommitteeSeat, number> = { PRESIDENT: 0, VICE_PRESIDENT: 1, MEMBER: 2 };

  const handleOpenNewMember = () => {
    setIsNewMember(true);
    setEditingMember({
      id: `com-${Date.now()}`,
      name: '',
      position: '',
      seat: 'MEMBER',
      photo: '',
      bio: ''
    });
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember || !editingMember.name.trim()) return;

    const seat: CommitteeSeat = editingMember.seat;
    const memberToSave: CommitteeMember = {
      ...editingMember,
      name: editingMember.name.trim(),
      position: editingMember.position.trim() || 'Committee Member',
      photo: String(editingMember.photo || '').trim(),
      bio: String(editingMember.bio || '').trim()
    };

    let nextCommittee = [...(content.committee || [])];
    // Only one President and one Vice President: giving the seat to this
    // member moves it away from whoever held it before (their position text
    // stays unless it was the generic "President" / "Vice President" title).
    if (seat === 'PRESIDENT' || seat === 'VICE_PRESIDENT') {
      nextCommittee = nextCommittee.map(m =>
        m.id !== memberToSave.id && m.seat === seat
          ? {
              ...m,
              seat: 'MEMBER' as CommitteeSeat,
              position:
                m.position === 'President' || m.position === 'Vice President' ? 'Committee Member' : m.position
            }
          : m
      );
    }

    if (isNewMember) {
      nextCommittee.push(memberToSave);
    } else {
      nextCommittee = nextCommittee.map(m => (m.id === memberToSave.id ? memberToSave : m));
    }

    nextCommittee.sort((a, b) => (SEAT_ORDER[a.seat] ?? 2) - (SEAT_ORDER[b.seat] ?? 2));

    setEditingMember(null);
    await persistContent(
      { ...content, committee: nextCommittee },
      isNewMember ? 'Committee member added' : 'Committee member updated'
    );
  };

  const handleDeleteMember = async (id: string) => {
    const nextCommittee = (content.committee || []).filter(m => m.id !== id);
    await persistContent({ ...content, committee: nextCommittee }, 'Committee member removed');
  };

  // --- Merchandise Actions ---
  const handleUpdateMerchField = (id: string, patch: Partial<ClubMerchItem>) => {
    setContent(prev => ({
      ...prev,
      merch: (prev.merch || []).map(m => (m.id === id ? { ...m, ...patch } : m))
    }));
  };

  const handleAddMerchItem = () => {
    const newItem: ClubMerchItem = {
      id: `merch-${Date.now()}`,
      name: 'Away Jersey',
      priceUgx: 65000,
      description: 'Official SC Basimbuzi supporter kit.',
      imageUrl: 'preset:jersey',
      sizes: ['S', 'M', 'L', 'XL'],
      inStock: true
    };
    setContent(prev => ({
      ...prev,
      merch: [...(prev.merch || []), newItem]
    }));
  };

  const handleRemoveMerchItem = (id: string) => {
    setContent(prev => ({
      ...prev,
      merch: (prev.merch || []).filter(m => m.id !== id)
    }));
  };

  // --- Inquiry Actions ---
  const handleToggleInquiryStatus = async (inq: SupporterInquiry) => {
    const nextStatus = inq.status === 'NEW' ? 'CONTACTED' : 'NEW';
    const res = await publicSiteService.updateInquiryStatus(inq.id, nextStatus, operatorEmail);
    if (res.success && res.data) {
      setInquiries(prev => prev.map(item => (item.id === inq.id ? res.data! : item)));
      addToast(`Marked inquiry as ${nextStatus.toLowerCase()}`, 'success');
    } else {
      addToast(res.error || 'Could not update inquiry status', 'error');
    }
  };

  if (!canManageWebsite) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8">
          <Globe className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Website CMS Restricted</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Only Owners, Admins, and Media Officers have permission to edit public club news and fixtures.
          </p>
        </div>
      </div>
    );
  }

  const newInquiriesCount = inquiries.filter(i => i.status === 'NEW').length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400">
            <Globe className="w-4 h-4" />
            <span>Public Website Content Manager</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
            Club News, Fixtures &amp; Supporter Webface
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Publish updates directly to the SC Basimbuzi public homepage without leaving the admin portal.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {onPreviewPublicSite && (
            <button
              type="button"
              onClick={onPreviewPublicSite}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>View Public Site</span>
            </button>
          )}
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-fit">
        {[
          { id: 'news' as CmsSection, label: `Club News (${content.news?.length || 0})`, icon: Newspaper },
          { id: 'committee' as CmsSection, label: `Executive Committee (${content.committee?.length || 0})`, icon: UsersRound },
          { id: 'fixtures' as CmsSection, label: `Fixtures & Results (${content.fixtures?.length || 0})`, icon: Trophy },
          { id: 'merch' as CmsSection, label: `Merchandise Store (${content.merch?.length || 0})`, icon: ShoppingBag },
          { id: 'profile' as CmsSection, label: 'Hero, About & Fee Targets', icon: Sparkles },
          {
            id: 'inquiries' as CmsSection,
            label: newInquiriesCount > 0 ? `Supporter Inquiries (${newInquiriesCount} new)` : `Supporter Inquiries (${inquiries.length})`,
            icon: MessageSquare
          }
        ].map(tab => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                active
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading club website content...</span>
        </div>
      ) : (
        <>
          {/* TAB 1: CLUB NEWS */}
          {section === 'news' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Published &amp; Draft Articles</h2>
                <button
                  type="button"
                  onClick={handleOpenNewPost}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl transition cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>New Article</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {(content.news || []).map(post => (
                  <div
                    key={post.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <div className="aspect-[16/9] bg-slate-100 dark:bg-slate-800 overflow-hidden relative">
                        <img
                          src={resolveClubImageUrl(post.coverImage, 'preset:matchday')}
                          alt={post.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        {(post.extraImages || []).filter(Boolean).length > 0 && (
                          <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-slate-950/70 text-white text-[10px] font-semibold tabular-nums">
                            {(post.extraImages || []).filter(Boolean).length + 1} photos
                          </span>
                        )}
                      </div>
                      <div className="p-4 space-y-2">
                        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-blue-600 dark:text-blue-400">{post.category}</span>
                          <span>
                            {post.status === 'PUBLISHED' ? 'Published' : 'Draft'}
                            {post.featured ? ' · Featured' : ''}
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">{post.title}</h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{post.summary}</p>
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {post.publishedAt} · {post.author}
                        </div>
                      </div>
                    </div>

                    <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleTogglePostStatus(post)}
                        disabled={isSaving}
                        className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                      >
                        {post.status === 'PUBLISHED' ? 'Move to Draft' : 'Publish Now'}
                      </button>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setIsNewPost(false);
                            setEditingPost({ ...post });
                          }}
                          className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                          title="Edit article"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePost(post.id)}
                          disabled={isSaving}
                          className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 cursor-pointer"
                          title="Delete article"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 1b: EXECUTIVE COMMITTEE */}
          {section === 'committee' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
                <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <UsersRound className="w-4 h-4 text-blue-600" />
                  <span>Executive Committee Roster</span>
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                  The President and Vice President appear as tap-through cards on the public About page; everyone listed
                  here appears on the committee page at <span className="font-semibold">/committee</span>. Give exactly
                  one member the President seat and one the Vice President seat.
                </p>
              </div>

              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Committee Members ({(content.committee || []).length})
                </h2>
                <button
                  type="button"
                  onClick={handleOpenNewMember}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl transition cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Committee Member</span>
                </button>
              </div>

              {(content.committee || []).length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900">
                  No committee members yet. Click &ldquo;Add Committee Member&rdquo; to publish the club leadership.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {(content.committee || []).map(member => (
                    <div
                      key={member.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col gap-3"
                    >
                      <div className="flex items-center gap-3">
                        {member.photo ? (
                          <img
                            src={resolveClubImageUrl(member.photo, 'preset:supporters')}
                            alt={member.name}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 object-cover rounded-full border border-slate-200 dark:border-slate-700 shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-full bg-gradient-to-tr from-blue-700 to-indigo-600 text-white flex items-center justify-center text-sm font-extrabold shrink-0">
                            {member.name.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{member.name}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{member.position}</div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                            member.seat === 'PRESIDENT'
                              ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20'
                              : member.seat === 'VICE_PRESIDENT'
                                ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20'
                                : 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border border-slate-500/20'
                          }`}
                        >
                          {member.seat === 'PRESIDENT' && <Crown className="w-3 h-3" />}
                          {member.seat === 'PRESIDENT' ? 'President' : member.seat === 'VICE_PRESIDENT' ? 'Vice President' : 'Member'}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setIsNewMember(false);
                              setEditingMember({ ...member });
                            }}
                            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                            title="Edit member"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteMember(member.id)}
                            disabled={isSaving}
                            className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 cursor-pointer"
                            title="Remove member"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: FIXTURES & RESULTS */}
          {section === 'fixtures' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Match Schedule &amp; Scorelines</h2>
                <button
                  type="button"
                  onClick={handleOpenNewFixture}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl transition cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Fixture / Result</span>
                </button>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
                {(content.fixtures || []).map(fix => (
                  <div key={fix.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        <span className="font-semibold text-blue-600 dark:text-blue-400">{fix.status}</span>
                        <span className="mx-2">·</span>
                        <span>{fix.competition}</span>
                        <span className="mx-2">·</span>
                        <span>{fix.date} at {fix.time}</span>
                      </div>
                      <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                        {fix.isHome ? `SC Basimbuzi vs ${fix.opponent}` : `${fix.opponent} vs SC Basimbuzi`}
                        {fix.status === 'COMPLETED' && fix.homeScore !== undefined && fix.awayScore !== undefined && (
                          <span className="ml-2 font-mono text-blue-600 dark:text-blue-400">
                            ({fix.homeScore} – {fix.awayScore})
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{fix.venue}</div>
                      {fix.featured && (
                        <div className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                          Shown on Home page
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setIsNewFixture(false);
                          setEditingFixture({ ...fix });
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteFixture(fix.id)}
                        disabled={isSaving}
                        className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                        title="Delete fixture"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: MERCHANDISE STORE */}
          {section === 'merch' && (
            <form
              onSubmit={e => {
                e.preventDefault();
                persistContent(content, 'Official merchandise catalog updated');
              }}
              className="space-y-6"
            >
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">Merch Payment Instructions</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Shown on the order form so members know exactly where to pay — Mobile Money number, bank account, or both.
                  </p>
                </div>
                <textarea
                  rows={4}
                  value={(content as any).merchPaymentInfo || ''}
                  onChange={e => setContent((prev: PublicSiteContent) => ({ ...prev, merchPaymentInfo: e.target.value } as PublicSiteContent))}
                  placeholder={"e.g.\nMTN MoMo: 0770 000 000 — SC BASIMBUZI\nAirtel Money: 0750 000 000 — SC BASIMBUZI\nUse the exact item price as the amount."}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <ShoppingBag className="w-4 h-4 text-blue-600" />
                      <span>Official Club Merchandise Catalog</span>
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Items here appear on the public Merchandise page (/merchandise). Members order in the app: they pay, upload a payment screenshot, and the treasurer verifies it.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddMerchItem}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Kit Item</span>
                  </button>
                </div>

                {(content.merch || []).length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
                    No merchandise items added yet. Click &ldquo;Add Kit Item&rdquo; to publish official jerseys, scarves, or training wear.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {(content.merch || []).map(item => (
                      <div
                        key={item.id}
                        className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3"
                      >
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                          <div className="md:col-span-4">
                            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Item Name</label>
                            <input
                              type="text"
                              value={item.name}
                              onChange={e => handleUpdateMerchField(item.id, { name: e.target.value })}
                              className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                            />
                          </div>
                          <div className="md:col-span-2">
                            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Price (UGX)</label>
                            <input
                              type="number"
                              min={0}
                              value={item.priceUgx}
                              onChange={e => handleUpdateMerchField(item.id, { priceUgx: Math.max(0, Number(e.target.value) || 0) })}
                              className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                            />
                          </div>
                          <div className="md:col-span-4">
                            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Description</label>
                            <input
                              type="text"
                              value={item.description}
                              onChange={e => handleUpdateMerchField(item.id, { description: e.target.value })}
                              className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                            />
                          </div>
                          <div className="md:col-span-2 flex items-end justify-between gap-2 pt-5">
                            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={item.inStock}
                                onChange={e => handleUpdateMerchField(item.id, { inStock: e.target.checked })}
                              />
                              <span>In Stock</span>
                            </label>
                            <button
                              type="button"
                              onClick={() => handleRemoveMerchItem(item.id)}
                              className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg cursor-pointer"
                              title="Remove item"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-slate-200 dark:border-slate-700/70 items-center">
                          <div className="md:col-span-4">
                            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                              Available Sizes (comma-separated)
                            </label>
                            <input
                              type="text"
                              value={(item.sizes || []).join(', ')}
                              onChange={e =>
                                handleUpdateMerchField(item.id, {
                                  sizes: e.target.value
                                    .split(',')
                                    .map(s => s.trim())
                                    .filter(Boolean)
                                })
                              }
                              placeholder="S, M, L, XL, XXL"
                              className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                            />
                          </div>
                          <div className="md:col-span-8 flex flex-wrap items-center gap-3 pt-4 md:pt-0">
                            <img
                              src={resolveClubImageUrl(item.imageUrl, 'preset:jersey')}
                              alt={item.name}
                              className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shrink-0"
                            />
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer shrink-0">
                              {uploadingTarget === item.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                              <span>{uploadingTarget === item.id ? 'Uploading...' : 'Upload Kit Photo'}</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/gif"
                                className="hidden"
                                disabled={uploadingTarget === item.id}
                                onChange={e => {
                                  const file = e.target.files?.[0];
                                  e.target.value = '';
                                  handleUploadPhoto(item.id, file, url => handleUpdateMerchField(item.id, { imageUrl: url }));
                                }}
                              />
                            </label>
                            <input
                              type="text"
                              value={item.imageUrl}
                              onChange={e => handleUpdateMerchField(item.id, { imageUrl: e.target.value })}
                              placeholder="preset:jersey, /uploads/..., or https://..."
                              className="flex-1 min-w-[180px] px-3 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-2 px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-xl transition cursor-pointer disabled:opacity-60"
                >
                  {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>Save Merchandise Catalog</span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 4: HERO, ABOUT & MEMBER FEE TARGETS */}
          {section === 'profile' && (
            <form
              onSubmit={e => {
                e.preventDefault();
                persistContent(content, 'Homepage hero, about & fee targets saved');
              }}
              className="space-y-6"
            >
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Hero Banner Settings */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-blue-600" />
                    <span>Homepage Hero Banner</span>
                  </h3>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Hero Headline
                    </label>
                    <input
                      type="text"
                      value={content.heroHeadline}
                      onChange={e => setContent(prev => ({ ...prev, heroHeadline: e.target.value }))}
                      className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Hero Subheadline
                    </label>
                    <textarea
                      rows={3}
                      value={content.heroSubheadline}
                      onChange={e => setContent(prev => ({ ...prev, heroSubheadline: e.target.value }))}
                      className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Hero Cover Photo
                    </label>
                    <div className="flex flex-col sm:flex-row gap-3 items-start mb-2">
                      <img
                        src={resolveClubImageUrl(content.heroImageUrl, 'preset:hero')}
                        alt="Hero preview"
                        className="w-28 h-18 object-cover rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0"
                      />
                      <div className="flex-1 w-full space-y-2">
                        <div className="flex flex-wrap gap-2">
                          <select
                            value={content.heroImageUrl.startsWith('preset:') ? content.heroImageUrl : 'custom'}
                            onChange={e => {
                              if (e.target.value !== 'custom') {
                                setContent(prev => ({ ...prev, heroImageUrl: e.target.value }));
                              }
                            }}
                            className="flex-1 min-w-[160px] px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                          >
                            {CLUB_PRESET_IMAGES.map(img => (
                              <option key={img.key} value={img.key}>{img.label}</option>
                            ))}
                            <option value="custom">Uploaded / Custom URL</option>
                          </select>
                          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer shrink-0">
                            {uploadingTarget === 'hero' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                            <span>{uploadingTarget === 'hero' ? 'Uploading...' : 'Upload Photo'}</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              className="hidden"
                              disabled={uploadingTarget === 'hero'}
                              onChange={e => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                handleUploadPhoto('hero', file, url =>
                                  setContent(prev => ({ ...prev, heroImageUrl: url }))
                                );
                              }}
                            />
                          </label>
                        </div>
                        <input
                          type="text"
                          value={content.heroImageUrl}
                          onChange={e => setContent(prev => ({ ...prev, heroImageUrl: e.target.value }))}
                          placeholder="preset:hero, /uploads/..., or https://..."
                          className="w-full px-3.5 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* About Club */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-blue-600" />
                    <span>Club Profile &amp; Training Details</span>
                  </h3>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      About Section Title
                    </label>
                    <input
                      type="text"
                      value={content.aboutTitle}
                      onChange={e => setContent(prev => ({ ...prev, aboutTitle: e.target.value }))}
                      className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      About Story
                    </label>
                    <textarea
                      rows={4}
                      value={content.aboutText}
                      onChange={e => setContent(prev => ({ ...prev, aboutText: e.target.value }))}
                      className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Founded Year
                      </label>
                      <input
                        type="text"
                        value={content.clubFoundedYear}
                        onChange={e => setContent(prev => ({ ...prev, clubFoundedYear: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Home Ground
                      </label>
                      <input
                        type="text"
                        value={content.homeGround}
                        onChange={e => setContent(prev => ({ ...prev, homeGround: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Training Schedule
                      </label>
                      <input
                        type="text"
                        value={content.trainingSchedule}
                        onChange={e => setContent(prev => ({ ...prev, trainingSchedule: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Season Contribution Target (for Member Portal /me Balance Tracker) */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-blue-600" />
                    <span>Member Contribution Target (/me Member Portal)</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Standard member targets are assigned automatically once gender is filled (Male: 50,000 UGX · Female: 30,000 UGX).
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Target Label
                    </label>
                    <input
                      type="text"
                      value={content.membershipTargetLabel || '2026 Season Membership Contribution'}
                      onChange={e => setContent(prev => ({ ...prev, membershipTargetLabel: e.target.value }))}
                      placeholder="e.g. 2026 Season Membership Contribution"
                      className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Standard Male / Base Target (UGX)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={content.membershipTargetUgx ?? 50000}
                      onChange={e => setContent(prev => ({ ...prev, membershipTargetUgx: Math.max(0, Number(e.target.value) || 0) }))}
                      className="w-full px-3.5 py-2 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-2 px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-xl transition cursor-pointer disabled:opacity-60"
                >
                  {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>Save Site Profile &amp; Targets</span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 4: SUPPORTER INQUIRIES */}
          {section === 'inquiries' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
              {inquiries.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  No supporter or membership inquiries submitted yet. Inquiries from the public &ldquo;Join Club&rdquo; form will appear here.
                </div>
              ) : (
                inquiries.map(inq => (
                  <div key={inq.id} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className={`font-bold ${inq.status === 'NEW' ? 'text-blue-600 dark:text-blue-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                          {inq.status}
                        </span>
                        <span>·</span>
                        <span>{inq.interest}</span>
                        <span>·</span>
                        <span className="tabular-nums">{new Date(inq.createdAt).toLocaleDateString()}</span>
                      </div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white">{inq.fullName}</div>
                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Phone className="w-3.5 h-3.5 text-emerald-600" />
                          {inq.phone}
                        </span>
                        {inq.email && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="w-3.5 h-3.5 text-blue-600" />
                            {inq.email}
                          </span>
                        )}
                      </div>
                      {inq.message && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 pt-1">{inq.message}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          openWhatsAppChat(
                            inq.phone,
                            `Hello ${inq.fullName}, thank you for contacting SC Basimbuzi regarding ${inq.interest}. How can we assist you?`
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        WhatsApp Reply
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleInquiryStatus(inq)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{inq.status === 'NEW' ? 'Mark Contacted' : 'Reopen'}</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </>
      )}

      {/* Article Editor Modal */}
      {editingPost && (
        <Modal
          onClose={() => setEditingPost(null)}
          title={isNewPost ? 'Publish New Club Article' : 'Edit Club Article'}
          size="lg"
        >
          <form onSubmit={handleSavePost} className="flex flex-col flex-1 min-h-0">
            <ModalBody className="p-6 space-y-4">

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Title *</label>
              <input
                type="text"
                required
                value={editingPost.title}
                onChange={e => setEditingPost({ ...editingPost, title: e.target.value })}
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Category</label>
                <select
                  value={editingPost.category}
                  onChange={e => setEditingPost({ ...editingPost, category: e.target.value as NewsCategory })}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                >
                  {NEWS_CATEGORIES.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Publish Date</label>
                <input
                  type="date"
                  value={editingPost.publishedAt}
                  onChange={e => setEditingPost({ ...editingPost, publishedAt: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Status</label>
                <select
                  value={editingPost.status}
                  onChange={e => setEditingPost({ ...editingPost, status: e.target.value as 'PUBLISHED' | 'DRAFT' })}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                >
                  <option value="PUBLISHED">Published</option>
                  <option value="DRAFT">Draft</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Published By (Author) *
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  required
                  list="cms-author-suggestions"
                  value={editingPost.author}
                  onChange={e => setEditingPost({ ...editingPost, author: e.target.value })}
                  placeholder="e.g. SC Basimbuzi Media Desk or Staff Name"
                  className="w-full pl-9 pr-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
                <datalist id="cms-author-suggestions">
                  <option value="SC Basimbuzi Media Desk" />
                  <option value="Club Secretariat" />
                  <option value="Head Coach" />
                  <option value="Academy Outreach" />
                  {users
                    .filter(u => u.status === 'ACTIVE' && u.name)
                    .map(u => (
                      <option key={u.email} value={u.name} />
                    ))}
                </datalist>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Photos (up to 3)
                <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">
                  — slot 1 is the top image used for sharing; all photos rotate as a slideshow on the article page
                </span>
              </label>
              <div className="space-y-3">
                {/* Slot 1 — Cover / top image (existing behaviour preserved) */}
                <div className="flex flex-col sm:flex-row gap-3 items-start">
                  <img
                    src={resolveClubImageUrl(editingPost.coverImage, 'preset:matchday')}
                    alt="Article cover preview"
                    className="w-24 h-16 object-cover rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0"
                  />
                  <div className="flex-1 w-full space-y-2">
                    <div className="flex flex-wrap gap-2">
                      <select
                        value={editingPost.coverImage.startsWith('preset:') ? editingPost.coverImage : 'custom'}
                        onChange={e => {
                          if (e.target.value !== 'custom') {
                            setEditingPost({ ...editingPost, coverImage: e.target.value });
                          }
                        }}
                        className="flex-1 min-w-[150px] px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                      >
                        {CLUB_PRESET_IMAGES.map(img => (
                          <option key={img.key} value={img.key}>{img.label}</option>
                        ))}
                        <option value="custom">Uploaded / Custom URL</option>
                      </select>
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer shrink-0">
                        {uploadingTarget === 'article' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                        <span>{uploadingTarget === 'article' ? 'Uploading...' : 'Upload Photo'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="hidden"
                          disabled={uploadingTarget === 'article'}
                          onChange={e => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            handleUploadPhoto('article', file, url =>
                              setEditingPost(prev => (prev ? { ...prev, coverImage: url } : null))
                            );
                          }}
                        />
                      </label>
                    </div>
                    <input
                      type="text"
                      value={editingPost.coverImage}
                      onChange={e => setEditingPost({ ...editingPost, coverImage: e.target.value })}
                      placeholder="preset:matchday, /uploads/..., or https://..."
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                </div>

                {/* Slots 2 & 3 — optional extra photos */}
                {(editingPost.extraImages || []).slice(0, 2).map((value, slotIndex) => {
                  const uploadKey = `article-extra-${slotIndex}`;
                  return (
                    <div key={slotIndex} className="flex flex-col sm:flex-row gap-3 items-start">
                      <img
                        src={resolveClubImageUrl(value, 'preset:matchday')}
                        alt={`Article photo ${slotIndex + 2} preview`}
                        className="w-24 h-16 object-cover rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0"
                      />
                      <div className="flex-1 w-full space-y-2">
                        <div className="flex flex-wrap gap-2">
                          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer shrink-0">
                            {uploadingTarget === uploadKey ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                            <span>{uploadingTarget === uploadKey ? 'Uploading...' : `Upload Photo ${slotIndex + 2}`}</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              className="hidden"
                              disabled={uploadingTarget === uploadKey}
                              onChange={e => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                handleUploadPhoto(uploadKey, file, url =>
                                  setEditingPost(prev => {
                                    if (!prev) return null;
                                    const next = [...(prev.extraImages || [])];
                                    next[slotIndex] = url;
                                    return { ...prev, extraImages: next.filter(Boolean).slice(0, 2) };
                                  })
                                );
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingPost(prev =>
                                prev
                                  ? { ...prev, extraImages: (prev.extraImages || []).filter((_, i) => i !== slotIndex) }
                                  : null
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        </div>
                        <input
                          type="text"
                          value={value}
                          onChange={e => {
                            const nextValue = e.target.value;
                            setEditingPost(prev => {
                              if (!prev) return null;
                              const next = [...(prev.extraImages || [])];
                              while (next.length < slotIndex + 1) next.push('');
                              next[slotIndex] = nextValue;
                              return { ...prev, extraImages: next };
                            });
                          }}
                          placeholder={`Photo ${slotIndex + 2} URL (optional) — /uploads/... or https://...`}
                          className="w-full px-3 py-1.5 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                        />
                      </div>
                    </div>
                  );
                })}

                {(editingPost.extraImages || []).filter(Boolean).length < 2 &&
                  (editingPost.extraImages || []).length < 2 && (
                  <button
                    type="button"
                    onClick={() =>
                      setEditingPost(prev =>
                        prev
                          ? {
                              ...prev,
                              extraImages: [...(prev.extraImages || []).filter(Boolean), ''].slice(0, 2)
                            }
                          : null
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>
                      Add Photo {(editingPost.extraImages || []).filter(Boolean).length + 2} of 3
                    </span>
                  </button>
                )}
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {(editingPost.extraImages || []).filter(Boolean).length + 1} photo
                  {((editingPost.extraImages || []).filter(Boolean).length + 1) === 1 ? '' : 's'} attached · maximum 3. Photos auto-rotate every 3 seconds on the article page.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Short Summary *</label>
              <textarea
                rows={2}
                required
                value={editingPost.summary}
                onChange={e => setEditingPost({ ...editingPost, summary: e.target.value })}
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Full Story Content</label>
              <textarea
                rows={5}
                value={editingPost.content}
                onChange={e => setEditingPost({ ...editingPost, content: e.target.value })}
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
            </div>

          </ModalBody>
          <ModalFooter className="flex items-center justify-between">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(editingPost.featured)}
                onChange={e => setEditingPost({ ...editingPost, featured: e.target.checked })}
              />
              <span>Feature as lead homepage story</span>
            </label>

            <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingPost(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl cursor-pointer"
                >
                  {isSaving ? 'Saving...' : 'Save Article'}
                </button>
              </div>
          </ModalFooter>
          </form>
        </Modal>
      )}

      {/* Committee Member Editor Modal */}
      {editingMember && (
        <Modal
          onClose={() => setEditingMember(null)}
          title={isNewMember ? 'Add Committee Member' : 'Edit Committee Member'}
          size="md"
        >
          <form onSubmit={handleSaveMember} className="flex flex-col flex-1 min-h-0">
            <ModalBody className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={editingMember.name}
                    onChange={e => setEditingMember({ ...editingMember, name: e.target.value })}
                    placeholder="e.g. Happy Mwami"
                    className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Committee Seat</label>
                  <select
                    value={editingMember.seat}
                    onChange={e => setEditingMember({ ...editingMember, seat: e.target.value as CommitteeSeat })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  >
                    <option value="PRESIDENT">President (About page card)</option>
                    <option value="VICE_PRESIDENT">Vice President (About page card)</option>
                    <option value="MEMBER">Committee Member (committee page)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Position / Title *</label>
                <input
                  type="text"
                  required
                  value={editingMember.position}
                  onChange={e => setEditingMember({ ...editingMember, position: e.target.value })}
                  placeholder="e.g. President, Treasurer, Head of Media"
                  className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Portrait Photo
                  <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">— optional, shown as a circle</span>
                </label>
                <div className="flex flex-col sm:flex-row gap-3 items-start">
                  {editingMember.photo ? (
                    <img
                      src={resolveClubImageUrl(editingMember.photo, 'preset:supporters')}
                      alt="Portrait preview"
                      className="w-16 h-16 object-cover rounded-full border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-slate-400 shrink-0">
                      <UserIcon className="w-6 h-6" />
                    </div>
                  )}
                  <div className="flex-1 space-y-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer shrink-0">
                      {uploadingTarget === 'committee-photo' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                      <span>{uploadingTarget === 'committee-photo' ? 'Uploading...' : 'Upload Portrait'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        disabled={uploadingTarget === 'committee-photo'}
                        onChange={e => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          handleUploadPhoto('committee-photo', file, url =>
                            setEditingMember(prev => (prev ? { ...prev, photo: url } : null))
                          );
                        }}
                      />
                    </label>
                    {editingMember.photo && (
                      <button
                        type="button"
                        onClick={() => setEditingMember({ ...editingMember, photo: '' })}
                        className="block text-xs font-semibold text-red-600 dark:text-red-400 cursor-pointer"
                      >
                        Remove photo
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Short Bio
                  <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">— one or two lines (max 300 characters)</span>
                </label>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={editingMember.bio || ''}
                  onChange={e => setEditingMember({ ...editingMember, bio: e.target.value })}
                  placeholder="e.g. Leads the club's day-to-day operations and community programs."
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
              </div>
            </ModalBody>
            <ModalFooter className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl transition cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isNewMember ? 'Add to Committee' : 'Save Changes'}</span>
              </button>
            </ModalFooter>
          </form>
        </Modal>
      )}

      {/* Fixture Editor Modal */}
      {editingFixture && (
        <Modal
          onClose={() => setEditingFixture(null)}
          title={isNewFixture ? 'Add Match Fixture' : 'Edit Fixture / Result'}
          size="md"
        >
          <form onSubmit={handleSaveFixture} className="flex flex-col flex-1 min-h-0">
            <ModalBody className="p-6 space-y-4">

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Opponent *</label>
                <input
                  type="text"
                  required
                  value={editingFixture.opponent}
                  onChange={e => setEditingFixture({ ...editingFixture, opponent: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Competition</label>
                <input
                  type="text"
                  value={editingFixture.competition}
                  onChange={e => setEditingFixture({ ...editingFixture, competition: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Date</label>
                <input
                  type="date"
                  value={editingFixture.date}
                  onChange={e => setEditingFixture({ ...editingFixture, date: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Kickoff Time</label>
                <input
                  type="text"
                  value={editingFixture.time}
                  onChange={e => setEditingFixture({ ...editingFixture, time: e.target.value })}
                  placeholder="16:00"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Match Status</label>
                <select
                  value={editingFixture.status}
                  onChange={e =>
                    setEditingFixture({
                      ...editingFixture,
                      status: e.target.value as ClubFixture['status']
                    })
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                >
                  <option value="UPCOMING">Upcoming</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="POSTPONED">Postponed</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Venue</label>
                <input
                  type="text"
                  value={editingFixture.venue}
                  onChange={e => setEditingFixture({ ...editingFixture, venue: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 pt-5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingFixture.isHome}
                  onChange={e => setEditingFixture({ ...editingFixture, isHome: e.target.checked })}
                />
                <span>SC Basimbuzi is Home Team</span>
              </label>
            </div>

            <label className="flex items-start gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(editingFixture.featured)}
                onChange={e => setEditingFixture({ ...editingFixture, featured: e.target.checked })}
                className="mt-0.5"
              />
              <span>
                Show this fixture or result on the Home page
                <span className="block font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                  Selecting this replaces the current Home-page match.
                </span>
              </span>
            </label>

            {editingFixture.status === 'COMPLETED' && (
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Home Score
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={editingFixture.homeScore ?? 0}
                      onChange={e => setEditingFixture({ ...editingFixture, homeScore: Number(e.target.value) || 0 })}
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Away Score
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={editingFixture.awayScore ?? 0}
                      onChange={e => setEditingFixture({ ...editingFixture, awayScore: Number(e.target.value) || 0 })}
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Match Summary (Optional)
                  </label>
                  <input
                    type="text"
                    value={editingFixture.summary || ''}
                    onChange={e => setEditingFixture({ ...editingFixture, summary: e.target.value })}
                    className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              </div>
            )}

          </ModalBody>
          <ModalFooter className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingFixture(null)}
              className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                {isSaving ? 'Saving...' : 'Save Fixture'}
              </button>
          </ModalFooter>
          </form>
        </Modal>
      )}
    </div>
  );
};
