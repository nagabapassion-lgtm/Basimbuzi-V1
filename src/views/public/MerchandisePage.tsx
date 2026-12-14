import React, { useCallback, useEffect, useRef, useState } from 'react';
import { resolveClubImageUrl } from '../../assets/clubImages';
import { ClubMerchItem, MemberGender } from '../../types';
import {
  MemberAuthSession,
  publicSiteService
} from '../../services/publicSiteService';
import { MERCH_STATUS_META, readFileAsDataUrl } from '../../constants/club';
import { Modal, ModalBody, ModalFooter } from '../../components/ui/Modal';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  Mail,
  ShoppingBag,
  ShieldCheck,
  Upload
} from 'lucide-react';

interface MerchandisePageProps {
  clubName: string;
  clubPhone: string;
  clubEmail: string;
  merch: ClubMerchItem[];
  merchPaymentInfo: string;
  onBackHome: () => void;
}

interface OrderRow {
  id: string;
  itemName: string;
  size: string;
  shirtName: string;
  shirtNumber: number;
  priceUgx: number;
  status: string;
  location: string;
  hasProof: boolean;
  createdAt: string;
  rejectionReason?: string;
}

const formatUgx = (value: unknown): string => `UGX ${Math.round(Number(value) || 0).toLocaleString('en-US')}`;

export const MerchandisePage: React.FC<MerchandisePageProps> = ({
  clubName,
  clubPhone,
  clubEmail,
  merch,
  merchPaymentInfo,
  onBackHome
}) => {
  const [selectedSizes, setSelectedSizes] = useState<Record<string, string>>({});
  const [orderItem, setOrderItem] = useState<ClubMerchItem | null>(null);

  const [session, setSession] = useState<MemberAuthSession | null>(
    () => publicSiteService.getStoredMemberSession()
  );
  const [loginStep, setLoginStep] = useState<'email' | 'code'>('email');
  const [emailInput, setEmailInput] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Guest ordering: anyone can order without an account. The order reference
  // (MER-…) is shown on screen and every status update is EMAILED to the guest —
  // there is deliberately no public order search (privacy).
  const [orderMode, setOrderMode] = useState<'guest' | 'member'>('member');
  const [guestForm, setGuestForm] = useState({ guestName: '', guestEmail: '', guestPhone: '' });

  // Order form
  const [orderForm, setOrderForm] = useState({ shirtName: '', shirtNumber: '', location: '', notes: '', paymentReference: '' });
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string>('');
  const [consent, setConsent] = useState(false);
  const [orderBusy, setOrderBusy] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [successOrder, setSuccessOrder] = useState<{ id: string; withProof: boolean } | null>(null);
  const proofInputRef = useRef<HTMLInputElement>(null);

  // My orders (only when signed in)
  const [myOrders, setMyOrders] = useState<OrderRow[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);

  const loadMyOrders = useCallback(async (token: string) => {
    setOrdersLoading(true);
    const res = await publicSiteService.fetchMyMerchOrders(token);
    setOrdersLoading(false);
    if (res?.unauthorized) {
      publicSiteService.clearMemberSession();
      setSession(null);
      setMyOrders([]);
      setAuthError('Your member session expired. Please sign in again.');
      return;
    }
    if (res && res.success && res.data) {
      setMyOrders((res.data.orders || []) as OrderRow[]);
    }
  }, []);

  useEffect(() => {
    if (session?.token) loadMyOrders(session.token);
  }, [session?.token, loadMyOrders]);

  const resetAuth = () => {
    setLoginStep('email');
    setCodeInput('');
    setAuthError(null);
    setAuthNotice(null);
    setAuthBusy(false);
  };

  const closeOrderFlow = () => {
    setOrderItem(null);
    setOrderError(null);
    setSuccessOrder(null);
    setOrderForm({ shirtName: '', shirtNumber: '', location: '', notes: '', paymentReference: '' });
    setProofFile(null);
    setProofPreview('');
    setConsent(false);
    setGuestForm({ guestName: '', guestEmail: '', guestPhone: '' });
    setOrderMode('member');
    resetAuth();
  };

  const handleRequestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const clean = emailInput.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      setAuthError('Enter your registered member email address.');
      return;
    }
    setAuthBusy(true);
    const res = await publicSiteService.sendMemberLoginCode(clean);
    setAuthBusy(false);
    if (res.success) {
      setLoginStep('code');
      setAuthNotice(res.message || `A 6-digit sign-in code has been sent to ${clean}.`);
    } else {
      setAuthError(res.error || 'Could not send the sign-in code. Not a member? Use the "Order as guest" option instead.');
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const clean = codeInput.trim();
    if (!/^\d{6}$/.test(clean)) {
      setAuthError('Enter the 6-digit code sent to your email.');
      return;
    }
    setAuthBusy(true);
    const res = await publicSiteService.verifyMemberLoginCode(emailInput.trim().toLowerCase(), clean);
    setAuthBusy(false);
    if (res.success && res.token && res.member) {
      const nextSession = { token: res.token, member: res.member };
      publicSiteService.storeMemberSession(nextSession);
      setSession(nextSession);
      setAuthNotice(null);
    } else {
      setAuthError(res.error || 'Could not verify the code.');
    }
  };

  const handleProofFile = async (file: File | null) => {
    if (!file) return;
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type.toLowerCase())) {
      setOrderError('Payment proof must be a JPG, PNG, WEBP image or a PDF.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setOrderError('Payment proof must be smaller than 4 MB — take a fresh screenshot instead of the full image.');
      return;
    }
    setOrderError(null);
    setProofFile(file);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setProofPreview(file.type.toLowerCase() === 'application/pdf' ? '' : dataUrl);
    } catch {
      setProofPreview('');
    }
  };

  const submitOrder = async () => {
    if (!orderItem) return;
    setOrderError(null);

    if (orderMode === 'guest') {
      // GUEST PATH — no sign-in; name/email/phone are how the club reaches them.
      if (guestForm.guestName.trim().length < 2) {
        setOrderError('Enter your full name (as it should appear on the order).');
        return;
      }
      if (!guestForm.guestEmail.trim() || !guestForm.guestEmail.includes('@')) {
        setOrderError('Enter your email address — the confirmation and every status update are emailed there.');
        return;
      }
      if (guestForm.guestPhone.replace(/\D/g, '').length < 9) {
        setOrderError('Enter a valid phone number (at least 9 digits) — delivery is arranged on it.');
        return;
      }
      if (!orderForm.location.trim() || orderForm.location.trim().length < 3) {
        setOrderError('Enter the location where you will receive the kit (area / campus / town).');
        return;
      }
      if (orderForm.shirtNumber && (!/^\d{1,2}$/.test(orderForm.shirtNumber.trim()) || Number(orderForm.shirtNumber) < 15)) {
        setOrderError('Shirt number must be a whole number between 15 and 99 (or leave it blank).');
        return;
      }
      if (!consent) {
        setOrderError('Please agree to the Privacy Notice to place your order.');
        return;
      }
      setOrderBusy(true);
      try {
        const proofDataUrl = proofFile ? await readFileAsDataUrl(proofFile) : undefined;
        const res = await publicSiteService.createGuestMerchOrder({
          itemId: orderItem.id,
          size: selectedSizes[orderItem.id] || (orderItem.sizes && orderItem.sizes[0]) || 'M',
          shirtName: orderForm.shirtName.trim(),
          shirtNumber: orderForm.shirtNumber.trim(),
          location: orderForm.location.trim(),
          notes: orderForm.notes.trim(),
          paymentReference: orderForm.paymentReference.trim(),
          proofDataUrl,
          guestName: guestForm.guestName.trim(),
          guestEmail: guestForm.guestEmail.trim(),
          guestPhone: guestForm.guestPhone.trim(),
          consent
        });
        if (res.success && res.data) {
          setSuccessOrder({ id: res.data.id, withProof: Boolean(res.data.hasProof) });
        } else {
          setOrderError(res.error || 'Could not place the order. Try again or contact the club.');
        }
      } catch (err: any) {
        setOrderError(err?.message || 'Could not read the payment proof file.');
      }
      setOrderBusy(false);
      return;
    }

    // MEMBER PATH — signed-in order tied to the member record.
    if (!session?.token) return;
    if (!orderForm.location.trim() || orderForm.location.trim().length < 3) {
      setOrderError('Enter the location where you will receive the kit (area / campus / town).');
      return;
    }
    if (orderForm.shirtNumber && (!/^\d{1,2}$/.test(orderForm.shirtNumber.trim()) || Number(orderForm.shirtNumber) < 15)) {
      setOrderError('Shirt number must be a whole number between 15 and 99 (or leave it blank).');
      return;
    }
    if (!consent) {
      setOrderError('Please agree to the Privacy Notice to place your order.');
      return;
    }
    setOrderBusy(true);
    try {
      const proofDataUrl = proofFile ? await readFileAsDataUrl(proofFile) : undefined;
      const res = await publicSiteService.createMerchOrder(session.token, {
        itemId: orderItem.id,
        size: selectedSizes[orderItem.id] || (orderItem.sizes && orderItem.sizes[0]) || 'M',
        shirtName: orderForm.shirtName.trim(),
        shirtNumber: orderForm.shirtNumber.trim(),
        location: orderForm.location.trim(),
        notes: orderForm.notes.trim(),
        paymentReference: orderForm.paymentReference.trim(),
        proofDataUrl
      });
      if (res.success && res.data) {
        setSuccessOrder({ id: res.data.id, withProof: Boolean(res.data.hasProof) });
        await loadMyOrders(session.token);
      } else {
        setOrderError(res.error || 'Could not place the order. Try again or contact the club.');
      }
    } catch (err: any) {
      setOrderError(err?.message || 'Could not read the payment proof file.');
    }
    setOrderBusy(false);
  };

  const uploadProofForOrder = async (orderId: string) => {
    if (!session?.token) return;
    const file = proofFile;
    if (!file) return;
    setOrderBusy(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await publicSiteService.uploadMerchProof(session.token, orderId, dataUrl);
      if (res.success) {
        setProofFile(null);
        setProofPreview('');
        if (proofInputRef.current) proofInputRef.current.value = '';
        await loadMyOrders(session.token);
      } else {
        setOrderError(res.error || 'Upload failed.');
      }
    } catch (err: any) {
      setOrderError(err?.message || 'Could not read the file.');
    }
    setOrderBusy(false);
  };

  const cancelOrder = async (orderId: string) => {
    if (!session?.token) return;
    if (!window.confirm(`Cancel order ${orderId}?`)) return;
    const res = await publicSiteService.cancelMerchOrder(session.token, orderId);
    if (res.success) await loadMyOrders(session.token);
    else setOrderError(res.error || 'Could not cancel the order.');
  };

  const sizes = orderItem ? (orderItem.sizes && orderItem.sizes.length > 0 ? orderItem.sizes : ['S', 'M', 'L', 'XL']) : [];

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-8 py-10 sm:py-14 space-y-10">
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Club Home</span>
        </button>

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
              Official Club Store · {clubName}
            </p>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950 dark:text-white mt-1">
              Supporter Kit &amp; Merchandise
            </h1>
            
          </div>
        </div>
      </div>

      {(merch || []).length === 0 ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 p-14 text-center space-y-3">
          <ShoppingBag className="w-10 h-10 text-slate-400 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Club Store Restocking</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            New jerseys and supporter apparel will be listed here soon.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {(merch || []).map(item => {
            const itemSizes = item.sizes && item.sizes.length > 0 ? item.sizes : ['S', 'M', 'L', 'XL'];
            const chosenSize = selectedSizes[item.id] || itemSizes[0] || 'M';

            return (
              <article
                key={item.id}
                className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden flex flex-col justify-between"
              >
                <div>
                  <div className="aspect-[4/3] bg-slate-100 dark:bg-slate-800 overflow-hidden relative">
                    <img
                      src={resolveClubImageUrl(item.imageUrl, 'preset:jersey')}
                      alt={item.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="p-6 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="text-lg font-bold text-slate-950 dark:text-white leading-snug">
                        {item.name}
                      </h2>
                      <span className="font-mono text-sm font-bold text-blue-700 dark:text-blue-400 whitespace-nowrap tabular-nums">
                        {Number(item.priceUgx).toLocaleString()} UGX
                      </span>
                    </div>

                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {item.description}
                    </p>

                    <div>
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                        Select Size
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {itemSizes.map(sz => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => setSelectedSizes(prev => ({ ...prev, [item.id]: sz }))}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                              chosenSize === sz
                                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-slate-900 dark:border-white'
                                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                            }`}
                          >
                            {sz}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="px-6 pb-6">
                  <button
                    type="button"
                    disabled={!item.inStock}
                    onClick={() => {
                      setOrderItem(item);
                      setSuccessOrder(null);
                      setOrderError(null);
                      resetAuth();
                    }}
                    className="w-full py-3 px-4 bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                  >
                    {item.inStock ? `Order (Size ${chosenSize}) — pay & upload proof` : 'Currently Out of Stock'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* HOW TO ORDER + PAYMENT DETAILS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-4">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">How ordering works</h2>
          <ol className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
            {[
              'Pick your kit, size and shirt printing (name + number), and where you will receive it — as a guest (no account) or after signing in as a member.',
              'Enter your name, email and phone so the club can reach you — guests get an order reference on screen and every update is emailed.',
              `Pay the exact amount to the club account${merchPaymentInfo ? ' (details beside this card)' : ' shown by the club'}.`,
              'Upload the payment confirmation screenshot with your order — guests who order first can send it to the club afterwards (reply to the confirmation email).',
              'The treasurer verifies your payment and an official receipt is emailed to you.',
              'Procurement prepares your kit and confirms delivery — the order ends when it reaches you.'
            ].map((step, idx) => (
              <li key={idx} className="flex gap-3">
                <span className="w-5 h-5 rounded-full bg-blue-700 text-white text-[11px] font-bold flex items-center justify-center shrink-0">{idx + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-4">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">Payment details</h2>
          {merchPaymentInfo ? (
            <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed">{merchPaymentInfo}</p>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              The club will publish its Mobile Money / bank details here shortly. Until then, contact the merch desk on {clubPhone || clubEmail} to get the payment details, then place your order here.
            </p>
          )}
          <p className="text-xs text-slate-400">
            Always use the exact amount shown. Your screenshot is checked against the amount and reference by the club treasurer.
          </p>
        </div>
      </div>

      {/* MY ORDERS */}
      {session && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-950 dark:text-white">My orders</h2>
            <div className="flex items-center gap-3">
              {ordersLoading && <Loader2 className="w-4 h-4 animate-spin text-blue-600" />}
              <span className="text-[11px] text-slate-400">Signed in as {session.member.email}</span>
              <button type="button" onClick={() => { publicSiteService.clearMemberSession(); setSession(null); setMyOrders([]); }} className="text-[11px] font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer">Sign out</button>
            </div>
          </div>
          {myOrders.length === 0 ? (
            <div className="px-6 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No orders yet — choose a kit above to place your first order.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {myOrders.map(order => {
                const meta = MERCH_STATUS_META[order.status] || MERCH_STATUS_META.PLACED;
                const canUploadProof = ['PLACED', 'REJECTED'].includes(order.status);
                const canCancel = ['PLACED', 'PAYMENT_SUBMITTED', 'REJECTED'].includes(order.status);
                return (
                  <div key={order.id} className="px-6 py-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">{order.id}</span>
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${meta.chip}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                          {meta.label}
                        </span>
                      </div>
                      <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-white">{formatUgx(order.priceUgx)}</span>
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      {order.itemName} ({order.size})
                      {(order.shirtName || order.shirtNumber > 0) && <> · print: <span className="font-semibold">{order.shirtName}{order.shirtNumber > 0 ? ` #${order.shirtNumber}` : ''}</span></>}
                      {' '}· deliver to {order.location}
                      {' '}· placed {String(order.createdAt || '').slice(0, 10)}
                    </div>
                    {order.status === 'REJECTED' && order.rejectionReason && (
                      <div className="text-[11px] text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg px-3 py-2">
                        Proof rejected: {order.rejectionReason}
                      </div>
                    )}
                    {(canUploadProof || canCancel) && (
                      <div className="flex flex-wrap items-center gap-2">
                        {canUploadProof && (
                          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-[11px] font-semibold text-blue-700 dark:text-blue-300 cursor-pointer">
                            <Upload className="w-3 h-3" />
                            {order.status === 'REJECTED' ? 'Re-upload payment proof' : 'Upload payment proof'}
                            <input
                              ref={proofInputRef}
                              type="file"
                              accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                              className="hidden"
                              onChange={e => handleProofFile(e.target.files?.[0] || null)}
                            />
                          </label>
                        )}
                        {proofFile && canUploadProof && (
                          <button
                            type="button"
                            disabled={orderBusy}
                            onClick={() => uploadProofForOrder(order.id)}
                            className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            {orderBusy ? 'Uploading…' : `Attach to ${order.id}`}
                          </button>
                        )}
                        {canCancel && (
                          <button type="button" onClick={() => cancelOrder(order.id)} className="text-[11px] font-semibold text-slate-400 hover:text-red-600 cursor-pointer">
                            Cancel order
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ORDER FLOW MODAL (sign-in → order sheet → success) */}
      {orderItem && (
        <Modal
          onClose={closeOrderFlow}
          title={successOrder ? 'Order placed' : `Order: ${orderItem.name}`}
          size="md"
        >
          <ModalBody className="p-6 sm:p-8 space-y-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {formatUgx(orderItem.priceUgx)} · Size {selectedSizes[orderItem.id] || sizes[0]}
            </p>

            {successOrder ? (
              <div className="space-y-4">
                <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex gap-3">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="text-sm font-bold text-emerald-900 dark:text-emerald-200">Order {successOrder.id} received</div>
                    <p className="text-xs text-emerald-800/90 dark:text-emerald-300/90">
                      {successOrder.withProof
                        ? 'Your payment proof is in — the treasurer will verify it and you will receive an email (plus your official receipt) once approved.'
                        : orderMode === 'guest' && !session
                          ? 'Now pay to the club account, then send your payment screenshot or transaction ID to the club — just reply to your confirmation email. You will get an email at every step.'
                          : 'Now pay to the club account and upload your payment screenshot in "My orders" below, so the treasurer can verify it.'}
                    </p>
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">YOUR ORDER REFERENCE — keep it</div>
                  <div className="font-mono text-lg font-extrabold tracking-wide text-slate-950 dark:text-white">{successOrder.id}</div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    We will email you at every stage of this order — no account needed. Quote this reference whenever you contact the club about it.
                  </p>
                </div>
                <button type="button" onClick={closeOrderFlow} className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-bold cursor-pointer">
                  Done
                </button>
              </div>
            ) : (
              <>
                {/* WHO IS ORDERING — member sign-in (default) or guest */}
                {!successOrder && (
                  <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => { setOrderMode('member'); setOrderError(null); }}
                      className={`py-2 rounded-lg transition-colors cursor-pointer ${orderMode === 'member' ? 'bg-white dark:bg-slate-950 text-slate-950 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400'}`}
                    >
                      I&apos;m a member
                    </button>
                    <button
                      type="button"
                      onClick={() => { setOrderMode('guest'); setOrderError(null); }}
                      className={`py-2 rounded-lg transition-colors cursor-pointer ${orderMode === 'guest' ? 'bg-white dark:bg-slate-950 text-slate-950 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400'}`}
                    >
                      Order as guest
                    </button>
                  </div>
                )}
                {orderMode === 'member' && !session ? (
              /* MEMBER SIGN-IN STEP */
              <div className="space-y-4">
                {loginStep === 'email' ? (
                  <form onSubmit={handleRequestCode} className="space-y-4">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Orders are tied to your member record. Enter the email registered with the club — we will send a 6-digit sign-in code to it.
                    </p>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="email"
                        required
                        value={emailInput}
                        onChange={e => setEmailInput(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                    </div>
                    {authError && <div className="text-xs font-semibold text-red-600 dark:text-red-400">{authError}</div>}
                    <button type="submit" disabled={authBusy} className="w-full py-3 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer inline-flex items-center justify-center gap-2">
                      {authBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                      {authBusy ? 'Sending code…' : 'Send sign-in code'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleVerifyCode} className="space-y-4">
                    {authNotice && <div className="text-xs font-medium text-blue-800 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl px-3.5 py-2.5">{authNotice}</div>}
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={codeInput}
                      onChange={e => setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                      className="w-full px-4 py-3 text-center text-2xl tracking-[0.5em] font-bold rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                    {authError && <div className="text-xs font-semibold text-red-600 dark:text-red-400">{authError}</div>}
                    <div className="flex gap-2">
                      <button type="button" onClick={resetAuth} className="px-4 py-2.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer">Use another email</button>
                      <button type="submit" disabled={authBusy} className="flex-1 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer inline-flex items-center justify-center gap-2">
                        {authBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                        {authBusy ? 'Verifying…' : 'Verify & continue'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : (
              /* ORDER FORM STEP (guest contact block shown first in guest mode) */
              <div className="space-y-4">
                {orderMode === 'guest' && (
                  <div className="p-4 rounded-xl bg-blue-50/60 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900 space-y-3">
                    <div className="text-[11px] font-bold text-blue-800 dark:text-blue-300">YOUR CONTACT DETAILS (no account needed)</div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Full name *</label>
                      <input
                        type="text"
                        maxLength={60}
                        value={guestForm.guestName}
                        onChange={e => setGuestForm({ ...guestForm, guestName: e.target.value })}
                        placeholder="e.g. Brian Ssemakula"
                        className="w-full px-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Email *</label>
                        <input
                          type="email"
                          value={guestForm.guestEmail}
                          onChange={e => setGuestForm({ ...guestForm, guestEmail: e.target.value })}
                          placeholder="you@example.com"
                          className="w-full px-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Phone (WhatsApp) *</label>
                        <input
                          type="tel"
                          inputMode="tel"
                          value={guestForm.guestPhone}
                          onChange={e => setGuestForm({ ...guestForm, guestPhone: e.target.value })}
                          placeholder="e.g. 0771 234 567"
                          className="w-full px-3 py-2 text-sm rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      The club will email you at every stage of this order. Keep your order reference — you will need it if you contact the club about the order.
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Shirt name (printing)</label>
                    <input
                      type="text"
                      maxLength={20}
                      value={orderForm.shirtName}
                      onChange={e => setOrderForm({ ...orderForm, shirtName: e.target.value })}
                      placeholder="e.g. BASIMBUZI"
                      className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Shirt number</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={2}
                      value={orderForm.shirtNumber}
                      onChange={e => setOrderForm({ ...orderForm, shirtNumber: e.target.value.replace(/\D/g, '') })}
                      placeholder="15–99 (optional)"
                      className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Location (where you receive the kit) *</label>
                  <input
                    type="text"
                    value={orderForm.location}
                    onChange={e => setOrderForm({ ...orderForm, location: e.target.value })}
                    placeholder="e.g. Makerere, Mitchell Hall / Ntinda, Kampala / Kampala — KIU"
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Payment reference (transaction ID, optional)</label>
                  <input
                    type="text"
                    value={orderForm.paymentReference}
                    onChange={e => setOrderForm({ ...orderForm, paymentReference: e.target.value })}
                    placeholder="e.g. MTN transaction ID"
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Note to the club (optional)</label>
                  <input
                    type="text"
                    value={orderForm.notes}
                    onChange={e => setOrderForm({ ...orderForm, notes: e.target.value })}
                    placeholder="Anything we should know (delivery timing, etc.)"
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Payment confirmation screenshot (JPG/PNG/PDF, max 4 MB)
                  </label>
                  {proofPreview && (
                    <img src={proofPreview} alt="Payment proof preview" className="mb-2 max-h-40 rounded-xl border border-slate-200 dark:border-slate-700" />
                  )}
                  {proofFile && !proofPreview && (
                    <div className="mb-2 text-[11px] text-slate-500 flex items-center gap-1.5"><Clock className="w-3 h-3" /> {proofFile.name} attached</div>
                  )}
                  <input
                    ref={proofInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                    onChange={e => handleProofFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-blue-700 file:text-white file:text-xs file:font-semibold file:cursor-pointer"
                  />
                  {!proofFile && (
                    <p className="text-[11px] text-slate-400 mt-1">
                      You can also place the order now and upload the screenshot afterwards in "My orders".
                    </p>
                  )}
                </div>

                <label className="flex items-start gap-2.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-0.5 cursor-pointer" />
                  <span>
                    I agree to the{' '}
                    <a href="/privacy" target="_blank" rel="noopener noreferrer" className="font-semibold text-blue-700 dark:text-blue-400 underline">
                      SC Basimbuzi Privacy Notice
                    </a>{' '}
                    (how my order and payment details are used and stored).
                  </span>
                </label>

                {orderError && <div className="text-xs font-semibold text-red-600 dark:text-red-400">{orderError}</div>}
              </div>
            )}
              </>
            )}
          </ModalBody>

          {!successOrder && (orderMode === 'guest' || session) && (
            <ModalFooter>
              <button
                type="button"
                disabled={orderBusy}
                onClick={submitOrder}
                className="w-full py-3 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer inline-flex items-center justify-center gap-2"
              >
                {orderBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingBag className="w-4 h-4" />}
                {orderBusy ? 'Placing order…' : `Place order — ${formatUgx(orderItem.priceUgx)}`}
              </button>
            </ModalFooter>
          )}
        </Modal>
      )}
    </main>
  );
};
