'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Header } from '@/components/header';
import {
    getTicket,
    addTicketMessage,
    assignTicket,
    listCannedResponses,
    incrementCannedResponseUsage,
    listCrmAssignableUsers
} from '@/lib/api';
import { displayName, crmApiError } from '@/lib/crm-utils';
import { CrmModal, CrmField, CrmModalActions, crmInputClass, crmTextareaClass } from '@/components/crm/crm-modal';
import { toast } from 'sonner';
import {
    MessageSquare,
    User,
    Clock,
    Tag,
    AlertCircle,
    Send,
    UserPlus,
    ChevronRight,
    Reply,
    StickyNote,
    History
} from 'lucide-react';
import { getSession } from '@/lib/auth';
import { useApiAccess } from '@/hooks/use-api-access';

export default function TicketDetailPage() {
    const { id } = useParams();
    const router = useRouter();
    const { can } = useApiAccess();
    const canReply = can('POST', '/api/crm/tickets/:id/messages');
    const canAssign = can('POST', '/api/crm/tickets/:id/assign');
    const canUpdate = can('PATCH', '/api/crm/tickets/:id');
    const canTrackCanned = can('POST', '/api/crm/canned-responses/:id/usage');
    const [ticket, setTicket] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [message, setMessage] = useState('');
    const [isInternal, setIsInternal] = useState(false);
    const [cannedResponses, setCannedResponses] = useState<any[]>([]);
    const [showReplyForm, setShowReplyForm] = useState(true);

    const [assignOpen, setAssignOpen] = useState(false);
    const [assignableUsers, setAssignableUsers] = useState<any[]>([]);
    const [loadingUsers, setLoadingUsers] = useState(false);
    const [selectedAssignee, setSelectedAssignee] = useState('');
    const [assignNotes, setAssignNotes] = useState('');
    const [assigning, setAssigning] = useState(false);

    useEffect(() => {
        const s = getSession();
        if (!s?.accessToken) {
            router.replace('/login');
            return;
        }

        async function loadData() {
            try {
                const [ticketRes, responsesRes] = await Promise.all([
                    getTicket(id as string),
                    listCannedResponses().catch(() => ({ data: [] }))
                ]);
                setTicket(ticketRes.data);
                setCannedResponses(responsesRes.data || []);
            } catch (err) {
                console.error('Failed to load ticket details', err);
                toast.error('Failed to load ticket details');
            } finally {
                setLoading(false);
            }
        }

        if (id) loadData();
    }, [id, router]);

    const activeCanned = useMemo(() => cannedResponses.filter((r) => r.isActive !== false), [cannedResponses]);

    function applyCanned(res: any, base: string) {
        setMessage(base.trim() ? `${base.trimEnd()}\n${res.content}` : res.content);
        if (canTrackCanned) void incrementCannedResponseUsage(res.id).catch(() => undefined);
    }

    function handleMessageChange(value: string) {
        const m = value.match(/(^|\s)\/([\w-]+)\s$/);
        if (m) {
            const hit = activeCanned.find((r) => r.shortcut && r.shortcut.toLowerCase() === m[2].toLowerCase());
            if (hit) {
                applyCanned(hit, value.slice(0, value.length - m[2].length - 2));
                return;
            }
        }
        setMessage(value);
    }

    async function handleSendMessage(e: React.FormEvent) {
        e.preventDefault();
        if (!message.trim()) return;

        try {
            const res = await addTicketMessage(id as string, {
                senderType: 'agent',
                message: message.trim(),
                isInternal
            });

            // Update ticket locally with new message
            setTicket((prev: any) => ({
                ...prev,
                messages: [...(prev.messages || []), res.data]
            }));

            setMessage('');
            toast.success(isInternal ? 'Internal note added' : 'Reply sent');
        } catch (err) {
            toast.error('Failed to send message');
        }
    }

    const orgId = ticket?.organizationId || ticket?.organization?.id || getSession()?.user?.organizationId;

    const loadAssignableUsers = useCallback(async () => {
        if (!orgId) return;
        setLoadingUsers(true);
        try {
            const res = await listCrmAssignableUsers({ organizationId: orgId });
            setAssignableUsers(res.data || []);
        } catch (err) {
            console.error('Failed to load assignable users', err);
            toast.error('Failed to load staff list');
        } finally {
            setLoadingUsers(false);
        }
    }, [orgId]);

    function openAssignModal() {
        const currentAssigneeId = ticket?.assignedTo?.id || ticket?.assignedToId;
        setSelectedAssignee(currentAssigneeId ? String(currentAssigneeId) : '');
        setAssignNotes('');
        setAssignOpen(true);
        void loadAssignableUsers();
    }

    async function handleAssign(e: React.FormEvent) {
        e.preventDefault();
        if (!selectedAssignee) {
            toast.error('Please select an agent to assign');
            return;
        }

        setAssigning(true);
        try {
            const res = await assignTicket(id as string, {
                assignedTo: selectedAssignee,
                notes: assignNotes.trim() || undefined
            });

            const assignedUser = assignableUsers.find((u) => String(u.id) === String(selectedAssignee));
            setTicket((prev: any) => ({
                ...prev,
                assignedTo: assignedUser || res.data?.assignedTo || prev.assignedTo,
                status: prev.status === 'new' ? 'open' : prev.status
            }));

            toast.success(
                assignedUser
                    ? `Ticket assigned to ${displayName(assignedUser)}`
                    : 'Ticket assigned successfully'
            );
            setAssignOpen(false);
            setAssignNotes('');
        } catch (err) {
            toast.error(crmApiError(err, 'Failed to assign ticket'));
        } finally {
            setAssigning(false);
        }
    }

    if (loading) {
        return (
            <div className="min-h-screen app-surface flex items-center justify-center">
                <div className="animate-pulse text-brand font-medium tracking-widest uppercase">Loading Ticket...</div>
            </div>
        );
    }

    if (!ticket) {
        return (
            <div className="min-h-screen app-surface flex flex-col items-center justify-center gap-4">
                <div className="text-muted-foreground"><AlertCircle size={48} /></div>
                <div className="text-xl font-bold text-foreground">Ticket Not Found</div>
                <button onClick={() => router.back()} className="btn btn-primary">Go Back</button>
            </div>
        );
    }

    const priorityStyles: Record<string, string> = {
        urgent: 'bg-rose-500/10 text-rose-600 dark:text-rose-500 border-rose-500/20',
        high: 'bg-orange-500/10 text-orange-600 dark:text-orange-500 border-orange-500/20',
        medium: 'bg-blue-500/10 text-blue-600 dark:text-blue-500 border-blue-500/20',
        low: 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20'
    };

    const statusStyles: Record<string, string> = {
        new: 'bg-blue-500/10 text-blue-600 dark:text-blue-500 border-blue-500/20',
        open: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-500 border-emerald-500/20',
        pending_customer: 'bg-purple-500/10 text-purple-600 dark:text-purple-500 border-purple-500/20',
        resolved: 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20'
    };

    return (
        <div className="min-h-screen app-surface">
            <div className="flex flex-col min-w-0 app-main">
                <Header
                    title={`Ticket #${ticket.ticketNumber} - ${ticket.subject}`}
                    actions={canAssign ? [
                        {
                            label: ticket.assignedTo ? 'Reassign' : 'Assign',
                            onClick: openAssignModal,
                            icon: <UserPlus size={18} />
                        }
                    ] : []}
                />

                <main className="p-4 md:p-8 grid grid-cols-1 xl:grid-cols-3 gap-8">
                    {/* Main Content: Messages */}
                    <div className="xl:col-span-2 space-y-6">
                        {/* Thread Container */}
                        <div className="glass-card flex flex-col h-[calc(100vh-320px)] min-h-[500px]">
                            <div className="p-4 border-b border-border flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                                        <History size={16} />
                                    </div>
                                    <span className="font-semibold text-foreground">Conversation History</span>
                                </div>
                            </div>

                            {/* Message List */}
                            <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-thin">
                                {/* Original Description */}
                                <div className="flex gap-4">
                                    <div className="h-10 w-10 shrink-0 rounded-full bg-muted border border-border flex items-center justify-center text-muted-foreground">
                                        <User size={20} />
                                    </div>
                                    <div className="space-y-1 max-w-[85%]">
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold text-foreground">{ticket.customer?.firstName || 'Customer'}</span>
                                            <span className="text-xs text-muted-foreground">{new Date(ticket.createdAt).toLocaleString()}</span>
                                        </div>
                                        <div className="bg-muted bg-opacity-50 border border-border p-4 rounded-2xl rounded-tl-none text-foreground leading-relaxed">
                                            {ticket.description || 'No description provided.'}
                                        </div>
                                    </div>
                                </div>

                                {/* Messages */}
                                {ticket.messages?.map((msg: any) => (
                                    <div key={msg.id} className={`flex gap-4 ${msg.senderType === 'agent' ? 'flex-row-reverse' : ''}`}>
                                        <div className={`h-10 w-10 shrink-0 rounded-full border border-border flex items-center justify-center ${msg.senderType === 'agent' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
                                            }`}>
                                            {msg.senderType === 'agent' ? <User size={20} /> : <User size={20} />}
                                        </div>
                                        <div className={`space-y-1 max-w-[85%] ${msg.senderType === 'agent' ? 'items-end' : ''}`}>
                                            <div className={`flex items-center gap-2 ${msg.senderType === 'agent' ? 'flex-row-reverse' : ''}`}>
                                                <span className="font-bold text-foreground">{msg.senderName || (msg.senderType === 'agent' ? 'Agent' : 'Customer')}</span>
                                                <span className="text-xs text-muted-foreground">{new Date(msg.createdAt).toLocaleString()}</span>
                                                {msg.isInternal && (
                                                    <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-500 text-[10px] font-bold uppercase tracking-wider">
                                                        <StickyNote size={10} /> Internal Note
                                                    </span>
                                                )}
                                            </div>
                                            <div className={`p-4 rounded-2xl leading-relaxed ${msg.isInternal
                                                ? 'bg-amber-500/10 border border-amber-500/20 text-amber-800 dark:text-amber-200 shadow-[0_0_15px_rgba(245,158,11,0.05)]'
                                                : msg.senderType === 'agent'
                                                    ? 'bg-primary/10 border border-primary/20 text-foreground rounded-tr-none'
                                                    : 'bg-muted/50 border border-border text-foreground rounded-tl-none'
                                                }`}>
                                                {msg.message}
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {/* Reply Form */}
                            {canReply && (
                            <div className="p-4 bg-muted/30 border-t border-border">
                                <form onSubmit={handleSendMessage} className="space-y-4">
                                    <div className="relative group">
                                        <textarea
                                            value={message}
                                            onChange={(e) => handleMessageChange(e.target.value)}
                                            placeholder={isInternal ? "Write internal note (only visible to team)..." : "Type your reply..."}
                                            className={`w-full bg-background border p-4 rounded-2xl focus:outline-none focus:ring-2 transition-all min-h-[120px] resize-none ${isInternal
                                                ? 'border-amber-500/20 focus:ring-amber-500/20 text-amber-900 dark:text-amber-100 placeholder:text-amber-500/40'
                                                : 'border-border focus:ring-primary/20 text-foreground placeholder:text-muted-foreground'
                                                }`}
                                        />
                                        <div className="absolute top-4 right-4 flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => setIsInternal(!isInternal)}
                                                className={`p-2 rounded-xl transition-all ${isInternal ? 'bg-amber-500/20 text-amber-600 dark:text-amber-500' : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                                                    }`}
                                                title="Toggle Internal Note"
                                            >
                                                <StickyNote size={20} />
                                            </button>
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                                            {activeCanned.map(res => (
                                                <button
                                                    key={res.id}
                                                    type="button"
                                                    title={res.shortcut ? `/${res.shortcut}` : undefined}
                                                    onClick={() => applyCanned(res, message)}
                                                    className="px-3 py-1.5 rounded-lg bg-muted border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-muted/80 transition whitespace-nowrap"
                                                >
                                                    {res.title}
                                                </button>
                                            ))}
                                        </div>
                                        <button
                                            type="submit"
                                            disabled={!message.trim()}
                                            className={`btn gap-2 h-11 px-6 ${isInternal ? 'bg-amber-600 hover:bg-amber-500 text-white border-none' : 'btn-primary'
                                                } disabled:opacity-50 disabled:cursor-not-allowed`}
                                        >
                                            <span>{isInternal ? 'Add Note' : 'Send Reply'}</span>
                                            <Send size={18} />
                                        </button>
                                    </div>
                                </form>
                            </div>
                            )}
                        </div>
                    </div>

                    {/* Sidebar: Metadata */}
                    <div className="space-y-6">
                        <div className="glass-card p-6 space-y-6">
                            <h3 className="text-sm font-bold text-primary uppercase tracking-widest">Details</h3>

                            <div className="space-y-4">
                                <div className="flex items-center justify-between">
                                    <span className="text-sm text-muted-foreground">Status</span>
                                    <span className={`px-2.5 py-1 rounded-full border text-[10px] font-bold uppercase tracking-wider ${statusStyles[ticket.status] || 'bg-muted text-muted-foreground border-border'}`}>
                                        {ticket.status}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-sm text-muted-foreground">Priority</span>
                                    <span className={`px-2.5 py-1 rounded-full border text-[10px] font-bold uppercase tracking-wider ${priorityStyles[ticket.priority] || 'bg-muted text-muted-foreground border-border'}`}>
                                        {ticket.priority}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-sm text-muted-foreground">Category</span>
                                    <span className="text-sm font-medium text-foreground capitalize">{ticket.category?.replace('_', ' ') || 'Uncategorized'}</span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-sm text-muted-foreground">Channel</span>
                                    <span className="text-sm font-medium text-foreground capitalize">{ticket.channel}</span>
                                </div>
                            </div>

                            <div className="h-px bg-border" />

                            <div className="space-y-4">
                                <div className="flex items-center gap-3">
                                    <div className="h-10 w-10 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                                        <User size={20} />
                                    </div>
                                    <div className="flex flex-col">
                                        <span className="text-sm font-bold text-foreground">{ticket.customer?.firstName} {ticket.customer?.lastName}</span>
                                        <span className="text-xs text-muted-foreground">Customer</span>
                                    </div>
                                </div>
                                {ticket.order && (
                                    <div className="p-3 rounded-xl bg-muted/50 border border-border flex items-center justify-between group cursor-pointer hover:bg-muted transition">
                                        <div className="flex flex-col">
                                            <span className="text-[10px] uppercase font-bold text-muted-foreground">Related Order</span>
                                            <span className="text-sm font-medium text-foreground">#{ticket.order.orderNumber}</span>
                                        </div>
                                        <ChevronRight size={16} className="text-muted-foreground group-hover:text-foreground" />
                                    </div>
                                )}
                            </div>

                            <div className="h-px bg-border" />

                            <div className="space-y-4">
                                <div className="flex flex-col gap-1.5">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs text-muted-foreground uppercase tracking-widest font-semibold">Assigned Agent</span>
                                        {canAssign && (
                                            <button
                                                type="button"
                                                onClick={openAssignModal}
                                                className="text-xs font-semibold text-brand hover:text-brand-600 hover:underline transition"
                                            >
                                                {ticket.assignedTo ? 'Change' : 'Assign'}
                                            </button>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-muted/40 border border-border/50">
                                        <div className="h-8 w-8 rounded-full bg-brand/15 text-brand flex items-center justify-center font-bold text-xs ring-1 ring-brand/30">
                                            {ticket.assignedTo?.firstName?.[0]?.toUpperCase() || <User size={14} />}
                                        </div>
                                        <div className="flex flex-col min-w-0">
                                            <span className="text-sm font-semibold text-foreground truncate">
                                                {displayName(ticket.assignedTo) !== '—'
                                                    ? displayName(ticket.assignedTo)
                                                    : ticket.assignedAgent?.firstName || 'Unassigned'}
                                            </span>
                                            <span className="text-[11px] text-muted-foreground truncate">
                                                {ticket.assignedTo?.email || (ticket.assignedTo ? 'Staff' : 'Not assigned to any agent yet')}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {(ticket.assignments || []).length > 0 && (
                                    <div className="pt-2">
                                        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest block mb-2">Assignment History</span>
                                        <ul className="space-y-2 text-xs text-muted-foreground">
                                            {ticket.assignments.map((a: any) => (
                                                <li key={a.id} className="flex flex-col border-l-2 border-brand/40 pl-2.5 py-0.5">
                                                    <div className="flex items-center justify-between text-foreground font-medium">
                                                        <span>{displayName(a.assignedTo)}</span>
                                                        <span className="text-[10px] text-muted-foreground font-normal">
                                                            {a.assignedAt ? new Date(a.assignedAt).toLocaleDateString() : '—'}
                                                        </span>
                                                    </div>
                                                    {a.notes && <p className="text-[11px] text-muted-foreground mt-0.5 italic">&ldquo;{a.notes}&rdquo;</p>}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Tags Section */}
                        <div className="glass-card p-6 space-y-4">
                            <div className="flex items-center justify-between">
                                <h3 className="text-sm font-bold text-primary uppercase tracking-widest">Tags</h3>
                                {canUpdate && <button className="text-[10px] font-bold uppercase text-muted-foreground hover:text-primary transition">Manage</button>}
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {ticket.tags ? ticket.tags.split(',').map((tag: string) => (
                                    <span key={tag} className="px-2 py-1 rounded-lg bg-muted border border-border text-[10px] text-muted-foreground">
                                        {tag.trim()}
                                    </span>
                                )) : (
                                    <span className="text-xs text-muted-foreground italic">No tags</span>
                                )}
                            </div>
                        </div>
                    </div>
                </main>
            </div>

            <CrmModal
                open={assignOpen}
                onClose={() => setAssignOpen(false)}
                title={ticket.assignedTo ? "Reassign Support Ticket" : "Assign Support Ticket"}
                icon={UserPlus}
            >
                <form onSubmit={handleAssign} className="space-y-4">
                    <CrmField
                        label="Assign Agent"
                        hint="Only users with CRM & Customer Service permissions in your organization are shown."
                    >
                        {loadingUsers ? (
                            <div className="flex items-center gap-2 text-sm text-muted-foreground italic py-2">
                                <div className="h-4 w-4 border-2 border-brand border-t-transparent rounded-full animate-spin" />
                                Loading CRM staff…
                            </div>
                        ) : assignableUsers.length === 0 ? (
                            <div className="text-sm text-amber-500 py-2">No assignable CRM staff found for this organization.</div>
                        ) : (
                            <select
                                required
                                value={selectedAssignee}
                                onChange={(e) => setSelectedAssignee(e.target.value)}
                                className={crmInputClass}
                            >
                                <option value="">Select an agent…</option>
                                {assignableUsers.map((u) => {
                                    const roleBadge = u.roleCode || u.role || 'Staff';
                                    const name = displayName(u);
                                    return (
                                        <option key={u.id} value={u.id}>
                                            {name !== '—' ? `${name} (${roleBadge}) - ${u.email}` : `${u.email} (${roleBadge})`}
                                        </option>
                                    );
                                })}
                            </select>
                        )}
                    </CrmField>

                    <CrmField label="Internal Assignment Note (Optional)" hint="Add context, instructions, or priority notes for the agent">
                        <textarea
                            rows={3}
                            value={assignNotes}
                            onChange={(e) => setAssignNotes(e.target.value)}
                            className={crmTextareaClass}
                            placeholder="e.g. Customer has VIP tier; please call back regarding product delay."
                            maxLength={500}
                        />
                    </CrmField>

                    <CrmModalActions
                        onCancel={() => setAssignOpen(false)}
                        submitLabel={ticket.assignedTo ? "Reassign Ticket" : "Assign Ticket"}
                        submitting={assigning}
                    />
                </form>
            </CrmModal>
        </div>
    );
}
