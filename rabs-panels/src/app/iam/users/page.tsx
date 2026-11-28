'use client';
import { useEffect, useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Header } from '@/components/header';
import { listUsers, createUser, updateUser, deleteUser, listOrganizations, listRoles, listBusinessUnits, listLocations, assignRole, unassignRole, adminResetPassword } from '@/lib/api';
import { toast } from 'sonner';
import { RichDataTable } from '@/components/rich-data-table';
import { useSession } from '@/hooks/use-session';
import { useRoleCheck } from '@/hooks/use-role-check';
import { ColumnDef } from '@tanstack/react-table';
import { MoreHorizontal, Pencil, Trash2, Plus, X, Eye, EyeOff } from 'lucide-react';
import { SearchableSelect } from '@/components/searchable-select';

type User = {
  id: string;
  email: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  status: 'active' | 'inactive' | 'suspended' | 'locked';
  organizationId: string;
  organization?: {
    id: string;
    name: string;
  };
  roleAssignments?: Array<{
    id: string;
    role: {
      id: string;
      name: string;
      code: string;
    };
    businessUnit?: {
      id: string;
      code: string;
      name: string;
    } | null;
    location?: {
      id: string;
      code: string;
      name: string;
    } | null;
  }>;
  [key: string]: any;
};

function sessionRoleCodes(session: { user?: { roles?: any[] } } | null): string[] {
  const roles = session?.user?.roles || [];
  return roles
    .map((r: any) => (typeof r === 'string' ? r : r?.code || r?.name || ''))
    .map((r: string) => String(r).toUpperCase())
    .filter(Boolean);
}

export default function UsersPage() {
  const router = useRouter();
  const { session, hydrated } = useSession();
  const { hasAccess } = useRoleCheck(['ADMIN', 'SUPER_ADMIN']);
  const isPlatformSuperAdmin = sessionRoleCodes(session).includes('SUPER_ADMIN');
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<User[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ 
    email: '', 
    username: '', 
    firstName: '', 
    lastName: '', 
    organizationId: '',
    businessUnitId: '',
    locationId: '',
    roleId: '',
    password: ''
  });
  const [organizations, setOrganizations] = useState<any[]>([]);
  const [businessUnits, setBusinessUnits] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [editing, setEditing] = useState<User | null>(null);
  const [editForm, setEditForm] = useState({
    email: '',
    username: '',
    firstName: '',
    lastName: '',
    organizationId: '',
    businessUnitId: '',
    locationId: '',
    roleId: '',
    status: 'active' as 'active' | 'inactive' | 'suspended' | 'locked'
  });
  const [editBusinessUnits, setEditBusinessUnits] = useState<any[]>([]);
  const [editLocations, setEditLocations] = useState<any[]>([]);
  const [confirmDel, setConfirmDel] = useState<User | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [resetPassword, setResetPassword] = useState('');

  const createRoles = useMemo(() => {
    return (roles || []).filter((r) => {
      if (!isPlatformSuperAdmin && String(r.code).toUpperCase() === 'SUPER_ADMIN') return false;
      return true;
    });
  }, [roles, isPlatformSuperAdmin]);

  const editRoles = useMemo(() => {
    return (roles || []).filter((r) => {
      if (!isPlatformSuperAdmin && String(r.code).toUpperCase() === 'SUPER_ADMIN') return false;
      return true;
    });
  }, [roles, isPlatformSuperAdmin]);

  useEffect(() => {
    if (!hydrated || !hasAccess) return;
    if (!session?.accessToken) {
      router.replace('/login');
      return;
    }
    (async () => {
      try {
        const [usersRes, orgsRes, rolesRes] = await Promise.all([
          listUsers(),
          listOrganizations(),
          listRoles()
        ]);
        setItems(usersRes.data);
        setOrganizations(orgsRes.data || []);
        setRoles(rolesRes.data || []);
        
        // Set default organization to current user's organization
        if (session?.user?.organizationId) {
          setForm(prev => ({ ...prev, organizationId: session.user.organizationId }));
          // Load business units and locations for default org
          try {
            const [busRes, locsRes] = await Promise.all([
              listBusinessUnits(session.user.organizationId),
              listLocations(undefined, session.user.organizationId)
            ]);
            setBusinessUnits(busRes.data || []);
            setLocations(locsRes.data || []);
          } catch (e) {
            console.error('Failed to load business units/locations:', e);
          }
        }
      } catch (e: any) {
        const status = e?.response?.status;
        if (status === 403) {
          toast.error('You do not have permission to view users. Please contact an administrator.');
        } else if (status === 401) {
          toast.error('Session expired. Please login again.');
          router.replace('/login');
        } else {
          toast.error('Failed to load users');
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [hydrated, hasAccess, router, session?.accessToken, session?.user?.organizationId]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!session) return;
    if (!form.organizationId || !form.businessUnitId || !form.locationId || !form.roleId) {
      toast.error('Please select organization, business unit, location, and role');
      return;
    }
    try {
      const res = await createUser({
        organizationId: form.organizationId,
        roleId: form.roleId,
        email: form.email,
        username: form.username || undefined,
        firstName: form.firstName || undefined,
        lastName: form.lastName || undefined,
        password: form.password && form.password.trim() ? form.password : undefined, // Use default if empty
        businessUnitId: form.businessUnitId,
        locationId: form.locationId,
        status: 'active'
      });
      
      setItems([res.data, ...items]);
      setShowCreate(false);
      setForm({ 
        email: '', 
        username: '', 
        firstName: '', 
        lastName: '',
        organizationId: session.user.organizationId || '',
        businessUnitId: '',
        locationId: '',
        roleId: '',
        password: ''
      });
      toast.success('User created');
    } catch (e: any) {
      toast.error(e?.response?.data?.error?.message ?? 'Create failed');
    }
  }

  // Load business units when organization changes (create form)
  useEffect(() => {
    if (form.organizationId) {
      listBusinessUnits(form.organizationId).then(res => {
        setBusinessUnits(res.data || []);
        setForm(prev => ({ ...prev, businessUnitId: '', locationId: '' }));
      }).catch(e => {
        console.error('Failed to load business units:', e);
        setBusinessUnits([]);
      });
    } else {
      setBusinessUnits([]);
      setLocations([]);
    }
  }, [form.organizationId]);

  // Load locations when business unit changes (create form)
  useEffect(() => {
    if (form.businessUnitId) {
      listLocations(form.businessUnitId).then(res => {
        setLocations(res.data || []);
        setForm(prev => ({ ...prev, locationId: '' }));
      }).catch(e => {
        console.error('Failed to load locations:', e);
        setLocations([]);
      });
    } else {
      setLocations([]);
    }
  }, [form.businessUnitId]);

  // Load business units when organization changes (edit form)
  useEffect(() => {
    if (editForm.organizationId) {
      listBusinessUnits(editForm.organizationId).then(res => {
        setEditBusinessUnits(res.data || []);
      }).catch(e => {
        console.error('Failed to load business units:', e);
        setEditBusinessUnits([]);
      });
    } else {
      setEditBusinessUnits([]);
      setEditLocations([]);
    }
  }, [editForm.organizationId]);

  // Load locations when business unit changes (edit form)
  useEffect(() => {
    if (editForm.businessUnitId) {
      listLocations(editForm.businessUnitId).then(res => {
        setEditLocations(res.data || []);
      }).catch(e => {
        console.error('Failed to load locations:', e);
        setEditLocations([]);
      });
    } else {
      setEditLocations([]);
    }
  }, [editForm.businessUnitId]);

  const columns = useMemo<ColumnDef<User>[]>(() => [
    {
      accessorKey: 'email',
      header: 'Email',
      cell: (info) => <span className="font-medium">{info.getValue() as string}</span>,
    },
    {
      accessorKey: 'username',
      header: 'Username',
      cell: (info) => info.getValue() || <span className="text-muted-foreground italic">-</span>,
    },
    {
      id: 'name',
      header: 'Name',
      accessorFn: (row) => [row.firstName, row.lastName].filter(Boolean).join(' '),
      cell: (info) => info.getValue() || <span className="text-muted-foreground italic">-</span>,
    },
    {
      id: 'organization',
      header: 'Organization',
      accessorFn: (row) => row.organization?.name || '-',
      cell: (info) => {
        const org = info.row.original.organization;
        return org ? (
          <span className="font-medium">{org.name}</span>
        ) : (
          <span className="text-muted-foreground italic">-</span>
        );
      },
    },
    {
      id: 'roles',
      header: 'Roles & Assignments',
      accessorFn: (row) => row.roleAssignments?.map((ra: any) => ra.role?.name || ra.role?.code).join(', ') || '-',
      cell: (info) => {
        const roleAssignments = info.row.original.roleAssignments;
        if (!roleAssignments || roleAssignments.length === 0) {
          return <span className="text-muted-foreground italic">-</span>;
        }
        return (
          <div className="flex flex-col gap-2">
            {roleAssignments.map((ra: any, idx: number) => (
              <div
                key={idx}
                className="px-3 py-2 rounded-lg text-xs border border-border bg-card relative group"
              >
                <button
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (confirm(`Are you sure you want to remove the role "${ra.role?.name || ra.role?.code}" from this user?`)) {
                      try {
                        await unassignRole({
                          userId: info.row.original.id,
                          roleAssignmentId: ra.id
                        });
                        toast.success('Role assignment removed');
                        // Reload users
                        const usersRes = await listUsers();
                        setItems(usersRes.data);
                      } catch (e: any) {
                        toast.error(e?.response?.data?.error?.message ?? 'Failed to remove role assignment');
                      }
                    }
                  }}
                  className="absolute top-1 right-1 p-1 hover:bg-red-50 rounded text-muted-foreground hover:text-red-600 transition-colors opacity-0 group-hover:opacity-100"
                  title="Remove role assignment"
                >
                  <X className="h-3 w-3" />
                </button>
                <div className="font-semibold text-foreground mb-1 pr-6">
                  {ra.role?.name || ra.role?.code || 'Unknown Role'}
                </div>
                <div className="space-y-1 text-muted-foreground">
                  {ra.businessUnit ? (
                    <div className="flex items-center gap-1">
                      <span className="font-medium">BU:</span>
                      <span>{ra.businessUnit.code} - {ra.businessUnit.name}</span>
                    </div>
                  ) : (
                    <div className="text-muted-foreground/70 italic">No Business Unit</div>
                  )}
                  {ra.location ? (
                    <div className="flex items-center gap-1">
                      <span className="font-medium">Loc:</span>
                      <span>{ra.location.code} - {ra.location.name}</span>
                    </div>
                  ) : (
                    <div className="text-muted-foreground/70 italic">No Location</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        );
      },
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: (info) => {
        const status = info.getValue() as string;
        const colors: Record<string, string> = {
          active: 'bg-green-100 text-green-700 border-green-200',
          inactive: 'bg-gray-100 text-gray-700 border-gray-200',
          suspended: 'bg-red-100 text-red-700 border-red-200',
          locked: 'bg-orange-100 text-orange-700 border-orange-200',
        };
        return (
          <span className={`px-2 py-1 rounded-full text-xs font-medium border ${colors[status] || 'bg-gray-100 text-gray-700'}`}>
            {status}
          </span>
        );
      },
    },
    {
      id: 'actions',
      header: 'Actions',
      enableSorting: false,
      enableColumnFilter: false,
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <button
            className="p-1.5 hover:bg-muted rounded-md text-muted-foreground hover:text-primary transition-colors"
            onClick={async () => {
              const user = row.original;
              // Get the first role assignment to pre-populate form
              const roleAssignment = user.roleAssignments?.[0];
              setEditForm({
                email: user.email,
                username: user.username || '',
                firstName: user.firstName || '',
                lastName: user.lastName || '',
                organizationId: user.organizationId || user.organization?.id || '',
                businessUnitId: roleAssignment?.businessUnit?.id || '',
                locationId: roleAssignment?.location?.id || '',
                roleId: roleAssignment?.role?.id || '',
                status: user.status
              });
              // Load business units and locations for the organization
              if (user.organizationId || user.organization?.id) {
                const orgId = user.organizationId || user.organization?.id;
                try {
                  const [busRes, locsRes] = await Promise.all([
                    listBusinessUnits(orgId),
                    listLocations(undefined, orgId)
                  ]);
                  setEditBusinessUnits(busRes.data || []);
                  if (roleAssignment?.businessUnit?.id) {
                    const locRes = await listLocations(roleAssignment.businessUnit.id);
                    setEditLocations(locRes.data || []);
                  } else {
                    setEditLocations(locsRes.data || []);
                  }
                } catch (e) {
                  console.error('Failed to load business units/locations:', e);
                }
              }
              setEditing(user);
            }}
            title="Edit"
          >
            <Pencil className="h-4 w-4" />
          </button>
          <button
            className="p-1.5 hover:bg-red-50 rounded-md text-muted-foreground hover:text-red-600 transition-colors"
            onClick={() => setConfirmDel(row.original)}
            title="Delete"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ),
    },
  ], []);

  if (!hydrated || !hasAccess || !session?.accessToken) return null;

  return (
    <div className="min-h-screen app-surface">
      <div className="flex flex-col app-main">
        <Header
          title="IAM · Users"
          actions={[
            { label: 'Add User', onClick: () => setShowCreate(true), icon: <Plus size={16} /> }
          ]}
        />
        <main className="flex-1 overflow-auto p-4 md:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">Users</h2>
              <p className="text-muted-foreground">Manage user access and permissions.</p>
            </div>
            <button className="btn btn-primary gap-2" onClick={() => setShowCreate(true)}>
              <span>+ New User</span>
            </button>
          </div>

          {loading ? (
            <div className="p-8 text-center rounded-2xl border border-border bg-card animate-pulse">
              Loading users...
            </div>
          ) : (
            <RichDataTable
              columns={columns}
              data={items}
              searchPlaceholder="Search users..."
              emptyMessage="No users yet. Create a user and assign a role so they can sign in."
            />
          )}

          {showCreate && (
            <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <div className="w-full max-w-lg rounded-2xl bg-card shadow-2xl border border-border p-6 animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
                <h3 className="text-lg font-semibold mb-4">Create User</h3>
                <form onSubmit={onCreate} className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1.5">Organization *</label>
                      <SearchableSelect
                        value={form.organizationId == null ? '' : String(form.organizationId)}
                        onChange={(v: string) => setForm({ ...form, organizationId: v, businessUnitId: '', locationId: '' })}
                        options={organizations.map((org) => ({ value: String(org.id), label: `${org.name}` }))}
                        emptyLabel="Select organization"
                        required
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1.5">Business Unit *</label>
                      <SearchableSelect
                        value={form.businessUnitId == null ? '' : String(form.businessUnitId)}
                        onChange={(v: string) => setForm({ ...form, businessUnitId: v, locationId: '' })}
                        options={businessUnits.map((bu) => ({ value: String(bu.id), label: `${bu.code} - ${bu.name}` }))}
                        emptyLabel={form.organizationId ? 'Select business unit' : 'Select organization first'}
                        disabled={!form.organizationId}
                        required
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1.5">Location *</label>
                      <SearchableSelect
                        value={form.locationId == null ? '' : String(form.locationId)}
                        onChange={(v: string) => setForm({ ...form, locationId: v })}
                        options={locations.map((loc) => ({ value: String(loc.id), label: `${loc.code} - ${loc.name}` }))}
                        emptyLabel={form.businessUnitId ? 'Select location' : 'Select business unit first'}
                        disabled={!form.businessUnitId}
                        required
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1.5">Role *</label>
                      <SearchableSelect
                        value={form.roleId == null ? '' : String(form.roleId)}
                        onChange={(v: string) => setForm({ ...form, roleId: v })}
                        options={createRoles.map((role) => ({ value: String(role.id), label: `${role.name} (${role.code})` }))}
                        emptyLabel="Select role"
                        required
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1.5">Email *</label>
                      <input className="input" type="email" required autoComplete="off"
                        value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1.5">First name</label>
                      <input className="input"
                        value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1.5">Last name</label>
                      <input className="input"
                        value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1.5">Username</label>
                      <input className="input"
                        value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1.5">Password</label>
                      <div className="relative">
                        <input
                          className="input pr-10"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={form.password}
                          onChange={(e) => setForm({ ...form, password: e.target.value })}
                          placeholder="Min. 8 characters (or leave empty for server default)"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        Enter at least 8 characters, or leave empty to use the server&apos;s configured default password.
                      </p>
                    </div>
                  </div>
                  <div className="flex justify-end gap-3 pt-4">
                    <button 
                      type="button" 
                      className="btn btn-outline" 
                      onClick={() => {
                        setShowCreate(false);
                        setForm({ 
                          email: '', 
                          username: '', 
                          firstName: '', 
                          lastName: '',
                          organizationId: session?.user?.organizationId || '',
                          businessUnitId: '',
                          locationId: '',
                          roleId: '',
                          password: ''
                        });
                      }}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="btn btn-primary">Create User</button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {editing && (
            <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <div className="w-full max-w-2xl rounded-2xl bg-card shadow-2xl border border-border p-6 animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
                <h3 className="text-lg font-semibold mb-4">Edit User</h3>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!editForm.organizationId || !editForm.businessUnitId || !editForm.locationId || !editForm.roleId) {
                      toast.error('Please select organization, business unit, location, and role');
                      return;
                    }
                    try {
                      // Update user basic info
                      const payload = {
                        email: editForm.email,
                        username: editForm.username || null,
                        firstName: editForm.firstName || null,
                        lastName: editForm.lastName || null,
                        status: editForm.status
                      };
                      const res = await updateUser(editing.id, payload);
                      if (resetPassword.trim()) {
                        if (resetPassword.trim().length < 8) {
                          toast.error('New password must be at least 8 characters');
                          return;
                        }
                        await adminResetPassword(editing.id, resetPassword.trim());
                        toast.success('Password reset for this user');
                        setResetPassword('');
                      }
                      
                      // Update role assignment
                      try {
                        await assignRole({
                          userId: editing.id,
                          roleId: editForm.roleId,
                          businessUnitId: editForm.businessUnitId,
                          locationId: editForm.locationId
                        });
                      } catch (roleErr: any) {
                        console.error('Failed to update role assignment:', roleErr);
                        const errorMsg = roleErr?.message || roleErr?.response?.data?.error?.message || 'Unknown error';
                        toast.error(`Role assignment failed: ${errorMsg}`);
                      }
                      
                      // Reload users to get updated data
                      const usersRes = await listUsers();
                      setItems(usersRes.data);
                      setEditing(null);
                      setEditForm({
                        email: '',
                        username: '',
                        firstName: '',
                        lastName: '',
                        organizationId: '',
                        businessUnitId: '',
                        locationId: '',
                        roleId: '',
                        status: 'active'
                      });
                      toast.success('User updated');
                    } catch (e: any) {
                      toast.error(e?.response?.data?.error?.message ?? 'Update failed');
                    }
                  }}
                  className="space-y-4"
                >
                  <div className="grid grid-cols-2 gap-4">
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1.5">Organization *</label>
                      <SearchableSelect
                        value={editForm.organizationId == null ? '' : String(editForm.organizationId)}
                        onChange={(v: string) => setEditForm({ ...editForm, organizationId: v, businessUnitId: '', locationId: '' })}
                        options={organizations.map((org) => ({ value: String(org.id), label: `${org.name}` }))}
                        emptyLabel="Select organization"
                        required
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1.5">Business Unit *</label>
                      <SearchableSelect
                        value={editForm.businessUnitId == null ? '' : String(editForm.businessUnitId)}
                        onChange={(v: string) => setEditForm({ ...editForm, businessUnitId: v, locationId: '' })}
                        options={editBusinessUnits.map((bu) => ({ value: String(bu.id), label: `${bu.code} - ${bu.name}` }))}
                        emptyLabel={editForm.organizationId ? 'Select business unit' : 'Select organization first'}
                        disabled={!editForm.organizationId}
                        required
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1.5">Location *</label>
                      <SearchableSelect
                        value={editForm.locationId == null ? '' : String(editForm.locationId)}
                        onChange={(v: string) => setEditForm({ ...editForm, locationId: v })}
                        options={editLocations.map((loc) => ({ value: String(loc.id), label: `${loc.code} - ${loc.name}` }))}
                        emptyLabel={editForm.businessUnitId ? 'Select location' : 'Select business unit first'}
                        disabled={!editForm.businessUnitId}
                        required
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1.5">Role *</label>
                      <SearchableSelect
                        value={editForm.roleId == null ? '' : String(editForm.roleId)}
                        onChange={(v: string) => setEditForm({ ...editForm, roleId: v })}
                        options={editRoles.map((role) => ({ value: String(role.id), label: `${role.name} (${role.code})` }))}
                        emptyLabel="Select role"
                        required
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1.5">Email *</label>
                      <input className="input" type="email" required
                        value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} />
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1.5">First name</label>
                      <input className="input"
                        value={editForm.firstName} onChange={(e) => setEditForm({ ...editForm, firstName: e.target.value })} />
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1.5">Last name</label>
                      <input className="input"
                        value={editForm.lastName} onChange={(e) => setEditForm({ ...editForm, lastName: e.target.value })} />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1.5">Username</label>
                      <input className="input"
                        value={editForm.username} onChange={(e) => setEditForm({ ...editForm, username: e.target.value })} />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1.5">Status</label>
                      <select className="select"
                        value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value as any })}>
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                        <option value="suspended">Suspended</option>
                        <option value="locked">Locked</option>
                      </select>
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1.5">Reset password</label>
                      <input
                        className="input"
                        type="password"
                        autoComplete="new-password"
                        value={resetPassword}
                        onChange={(e) => setResetPassword(e.target.value)}
                        placeholder="Leave blank to keep the current password"
                      />
                      <p className="text-xs text-muted-foreground mt-1">Super admin / admin can set a new password here (min 8 characters). The user can then sign in with it.</p>
                    </div>
                  </div>
                  <div className="flex justify-end gap-3 pt-4 border-t border-border">
                    <button type="button" className="btn btn-outline" onClick={() => {
                      setEditing(null);
                      setResetPassword('');
                      setEditForm({
                        email: '',
                        username: '',
                        firstName: '',
                        lastName: '',
                        organizationId: '',
                        businessUnitId: '',
                        locationId: '',
                        roleId: '',
                        status: 'active'
                      });
                    }}>Cancel</button>
                    <button type="submit" className="btn btn-primary">Save Changes</button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {confirmDel && (
            <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <div className="w-full max-w-md rounded-2xl bg-card shadow-2xl border border-border p-6 animate-in zoom-in-95 duration-200">
                <h3 className="text-lg font-semibold mb-2">Delete User</h3>
                <p className="text-sm text-muted-foreground mb-6">
                  Are you sure you want to delete <span className="font-medium text-foreground">{confirmDel.email}</span>? This action cannot be undone.
                </p>
                <div className="flex justify-end gap-3">
                  <button className="btn btn-outline" onClick={() => setConfirmDel(null)}>Cancel</button>
                  <button
                    className="btn bg-red-600 hover:bg-red-700 text-white shadow-red-600/20"
                    onClick={async () => {
                      try {
                        const deletedId = String(confirmDel.id);
                        const selfId = String(session?.user?.id || '');
                        await deleteUser(confirmDel.id);
                        setItems(items.filter((it) => it.id !== confirmDel.id));
                        setConfirmDel(null);
                        if (selfId && deletedId === selfId) {
                          toast.success('Your account was deleted. Signing out…');
                          const { clearSession } = await import('@/lib/auth');
                          clearSession();
                          router.replace('/login');
                          return;
                        }
                        toast.success('User deleted');
                      } catch (e: any) {
                        const msg =
                          e?.response?.data?.error?.message ||
                          (e?.response?.status === 409
                            ? 'This user cannot be deleted because related records still reference them.'
                            : null) ||
                          e?.message ||
                          'Delete failed. Check that this is not the last Super Administrator.';
                        toast.error(msg);
                      }
                    }}
                  >
                    Delete User
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
