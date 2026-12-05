import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { readFileAsDataUrl } from '../constants/club';
import { ClubDocument } from '../types';
import { Download, FileText, Loader2, RefreshCw, Search, Trash2, Upload } from 'lucide-react';

const CATEGORY_OPTIONS: Array<{ key: ClubDocument['category']; label: string }> = [
  { key: 'MINUTES', label: 'Meeting Minutes' },
  { key: 'CONTRACT', label: 'Contracts' },
  { key: 'POLICY', label: 'Policies & Constitution' },
  { key: 'FINANCE', label: 'Finance Records' },
  { key: 'OTHER', label: 'Other Documents' }
];

const CATEGORY_CHIP: Record<string, string> = {
  MINUTES: 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800',
  CONTRACT: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  POLICY: 'bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800',
  FINANCE: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  OTHER: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
};

const formatSize = (bytes: number): string => {
  if (!bytes) return '—';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export const ClubDocumentsView: React.FC = () => {
  const { addToast, currentUser } = useApp();
  const [loading, setLoading] = useState(true);
  const [documents, setDocuments] = useState<ClubDocument[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [busy, setBusy] = useState('');
  const [showUpload, setShowUpload] = useState(false);
  const [uploadForm, setUploadForm] = useState({ title: '', category: 'MINUTES' as ClubDocument['category'], meetingDate: '', notes: '' });
  const [file, setFile] = useState<File | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const role = currentUser?.role || '';

  const load = useCallback(async () => {
    setLoading(true);
    const res = await api.adminGet<{ documents: ClubDocument[]; canManage: boolean; categoryCounts: Record<string, number> }>('admin/documents');
    if (res && (res as any).success) {
      setDocuments((res as any).data.documents || []);
      setCanManage(Boolean((res as any).data.canManage));
    } else {
      addToast((res as any)?.error || 'Could not load club documents.', 'error');
    }
    setLoading(false);
  }, [addToast]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = documents.filter(d => {
    if (categoryFilter !== 'ALL' && d.category !== categoryFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return `${d.title} ${d.fileName} ${d.notes}`.toLowerCase().includes(q);
  });

  const submitUpload = async () => {
    if (!uploadForm.title.trim() || uploadForm.title.trim().length < 2) {
      addToast('Enter a document title.', 'error');
      return;
    }
    if (!file) {
      addToast('Choose the PDF / image / document file to upload.', 'error');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      addToast('File must be 4 MB or smaller. Export or compress it first.', 'error');
      return;
    }
    setUploadBusy(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await api.adminAction('admin/documents', 'POST', {
        title: uploadForm.title.trim(),
        category: uploadForm.category,
        meetingDate: uploadForm.meetingDate,
        notes: uploadForm.notes.trim(),
        dataUrl,
        fileName: file.name
      });
      if (res && res.success) {
        addToast(res.message || 'Document uploaded.', 'success');
        setShowUpload(false);
        setUploadForm({ title: '', category: 'MINUTES', meetingDate: '', notes: '' });
        setFile(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        await load();
      } else {
        addToast((res && res.error) || 'Upload failed.', 'error');
      }
    } catch (err: any) {
      addToast(err?.message || 'Upload failed.', 'error');
    }
    setUploadBusy(false);
  };

  const openFile = async (doc: ClubDocument) => {
    setBusy(doc.id);
    const res = await api.adminAction(`admin/documents/${encodeURIComponent(doc.id)}/file`, 'POST');
    setBusy('');
    if (res && res.success && res.data?.url) {
      window.open(res.data.url, '_blank', 'noopener');
    } else {
      addToast((res && res.error) || 'Could not open the document.', 'error');
    }
  };

  const deleteDoc = async (doc: ClubDocument) => {
    if (!window.confirm(`Remove "${doc.title}" from the documents list? This is logged in the audit trail.`)) return;
    setBusy(doc.id);
    const res = await api.adminAction(`admin/documents/${encodeURIComponent(doc.id)}/delete`, 'POST');
    setBusy('');
    if (res && res.success) {
      addToast(res.message || 'Document removed.', 'success');
      await load();
    } else {
      addToast((res && res.error) || 'Delete failed.', 'error');
    }
  };

  const canWrite =
    canManage &&
    (['OWNER', 'ADMIN'].includes(role) || true); // server enforces per-permission; UI follows the server's canManage flag

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">Secretariat</p>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white mt-1">
            Club Documents
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Meeting minutes, player contracts, policies and finance records — visible to the secretary, president, vice president and administrators.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-slate-400 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={() => setShowUpload(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload document
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCategoryFilter('ALL')}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
              categoryFilter === 'ALL'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-slate-900 dark:border-white'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
            }`}
          >
            All ({documents.length})
          </button>
          {CATEGORY_OPTIONS.map(opt => {
            const count = documents.filter(d => d.category === opt.key).length;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setCategoryFilter(opt.key)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                  categoryFilter === opt.key
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-slate-900 dark:border-white'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {opt.label} {count > 0 && <span className="opacity-70">({count})</span>}
              </button>
            );
          })}
        </div>
        <div className="relative sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search documents"
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
          />
        </div>
      </div>

      <div className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden">
        {loading ? (
          <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
            <span>Loading club documents…</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm text-slate-500 dark:text-slate-400">No documents here yet.</p>
            {canWrite && <p className="text-xs text-slate-400">Upload meeting minutes, contracts or policies with the button above.</p>}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-semibold">Document</th>
                  <th className="px-4 py-3 font-semibold">Category</th>
                  <th className="px-4 py-3 font-semibold">Meeting date</th>
                  <th className="px-4 py-3 font-semibold">Uploaded</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map(doc => (
                  <tr key={doc.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-white">{doc.title}</div>
                      <div className="text-[11px] text-slate-400 font-mono">{doc.id} · {doc.fileName} · {formatSize(doc.fileSize)}</div>
                      {doc.notes && <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{doc.notes}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-1 rounded-md text-[11px] font-semibold border ${CATEGORY_CHIP[doc.category] || CATEGORY_CHIP.OTHER}`}>
                        {CATEGORY_OPTIONS.find(o => o.key === doc.category)?.label || doc.category}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{doc.meetingDate || '—'}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      <div>{String(doc.uploadedAt || '').slice(0, 10)}</div>
                      <div className="text-[11px] text-slate-400">{doc.uploadedBy}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={busy === doc.id}
                          onClick={() => openFile(doc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
                        >
                          {busy === doc.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                          Open
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => deleteDoc(doc)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 cursor-pointer"
                            aria-label={`Delete ${doc.title}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Upload modal */}
      {showUpload && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4" onClick={() => setShowUpload(false)}>
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-6 space-y-4 max-h-[90vh] overflow-auto" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Upload a club document</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">PDF, JPG or PNG up to 4 MB. Stored in a private bucket — only authorized officials can open it, and every download is logged.</p>
            <div className="space-y-3">
              <input
                type="text"
                value={uploadForm.title}
                onChange={e => setUploadForm({ ...uploadForm, title: e.target.value })}
                placeholder="Document title * (e.g. Executive Meeting Minutes — 5 Dec 2026)"
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
              <select
                value={uploadForm.category}
                onChange={e => setUploadForm({ ...uploadForm, category: e.target.value as ClubDocument['category'] })}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              >
                {CATEGORY_OPTIONS.map(o => (
                  <option key={o.key} value={o.key}>{o.label}</option>
                ))}
              </select>
              <input
                type="date"
                value={uploadForm.meetingDate}
                onChange={e => setUploadForm({ ...uploadForm, meetingDate: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
              <input
                type="text"
                value={uploadForm.notes}
                onChange={e => setUploadForm({ ...uploadForm, notes: e.target.value })}
                placeholder="Notes (optional)"
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                onChange={e => setFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-blue-700 file:text-white file:text-xs file:font-semibold file:cursor-pointer"
              />
              {file && <div className="text-[11px] text-slate-500">Selected: {file.name} ({formatSize(file.size)})</div>}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowUpload(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">Cancel</button>
              <button
                type="button"
                disabled={uploadBusy}
                onClick={submitUpload}
                className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-2"
              >
                {uploadBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                Upload
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
