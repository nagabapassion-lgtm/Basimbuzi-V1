import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { User, UserRole, UserPermissions, getDefaultPermissions, resolveUserPermissions } from '../types';
import { api } from '../services/api';
import { Modal, ModalBody, ModalFooter } from '../components/ui/Modal';
import { 
  Users, 
  UserPlus, 
  ShieldCheck, 
  ShieldAlert, 
  Trash2, 
  Edit3, 
  CheckCircle, 
  XCircle, 
  AlertCircle,
  X,
  Loader2,
  AlertTriangle,
  Receipt,
  UserCheck,
  KeyRound,
  Check,
  RotateCw,
  CloudUpload,
  Send,
  HelpCircle,
  ExternalLink,
  Mail,
  Copy
} from 'lucide-react';

export const UserManagementView: React.FC = () => {
  const { 
    users, 
    currentUser, 
    userPermissions, 
    addUser, 
    editUser, 
    updateUserStatus, 
    removeUser,
    syncAllUsers,
    isLiveBackend
  } = useApp();

  // Diagnostic modal state
  const [diagUser, setDiagUser] = useState<User | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagResult, setDiagResult] = useState<{
    authorized: boolean;
    user?: User;
    message: string;
    details?: {
      localUserFound: boolean;
      centralUserFound: boolean;
      userStatus: string;
      userRole: string;
    };
  } | null>(null);

  // Add User Modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('ADMIN');
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [permissions, setPermissions] = useState<UserPermissions>(getDefaultPermissions('ADMIN'));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  // Invite outcome shown inside the add modal after a password-less save
  const [addResult, setAddResult] = useState<{
    emailSent: boolean;
    emailError: string;
    inviteUrl: string;
    message: string;
  } | null>(null);

  // Edit User Modal state
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('ADMIN');
  const [editStatus, setEditStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [editPermissions, setEditPermissions] = useState<UserPermissions>(getDefaultPermissions('ADMIN'));
  const [isEditSubmitting, setIsEditSubmitting] = useState(false);
  const [editModalError, setEditModalError] = useState<string | null>(null);

  // Password-setup link modal (staff choose their OWN passwords; the owner
  // never sees or sets one)
  const [inviteUser, setInviteUser] = useState<User | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteResult, setInviteResult] = useState<{
    emailSent: boolean;
    emailError: string;
    inviteUrl: string;
    message: string;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Deletion modal state
  const [userToDelete, setUserToDelete] = useState<{ email: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const isOwner = currentUser?.role === 'OWNER' || (currentUser?.email || '').toLowerCase() === 'nagabapassion@gmail.com';
  const canManage = isOwner || userPermissions.canManageUsers;

  const handleSyncAll = async () => {
    setIsSyncing(true);
    await syncAllUsers();
    setIsSyncing(false);
  };

  const handleVerifyAccess = async (userToTest: User) => {
    setDiagUser(userToTest);
    setDiagLoading(true);
    setDiagResult(null);
    try {
      const res = await api.testUserAccess(userToTest.email);
      setDiagResult(res);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setDiagResult({
        authorized: false,
        message: 'Verification request failed: ' + msg
      });
    } finally {
      setDiagLoading(false);
    }
  };

  if (!canManage) {
    return (
      <div className="max-w-2xl mx-auto py-12 px-4 text-center">
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-2xl p-8">
          <ShieldAlert className="w-12 h-12 text-amber-500 mx-auto mb-3" />
          <h2 className="text-xl font-bold text-amber-900 dark:text-amber-300">Access Restricted</h2>
          <p className="text-sm text-amber-700 dark:text-amber-400 mt-2">
            User and administrator management is restricted to authorized management personnel.
          </p>
        </div>
      </div>
    );
  }

  // Count stats
  const activeAdminsCount = users.filter(u => u.role === 'ADMIN' && u.status === 'ACTIVE').length;
  const activeIssuersCount = users.filter(u => u.role === 'ISSUER' && u.status === 'ACTIVE').length;
  const totalUsersCount = users.length;

  const handleRoleChange = (newRole: UserRole) => {
    setRole(newRole);
    setPermissions(getDefaultPermissions(newRole));
  };

  const handleEditRoleChange = (newRole: UserRole) => {
    setEditRole(newRole);
    setEditPermissions(getDefaultPermissions(newRole));
  };

  const openAddModal = () => {
    setName('');
    setEmail('');
    setRole('ADMIN');
    setStatus('ACTIVE');
    setPermissions(getDefaultPermissions('ADMIN'));
    setModalError(null);
    setAddResult(null);
    setIsAddModalOpen(true);
  };

  const openEditModal = (user: User) => {
    setEditingUser(user);
    setEditName(user.name);
    setEditEmail(user.email);
    setEditRole(user.role);
    setEditStatus(user.status);
    setEditPermissions(resolveUserPermissions(user));
    setEditModalError(null);
  };

  const handleOpenInvite = (user: User) => {
    setInviteUser(user);
    setInviteError(null);
    setInviteResult(null);
    setCopiedLink(false);
  };

  const handleSendInvite = async () => {
    if (!inviteUser) return;
    setInviteError(null);
    setInviteBusy(true);
    try {
      const res = await api.sendUserInvite(inviteUser.email, currentUser?.email || '');
      if (res.success) {
        const invite: any = (res as any).invite || res.data || null;
        setInviteResult({
          emailSent: Boolean(invite?.emailSent),
          emailError: String(invite?.emailError || ''),
          inviteUrl: String(invite?.inviteUrl || ''),
          message: res.message || 'Password link sent.'
        });
      } else {
        setInviteError(res.error || 'Could not send the password link.');
      }
    } finally {
      setInviteBusy(false);
    }
  };

  const handleCopyLink = (link: string) => {
    if (!link) return;
    navigator.clipboard.writeText(link);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    if (!name.trim() || !email.trim()) {
      setModalError('Please enter both name and email.');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      setModalError('Please enter a valid email address.');
      return;
    }

    // NOTE: no password here — the staff member sets their own via the
    // emailed single-use link (owner never chooses or sees passwords).
    setIsSubmitting(true);
    const res = await addUser({
      name: name.trim(),
      email: cleanEmail,
      role,
      status,
      permissions
    });
    setIsSubmitting(false);

    if (res.success) {
      const invite: any = (res as any).invite || null;
      if (invite && invite.inviteUrl) {
        setAddResult({
          emailSent: Boolean(invite.emailSent),
          emailError: String(invite.emailError || ''),
          inviteUrl: String(invite.inviteUrl),
          message: (res as any).message || 'Staff member saved.'
        });
      } else {
        setIsAddModalOpen(false);
      }
    } else {
      setModalError(res.error || 'Failed to add staff member.');
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditModalError(null);

    if (!editName.trim() || !editEmail.trim()) {
      setEditModalError('Please enter both name and email.');
      return;
    }

    const cleanEmail = editEmail.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      setEditModalError('Please enter a valid email address.');
      return;
    }

    // NOTE: passwords are never edited here — staff set their own via the
    // emailed password link (the "Password link" action on each row).
    setIsEditSubmitting(true);
    const res = await editUser(editingUser.email, {
      name: editName.trim(),
      email: cleanEmail,
      role: editRole,
      status: editStatus,
      permissions: editPermissions
    });
    setIsEditSubmitting(false);

    if (res.success) {
      setEditingUser(null);
    } else {
      setEditModalError(res.error || 'Failed to update user.');
    }
  };

  const handleToggleStatus = async (userEmail: string, currentStatus: 'ACTIVE' | 'INACTIVE') => {
    const nextStatus = currentStatus === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    await updateUserStatus(userEmail, nextStatus);
  };

  const handleConfirmDelete = async () => {
    if (!userToDelete) return;
    setIsDeleting(true);
    try {
      await removeUser(userToDelete.email);
      setUserToDelete(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto py-6 px-4 sm:px-6">
      {/* Top Banner & Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs transition-colors">
        <div>
          <div className="flex items-center gap-2.5 mb-1.5">
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
              <Users className="w-5 h-5" />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              User & Permission Management
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Authorize system administrators and receipt issuers with role-based permissions. Staff choose their own passwords through private email links.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          {isLiveBackend && (
            <button
              id="btn-sync-users-sheets"
              onClick={handleSyncAll}
              disabled={isSyncing}
              className="px-3.5 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-xl transition inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 border border-slate-200 dark:border-slate-700"
              title="Synchronize staff profiles to the central database"
            >
              <RotateCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-blue-600 dark:text-blue-400' : 'text-slate-500'}`} />
              <span>{isSyncing ? 'Syncing...' : 'Sync Central Database'}</span>
            </button>
          )}

          <button
            id="btn-add-admin-modal"
            onClick={openAddModal}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-xs font-semibold rounded-xl transition inline-flex items-center gap-2 shadow-xs shadow-blue-600/25 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add Staff Member</span>
          </button>
        </div>
      </div>

      {/* Backend Status Notification */}
      <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/40 px-4 py-2.5 rounded-xl flex items-center justify-between text-xs text-emerald-800 dark:text-emerald-300">
        <div className="flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>Staff members you add here are saved in the shared system database.</span>
        </div>
      </div>

      {/* Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex items-center gap-4">
          <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Total Accounts
            </div>
            <div className="text-xl font-extrabold text-slate-900 dark:text-white">
              {totalUsersCount} Registered
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex items-center gap-4">
          <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
            <KeyRound className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Active Administrators
            </div>
            <div className="text-xl font-extrabold text-indigo-600 dark:text-indigo-400">
              {activeAdminsCount} Active
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex items-center gap-4">
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
            <Receipt className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Receipt Issuers
            </div>
            <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400">
              {activeIssuersCount} Active
            </div>
          </div>
        </div>
      </div>

      {/* User Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden transition-colors">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              <tr>
                <th className="px-5 py-3.5">User / Name</th>
                <th className="px-5 py-3.5">Email</th>
                <th className="px-5 py-3.5">Role</th>
                <th className="px-5 py-3.5">Login Password</th>
                <th className="px-5 py-3.5">Assigned Permissions</th>
                <th className="px-5 py-3.5 text-center">Status</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {users.map(u => {
                const isUserOwner = u.role === 'OWNER';
                const isActive = u.status === 'ACTIVE';
                const perms = resolveUserPermissions(u);

                return (
                  <tr key={u.email} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2.5">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs ${
                          isUserOwner 
                            ? 'bg-blue-600 text-white' 
                            : u.role === 'ADMIN'
                            ? 'bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                            : 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                        }`}>
                          {u.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <span className="font-semibold text-xs text-slate-900 dark:text-white block">{u.name}</span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            Added: {u.createdAt ? u.createdAt.split('T')[0] : 'System Seed'}
                          </span>
                        </div>
                      </div>
                    </td>

                    <td className="px-5 py-4 font-mono text-xs text-slate-600 dark:text-slate-400">
                      {u.email}
                    </td>

                    <td className="px-5 py-4">
                      <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider inline-flex items-center gap-1 ${
                        isUserOwner 
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800' 
                          : u.role === 'ADMIN'
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                          : u.role === 'MEDIA'
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                          : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                      }`}>
                        {isUserOwner ? 'OWNER' : u.role === 'ADMIN' ? 'ADMIN' : u.role === 'MEDIA' ? 'MEDIA OFFICER' : 'RECEIPT ISSUER'}
                      </span>
                    </td>

                    {/* Password column — staff set their OWN passwords via a
                        single-use emailed link; the owner never sees one */}
                    <td className="px-5 py-4">
                      <button
                        type="button"
                        onClick={() => handleOpenInvite(u)}
                        title="Email a password-setup link — the staff member chooses their own password"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[10px] font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/60 transition cursor-pointer"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Password link</span>
                      </button>
                    </td>

                    <td className="px-5 py-4">
                      <div className="flex flex-wrap gap-1">
                        {perms.canIssueReceipts && (
                          <span className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-1.5 py-0.5 rounded">
                            Issue Receipts
                          </span>
                        )}
                        {perms.canDeleteTransactions && (
                          <span className="text-[10px] bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 px-1.5 py-0.5 rounded">
                            Delete Tx
                          </span>
                        )}
                        {perms.canViewReports && (
                          <span className="text-[10px] bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 px-1.5 py-0.5 rounded">
                            Reports
                          </span>
                        )}
                        {perms.canManageUsers && (
                          <span className="text-[10px] bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 px-1.5 py-0.5 rounded">
                            Staff
                          </span>
                        )}
                        {perms.canEditSettings && (
                          <span className="text-[10px] bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded">
                            Settings
                          </span>
                        )}
                        {perms.canManageWebsite && (
                          <span className="text-[10px] bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 px-1.5 py-0.5 rounded">
                            Website CMS
                          </span>
                        )}
                        {perms.canEditMembers && (
                          <span className="text-[10px] bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 rounded">
                            Edit Members
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-5 py-4 text-center">
                      <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                        isActive 
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800' 
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                      }`}>
                        {isActive ? <CheckCircle className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                        {u.status}
                      </span>
                    </td>

                    <td className="px-5 py-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {/* Verify Access & Diagnosis Button */}
                        <button
                          onClick={() => handleVerifyAccess(u)}
                          title="Verify Login & Permissions"
                          className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 rounded-lg transition cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4" />
                        </button>

                        {/* Edit Button */}
                        <button
                          onClick={() => openEditModal(u)}
                          title="Edit Name, Role or Permissions"
                          className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-lg transition cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>

                        {!isUserOwner && (
                          <>
                            {/* Toggle status */}
                            <button
                              onClick={() => handleToggleStatus(u.email, u.status)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                                isActive 
                                  ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-amber-100' 
                                  : 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800 hover:bg-blue-100'
                              }`}
                            >
                              {isActive ? 'Deactivate' : 'Activate'}
                            </button>

                            {/* Delete button */}
                            <button
                              onClick={() => setUserToDelete({ email: u.email, name: u.name })}
                              title="Delete Account"
                              className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/50 transition cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete User Confirmation Modal */}
      {userToDelete && (
        <Modal onClose={() => setUserToDelete(null)} hideClose size="sm">
          <ModalBody className="p-6">
            <div className="flex items-center gap-3 text-red-600 dark:text-red-400 mb-4">
              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900/60">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-bold text-base text-slate-900 dark:text-white">Delete User Account</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">{userToDelete.name}</p>
              </div>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
              Are you sure you want to permanently delete user <span className="font-semibold text-slate-900 dark:text-white">{userToDelete.name}</span> (<span className="font-mono text-xs">{userToDelete.email}</span>)? They will immediately lose authorization to access the system and issue receipts.
            </p>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setUserToDelete(null)}
                disabled={isDeleting}
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-4 py-2.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 active:bg-red-800 rounded-xl transition inline-flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Confirm Delete</span>
                  </>
                )}
              </button>
            </div>
          </ModalBody>
        </Modal>
      )}

      {/* Add Staff / Admin Modal */}
      {isAddModalOpen && (
        <Modal
          onClose={() => setIsAddModalOpen(false)}
          icon={<UserPlus className="w-5 h-5 text-blue-600" />}
          title="Add New Staff Member"
          size="md"
        >
          <form onSubmit={handleAddSubmit} className="flex flex-col flex-1 min-h-0">
            <ModalBody className="p-6 space-y-4">
              {modalError && (
                <div className="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-xl p-3 text-xs text-red-800 dark:text-red-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              {addResult ? (
                <div className="space-y-4">
                  <div className={`p-4 rounded-xl border flex items-start gap-3 ${
                    addResult.emailSent
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200'
                      : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
                  }`}>
                    {addResult.emailSent ? <CheckCircle className="w-5 h-5 shrink-0 mt-0.5" /> : <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />}
                    <div className="space-y-1">
                      <p className="text-xs font-semibold">{addResult.emailSent ? 'Invitation email sent' : 'Email could not be sent'}</p>
                      <p className="text-[11px] leading-relaxed">{addResult.message}</p>
                    </div>
                  </div>

                  {addResult.inviteUrl && (
                    <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                      <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                        Setup link (works once, 72 h) — copy it as a backup, e.g. WhatsApp
                      </span>
                      <div className="font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5">
                        {addResult.inviteUrl}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyLink(addResult.inviteUrl)}
                        className="inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-700 dark:text-blue-300 hover:underline cursor-pointer"
                      >
                        {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedLink ? 'Copied' : 'Copy link'}</span>
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setIsAddModalOpen(false)}
                    className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer transition"
                  >
                    Done
                  </button>
                </div>
              ) : (
              <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Brenda Namutebi"
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm focus:ring-2 focus:ring-blue-600 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Authorized Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. staff.member@gmail.com"
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm focus:ring-2 focus:ring-blue-600 outline-none"
                />
              </div>

              <div className="bg-blue-50 dark:bg-blue-950/40 p-3.5 rounded-xl border border-blue-200 dark:border-blue-900/60 flex items-start gap-2.5">
                <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <p className="text-[11px] text-blue-900 dark:text-blue-200 leading-relaxed">
                  <span className="font-bold">No password needed.</span> After you add them, this staff member
                  receives an email with a private, single-use link to choose their OWN password —
                  you never see or manage it. The link is also shown here as a copyable backup.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Role Category
                  </label>
                  <select
                    value={role}
                    onChange={(e) => handleRoleChange(e.target.value as UserRole)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm focus:ring-2 focus:ring-blue-600 outline-none"
                  >
                    <option value="ADMIN">Administrator (Full Admin)</option>
                    <option value="TREASURER">Treasurer (Finance + Payment Verification)</option>
                    <option value="PROCUREMENT">Procurement &amp; Logistics Officer (Merch Fulfilment)</option>
                    <option value="SECRETARY">General Secretary (Dashboard + Club Documents)</option>
                    <option value="PRESIDENT">President (Executive Summary, Read-Only)</option>
                    <option value="VICE_PRESIDENT">Vice President (Executive Summary, Read-Only)</option>
                    <option value="SPORTS_DIRECTOR">Sports Director (Squad Management)</option>
                    <option value="ISSUER">Receipt Issuer (Cashier)</option>
                    <option value="MEDIA">Media &amp; Comms Officer (Website &amp; News Only)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Initial Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'ACTIVE' | 'INACTIVE')}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm focus:ring-2 focus:ring-blue-600 outline-none"
                  >
                    <option value="ACTIVE">ACTIVE (Authorized immediately)</option>
                    <option value="INACTIVE">INACTIVE (Access disabled)</option>
                  </select>
                </div>
              </div>

              {/* Granular Permissions */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-slate-50 dark:bg-slate-800/40">
                <span className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2.5 uppercase tracking-wider">
                  Custom Permission Capabilities
                </span>
                <div className="space-y-2 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={permissions.canIssueReceipts}
                      onChange={(e) => setPermissions(p => ({ ...p, canIssueReceipts: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Issue Receipts & Send Invoices</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={permissions.canDeleteTransactions}
                      onChange={(e) => setPermissions(p => ({ ...p, canDeleteTransactions: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Delete Transactions from Ledger</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={permissions.canViewReports}
                      onChange={(e) => setPermissions(p => ({ ...p, canViewReports: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Access Financial Reports & Export Excel</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={permissions.canManageUsers}
                      onChange={(e) => setPermissions(p => ({ ...p, canManageUsers: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Manage Staff & Administrators</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={permissions.canEditSettings}
                      onChange={(e) => setPermissions(p => ({ ...p, canEditSettings: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Modify System & Organization Settings</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(permissions.canManageWebsite)}
                      onChange={(e) => setPermissions(p => ({ ...p, canManageWebsite: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Publish Club News, Fixtures &amp; Website Content</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(permissions.canEditMembers)}
                      onChange={(e) => setPermissions(p => ({ ...p, canEditMembers: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Edit Club Member Details &amp; Directory Profiles</span>
                  </label>

                  <div className="pt-2 mt-1 border-t border-slate-200 dark:border-slate-700 text-[10px] font-bold uppercase tracking-wider text-slate-400">Phase D permissions</div>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(permissions.canApproveMerchPayments)}
                      onChange={(e) => setPermissions(p => ({ ...p, canApproveMerchPayments: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Verify Merch Payment Screenshots (Treasurer)</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(permissions.canFulfilMerch)}
                      onChange={(e) => setPermissions(p => ({ ...p, canFulfilMerch: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Prepare Kits, Confirm Delivery &amp; Record Supplier Payments</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(permissions.canManageDocuments)}
                      onChange={(e) => setPermissions(p => ({ ...p, canManageDocuments: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Upload / Delete Club Documents (Secretary)</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(permissions.canManageSquad)}
                      onChange={(e) => setPermissions(p => ({ ...p, canManageSquad: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Manage Squad, Gameweeks, Stats &amp; Injuries</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(permissions.canViewExecSummary)}
                      onChange={(e) => setPermissions(p => ({ ...p, canViewExecSummary: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can View Executive Summary (President / Vice President)</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(permissions.canBroadcastMessages)}
                      onChange={(e) => setPermissions(p => ({ ...p, canBroadcastMessages: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Broadcast Messages to Members via Email (Brevo)</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(permissions.canUseAiAssistant)}
                      onChange={(e) => setPermissions(p => ({ ...p, canUseAiAssistant: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Use the AI Club Assistant (read-only questions)</span>
                  </label>
                </div>
              </div>
              </>
              )}

              </ModalBody>
              <ModalFooter className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-xl transition cursor-pointer"
                >
                  Cancel
                </button>
                {!addResult && (
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition inline-flex items-center gap-1.5 shadow-sm shadow-blue-600/20 cursor-pointer"
                >
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                  <span>{isSubmitting ? 'Saving...' : 'Add & Email Invite'}</span>
                </button>
                )}
              </ModalFooter>
            </form>
        </Modal>
      )}

      {/* Edit User & Permissions Modal */}
      {editingUser && (
        <Modal
          onClose={() => setEditingUser(null)}
          icon={<Edit3 className="w-5 h-5 text-blue-600" />}
          title={`Edit User & Permissions — ${editingUser.name}`}
          size="md"
        >
          <form onSubmit={handleEditSubmit} className="flex flex-col flex-1 min-h-0">
            <ModalBody className="p-6 space-y-4">
              {editModalError && (
                <div className="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-xl p-3 text-xs text-red-800 dark:text-red-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                  <span>{editModalError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm focus:ring-2 focus:ring-blue-600 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm focus:ring-2 focus:ring-blue-600 outline-none"
                />
              </div>

              {/* Password Section — the staff member sets their own password */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-start gap-2.5">
                <KeyRound className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-2">
                  <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                    <span className="font-bold">Password:</span> chosen by the staff member themselves via a
                    private, single-use email link — it is never set or stored in plain text here.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      handleOpenInvite(editingUser);
                      setEditingUser(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/60 transition cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Send password link instead</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Role Category
                  </label>
                  <select
                    value={editRole}
                    disabled={editingUser.role === 'OWNER'}
                    onChange={(e) => handleEditRoleChange(e.target.value as UserRole)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm focus:ring-2 focus:ring-blue-600 outline-none disabled:opacity-50"
                  >
                    {editingUser.role === 'OWNER' && <option value="OWNER">System Owner</option>}
                    <option value="ADMIN">Administrator (Full Admin)</option>
                    <option value="TREASURER">Treasurer (Finance + Payment Verification)</option>
                    <option value="PROCUREMENT">Procurement &amp; Logistics Officer (Merch Fulfilment)</option>
                    <option value="SECRETARY">General Secretary (Dashboard + Club Documents)</option>
                    <option value="PRESIDENT">President (Executive Summary, Read-Only)</option>
                    <option value="VICE_PRESIDENT">Vice President (Executive Summary, Read-Only)</option>
                    <option value="SPORTS_DIRECTOR">Sports Director (Squad Management)</option>
                    <option value="ISSUER">Receipt Issuer (Cashier)</option>
                    <option value="MEDIA">Media &amp; Comms Officer (Website &amp; News Only)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Account Status
                  </label>
                  <select
                    value={editStatus}
                    disabled={editingUser.role === 'OWNER'}
                    onChange={(e) => setEditStatus(e.target.value as 'ACTIVE' | 'INACTIVE')}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm focus:ring-2 focus:ring-blue-600 outline-none disabled:opacity-50"
                  >
                    <option value="ACTIVE">ACTIVE (Authorized)</option>
                    <option value="INACTIVE">INACTIVE (Disabled)</option>
                  </select>
                </div>
              </div>

              {/* Granular Permissions */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-slate-50 dark:bg-slate-800/40">
                <span className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2.5 uppercase tracking-wider">
                  Permission Capabilities
                </span>
                <div className="space-y-2 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={editPermissions.canIssueReceipts}
                      disabled={editingUser.role === 'OWNER'}
                      onChange={(e) => setEditPermissions(p => ({ ...p, canIssueReceipts: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Issue Receipts & Send Invoices</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={editPermissions.canDeleteTransactions}
                      disabled={editingUser.role === 'OWNER'}
                      onChange={(e) => setEditPermissions(p => ({ ...p, canDeleteTransactions: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Delete Transactions from Ledger</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={editPermissions.canViewReports}
                      disabled={editingUser.role === 'OWNER'}
                      onChange={(e) => setEditPermissions(p => ({ ...p, canViewReports: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Access Financial Reports & Export Excel</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={editPermissions.canManageUsers}
                      disabled={editingUser.role === 'OWNER'}
                      onChange={(e) => setEditPermissions(p => ({ ...p, canManageUsers: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Manage Staff & Administrators</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={editPermissions.canEditSettings}
                      disabled={editingUser.role === 'OWNER'}
                      onChange={(e) => setEditPermissions(p => ({ ...p, canEditSettings: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Modify System & Organization Settings</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(editPermissions.canManageWebsite)}
                      disabled={editingUser.role === 'OWNER'}
                      onChange={(e) => setEditPermissions(p => ({ ...p, canManageWebsite: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Publish Club News, Fixtures &amp; Website Content</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(editPermissions.canEditMembers)}
                      disabled={editingUser.role === 'OWNER'}
                      onChange={(e) => setEditPermissions(p => ({ ...p, canEditMembers: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Edit Club Member Details &amp; Directory Profiles</span>
                  </label>

                  <div className="pt-2 mt-1 border-t border-slate-200 dark:border-slate-700 text-[10px] font-bold uppercase tracking-wider text-slate-400">Phase D permissions</div>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(editPermissions.canApproveMerchPayments)}
                      disabled={editingUser.role === 'OWNER'}
                      onChange={(e) => setEditPermissions(p => ({ ...p, canApproveMerchPayments: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Verify Merch Payment Screenshots (Treasurer)</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(editPermissions.canFulfilMerch)}
                      disabled={editingUser.role === 'OWNER'}
                      onChange={(e) => setEditPermissions(p => ({ ...p, canFulfilMerch: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Prepare Kits, Confirm Delivery &amp; Record Supplier Payments</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(editPermissions.canManageDocuments)}
                      disabled={editingUser.role === 'OWNER'}
                      onChange={(e) => setEditPermissions(p => ({ ...p, canManageDocuments: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Upload / Delete Club Documents (Secretary)</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(editPermissions.canManageSquad)}
                      disabled={editingUser.role === 'OWNER'}
                      onChange={(e) => setEditPermissions(p => ({ ...p, canManageSquad: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Manage Squad, Gameweeks, Stats &amp; Injuries</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(editPermissions.canViewExecSummary)}
                      disabled={editingUser.role === 'OWNER'}
                      onChange={(e) => setEditPermissions(p => ({ ...p, canViewExecSummary: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can View Executive Summary (President / Vice President)</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(editPermissions.canBroadcastMessages)}
                      disabled={editingUser.role === 'OWNER'}
                      onChange={(e) => setEditPermissions(p => ({ ...p, canBroadcastMessages: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Broadcast Messages to Members via Email (Brevo)</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(editPermissions.canUseAiAssistant)}
                      disabled={editingUser.role === 'OWNER'}
                      onChange={(e) => setEditPermissions(p => ({ ...p, canUseAiAssistant: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <span>Can Use the AI Club Assistant (read-only questions)</span>
                  </label>
                </div>
              </div>

              </ModalBody>
              <ModalFooter className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-xl transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isEditSubmitting}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition inline-flex items-center gap-1.5 shadow-sm shadow-blue-600/20 cursor-pointer"
                >
                  {isEditSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  <span>{isEditSubmitting ? 'Saving...' : 'Save Changes'}</span>
                </button>
              </ModalFooter>
            </form>
        </Modal>
      )}

      {/* Password Setup Link dialog — the staff member chooses their OWN password */}
      {inviteUser && (
        <Modal
          onClose={() => setInviteUser(null)}
          icon={<KeyRound className="w-5 h-5 text-amber-600" />}
          title={`Password Setup Link — ${inviteUser.email}`}
          size="sm"
        >
          <div className="flex flex-col flex-1 min-h-0">
            <ModalBody className="p-6 space-y-4">
              {inviteError && (
                <div className="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-xl p-3 text-xs text-red-800 dark:text-red-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                  <span>{inviteError}</span>
                </div>
              )}

              <div className="bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-0.5">
                  Staff Account
                </span>
                <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center justify-between">
                  <span>{inviteUser.name}</span>
                  <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900">
                    {inviteUser.role}
                  </span>
                </div>
              </div>

              {!inviteResult ? (
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Emails {inviteUser.email} a private, single-use link (valid 72 hours) to choose their own
                  password. You never see the password. Sending a new link invalidates any previous one.
                </p>
              ) : (
                <div className="space-y-3">
                  <div className={`p-4 rounded-xl border flex items-start gap-3 ${
                    inviteResult.emailSent
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200'
                      : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
                  }`}>
                    {inviteResult.emailSent ? <CheckCircle className="w-5 h-5 shrink-0 mt-0.5" /> : <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />}
                    <div className="space-y-1">
                      <p className="text-xs font-semibold">{inviteResult.emailSent ? 'Password link emailed' : 'Email could not be sent'}</p>
                      <p className="text-[11px] leading-relaxed">{inviteResult.message}</p>
                    </div>
                  </div>

                  {inviteResult.inviteUrl && (
                    <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                      <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                        Setup link (works once, 72 h) — copy it as a backup
                      </span>
                      <div className="font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5">
                        {inviteResult.inviteUrl}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyLink(inviteResult.inviteUrl)}
                        className="inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-700 dark:text-blue-300 hover:underline cursor-pointer"
                      >
                        {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedLink ? 'Copied' : 'Copy link'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              </ModalBody>
              <ModalFooter className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setInviteUser(null)}
                  className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-xl transition cursor-pointer"
                >
                  Close
                </button>
                {!inviteResult && (
                  <button
                    type="button"
                    onClick={handleSendInvite}
                    disabled={inviteBusy}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition inline-flex items-center gap-1.5 shadow-sm shadow-blue-600/20 cursor-pointer"
                  >
                    {inviteBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span>{inviteBusy ? 'Sending...' : 'Email the link'}</span>
                  </button>
                )}
              </ModalFooter>
          </div>
        </Modal>
      )}
      {/* Diagnostic & Access Verification Modal */}
      {diagUser && (
        <Modal
          onClose={() => { setDiagUser(null); setDiagResult(null); }}
          icon={<ShieldCheck className="w-5 h-5 text-blue-600" />}
          title={`Account Access Verification — ${diagUser.email}`}
          size="md"
        >
          <ModalBody className="p-6 space-y-4">
            {diagLoading ? (
              <div className="py-8 flex flex-col items-center justify-center gap-3 text-slate-500">
                <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
                <p className="text-xs font-medium">Verifying central database authorization...</p>
              </div>
            ) : diagResult ? (
              <div className="space-y-4 text-xs">
                <div className={`p-4 rounded-xl border flex items-start gap-3 ${
                  diagResult.authorized 
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200' 
                    : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/60 text-red-900 dark:text-red-200'
                }`}>
                  {diagResult.authorized ? (
                    <CheckCircle className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="font-bold text-sm">
                      {diagResult.authorized ? 'Access Authorized' : 'Access Restricted'}
                    </div>
                    <div className="mt-1 leading-relaxed">{diagResult.message}</div>
                  </div>
                </div>

                {diagResult.details && (
                  <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-4 border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">Verification Checklist</div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Registered in System:</span>
                      <span className={`font-semibold flex items-center gap-1 ${diagResult.details.localUserFound ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                        {diagResult.details.localUserFound ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                        {diagResult.details.localUserFound ? 'Yes' : 'No'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Account Status:</span>
                      <span className="font-semibold text-slate-900 dark:text-white uppercase">{diagResult.details.userStatus}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Assigned Role:</span>
                      <span className="font-semibold text-slate-900 dark:text-white">{diagResult.details.userRole}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Central Database Profile:</span>
                      <span className={`font-semibold flex items-center gap-1 ${diagResult.details.centralUserFound ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'}`}>
                        {diagResult.details.centralUserFound ? <Check className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                        {diagResult.details.centralUserFound ? 'Found in Supabase' : (isLiveBackend ? 'Profile Missing' : 'Backend Not Connected')}
                      </span>
                    </div>
                  </div>
                )}

                <div className="p-3 bg-blue-50 dark:bg-blue-950/40 rounded-xl border border-blue-200 dark:border-blue-900/40 text-blue-800 dark:text-blue-300 text-[11px] leading-relaxed">
                  <span className="font-bold">How Sign-In Works for this User:</span> When <span className="font-semibold">{diagUser.name}</span> visits the app and types <span className="font-mono font-semibold">{diagUser.email}</span>, the system verifies their active status and sends a 6-digit access code to their email.
                </div>
              </div>
            ) : null}

          </ModalBody>
          <ModalFooter className="flex items-center justify-between">
            {isLiveBackend && diagResult && !diagResult.details?.centralUserFound && (
                <button
                  type="button"
                  onClick={async () => {
                    await handleSyncAll();
                    if (diagUser) handleVerifyAccess(diagUser);
                  }}
                  className="px-3 py-2 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 text-blue-700 dark:text-blue-300 text-xs font-semibold rounded-xl transition inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Sync to Central Database</span>
                </button>
              )}
              <div className="ml-auto">
                <button
                  type="button"
                  onClick={() => { setDiagUser(null); setDiagResult(null); }}
                  className="px-4 py-2 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold rounded-xl transition hover:opacity-90 cursor-pointer"
                >
                  Close
                </button>
              </div>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
};
