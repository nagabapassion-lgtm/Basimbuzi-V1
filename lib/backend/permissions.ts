import type { UserPermissions, UserRole } from '../../src/types';

/**
 * Role-default permission resolution — mirrors `resolveUserPermissions` in
 * src/types.ts (copied so the backend does not import client code beyond the
 * pure util files allowed by the contract).
 */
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
        // Broadcast is granted per user; the OWNER always has it.
        canBroadcastMessages: true,
        // AI Club Assistant is granted per user; the OWNER always has it.
        // READ-ONLY by design (see handlers/ai.ts).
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

export const resolveUserPermissions = (
  role: string,
  permissions?: Partial<UserPermissions> | null
): UserPermissions => {
  if (role === 'OWNER') return getDefaultPermissions('OWNER');
  const defaults = getDefaultPermissions(role as UserRole);
  return { ...defaults, ...(permissions || {}) };
};
