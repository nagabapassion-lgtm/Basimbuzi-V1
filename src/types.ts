export type UserRole =
  | 'OWNER'
  | 'ADMIN'
  | 'ISSUER'
  | 'MEDIA'
  | 'TREASURER'
  | 'PROCUREMENT'
  | 'SECRETARY'
  | 'PRESIDENT'
  | 'VICE_PRESIDENT'
  | 'SPORTS_DIRECTOR';
export type UserStatus = 'ACTIVE' | 'INACTIVE';
export type EmailStatus = 'SENT' | 'FAILED' | 'PENDING' | 'QUOTA_EXCEEDED' | 'NOT_PROVIDED' | 'SKIPPED';
export type PaymentStatus = 'COMPLETED' | 'PENDING' | 'REFUNDED' | 'CANCELLED';
export type ThemeMode = 'light' | 'dark';

export interface UserPermissions {
  canIssueReceipts: boolean;
  canDeleteTransactions: boolean;
  canViewReports: boolean;
  canManageUsers: boolean;
  canEditSettings: boolean;
  canManageWebsite?: boolean;
  canEditMembers?: boolean;
  /** Merch: verify member payment screenshots (treasurer). */
  canApproveMerchPayments?: boolean;
  /** Merch: prepare kits, confirm delivery, record supplier payments (procurement). */
  canFulfilMerch?: boolean;
  /** Club Documents tab: upload/delete records (general secretary). */
  canManageDocuments?: boolean;
  /** Squad tab: players, contracts, gameweeks, stats, injuries (sports director). */
  canManageSquad?: boolean;
  /** Executive Summary tab (president / vice president). */
  canViewExecSummary?: boolean;
  /** Broadcast tab: send Brevo email blasts to many members at once
   *  (reserved for special club announcements — granted per user). */
  canBroadcastMessages?: boolean;
  /** Club Assistant tab: ask READ-ONLY AI questions about club data
   *  (granted per user; the assistant cannot change anything). */
  canUseAiAssistant?: boolean;
}

export interface User {
  id?: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  password?: string;
  permissions?: UserPermissions;
  createdAt: string;
}

export type TransactionType = 'INFLOW' | 'OUTFLOW';

export type MemberGender = 'Male' | 'Female';
export type MemberSchoolPreset = 'Ntare School' | "Bweranyagyi Girls' Secondary School" | 'Other';
export type DuesStatus = 'Paid' | 'Partial' | 'Overdue' | 'Pending Target';
export type MemberProfileStatus = 'COMPLETE' | 'INCOMPLETE';

export interface Member {
  id?: string;
  memberId?: string;
  name: string;
  phone: string;
  email: string;
  address?: string;
  gender?: MemberGender | '';
  school?: string;
  house?: string;
  university?: string;
  country?: string;
  role?: string;
  status?: string;
  lastPaymentDate?: string;
  totalContributed?: number;
  preNllPaid?: number;
  spotPaid?: number;
  paidAfter?: number;
  historicalPaid?: number;
  livePaid?: number;
  expectedTargetUgx?: number;
  remainingUgx?: number;
  duesStatus?: DuesStatus;
  profileStatus?: MemberProfileStatus;
  paymentCount?: number;
  lastPurpose?: string;
  source?: 'CSV_IMPORT' | 'MANUAL' | 'LIVE_RECEIPT';
  hasActiveClaimLink?: boolean;
  claimLinkExpiresAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface MemberProfileSubmission {
  id: string;
  memberId: string;
  memberName: string;
  submittedName: string;
  submittedEmail: string;
  submittedPhone: string;
  submittedAddress: string;
  submittedGender?: MemberGender | '';
  submittedSchool?: string;
  submittedHouse?: string;
  preNllPaid: number;
  spotPaid: number;
  paidAfter: number;
  totalPaid: number;
  submittedAt: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNotes?: string;
}

export type PayerProfile = Member;

export interface LedgerMetrics {
  openingBalance: number;
  totalInflow: number;
  totalOutflow: number;
  netBalance: number;
  inflowCount: number;
  outflowCount: number;
  syncedCount: number;
  pendingSyncCount: number;
  failedSyncCount: number;
}

export type SyncStatus = 'SYNCED' | 'PENDING' | 'FAILED' | 'SKIPPED';

export interface Transaction {
  receiptNumber: string;
  transactionId?: string; // Stable canonical ID shared across primary and legacy spreadsheets
  memberId?: string;      // Associated Member ID (e.g. SB-M001)
  type?: TransactionType; // defaults to 'INFLOW'
  date: string; // YYYY-MM-DD
  time: string; // HH:mm:ss
  payerName: string; // Payer name for Inflow, or Payee for Outflow
  payee?: string;    // Explicit payee for Outflow
  category?: string; // Explicit category for Outflow (e.g. Logistics, Pitch, Kits)
  voucherNumber?: string; // Voucher / Reference for Outflow
  approvedBy?: string; // Approver for Outflow
  phone: string;
  email: string;
  amount: number; // In UGX
  paymentPurpose: string;
  paymentMethod: string;
  paymentReference: string;
  notes: string;
  generatedBy: string;
  operatorEmail: string;
  paymentStatus: PaymentStatus;
  emailStatus: EmailStatus;
  syncStatus?: SyncStatus; // Dual-writing sync state with legacy master spreadsheet
  syncError?: string;      // Diagnostic error message if legacy sync failed
  lastSyncAttempt?: string; // Timestamp of last legacy sync attempt
  legacyRowIndex?: number;  // Matching row index in legacy sheet
  createdAt: string;
}

export interface AppSettings {
  organizationName: string;
  organizationEmail: string;
  organizationPhone: string;
  organizationAddress: string;
  receiptPrefix: string;
  receiptFooter: string;
  logoUrl: string;
  paymentCategories: string[];
  expenseCategories?: string[]; // Extensible list of outflow expense categories
  paymentMethods: string[];
  currency: string;
  customDomain?: string;
  legacySpreadsheetId?: string; // Dual-writing target legacy master spreadsheet ID
  legacySheetName?: string;     // Target sheet in legacy master spreadsheet (defaults to 'Master Transactions')
  openingBalance?: number;      // Financial ledger opening balance in UGX
  openingBalanceDate?: string;  // Date opening balance took effect
  openingBalanceSetBy?: string; // Owner who calibrated opening balance
  openingBalanceNotes?: string; // Audit notes for opening balance
}

export interface AuditLogEntry {
  id?: string;
  date: string;
  time: string;
  user: string;
  userEmail: string;
  action: 
    | 'LOGIN'
    | 'LOGIN_OTP_SENT'
    | 'MEMBER_LOGIN_OTP_SENT'
    | 'GENERATE_RECEIPT'
    | 'DELETE_TRANSACTION'
    | 'VIEW_RECEIPT'
    | 'RESEND_RECEIPT'
    | 'ADD_ADMIN'
    | 'EDIT_USER'
    | 'EDIT_PERMISSIONS'
    | 'REMOVE_ADMIN'
    | 'ACTIVATE_ADMIN'
    | 'DEACTIVATE_ADMIN'
    | 'INVITE_SENT'
    | 'PASSWORD_SET'
    | 'CHANGE_SETTINGS'
    | 'SYSTEM_INITIALIZE'
    | 'INFLOW_CREATED'
    | 'OUTFLOW_CREATED'
    | 'RECORD_EXPENSE'
    | 'HISTORICAL_IMPORT_STARTED'
    | 'HISTORICAL_IMPORT_COMPLETED'
    | 'DUPLICATE_IMPORT_DETECTED'
    | 'LEGACY_SYNC_SUCCEEDED'
    | 'LEGACY_SYNC_FAILED'
    | 'LEGACY_SYNC_RETRIED'
    | 'OPENING_BALANCE_CHANGED'
    | 'MERCH_ORDER_PLACED'
    | 'MERCH_PROOF_UPLOADED'
    | 'MERCH_PAYMENT_APPROVED'
    | 'MERCH_PAYMENT_REJECTED'
    | 'MERCH_READY'
    | 'MERCH_DELIVERED'
    | 'MERCH_CANCELLED'
    | 'MERCH_SUPPLIER_PAYMENT'
    | 'DOC_UPLOADED'
    | 'DOC_DELETED'
    | 'DOC_DOWNLOADED'
    | 'SQUAD_PLAYER_ADDED'
    | 'SQUAD_PLAYER_UPDATED'
    | 'SQUAD_CONTRACT_ADDED'
    | 'SQUAD_MATCH_CREATED'
    | 'SQUAD_MATCH_UPDATED'
    | 'SQUAD_SELECTION_SAVED'
    | 'SQUAD_STATS_SAVED'
    | 'SQUAD_INJURY_RECORDED'
    | 'SQUAD_INJURY_CLEARED';
  receiptNumber?: string;
  transactionId?: string;
  description: string;
}

export interface GenerateReceiptPayload {
  payerName: string;
  memberId?: string;
  phone: string;
  email: string;
  amount: number;
  paymentPurpose: string;
  paymentMethod: string;
  paymentReference: string;
  notes: string;
  operatorEmail: string;
  operatorName: string;
}

export interface BackendResponse<T = unknown> {
  success: boolean;
  message?: string;
  data?: T;
  error?: string;
  sheetsSynced?: boolean;
  sheetsError?: string;
}

export interface AuthCheckResult {
  authorized: boolean;
  user?: User;
  message?: string;
  otpRequired?: boolean;
}

export type ActiveTab =
  | 'dashboard'
  | 'generate'
  | 'transactions'
  | 'members'
  | 'search'
  | 'reports'
  | 'website'
  | 'merch'
  | 'documents'
  | 'squad'
  | 'exec'
  | 'users'
  | 'sync'
  | 'settings'
  | 'audit'
  | 'broadcast'
  | 'assistant';

export type NewsCategory = 'Match Report' | 'Club Notice' | 'Community' | 'Academy' | 'Transfer';

export interface ClubNewsPost {
  id: string;
  title: string;
  category: NewsCategory;
  summary: string;
  content: string;
  coverImage: string;
  /**
   * Optional extra article photos (slots 2 and 3). Together with coverImage
   * the article can hold up to 3 photos, shown in the SAME slot as a
   * 3-second auto-advance slideshow on the article page.
   */
  extraImages?: string[];
  author: string;
  publishedAt: string;
  featured?: boolean;
  status: 'PUBLISHED' | 'DRAFT';
}

export interface ClubFixture {
  id: string;
  opponent: string;
  competition: string;
  date: string;
  time: string;
  venue: string;
  isHome: boolean;
  status: 'UPCOMING' | 'COMPLETED' | 'POSTPONED';
  featured?: boolean;
  homeScore?: number;
  awayScore?: number;
  summary?: string;
}

export interface ClubMerchItem {
  id: string;
  name: string;
  priceUgx: number;
  category?: string;
  image?: string;
  imageUrl?: string;
  sizes?: string[];
  description: string;
  inStock: boolean;
}

/**
 * Executive committee roster — edited by the CMS manager exactly like news
 * and fixtures, and rendered on the public site at /committee. `seat` drives
 * the two feature cards on the About page (president / vice president);
 * everyone else is listed on the committee page only.
 */
export type CommitteeSeat = 'PRESIDENT' | 'VICE_PRESIDENT' | 'MEMBER';

export interface CommitteeMember {
  id: string;
  name: string;
  position: string;
  seat: CommitteeSeat;
  /** Uploaded portrait (site-media URL). Empty → initials avatar. */
  photo?: string;
  /** Optional one-line bio shown on the committee page. */
  bio?: string;
}

export interface PublicSiteContent {
  heroHeadline: string;
  heroSubheadline: string;
  heroImageUrl: string;
  aboutTitle: string;
  aboutText: string;
  clubFoundedYear: string;
  homeGround: string;
  trainingSchedule: string;
  membershipTargetLabel?: string;
  membershipTargetUgx?: number;
  merchPaymentInfo?: string;
  news: ClubNewsPost[];
  fixtures: ClubFixture[];
  merch: ClubMerchItem[];
  committee: CommitteeMember[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface MemberPaymentItem {
  receiptNumber: string;
  date: string;
  paymentPurpose: string;
  paymentMethod: string;
  paymentReference?: string;
  amount: number;
  paymentStatus: PaymentStatus | string;
}

export interface MemberPaymentSummary {
  found: boolean;
  query: string;
  payerName?: string;
  memberEmail?: string;
  phone?: string;
  maskedPhone?: string;
  maskedEmail?: string;
  memberProfile?: Member;
  memberSince?: string;
  targetLabel?: string;
  expectedTargetUgx: number;
  totalPaidUgx: number;
  pendingUgx: number;
  remainingUgx: number;
  progressPercent: number;
  overallStatus: 'FULLY_PAID' | 'PARTIAL' | 'PENDING' | 'NOT_FOUND' | 'AMBIGUOUS';
  payments: MemberPaymentItem[];
  message: string;
}

export interface MemberClaimInfo {
  memberId: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  gender?: MemberGender | '';
  school?: string;
  house?: string;
  university?: string;
  country?: string;
  preNllPaid: number;
  spotPaid: number;
  paidAfter: number;
  totalPaid: number;
  hasPendingSubmission?: boolean;
}

export interface MembersDirectorySummary {
  totalMembers: number;
  completeProfiles: number;
  incompleteProfiles: number;
  missingEmailCount: number;
  missingPhoneCount: number;
  preNllSum: number;
  spotSum: number;
  paidAfterSum: number;
  historicalTotalSum: number;
  combinedTotalSum: number;
  pendingSubmissions: number;
}

export interface ReconciliationSummary {
  coveredReceiptNumbers: string[];
  coveredReceiptCount: number;
  coveredAmountUgx: number;
  unrecordedReceipts: Array<{
    receiptNumber: string;
    gasName: string;
    canonicalName: string;
    amount: number;
  }>;
  unrecordedLiveCount: number;
  unrecordedAmountUgx: number;
  staffEmailsStripped: number;
  realEmailsRecovered: number;
  phonesRecovered: number;
  reconciledAt: string;
}

// ---------------------------------------------------------------------------
// Phase D — Merch, Club Documents, Squad, Executive Summary
// ---------------------------------------------------------------------------

export type MerchOrderStatus =
  | 'PLACED'
  | 'PAYMENT_SUBMITTED'
  | 'PAYMENT_APPROVED'
  | 'READY'
  | 'DELIVERED'
  | 'REJECTED'
  | 'CANCELLED';

export interface MerchOrder {
  id: string;
  memberId: string;
  memberName: string;
  memberEmail: string;
  memberPhone: string;
  itemId: string;
  itemName: string;
  size: string;
  shirtName: string;
  shirtNumber: number;
  priceUgx: number;
  status: MerchOrderStatus;
  paymentReference: string;
  location: string;
  notes: string;
  hasProof: boolean;
  proofUploadedAt?: string;
  rejectionReason?: string;
  approvedBy?: string;
  approvedAt?: string;
  readyBy?: string;
  readyAt?: string;
  deliveredBy?: string;
  deliveredAt?: string;
  deliveryNote?: string;
  cancelledBy?: string;
  cancelReason?: string;
  receiptNumber?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MerchOrderEvent {
  id: string;
  orderId: string;
  actor: string;
  fromStatus: string;
  toStatus: string;
  note: string;
  createdAt: string;
}

export interface MerchAnalyticsInputRow {
  member_id?: string;
  item_name?: string;
  size?: string;
  price_ugx?: number;
  status?: string;
  created_at?: string;
}

export interface MerchSpendInputRow {
  date?: string;
  amount?: number;
}

export interface MerchAnalytics {
  totalOrders: number;
  distinctMembers: number;
  statusCounts: Record<MerchOrderStatus, number>;
  revenueUgx: number;
  revenueOrders: number;
  supplierSpendUgx: number;
  supplierPayments: number;
  marginUgx: number;
  unitsByItem: Array<{ itemName: string; size: string; units: number; amountUgx: number }>;
}

export interface ClubDocument {
  id: string;
  title: string;
  category: 'MINUTES' | 'CONTRACT' | 'POLICY' | 'FINANCE' | 'OTHER';
  meetingDate: string;
  fileName: string;
  fileSize: number;
  notes: string;
  uploadedBy: string;
  uploadedAt: string;
}

export type PlayerPosition = 'GK' | 'DF' | 'MF' | 'FW';
export type PlayerStatus = 'ACTIVE' | 'INJURED' | 'SUSPENDED' | 'LEFT';

export interface SquadPlayer {
  id: string;
  memberId?: string;
  fullName: string;
  position: PlayerPosition | '';
  jerseyNumber?: number;
  dob?: string;
  status: PlayerStatus;
  joinedAt?: string;
  career?: { apps: number; goals: number; assists: number; yellow: number; red: number; minutes: number };
  openInjury?: { description: string; expectedReturnOn: string } | null;
  contract?: { kind: string; signedOn: string; expiresOn: string } | null;
}

export interface PlayerContract {
  id: string;
  playerId: string;
  kind: 'SIGNING' | 'TRIAL' | 'RENEWAL';
  signedOn: string;
  expiresOn: string;
  notes: string;
  createdAt: string;
}

export interface SquadMatch {
  id: string;
  gameweek?: number;
  opponent: string;
  competition: string;
  kickoffAt?: string;
  venue: string;
  ourScore?: number;
  theirScore?: number;
  status: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';
  createdAt: string;
}

export interface MatchSelectionEntry {
  playerId: string;
  role: 'STARTER' | 'BENCH' | 'RESERVE';
  playerName?: string;
  position?: string;
  playerStatus?: string;
}

export interface MatchStatEntry {
  playerId: string;
  playerName?: string;
  goals: number;
  assists: number;
  yellow: number;
  red: number;
  minutes: number;
  note?: string;
}

export interface SquadInjury {
  id: string;
  playerId: string;
  playerName?: string;
  description: string;
  startedOn: string;
  expectedReturnOn: string;
  clearedOn?: string;
  status: 'OPEN' | 'CLEARED';
}

export interface ExecSummary {
  generatedAt: string;
  membership: {
    total: number;
    newThisMonth: number;
    fullyPaid: number;
    pendingTarget: number;
    diaspora: number;
    topUniversities: Array<{ name: string; count: number }>;
  };
  money: {
    ytd: { inflow: number; outflow: number; net: number };
    thisMonth: { inflow: number; outflow: number; net: number };
    topExpenseCategories: Array<{ name: string; amount: number }>;
  };
  merch: {
    statusCounts: Record<string, number>;
    unitsSold: number;
    revenueUgx: number;
    supplierSpendUgx: number;
    marginUgx: number;
  };
  squad: {
    playerCount: number;
    activeCount: number;
    injuredCount: number;
    lastMatch: { opponent: string; date: string; ourScore: number; theirScore: number } | null;
    nextMatch: { opponent: string; kickoffAt: string } | null;
  };
  housekeeping: {
    pendingMerchApprovals: number;
    pendingInquiries: number;
    pendingSubmissions: number;
    expiringContracts: Array<{ playerName: string; expiresOn: string }>;
    latestDocuments: Array<{ id: string; title: string; category: string; uploadedAt: string }>;
  };
}

export interface MembersDirectoryPayload {
  members: Member[];
  submissions: MemberProfileSubmission[];
  summary: MembersDirectorySummary;
  reconciliation?: ReconciliationSummary | null;
}

export interface SupporterInquiry {
  id: string;
  fullName: string;
  phone: string;
  email: string;
  interest: 'Membership' | 'Academy' | 'Sponsorship' | 'Merchandise' | 'General';
  message: string;
  createdAt: string;
  status: 'NEW' | 'CONTACTED';
}

export const PERMISSION_FLAGS: Array<keyof UserPermissions> = [
  'canIssueReceipts',
  'canDeleteTransactions',
  'canViewReports',
  'canManageUsers',
  'canEditSettings',
  'canManageWebsite',
  'canEditMembers',
  'canApproveMerchPayments',
  'canFulfilMerch',
  'canManageDocuments',
  'canManageSquad',
  'canViewExecSummary',
  'canBroadcastMessages'
];

export const ROLE_LABELS: Record<UserRole, string> = {
  OWNER: 'Owner / Treasurer',
  ADMIN: 'Administrator',
  ISSUER: 'Receipt Issuer',
  MEDIA: 'Media Officer',
  TREASURER: 'Treasurer',
  PROCUREMENT: 'Procurement & Logistics',
  SECRETARY: 'General Secretary',
  PRESIDENT: 'President',
  VICE_PRESIDENT: 'Vice President',
  SPORTS_DIRECTOR: 'Sports Director'
};

export const getDefaultPermissions = (role: UserRole): UserPermissions => {
  switch (role) {
    case 'OWNER':
      return {
        canIssueReceipts: true,
        canDeleteTransactions: true,
        canViewReports: true,
        canManageUsers: true,
        canEditSettings: true,
        canManageWebsite: true,
        canBroadcastMessages: true,
        canUseAiAssistant: true,
        canEditMembers: true,
        canApproveMerchPayments: true,
        canFulfilMerch: true,
        canManageDocuments: true,
        canManageSquad: true,
        canViewExecSummary: true
      };
    case 'ADMIN':
      return {
        canIssueReceipts: true,
        canDeleteTransactions: true,
        canViewReports: true,
        canManageUsers: false,
        canEditSettings: false,
        canManageWebsite: true,
        canEditMembers: true,
        canApproveMerchPayments: true,
        canFulfilMerch: true,
        canManageDocuments: true,
        canManageSquad: true,
        canViewExecSummary: true
      };
    case 'TREASURER':
      return {
        canIssueReceipts: true,
        canDeleteTransactions: false,
        canViewReports: true,
        canManageUsers: false,
        canEditSettings: false,
        canManageWebsite: false,
        canEditMembers: true,
        canApproveMerchPayments: true,
        canFulfilMerch: false,
        canManageDocuments: false,
        canManageSquad: false,
        canViewExecSummary: false
      };
    case 'PROCUREMENT':
      return {
        canIssueReceipts: false,
        canDeleteTransactions: false,
        canViewReports: false,
        canManageUsers: false,
        canEditSettings: false,
        canManageWebsite: false,
        canEditMembers: false,
        canApproveMerchPayments: false,
        canFulfilMerch: true,
        canManageDocuments: false,
        canManageSquad: false,
        canViewExecSummary: false
      };
    case 'SECRETARY':
      return {
        canIssueReceipts: true,
        canDeleteTransactions: false,
        canViewReports: false,
        canManageUsers: false,
        canEditSettings: false,
        canManageWebsite: false,
        canEditMembers: true,
        canApproveMerchPayments: false,
        canFulfilMerch: false,
        canManageDocuments: true,
        canManageSquad: false,
        canViewExecSummary: false
      };
    case 'PRESIDENT':
    case 'VICE_PRESIDENT':
      return {
        canIssueReceipts: false,
        canDeleteTransactions: false,
        canViewReports: false,
        canManageUsers: false,
        canEditSettings: false,
        canManageWebsite: false,
        canEditMembers: false,
        canApproveMerchPayments: false,
        canFulfilMerch: false,
        canManageDocuments: false,
        canManageSquad: false,
        canViewExecSummary: true
      };
    case 'SPORTS_DIRECTOR':
      return {
        canIssueReceipts: false,
        canDeleteTransactions: false,
        canViewReports: false,
        canManageUsers: false,
        canEditSettings: false,
        canManageWebsite: false,
        canEditMembers: false,
        canApproveMerchPayments: false,
        canFulfilMerch: false,
        canManageDocuments: false,
        canManageSquad: true,
        canViewExecSummary: false
      };
    case 'MEDIA':
      return {
        canIssueReceipts: false,
        canDeleteTransactions: false,
        canViewReports: false,
        canManageUsers: false,
        canEditSettings: false,
        canManageWebsite: true,
        canEditMembers: false,
        canApproveMerchPayments: false,
        canFulfilMerch: false,
        canManageDocuments: false,
        canManageSquad: false,
        canViewExecSummary: false
      };
    case 'ISSUER':
    default:
      return {
        canIssueReceipts: true,
        canDeleteTransactions: false,
        canViewReports: false,
        canManageUsers: false,
        canEditSettings: false,
        canManageWebsite: false,
        canEditMembers: false,
        canApproveMerchPayments: false,
        canFulfilMerch: false,
        canManageDocuments: false,
        canManageSquad: false,
        canViewExecSummary: false
      };
  }
};

export const resolveUserPermissions = (user: User | null | undefined): UserPermissions => {
  if (!user) {
    return {
      canIssueReceipts: false,
      canDeleteTransactions: false,
      canViewReports: false,
      canManageUsers: false,
      canEditSettings: false,
      canManageWebsite: false,
      canEditMembers: false,
      canApproveMerchPayments: false,
      canFulfilMerch: false,
      canManageDocuments: false,
      canManageSquad: false,
      canViewExecSummary: false
    };
  }
  if (user.role === 'OWNER') {
    return getDefaultPermissions('OWNER');
  }
  const defaults = getDefaultPermissions(user.role);
  return {
    ...defaults,
    ...(user.permissions || {})
  };
};

