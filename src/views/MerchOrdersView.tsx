import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { MERCH_STATUS_META } from '../constants/club';
import { MerchAnalytics, MerchOrder, MerchOrderStatus } from '../types';
import {
  BadgeCheck,
  Ban,
  CheckCircle2,
  ChevronDown,
  Clock,
  Loader2,
  Package,
  PackageCheck,
  RefreshCw,
  Search,
  Truck,
  XCircle
} from 'lucide-react';

const STATUS_FILTERS: Array<{ key: string; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'PAYMENT_SUBMITTED', label: 'Awaiting verification' },
  { key: 'PAYMENT_APPROVED', label: 'Verified — to prepare' },
  { key: 'READY', label: 'Ready' },
  { key: 'DELIVERED', label: 'Delivered' },
  { key: 'PLACED', label: 'Proof pending' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'CANCELLED', label: 'Cancelled' }
];

const formatUgx = (value: unknown): string => `UGX ${Math.round(Number(value) || 0).toLocaleString('en-US')}`;

const StatusChip: React.FC<{ status: string }> = ({ status }) => {
  const meta = MERCH_STATUS_META[status] || MERCH_STATUS_META.PLACED;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap ${meta.chip}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
};

export const MerchOrdersView: React.FC = () => {
  const { addToast } = useApp();
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<MerchOrder[]>([]);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [perms, setPerms] = useState({ canApprove: false, canFulfil: false, canCancel: false });
  const [analytics, setAnalytics] = useState<MerchAnalytics | null>(null);
  const [filter, setFilter] = useState('ALL');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState('');
  const [expandedId, setExpandedId] = useState('');
  const [events, setEvents] = useState<Record<string, any[]>>({});
  const [rejectId, setRejectId] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [deliverId, setDeliverId] = useState('');
  const [deliveryNote, setDeliveryNote] = useState('');
  const [cancelId, setCancelId] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [proofUrl, setProofUrl] = useState<{ id: string; url: string } | null>(null);
  const [showSupplier, setShowSupplier] = useState(false);
  const [supplierForm, setSupplierForm] = useState({ payee: '', amount: '', paymentMethod: 'Mobile Money', paymentReference: '', description: '' });
  const [supplierBusy, setSupplierBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [ordersRes, analyticsRes] = await Promise.all([
      api.adminGet<{ orders: MerchOrder[]; statusCounts: Record<string, number>; permissions: any }>('admin/merch/orders'),
      api.adminGet<MerchAnalytics>('admin/merch/analytics')
    ]);
    if (ordersRes && (ordersRes as any).success) {
      const data = (ordersRes as any).data;
      setOrders(data.orders || []);
      setStatusCounts(data.statusCounts || {});
      setPerms(data.permissions || { canApprove: false, canFulfil: false, canCancel: false });
    } else {
      addToast((ordersRes as any)?.error || 'Could not load merch orders.', 'error');
    }
    if (analyticsRes && (analyticsRes as any).success) setAnalytics((analyticsRes as any).data);
    setLoading(false);
  }, [addToast]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter(o => {
      if (filter !== 'ALL' && o.status !== filter) return false;
      if (!q) return true;
      return `${o.id} ${o.memberName} ${o.memberEmail} ${o.itemName} ${o.location}`.toLowerCase().includes(q);
    });
  }, [orders, filter, query]);

  const act = async (orderId: string, action: 'approve' | 'ready' | 'deliver' | 'reject' | 'cancel', body?: any) => {
    setBusyId(orderId + action);
    const res = await api.adminAction(`admin/merch/orders/${encodeURIComponent(orderId)}/${action}`, 'POST', body || {});
    setBusyId('');
    if (res && res.success) {
      addToast(res.message || 'Order updated.', 'success');
      setRejectId('');
      setRejectReason('');
      setDeliverId('');
      setDeliveryNote('');
      setCancelId('');
      setCancelReason('');
      await load();
    } else {
      addToast((res && res.error) || 'Action failed.', 'error');
    }
  };

  const openDetail = async (orderId: string) => {
    if (expandedId === orderId) {
      setExpandedId('');
      return;
    }
    setExpandedId(orderId);
    const res = await api.adminGet<{ order: MerchOrder; events: any[] }>(`admin/merch/orders/${encodeURIComponent(orderId)}`);
    if (res && (res as any).success) {
      setEvents(prev => ({ ...prev, [orderId]: (res as any).data.events || [] }));
    }
  };

  const viewProof = async (orderId: string) => {
    setBusyId(orderId + 'proof');
    const res = await api.adminAction(`admin/merch/orders/${encodeURIComponent(orderId)}/proof`, 'POST');
    setBusyId('');
    if (res && res.success && res.data?.url) {
      setProofUrl({ id: orderId, url: res.data.url });
    } else {
      addToast((res && res.error) || 'Could not open the payment proof.', 'error');
    }
  };

  const submitSupplierPayment = async () => {
    const amount = Number(supplierForm.amount);
    if (!supplierForm.payee.trim() || !Number.isFinite(amount) || amount <= 0) {
      addToast('Enter the supplier name and a valid amount.', 'error');
      return;
    }
    setSupplierBusy(true);
    const res = await api.adminAction('admin/merch/supplier-payment', 'POST', {
      payee: supplierForm.payee.trim(),
      amount,
      paymentMethod: supplierForm.paymentMethod,
      paymentReference: supplierForm.paymentReference.trim(),
      description: supplierForm.description.trim()
    });
    setSupplierBusy(false);
    if (res && res.success) {
      addToast(res.message || 'Supplier payment recorded.', 'success');
      setShowSupplier(false);
      setSupplierForm({ payee: '', amount: '', paymentMethod: 'Mobile Money', paymentReference: '', description: '' });
      await load();
    } else {
      addToast((res && res.error) || 'Could not record the supplier payment.', 'error');
    }
  };

  const summaryCards = useMemo(() => {
    const submitted = statusCounts['PAYMENT_SUBMITTED'] || 0;
    const toPrepare = statusCounts['PAYMENT_APPROVED'] || 0;
    const ready = statusCounts['READY'] || 0;
    const delivered = statusCounts['DELIVERED'] || 0;
    return [
      { label: 'Awaiting your verification', value: String(submitted), accent: 'text-amber-600 dark:text-amber-400', icon: Clock },
      { label: 'Verified — to prepare', value: String(toPrepare), accent: 'text-sky-600 dark:text-sky-400', icon: Package },
      { label: 'Ready for handover', value: String(ready), accent: 'text-violet-600 dark:text-violet-400', icon: PackageCheck },
      { label: 'Delivered', value: String(delivered), accent: 'text-emerald-600 dark:text-emerald-400', icon: BadgeCheck }
    ];
  }, [statusCounts]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">Merch Desk</p>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white mt-1">
            Merchandise Orders
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Verify member payments (treasurer), confirm delivery (procurement &amp; logistics), and track the merch money.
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
          {(perms.canFulfil || perms.canApprove) && (
            <button
              type="button"
              onClick={() => setShowSupplier(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
            >
              <Truck className="w-3.5 h-3.5" />
              Record supplier payment
            </button>
          )}
        </div>
      </div>

      {/* Money analytics */}
      {analytics && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Received (approved+)</div>
            <div className="text-xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">{formatUgx(analytics.revenueUgx)}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">{analytics.revenueOrders} paid order(s) · {analytics.totalOrders} total</div>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Paid to producers</div>
            <div className="text-xl font-extrabold text-red-700 dark:text-red-400 mt-1 tabular-nums">{formatUgx(analytics.supplierSpendUgx)}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">{analytics.supplierPayments} supplier payment(s)</div>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Merch margin</div>
            <div className={`text-xl font-extrabold mt-1 tabular-nums ${analytics.marginUgx >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
              {formatUgx(analytics.marginUgx)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Received − paid out</div>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Ordered by</div>
            <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">{analytics.distinctMembers} member(s)</div>
            <div className="text-[11px] text-slate-400 mt-0.5">{analytics.unitsByItem.reduce((s, u) => s + u.units, 0)} unit(s) across {analytics.unitsByItem.length} variant(s)</div>
          </div>
        </div>
      )}

      {/* Queue cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {summaryCards.map(card => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-3">
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${card.accent} bg-slate-50 dark:bg-slate-800`}>
                <Icon className="w-4.5 h-4.5" />
              </div>
              <div>
                <div className={`text-xl font-extrabold tabular-nums ${card.accent}`}>{card.value}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{card.label}</div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map(f => {
            const count = f.key === 'ALL' ? orders.length : statusCounts[f.key] || 0;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                  filter === f.key
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-slate-900 dark:border-white'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                }`}
              >
                {f.label} {count > 0 && <span className="ml-1 tabular-nums opacity-70">({count})</span>}
              </button>
            );
          })}
        </div>
        <div className="relative sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search order no / member / item / location"
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
          />
        </div>
      </div>

      {/* Orders table */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden">
        {loading ? (
          <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
            <span>Loading merch orders…</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <Package className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm text-slate-500 dark:text-slate-400">No orders in this queue yet.</p>
            <p className="text-xs text-slate-400 dark:text-slate-500">Member orders from the public merch page will appear here automatically.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-semibold">Order</th>
                  <th className="px-4 py-3 font-semibold">Member</th>
                  <th className="px-4 py-3 font-semibold">Item</th>
                  <th className="px-4 py-3 font-semibold">Location</th>
                  <th className="px-4 py-3 font-semibold text-right">Amount</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map(order => {
                  const isBusy = busyId.startsWith(order.id);
                  return (
                    <React.Fragment key={order.id}>
                      <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {order.id}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-white">{order.memberName}</div>
                          <div className="text-[11px] text-slate-400">{order.memberPhone || order.memberEmail}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-slate-800 dark:text-slate-200 font-medium">{order.itemName} ({order.size})</div>
                          {(order.shirtName || order.shirtNumber > 0) && (
                            <div className="text-[11px] text-blue-700 dark:text-blue-400 font-semibold">
                              Print: {order.shirtName || '—'}{order.shirtNumber > 0 ? ` #${order.shirtNumber}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300 max-w-[180px] truncate" title={order.location}>
                          {order.location}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                          {formatUgx(order.priceUgx)}
                        </td>
                        <td className="px-4 py-3"><StatusChip status={order.status} /></td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            {order.hasProof && perms.canApprove && (
                              <button
                                type="button"
                                onClick={() => viewProof(order.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                              >
                                View proof
                              </button>
                            )}
                            {order.status === 'PAYMENT_SUBMITTED' && perms.canApprove && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => act(order.id, 'approve')}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                                >
                                  {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle2 className="w-3 h-3" />}
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => { setRejectId(order.id); setRejectReason(''); }}
                                  className="px-2.5 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-[11px] font-semibold cursor-pointer"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            {order.status === 'PAYMENT_APPROVED' && perms.canFulfil && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => act(order.id, 'ready')}
                                className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                              >
                                {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <PackageCheck className="w-3 h-3" />}
                                Mark ready
                              </button>
                            )}
                            {order.status === 'READY' && perms.canFulfil && (
                              <button
                                type="button"
                                onClick={() => { setDeliverId(order.id); setDeliveryNote(''); }}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                              >
                                <Truck className="w-3 h-3" />
                                Mark delivered
                              </button>
                            )}
                            {perms.canCancel && !['CANCELLED', 'DELIVERED'].includes(order.status) && (
                              <button
                                type="button"
                                onClick={() => { setCancelId(order.id); setCancelReason(''); }}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer inline-flex items-center gap-1"
                              >
                                <Ban className="w-3 h-3" />
                                Cancel
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openDetail(order.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                              aria-label="Toggle order timeline"
                            >
                              <ChevronDown className={`w-4 h-4 transition-transform ${expandedId === order.id ? 'rotate-180' : ''}`} />
                            </button>
                          </div>
                        </td>
                      </tr>
                      {expandedId === order.id && (
                        <tr className="bg-slate-50/70 dark:bg-slate-800/30">
                          <td colSpan={7} className="px-6 py-4">
                            <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-2">Order timeline</div>
                            <div className="space-y-1.5">
                              {(events[order.id] || []).map(ev => (
                                <div key={ev.id} className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                                  <span className="font-mono text-slate-400">{String(ev.createdAt || '').slice(0, 16).replace('T', ' ')}</span>
                                  <span className="font-semibold text-slate-800 dark:text-slate-100">{ev.fromStatus || '—'} → {ev.toStatus}</span>
                                  {ev.actor && <span className="text-slate-400">by {ev.actor}</span>}
                                  {ev.note && <span className="text-slate-500 dark:text-slate-400">· {ev.note}</span>}
                                </div>
                              ))}
                              {(events[order.id] || []).length === 0 && (
                                <div className="text-[11px] text-slate-400">Loading timeline…</div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Proof viewer modal */}
      {proofUrl && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4" onClick={() => setProofUrl(null)}>
          <div className="max-w-3xl w-full max-h-[85vh] overflow-auto rounded-2xl bg-white dark:bg-slate-900 p-4 space-y-3" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-slate-900 dark:text-white">Payment proof — {proofUrl.id}</div>
              <button type="button" onClick={() => setProofUrl(null)} className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer">Close</button>
            </div>
            {proofUrl.url.toLowerCase().includes('.pdf') ? (
              <iframe src={proofUrl.url} title="Payment proof" className="w-full h-[60vh] rounded-xl border border-slate-200 dark:border-slate-700" />
            ) : (
              <img src={proofUrl.url} alt={`Payment proof for ${proofUrl.id}`} className="w-full rounded-xl" />
            )}
            <p className="text-[11px] text-slate-400">Secure link expires in 5 minutes. Viewing is logged in the audit trail.</p>
          </div>
        </div>
      )}

      {/* Reject modal */}
      {rejectId && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4" onClick={() => setRejectId('')}>
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-6 space-y-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Reject payment proof — {rejectId}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">The member will receive this reason by email and can re-upload a clearer screenshot.</p>
            <textarea
              value={rejectReason}
              onChange={e => setRejectReason(e.target.value)}
              rows={3}
              placeholder="e.g. The screenshot is blurry / the amount does not match / no transaction ID visible"
              className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectId('')} className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">Keep waiting</button>
              <button
                type="button"
                disabled={rejectReason.trim().length < 3 || busyId !== ''}
                onClick={() => act(rejectId, 'reject', { reason: rejectReason.trim() })}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-2"
              >
                <XCircle className="w-3.5 h-3.5" />
                Reject proof
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Deliver modal */}
      {deliverId && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4" onClick={() => setDeliverId('')}>
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-6 space-y-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Confirm delivery — {deliverId}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Only mark this after the kit has physically been handed to the member. This closes the order.</p>
            <input
              type="text"
              value={deliveryNote}
              onChange={e => setDeliveryNote(e.target.value)}
              placeholder="Delivered to / handover note (optional)"
              className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeliverId('')} className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">Not yet</button>
              <button
                type="button"
                disabled={busyId !== ''}
                onClick={() => act(deliverId, 'deliver', { note: deliveryNote.trim() })}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-2"
              >
                <Truck className="w-3.5 h-3.5" />
                Confirm delivered
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel modal */}
      {cancelId && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4" onClick={() => setCancelId('')}>
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-6 space-y-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Cancel order — {cancelId}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              If a receipt was already auto-issued for this order, reverse it manually in the ledger (delete or record a refund) after cancelling.
            </p>
            <textarea
              value={cancelReason}
              onChange={e => setCancelReason(e.target.value)}
              rows={2}
              placeholder="Reason (required)"
              className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCancelId('')} className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">Keep order</button>
              <button
                type="button"
                disabled={cancelReason.trim().length < 3 || busyId !== ''}
                onClick={() => act(cancelId, 'cancel', { reason: cancelReason.trim() })}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                Cancel order
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Supplier payment modal */}
      {showSupplier && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4" onClick={() => setShowSupplier(false)}>
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-6 space-y-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Record supplier payment</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Creates an expense voucher in the club ledger under <span className="font-semibold">Merchandise Production</span> — this is the "money out" in the merch margin above.
            </p>
            <div className="space-y-3">
              <input
                type="text"
                value={supplierForm.payee}
                onChange={e => setSupplierForm({ ...supplierForm, payee: e.target.value })}
                placeholder="Paid to (producer / supplier name) *"
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
              <input
                type="number"
                min="1"
                value={supplierForm.amount}
                onChange={e => setSupplierForm({ ...supplierForm, amount: e.target.value })}
                placeholder="Amount in UGX *"
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
              <select
                value={supplierForm.paymentMethod}
                onChange={e => setSupplierForm({ ...supplierForm, paymentMethod: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              >
                {['Mobile Money', 'Bank Transfer', 'Cash', 'Other'].map(m => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
              <input
                type="text"
                value={supplierForm.paymentReference}
                onChange={e => setSupplierForm({ ...supplierForm, paymentReference: e.target.value })}
                placeholder="Transaction / receipt reference (optional)"
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
              <input
                type="text"
                value={supplierForm.description}
                onChange={e => setSupplierForm({ ...supplierForm, description: e.target.value })}
                placeholder="What was paid for (e.g. 25 jerseys printing + delivery)"
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowSupplier(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">Discard</button>
              <button
                type="button"
                disabled={supplierBusy}
                onClick={submitSupplierPayment}
                className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-2"
              >
                {supplierBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Truck className="w-3.5 h-3.5" />}
                Record payment
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
