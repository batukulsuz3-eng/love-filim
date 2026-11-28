import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  BarChart3,
  BellRing,
  Bot,
  CheckCircle2,
  Clock,
  Cpu,
  DoorClosed,
  Eye,
  FileCode2,
  History,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  LogOut,
  Menu,
  MessageSquarePlus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Unlock,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  adminCloseRoom,
  adminKickUserFromRoom,
  adminSetRoomLocked,
  createAnnouncement,
  createSupportTicket,
  deleteAnnouncement,
  deleteUserRecords,
  listAdminAuditLogs,
  listAllAnnouncements,
  listAllBans,
  listAllRoomsWithMetadata,
  listAllUsers,
  replySupportTicket,
  saveGlobalSystemSettings,
  setUserBanStatus,
  subscribeAllTickets,
  subscribeTicketReplies,
  syncIncidentToFirestore,
  toggleAnnouncementActive,
  updateSupportTicketStatus,
} from '../services/adminFirestoreService';
import {
  fetchAdminOverview,
  manageIpBlock,
  reportGuardianIncident,
  runMobileCompatibilityAudit,
  triggerGuardianAnalyze,
  triggerGuardianAudit,
  triggerGuardianRollback,
  triggerGuardianVerifyAndRelease,
  updateServerSystemSettings,
  type AdminOverviewPayload,
  type MobileCompatibilityReport,
  type ServerIncidentDTO,
} from '../services/guardianClient';
import type {
  AdminAuditLog,
  GlobalAnnouncement,
  RoomParticipant,
  SupportReply,
  SupportTicket,
  SystemSettings,
  UserBanRecord,
  UserPublicProfile,
  WatchRoom,
} from '../types/lovesync';

type AdminTab =
  | 'overview'
  | 'users'
  | 'rooms'
  | 'announcements'
  | 'guardian'
  | 'security'
  | 'support'
  | 'settings'
  | 'audit';

interface AdminCommandCenterProps {
  adminUid: string;
  adminEmail: string;
  adminSessionToken: string;
  expiresAtMs: number;
  onPreviewAnnouncement: (announcement: GlobalAnnouncement) => void;
  onSessionExpired: () => void;
  onClose: () => void;
}

const NAV_ITEMS: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Genel Bakış', icon: LayoutDashboard },
  { id: 'users', label: 'Kullanıcılar', icon: Users },
  { id: 'rooms', label: 'Odalar', icon: DoorClosed },
  { id: 'announcements', label: 'Duyurular', icon: BellRing },
  { id: 'guardian', label: 'AI Guardian', icon: Bot },
  { id: 'security', label: 'Güvenlik & IP', icon: ShieldAlert },
  { id: 'support', label: 'İletişim Merkezi', icon: LifeBuoy },
  { id: 'settings', label: 'Sistem Ayarları', icon: Settings2 },
  { id: 'audit', label: 'İşlem Kayıtları', icon: History },
];

const QUICK_EMOJIS = ['💙', '🎬', '✨', '🚀', '🛡️', '📢', '🎉', '⚠️'];

function formatCountdown(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function toMs(ts: unknown): number {
  if (typeof ts === 'number') return ts;
  if (ts && typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export const AdminCommandCenter: React.FC<AdminCommandCenterProps> = ({
  adminUid,
  adminEmail,
  adminSessionToken,
  expiresAtMs,
  onPreviewAnnouncement,
  onSessionExpired,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [remainingMs, setRemainingMs] = useState(Math.max(0, expiresAtMs - Date.now()));
  const [loading, setLoading] = useState(true);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Real data stores
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [users, setUsers] = useState<UserPublicProfile[]>([]);
  const [bans, setBans] = useState<UserBanRecord[]>([]);
  const [rooms, setRooms] = useState<Array<{ room: WatchRoom; participants: RoomParticipant[] }>>([]);
  const [announcements, setAnnouncements] = useState<GlobalAnnouncement[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [compatReport, setCompatReport] = useState<MobileCompatibilityReport | null>(null);

  // Support real-time state
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [ticketReplies, setTicketReplies] = useState<SupportReply[]>([]);
  const [adminReplyText, setAdminReplyText] = useState('');

  // Filters & interactive modals
  const [userSearch, setUserSearch] = useState('');
  const [selectedUser, setSelectedUser] = useState<UserPublicProfile | null>(null);
  const [banReasonInput, setBanReasonInput] = useState('Kullanım koşulları ihlali');
  const [banHoursInput, setBanHoursInput] = useState(24);
  const [dmTargetUser, setDmTargetUser] = useState<UserPublicProfile | null>(null);
  const [dmSubject, setDmSubject] = useState('LOVE SYNC Yönetici Bilgilendirmesi');
  const [dmMessage, setDmMessage] = useState('');
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);

  // Announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annEmoji, setAnnEmoji] = useState('💙');
  const [annColor, setAnnColor] = useState<GlobalAnnouncement['colorTheme']>('sapphire');
  const [annAnim, setAnnAnim] = useState<GlobalAnnouncement['animationType']>('particles');
  const [annTargetType, setAnnTargetType] = useState<'all' | 'users'>('all');
  const [annTargetUidInput, setAnnTargetUidInput] = useState('');
  const [annScheduleInput, setAnnScheduleInput] = useState('');

  // Guardian & Security inputs
  const [approvalCheckedMap, setApprovalCheckedMap] = useState<Record<string, boolean>>({});
  const [ipBlockInput, setIpBlockInput] = useState('');
  const [ipBlockType, setIpBlockType] = useState<'temporary' | 'permanent'>('temporary');
  const [ipBlockReason, setIpBlockReason] = useState('Şüpheli trafik / kötüye kullanım');

  // System settings draft
  const [settingsDraft, setSettingsDraft] = useState<
    Omit<SystemSettings, 'id' | 'updatedBy' | 'updatedAt'>
  >({
    maintenanceMode: false,
    maintenanceMessage: 'Planlı bakım çalışması yapılıyor. Kısa süre içinde tekrar yayındayız.',
    allowRegistrations: true,
    allowRoomCreation: true,
    allowVideoUpload: true,
    allowCamera: true,
    allowMic: true,
    allowAnnouncements: true,
    aiGuardianEnabled: true,
    maxRoomsPerUser: 10,
    maxUploadMb: 250,
  });

  // Countdown timer for session expiration (idle/TTL security)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const left = Math.max(0, expiresAtMs - Date.now());
      setRemainingMs(left);
      if (left <= 0) {
        window.clearInterval(timer);
        onSessionExpired();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAtMs, onSessionExpired]);

  const loadAllData = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, usr, bn, rm, ann, aud] = await Promise.all([
        fetchAdminOverview(adminSessionToken),
        listAllUsers().catch(() => []),
        listAllBans().catch(() => []),
        listAllRoomsWithMetadata().catch(() => []),
        listAllAnnouncements().catch(() => []),
        listAdminAuditLogs().catch(() => []),
      ]);
      setOverview(ov);
      setUsers(usr);
      setBans(bn);
      setRooms(rm);
      setAnnouncements(ann);
      setAuditLogs(aud);
      setSettingsDraft({
        maintenanceMode: ov.settings.maintenanceMode,
        maintenanceMessage: ov.settings.maintenanceMessage || '',
        allowRegistrations: ov.settings.allowRegistrations,
        allowRoomCreation: ov.settings.allowRoomCreation,
        allowVideoUpload: ov.settings.allowVideoUpload,
        allowCamera: ov.settings.allowCamera,
        allowMic: ov.settings.allowMic,
        allowAnnouncements: ov.settings.allowAnnouncements,
        aiGuardianEnabled: ov.settings.aiGuardianEnabled,
        maxRoomsPerUser: ov.settings.maxRoomsPerUser,
        maxUploadMb: ov.settings.maxUploadMb,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Yönetici verileri yüklenemedi.',
      });
    } finally {
      setLoading(false);
    }
  }, [adminSessionToken]);

  useEffect(() => {
    loadAllData();
    runMobileCompatibilityAudit().then(setCompatReport).catch(() => {});
  }, [loadAllData]);

  // Subscribe to Support Tickets live
  useEffect(() => {
    const unsub = subscribeAllTickets((list) => {
      setTickets(list);
      if (!selectedTicketId && list.length > 0) {
        setSelectedTicketId(list[0].id);
      }
    });
    return () => unsub();
  }, [selectedTicketId]);

  const activeTicket = tickets.find((t) => t.id === selectedTicketId) || null;
  useEffect(() => {
    if (!activeTicket) {
      setTicketReplies([]);
      return;
    }
    const unsub = subscribeTicketReplies(activeTicket.id, activeTicket.userId, true, setTicketReplies);
    return () => unsub();
  }, [activeTicket?.id, activeTicket?.userId]);

  // Derived real metrics (zero fake data)
  const metrics = useMemo(() => {
    const onlineUsers = users.filter((u) => u.isOnline).length;
    const now = Date.now();
    const dayAgo = now - 24 * 60 * 60 * 1000;
    const dailyActiveUsers = users.filter((u) => u.isOnline || toMs(u.updatedAt) >= dayAgo).length;
    const activeRooms = rooms.filter((r) => r.participants.some((p) => p.isOnline)).length;
    const secLogs24h = (overview?.securityLogs || []).filter((l) => l.createdAtMs >= dayAgo).length;
    const incidents = overview?.guardian.incidents || [];
    const resolvedIncidents = incidents.filter((i) => i.status === 'verified').length;

    const mediaBreakdown = {
      youtube: rooms.filter((r) => r.room.mediaType === 'youtube').length,
      html5: rooms.filter((r) => r.room.mediaType === 'html5').length,
      upload: rooms.filter((r) => r.room.mediaType === 'upload').length,
      none: rooms.filter((r) => r.room.mediaType === 'none').length,
    };

    const userStatusBreakdown = {
      online: onlineUsers,
      offline: Math.max(0, users.length - onlineUsers),
      banned: bans.filter((b) => b.active).length,
    };

    return {
      totalUsers: users.length,
      onlineUsers,
      dailyActiveUsers,
      totalRooms: rooms.length,
      activeRooms,
      secLogs24h,
      totalIncidents: incidents.length,
      resolvedIncidents,
      mediaBreakdown,
      userStatusBreakdown,
    };
  }, [users, rooms, bans, overview]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q) ||
        (u.accountStatus || '').toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  const banMap = useMemo(() => {
    const map = new Map<string, UserBanRecord>();
    for (const b of bans) {
      if (b.active) map.set(b.uid, b);
    }
    return map;
  }, [bans]);

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setFeedback(null);
    setBusyMessage(label);
    try {
      await fn();
      await loadAllData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'İşlem sırasında hata oluştu.',
      });
    } finally {
      setBusyMessage(null);
    }
  };

  // Handlers
  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annMessage.trim()) {
      setFeedback({ type: 'err', text: 'Duyuru başlığı ve mesajı zorunludur.' });
      return;
    }
    const scheduledAtMs = annScheduleInput ? new Date(annScheduleInput).getTime() : Date.now();
    const targetUids =
      annTargetType === 'users'
        ? annTargetUidInput
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
    if (annTargetType === 'users' && targetUids.length === 0) {
      setFeedback({ type: 'err', text: 'Belirli kullanıcı seçildiğinde en az 1 UID girilmelidir.' });
      return;
    }
    await runAction('Duyuru yayınlanıyor...', async () => {
      await createAnnouncement({
        adminUid,
        adminEmail,
        title: annTitle,
        message: annMessage,
        emoji: annEmoji,
        colorTheme: annColor,
        animationType: annAnim,
        targetType: annTargetType,
        targetUids,
        scheduledAtMs: Number.isFinite(scheduledAtMs) ? scheduledAtMs : Date.now(),
      });
      setAnnTitle('');
      setAnnMessage('');
      setAnnTargetUidInput('');
      setAnnScheduleInput('');
      setFeedback({ type: 'ok', text: 'Duyuru başarıyla oluşturuldu ve planlandı.' });
    });
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction('Sistem ayarları kaydediliyor...', async () => {
      await Promise.all([
        updateServerSystemSettings(adminSessionToken, settingsDraft),
        saveGlobalSystemSettings({
          adminUid,
          adminEmail,
          settings: settingsDraft,
        }),
      ]);
      setFeedback({ type: 'ok', text: 'Küresel sistem ayarları güncellendi ve yayına alındı.' });
    });
  };

  const handleAnalyzeIncident = async (inc: ServerIncidentDTO) => {
    await runAction('Gemini AI kök neden analizi yapılıyor...', async () => {
      const res = await triggerGuardianAnalyze(adminSessionToken, inc.id);
      await syncIncidentToFirestore(adminUid, res.incident);
      setFeedback({ type: 'ok', text: `${inc.module} için AI Guardian analizi tamamlandı.` });
    });
  };

  const handleVerifyAndRelease = async (inc: ServerIncidentDTO) => {
    const approved = Boolean(approvalCheckedMap[inc.id]);
    await runAction('Doğrulama testleri çalıştırılıyor...', async () => {
      const res = await triggerGuardianVerifyAndRelease(adminSessionToken, inc.id, approved);
      if (res.incident) {
        await syncIncidentToFirestore(adminUid, res.incident);
      }
      setFeedback({
        type: 'ok',
        text: 'TypeScript, birim testleri ve Firestore güvenlik kuralları başarıyla geçti. Yeni anlık görüntü onaylandı.',
      });
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#020614]/95 backdrop-blur-xl flex flex-col lg:flex-row text-slate-100 overflow-hidden">
      {/* Mobile Header */}
      <header className="lg:hidden px-4 py-3 border-b border-sky-400/20 bg-[#040b20]/90 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label="Menüyü Aç"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="min-h-[40px] min-w-[40px] rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-200 cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div>
            <p className="font-display text-sm font-bold text-white">LOVE SYNC Command</p>
            <p className="text-[10px] font-mono-tabular text-sky-300">
              Oturum: {formatCountdown(remainingMs)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[38px] px-3 rounded-xl bg-rose-500/20 border border-rose-400/35 text-xs font-semibold text-rose-100 cursor-pointer whitespace-nowrap"
        >
          Çıkış
        </button>
      </header>

      {/* Sidebar */}
      <aside
        className={`${
          mobileMenuOpen ? 'fixed inset-y-0 left-0 z-50 w-64 flex' : 'hidden lg:flex lg:w-64'
        } flex-col bg-[#03091d]/95 border-r border-sky-400/20 p-4 justify-between shrink-0 overflow-y-auto custom-scrollbar`}
      >
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-sky-500/20 border border-sky-400/45 flex items-center justify-center text-sky-300 shadow-[0_0_20px_rgba(56,189,248,0.28)]">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <h1 className="font-display text-sm font-extrabold tracking-wide text-white">
                  LOVE SYNC
                </h1>
                <p className="text-[10px] text-sky-300 font-semibold uppercase tracking-widest">
                  Command Center
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Menüyü kapat"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden min-h-[36px] min-w-[36px] rounded-xl hover:bg-white/10 text-slate-300 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full min-h-[42px] px-3.5 rounded-xl flex items-center gap-2.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-sky-400/20 border border-sky-300/45 text-white shadow-[0_0_20px_rgba(56,189,248,0.2)]'
                      : 'border border-transparent text-slate-300 hover:bg-sky-950/60 hover:text-white'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-300' : 'text-slate-400'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-sky-400/15 space-y-3">
          <div className="rounded-2xl bg-sky-950/50 border border-sky-400/20 p-3 space-y-1">
            <p className="text-[10px] text-sky-300 uppercase tracking-wider font-semibold">
              Aktif Yönetici
            </p>
            <p className="text-xs font-medium text-white truncate">{adminEmail}</p>
            <p className="text-[11px] font-mono-tabular text-sky-200/80 flex items-center gap-1">
              <Clock className="w-3 h-3 text-sky-300" />
              Otomatik Çıkış: {formatCountdown(remainingMs)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[42px] rounded-xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/35 text-xs font-semibold text-rose-100 inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-4 h-4" />
            Portaldan Çık
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-6 space-y-5">
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
              {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
            </h2>
            <p className="text-xs text-slate-400">
              Gerçek zamanlı sistem yönetimi, AI Guardian denetimi ve güvenlik merkezi
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadAllData}
              disabled={loading || Boolean(busyMessage)}
              className="min-h-[40px] px-3.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-xs font-semibold text-sky-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Yenile
            </button>
          </div>
        </div>

        {/* Feedback / Busy Banner */}
        {(busyMessage || feedback) && (
          <div
            role="status"
            className={`rounded-2xl px-4 py-3 text-xs sm:text-sm flex items-center justify-between gap-3 border ${
              busyMessage
                ? 'bg-sky-950/75 border-sky-400/40 text-sky-100'
                : feedback?.type === 'ok'
                ? 'bg-emerald-950/75 border-emerald-400/40 text-emerald-100'
                : 'bg-rose-950/75 border-rose-400/40 text-rose-100'
            }`}
          >
            <span>{busyMessage || feedback?.text}</span>
            {!busyMessage && (
              <button
                type="button"
                aria-label="Kapat"
                onClick={() => setFeedback(null)}
                className="cursor-pointer opacity-80 hover:opacity-100"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-5">
            {/* Real KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              {[
                { label: 'Toplam Kullanıcı', value: metrics.totalUsers, sub: `${metrics.dailyActiveUsers} günlük aktif` },
                { label: 'Çevrimiçi Kullanıcı', value: metrics.onlineUsers, sub: `${metrics.userStatusBreakdown.banned} kısıtlı` },
                { label: 'Aktif / Toplam Oda', value: `${metrics.activeRooms} / ${metrics.totalRooms}`, sub: 'Yalnızca metadata' },
                { label: 'AI Guardian Olayları', value: `${metrics.resolvedIncidents} / ${metrics.totalIncidents}`, sub: `24s güvenlik: ${metrics.secLogs24h}` },
              ].map((card) => (
                <div key={card.label} className="glass-panel rounded-2xl p-4 space-y-1.5">
                  <p className="text-[11px] font-semibold text-sky-200/80">{card.label}</p>
                  <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-white">
                    {card.value}
                  </p>
                  <p className="text-[11px] text-slate-400">{card.sub}</p>
                </div>
              ))}
            </div>

            {/* Real Data Distribution Charts (No Mock Numbers) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="glass-panel rounded-2xl p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-sky-300" />
                  <h3 className="font-display text-sm font-bold text-white">
                    Oda Medya Türü Dağılımı (Canlı Firestore)
                  </h3>
                </div>
                <div className="space-y-3">
                  {(
                    [
                      ['YouTube', metrics.mediaBreakdown.youtube, 'bg-sky-400'],
                      ['Doğrudan / HLS', metrics.mediaBreakdown.html5, 'bg-cyan-400'],
                      ['Yüklenen Video', metrics.mediaBreakdown.upload, 'bg-indigo-400'],
                      ['Beklemede (Boş)', metrics.mediaBreakdown.none, 'bg-slate-500'],
                    ] as const
                  ).map(([label, count, color]) => {
                    const pct = metrics.totalRooms > 0 ? Math.round((count / metrics.totalRooms) * 100) : 0;
                    return (
                      <div key={label} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-slate-200">{label}</span>
                          <span className="font-mono-tabular text-sky-200">
                            {count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2.5 rounded-full bg-slate-900/90 overflow-hidden">
                          <div className={`h-full ${color} rounded-full`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="glass-panel rounded-2xl p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-sky-300" />
                  <h3 className="font-display text-sm font-bold text-white">
                    Sistem Sağlığı & Altyapı Durumu
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="glass-panel-soft rounded-xl p-3 space-y-1">
                    <p className="text-slate-400">Gemini AI Guardian</p>
                    <p className={`font-semibold ${overview?.geminiConfigured ? 'text-emerald-300' : 'text-amber-300'}`}>
                      {overview?.geminiConfigured ? 'Bağlı ve Aktif' : 'GEMINI_API_KEY Eksik'}
                    </p>
                  </div>
                  <div className="glass-panel-soft rounded-xl p-3 space-y-1">
                    <p className="text-slate-400">WebRTC TURN Sunucusu</p>
                    <p className={`font-semibold ${overview?.turnConfigured ? 'text-emerald-300' : 'text-amber-300'}`}>
                      {overview?.turnConfigured ? 'Yapılandırılmış' : 'Yalnızca STUN (TURN opsiyonel)'}
                    </p>
                  </div>
                  <div className="glass-panel-soft rounded-xl p-3 space-y-1">
                    <p className="text-slate-400">Bakım Modu</p>
                    <p className={`font-semibold ${settingsDraft.maintenanceMode ? 'text-rose-300' : 'text-emerald-300'}`}>
                      {settingsDraft.maintenanceMode ? 'Açık (Kullanıcılar Kısıtlı)' : 'Kapalı (Yayında)'}
                    </p>
                  </div>
                  <div className="glass-panel-soft rounded-xl p-3 space-y-1">
                    <p className="text-slate-400">Aktif Sürüm Kimliği</p>
                    <p className="font-mono-tabular text-sky-200 truncate">
                      {overview?.guardian.activeVersionId || 'v-initial'}
                    </p>
                  </div>
                </div>
              </section>
            </div>
          </div>
        )}

        {/* TAB 2: USERS */}
        {activeTab === 'users' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[240px] max-w-md">
                <Search className="w-4 h-4 text-sky-300 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="İsim, UID veya durum ara..."
                  className="w-full min-h-[42px] pl-10 pr-4 rounded-xl bg-[#030b20]/90 border border-sky-400/25 focus:border-sky-300 focus:outline-none text-xs sm:text-sm text-white"
                />
              </div>
              <p className="text-xs text-slate-400 font-mono-tabular">
                Toplam {filteredUsers.length} kullanıcı
              </p>
            </div>

            <div className="glass-panel rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-sky-950/60 text-sky-200 border-b border-sky-400/20">
                    <tr>
                      <th className="p-3.5">Kullanıcı</th>
                      <th className="p-3.5">Durum</th>
                      <th className="p-3.5">Bağlantı</th>
                      <th className="p-3.5 text-right">İşlemler</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sky-400/10">
                    {filteredUsers.map((u) => {
                      const ban = banMap.get(u.uid);
                      return (
                        <tr key={u.uid} className="hover:bg-sky-950/30">
                          <td className="p-3.5">
                            <p className="font-semibold text-white">{u.displayName}</p>
                            <p className="font-mono-tabular text-[11px] text-slate-400">{u.uid}</p>
                          </td>
                          <td className="p-3.5">
                            {ban ? (
                              <span className="text-rose-300 font-semibold">
                                {ban.type === 'temporary' ? 'Geçici Askı' : 'Kalıcı Yasak'}
                              </span>
                            ) : u.isOnline ? (
                              <span className="text-emerald-300 font-semibold">Çevrimiçi</span>
                            ) : (
                              <span className="text-slate-400">Çevrimdışı</span>
                            )}
                          </td>
                          <td className="p-3.5 text-slate-300">{u.connectionState}</td>
                          <td className="p-3.5">
                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => setSelectedUser(u)}
                                className="min-h-[34px] px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/25 text-sky-100 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Detay
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDmTargetUser(u);
                                  setDmMessage('');
                                }}
                                className="min-h-[34px] px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/25 text-sky-100 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <MessageSquarePlus className="w-3.5 h-3.5" />
                                Mesaj
                              </button>
                              {ban ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    runAction('Yasak kaldırılıyor...', () =>
                                      setUserBanStatus({
                                        adminUid,
                                        adminEmail,
                                        targetUid: u.uid,
                                        ban: false,
                                      })
                                    )
                                  }
                                  className="min-h-[34px] px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-100 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  Yasağı Kaldır
                                </button>
                              ) : (
                                u.uid !== adminUid && (
                                  <button
                                    type="button"
                                    onClick={() => setSelectedUser(u)}
                                    className="min-h-[34px] px-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 text-amber-100 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                    Kısıtla
                                  </button>
                                )
                              )}
                              {u.uid !== adminUid && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUid(u.uid)}
                                  className="min-h-[34px] px-2.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-rose-100 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Sil
                                </button>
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

            {/* User Detail & Ban Panel Modal */}
            {selectedUser && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
                <div className="glass-panel max-w-md w-full rounded-3xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-lg font-bold text-white">
                      {selectedUser.displayName}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setSelectedUser(null)}
                      className="text-slate-300 hover:text-white cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="text-xs space-y-1.5 text-slate-300">
                    <p>
                      UID: <span className="font-mono-tabular text-sky-200">{selectedUser.uid}</span>
                    </p>
                    <p>Kısa Mesaj: {selectedUser.shortMessage || 'Yok'}</p>
                    <p>
                      Birlikte Süre: {Math.round((selectedUser.totalSecondsTogether || 0) / 60)} dk
                    </p>
                  </div>
                  {selectedUser.uid !== adminUid && (
                    <div className="pt-3 border-t border-sky-400/20 space-y-3">
                      <p className="text-xs font-semibold text-amber-200">
                        Kullanıcı Erişim Kısıtlama
                      </p>
                      <input
                        type="text"
                        value={banReasonInput}
                        onChange={(e) => setBanReasonInput(e.target.value)}
                        placeholder="Yasaklama sebebi"
                        className="w-full min-h-[40px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white"
                      />
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={720}
                          value={banHoursInput}
                          onChange={(e) => setBanHoursInput(Number(e.target.value))}
                          className="w-24 min-h-[40px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white font-mono-tabular"
                        />
                        <span className="text-xs text-slate-300">Saat (Geçici için)</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            const uid = selectedUser.uid;
                            setSelectedUser(null);
                            await runAction('Geçici askıya alınıyor...', () =>
                              setUserBanStatus({
                                adminUid,
                                adminEmail,
                                targetUid: uid,
                                ban: true,
                                type: 'temporary',
                                durationHours: banHoursInput,
                                reason: banReasonInput,
                              })
                            );
                          }}
                          className="min-h-[42px] rounded-xl bg-amber-500/25 hover:bg-amber-500/35 border border-amber-400/40 text-amber-100 font-semibold text-xs cursor-pointer"
                        >
                          Geçici Yasakla
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const uid = selectedUser.uid;
                            setSelectedUser(null);
                            await runAction('Kalıcı yasaklanıyor...', () =>
                              setUserBanStatus({
                                adminUid,
                                adminEmail,
                                targetUid: uid,
                                ban: true,
                                type: 'permanent',
                                reason: banReasonInput,
                              })
                            );
                          }}
                          className="min-h-[42px] rounded-xl bg-rose-500/25 hover:bg-rose-500/35 border border-rose-400/40 text-rose-100 font-semibold text-xs cursor-pointer"
                        >
                          Kalıcı Yasakla
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Direct Message Modal */}
            {dmTargetUser && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!dmMessage.trim()) return;
                    const target = dmTargetUser;
                    setDmTargetUser(null);
                    await runAction('Kullanıcıya mesaj gönderiliyor...', async () => {
                      await createSupportTicket({
                        userId: target.uid,
                        userName: target.displayName,
                        subject: dmSubject,
                        firstMessage: dmMessage,
                        createdByRole: 'admin',
                        senderId: adminUid,
                        senderName: 'LOVE SYNC Yönetici',
                      });
                      setFeedback({
                        type: 'ok',
                        text: `${target.displayName} kullanıcısına doğrudan mesaj gönderildi.`,
                      });
                    });
                  }}
                  className="glass-panel max-w-md w-full rounded-3xl p-6 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-base font-bold text-white">
                      Doğrudan Mesaj: {dmTargetUser.displayName}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setDmTargetUser(null)}
                      className="text-slate-300 hover:text-white cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={dmSubject}
                    onChange={(e) => setDmSubject(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white"
                  />
                  <textarea
                    rows={4}
                    value={dmMessage}
                    onChange={(e) => setDmMessage(e.target.value)}
                    placeholder="Kullanıcı destek panelinde görünecek mesajı yazın..."
                    className="w-full p-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white resize-none"
                  />
                  <button
                    type="submit"
                    className="w-full min-h-[44px] rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    Mesajı Gönder
                  </button>
                </form>
              </div>
            )}

            {/* Confirm Delete Modal */}
            {confirmDeleteUid && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
                <div className="glass-panel max-w-sm w-full rounded-3xl p-6 space-y-4 text-center">
                  <AlertTriangle className="w-9 h-9 text-rose-400 mx-auto" />
                  <h3 className="font-display text-base font-bold text-white">
                    Kullanıcı Kaydını Sil?
                  </h3>
                  <p className="text-xs text-slate-300">
                    <span className="font-mono-tabular text-sky-200">{confirmDeleteUid}</span> kullanıcısının Firestore profil verileri kalıcı olarak silinecektir.
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteUid(null)}
                      className="min-h-[42px] rounded-xl bg-slate-800 text-xs font-semibold text-white cursor-pointer"
                    >
                      Vazgeç
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const target = confirmDeleteUid;
                        setConfirmDeleteUid(null);
                        await runAction('Kullanıcı siliniyor...', () =>
                          deleteUserRecords({ adminUid, adminEmail, targetUid: target })
                        );
                      }}
                      className="min-h-[42px] rounded-xl bg-rose-500 text-xs font-bold text-white cursor-pointer"
                    >
                      Evet, Sil
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: ROOMS (STRICTLY METADATA ONLY) */}
        {activeTab === 'rooms' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-sky-500/10 border border-sky-400/25 px-4 py-3 text-xs text-sky-100 flex items-center gap-2.5">
              <Lock className="w-4 h-4 text-sky-300 shrink-0" />
              <span>
                Gizlilik Politikası: Oda yönetimi yalnızca oda kodu, sahip bilgisi, katılımcı sayısı, medya türü ve bağlantı durumu metadata verilerini gösterir. Özel sohbet mesajları, video bağlantıları veya kamera akışları görüntülenmez.
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {rooms.map(({ room, participants }) => (
                <div key={room.roomId} className="glass-panel rounded-2xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono-tabular text-base font-bold text-white">
                        {room.roomId}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Sahip UID: <span className="font-mono-tabular">{room.ownerId}</span>
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-semibold ${
                        room.locked ? 'text-amber-300' : 'text-emerald-300'
                      }`}
                    >
                      {room.locked ? 'Kilitli' : 'Açık'} · {room.participantIds.length}/2
                    </span>
                  </div>

                  <div className="text-xs text-slate-300 flex flex-wrap gap-3">
                    <span>Medya Türü: {room.mediaType}</span>
                    <span>Senkron: {room.isPlaying ? 'Oynatılıyor' : 'Duraklatıldı'}</span>
                  </div>

                  {/* Participant Connection Metadata Only */}
                  <div className="space-y-1.5">
                    {participants.map((p) => (
                      <div
                        key={p.uid}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sky-950/45 border border-sky-400/15 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-white truncate">{p.displayName}</p>
                          <p className="text-[10px] text-slate-400">
                            {p.isOnline ? 'Çevrimiçi' : 'Çevrimdışı'} · WebRTC: {p.connectionState}
                          </p>
                        </div>
                        {p.uid !== room.ownerId && (
                          <button
                            type="button"
                            onClick={() =>
                              runAction('Katılımcı çıkarılıyor...', () =>
                                adminKickUserFromRoom({
                                  adminUid,
                                  adminEmail,
                                  room,
                                  targetUid: p.uid,
                                })
                              )
                            }
                            className="min-h-[30px] px-2.5 rounded-lg bg-amber-500/20 border border-amber-400/35 text-[11px] text-amber-100 cursor-pointer whitespace-nowrap"
                          >
                            Odadan Çıkar
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        runAction(room.locked ? 'Oda kilidi açılıyor...' : 'Oda kilitleniyor...', () =>
                          adminSetRoomLocked({
                            adminUid,
                            adminEmail,
                            roomId: room.roomId,
                            locked: !room.locked,
                          })
                        )
                      }
                      className="min-h-[38px] px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-xs font-semibold text-sky-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      {room.locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                      {room.locked ? 'Kilidi Aç' : 'Odayı Kilitle'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runAction('Oda kapatılıyor...', () =>
                          adminCloseRoom({ adminUid, adminEmail, roomId: room.roomId })
                        )
                      }
                      className="min-h-[38px] px-3 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-xs font-semibold text-rose-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Odayı Kapat
                    </button>
                  </div>
                </div>
              ))}
              {rooms.length === 0 && (
                <p className="text-xs text-slate-400 col-span-full">Henüz aktif oda bulunmuyor.</p>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: ANNOUNCEMENTS */}
        {activeTab === 'announcements' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form onSubmit={handleCreateAnnouncement} className="glass-panel rounded-2xl p-5 space-y-4">
              <h3 className="font-display text-base font-bold text-white">
                Yeni Duyuru Oluştur & Zamanla
              </h3>

              <div className="space-y-1.5">
                <label className="text-xs text-sky-200">Başlık</label>
                <input
                  type="text"
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="Örn: Hafta Sonu Sinema Gecesi Başladı"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-sm text-white"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs text-sky-200">Mesaj</label>
                <textarea
                  rows={3}
                  value={annMessage}
                  onChange={(e) => setAnnMessage(e.target.value)}
                  placeholder="Kullanıcılara gösterilecek kısa ve net duyuru metni..."
                  className="w-full p-3.5 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-sm text-white resize-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs text-sky-200">Emoji Seçici</label>
                <div className="flex flex-wrap gap-2">
                  {QUICK_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setAnnEmoji(em)}
                      className={`w-10 h-10 rounded-xl border text-lg cursor-pointer ${
                        annEmoji === em
                          ? 'bg-sky-400/25 border-sky-300'
                          : 'bg-sky-950/50 border-sky-400/20'
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs text-sky-200">Renk Teması</label>
                  <select
                    value={annColor}
                    onChange={(e) => setAnnColor(e.target.value as GlobalAnnouncement['colorTheme'])}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white"
                  >
                    <option value="sapphire">Safir Mavi</option>
                    <option value="aurora">Aurora Mor</option>
                    <option value="emerald">Zümrüt Yeşil</option>
                    <option value="amber">Altın Amber</option>
                    <option value="rose">Romantik Gül</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-sky-200">Animasyon</label>
                  <select
                    value={annAnim}
                    onChange={(e) => setAnnAnim(e.target.value as GlobalAnnouncement['animationType'])}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white"
                  >
                    <option value="particles">Mavi Işık Parçacıkları</option>
                    <option value="glow">Neon Parıltı</option>
                    <option value="pulse">Nabız</option>
                    <option value="slide">Yumuşak Kayma</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs text-sky-200">Hedef Kitle</label>
                  <select
                    value={annTargetType}
                    onChange={(e) => setAnnTargetType(e.target.value as 'all' | 'users')}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white"
                  >
                    <option value="all">Tüm Kullanıcılar</option>
                    <option value="users">Belirli Kullanıcı UID’leri</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-sky-200">Yayın Zamanı (Boş = Hemen)</label>
                  <input
                    type="datetime-local"
                    value={annScheduleInput}
                    onChange={(e) => setAnnScheduleInput(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white"
                  />
                </div>
              </div>

              {annTargetType === 'users' && (
                <input
                  type="text"
                  value={annTargetUidInput}
                  onChange={(e) => setAnnTargetUidInput(e.target.value)}
                  placeholder="Virgülle ayrılmış UID listesi"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white font-mono-tabular"
                />
              )}

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="submit"
                  className="min-h-[44px] px-5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-xs inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  Duyuruyu Yayınla
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onPreviewAnnouncement({
                      id: `preview_${Date.now()}`,
                      title: annTitle || 'Örnek Duyuru Başlığı',
                      message:
                        annMessage ||
                        'LOVE SYNC ekranında 5 saniye boyunca mavi parçacık animasyonuyla görünür ve videoyu durdurmaz.',
                      emoji: annEmoji,
                      colorTheme: annColor,
                      animationType: annAnim,
                      targetType: 'all',
                      targetUids: [],
                      scheduledAtMs: Date.now(),
                      active: true,
                      createdBy: adminUid,
                    })
                  }
                  className="min-h-[44px] px-4 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-xs font-semibold text-sky-100 inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4 text-sky-300" />
                  Önizle (5 sn)
                </button>
              </div>
            </form>

            <div className="glass-panel rounded-2xl p-5 space-y-3">
              <h3 className="font-display text-base font-bold text-white">Duyuru Geçmişi</h3>
              <div className="space-y-2.5 max-h-[540px] overflow-y-auto custom-scrollbar pr-1">
                {announcements.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-2xl bg-sky-950/45 border border-sky-400/20 p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-lg">{a.emoji}</span>
                        <div>
                          <p className="text-xs font-bold text-white">{a.title}</p>
                          <p className="text-[10px] text-slate-400">
                            {a.targetType === 'all' ? 'Tüm Kullanıcılar' : `${a.targetUids.length} Hedef`} ·{' '}
                            {new Date(a.scheduledAtMs).toLocaleString('tr-TR')}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-semibold ${
                          a.active ? 'text-emerald-300' : 'text-slate-400'
                        }`}
                      >
                        {a.active ? 'Aktif' : 'Pasif'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">{a.message}</p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          runAction('Duyuru güncelleniyor...', () =>
                            toggleAnnouncementActive({
                              adminUid,
                              adminEmail,
                              id: a.id,
                              active: !a.active,
                            })
                          )
                        }
                        className="min-h-[32px] px-2.5 rounded-lg bg-sky-500/20 border border-sky-400/30 text-[11px] text-sky-100 cursor-pointer"
                      >
                        {a.active ? 'Pasifleştir' : 'Aktifleştir'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          runAction('Duyuru siliniyor...', () =>
                            deleteAnnouncement({ adminUid, adminEmail, id: a.id })
                          )
                        }
                        className="min-h-[32px] px-2.5 rounded-lg bg-rose-500/20 border border-rose-400/30 text-[11px] text-rose-100 cursor-pointer"
                      >
                        Sil
                      </button>
                    </div>
                  </div>
                ))}
                {announcements.length === 0 && (
                  <p className="text-xs text-slate-400">Henüz kayıtlı duyuru yok.</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: AI GUARDIAN CONTROL CENTER */}
        {activeTab === 'guardian' && (
          <div className="space-y-5">
            {/* Top Guardian Actions */}
            <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-sky-300" />
                  <h3 className="font-display text-base font-bold text-white">
                    Otonom Denetim, Gemini AI Analiz ve Sürüm Yedeği
                  </h3>
                </div>
                <p className="text-xs text-slate-300">
                  Aktif Sürüm: <span className="font-mono-tabular text-sky-200">{overview?.guardian.activeVersionId || 'v-initial'}</span> · Önceki Sürüm:{' '}
                  <span className="font-mono-tabular text-slate-300">{overview?.guardian.previousVersionId || 'Yok'}</span>
                </p>
                {overview?.guardian.lastAuditResult && (
                  <p className="text-[11px] text-emerald-300">
                    Son Denetim ({new Date(overview.guardian.lastAuditResult.ranAtMs).toLocaleTimeString('tr-TR')}): {overview.guardian.lastAuditResult.summary}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    runAction('TypeScript, birim testleri ve Firestore kuralları denetleniyor...', async () => {
                      const res = await triggerGuardianAudit(adminSessionToken);
                      setFeedback({
                        type: res.audit?.typecheckOk && res.audit?.unitTestsOk && res.audit?.rulesLintOk ? 'ok' : 'err',
                        text: res.audit?.summary || 'Denetim tamamlandı.',
                      });
                    })
                  }
                  className="min-h-[42px] px-4 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <FileCode2 className="w-4 h-4" />
                  Tam Sistem Denetimi Çalıştır
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const rep = await runMobileCompatibilityAudit();
                    setCompatReport(rep);
                    setFeedback({ type: 'ok', text: 'iOS Safari / Android tarayıcı uyumluluk testi yenilendi.' });
                  }}
                  className="min-h-[42px] px-4 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-xs font-semibold text-sky-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Smartphone className="w-4 h-4 text-sky-300" />
                  iOS / Mobil Testi Yenile
                </button>

                <button
                  type="button"
                  disabled={!overview?.guardian.previousVersionId}
                  onClick={() =>
                    runAction('Önceki doğrulanmış sürüme geri dönülüyor...', async () => {
                      const res = await triggerGuardianRollback(adminSessionToken);
                      setFeedback({
                        type: 'ok',
                        text: `Sürüm ${res.restoredVersionId} başarıyla geri yüklendi (${res.restoredCount} dosya).`,
                      });
                    })
                  }
                  className="min-h-[42px] px-4 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-40 border border-amber-400/35 text-xs font-semibold text-amber-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4" />
                  Önceki Sürüme Dön
                </button>
              </div>
            </div>

            {/* Compatibility Matrix */}
            {compatReport && (
              <section className="glass-panel rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-display text-sm font-bold text-white">
                    Canlı Tarayıcı & iOS Safari Uyumluluk Matrisi
                  </h4>
                  <span className="text-[11px] font-mono-tabular text-sky-300">
                    {compatReport.environmentSummary}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {compatReport.probes.map((p) => (
                    <div key={p.id} className="glass-panel-soft rounded-xl p-3.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white">{p.label}</span>
                        <span
                          className={`text-[10px] font-bold uppercase ${
                            p.status === 'ok'
                              ? 'text-emerald-300'
                              : p.status === 'warning'
                              ? 'text-amber-300'
                              : 'text-rose-300'
                          }`}
                        >
                          {p.status === 'ok' ? 'Hazır' : p.status === 'warning' ? 'Yedek Aktif' : 'Kısıtlı'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed">{p.detail}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Guardian Incidents */}
            <section className="glass-panel rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-display text-sm font-bold text-white">
                  Tespit Edilen Olaylar & Otonom Onarım Hattı
                </h4>
                <button
                  type="button"
                  onClick={() =>
                    runAction('Örnek hata kaydı oluşturuluyor...', async () => {
                      await reportGuardianIncident('video-player', 'Manuel tanılama testi: Safari HLS oynatma kontrolü', {
                        severity: 'low',
                        affectedFile: 'src/components/VideoPlayerStage.tsx',
                      });
                    })
                  }
                  className="min-h-[34px] px-3 rounded-xl bg-sky-500/15 border border-sky-400/30 text-[11px] font-semibold text-sky-200 cursor-pointer"
                >
                  Tanılama Kaydı Testi Gönder
                </button>
              </div>

              <div className="space-y-3">
                {(overview?.guardian.incidents || []).map((inc) => (
                  <div
                    key={inc.id}
                    className="rounded-2xl bg-sky-950/45 border border-sky-400/20 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-white">
                          [{inc.module}] {inc.title}
                        </p>
                        <p className="text-[11px] text-slate-400 font-mono-tabular">
                          Parmak İzi: {inc.fingerprint} · Deneme: {inc.attemptCount}/3 · Durum: {inc.status}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-semibold ${
                          inc.status === 'verified'
                            ? 'text-emerald-300'
                            : inc.status === 'awaiting_approval'
                            ? 'text-amber-300'
                            : 'text-sky-300'
                        }`}
                      >
                        {inc.severity.toUpperCase()}
                      </span>
                    </div>

                    <pre className="text-[11px] text-slate-300 bg-[#020818]/90 rounded-xl p-3 overflow-x-auto whitespace-pre-wrap break-words font-mono-tabular">
                      {inc.sanitizedMessage}
                    </pre>

                    {inc.rootCause && (
                      <div className="rounded-xl bg-sky-500/10 border border-sky-400/25 p-3 text-xs space-y-1.5">
                        <p className="font-semibold text-sky-200">Gemini AI Kök Neden & Önerilen Düzeltme:</p>
                        <p className="text-slate-200">{inc.rootCause}</p>
                        {inc.proposedFix && (
                          <p className="text-slate-300 text-[11px] whitespace-pre-wrap">{inc.proposedFix}</p>
                        )}
                      </div>
                    )}

                    {inc.requiresAdminApproval && inc.status !== 'verified' && (
                      <label className="flex items-center gap-2 text-xs text-amber-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(approvalCheckedMap[inc.id])}
                          onChange={(e) =>
                            setApprovalCheckedMap((prev) => ({ ...prev, [inc.id]: e.target.checked }))
                          }
                          className="accent-amber-400"
                        />
                        <span>
                          Güvenlik/Kimlik doğrulama alanını etkileyen bu işlemi yönetici olarak onaylıyorum.
                        </span>
                      </label>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleAnalyzeIncident(inc)}
                        className="min-h-[36px] px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-xs font-semibold text-sky-100 cursor-pointer whitespace-nowrap"
                      >
                        Gemini AI ile Analiz Et
                      </button>
                      <button
                        type="button"
                        onClick={() => handleVerifyAndRelease(inc)}
                        className="min-h-[36px] px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-xs font-semibold text-emerald-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Test Et & Yayınla
                      </button>
                    </div>
                  </div>
                ))}
                {(overview?.guardian.incidents || []).length === 0 && (
                  <p className="text-xs text-slate-400">
                    Şu anda kayıtlı bir sistem hatası bulunmuyor. Tüm modüller sağlıklı çalışıyor.
                  </p>
                )}
              </div>
            </section>
          </div>
        )}

        {/* TAB 6: SECURITY & IP */}
        {activeTab === 'security' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-sky-500/10 border border-sky-400/25 px-4 py-3 text-xs text-sky-100">
              {overview?.kvkkNotice ||
                'IP kayıtları KVKK uyumu kapsamında 30 gün süreyle saklanır; ortak ağ/VPN riski nedeniyle otomatik kalıcı IP yasaklama yapılmaz.'}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="glass-panel rounded-2xl p-5 space-y-3">
                <h3 className="font-display text-sm font-bold text-white">IP Engelleme Kontrolü</h3>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={ipBlockInput}
                    onChange={(e) => setIpBlockInput(e.target.value)}
                    placeholder="Örn: 203.0.113.42"
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white font-mono-tabular"
                  />
                  <select
                    value={ipBlockType}
                    onChange={(e) => setIpBlockType(e.target.value as 'temporary' | 'permanent')}
                    className="min-h-[40px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white"
                  >
                    <option value="temporary">Geçici (24 Saat)</option>
                    <option value="permanent">Kalıcı (Manuel)</option>
                  </select>
                </div>
                <input
                  type="text"
                  value={ipBlockReason}
                  onChange={(e) => setIpBlockReason(e.target.value)}
                  placeholder="Engelleme sebebi"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() =>
                    runAction('IP engelleniyor...', () =>
                      manageIpBlock(adminSessionToken, {
                        ip: ipBlockInput,
                        action: 'block',
                        type: ipBlockType,
                        reason: ipBlockReason,
                      }).then(() => {
                        setIpBlockInput('');
                      })
                    )
                  }
                  className="min-h-[40px] px-4 rounded-xl bg-rose-500/25 hover:bg-rose-500/35 border border-rose-400/40 text-xs font-semibold text-rose-100 cursor-pointer"
                >
                  IP Adresini Engelle
                </button>

                <div className="pt-3 border-t border-sky-400/15 space-y-2">
                  <p className="text-xs font-semibold text-sky-200">Aktif IP Engelleri</p>
                  {(overview?.blockedIps || []).map((b) => (
                    <div
                      key={b.ip}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-950/35 border border-rose-400/25 text-xs"
                    >
                      <div>
                        <p className="font-mono-tabular font-semibold text-white">{b.ip}</p>
                        <p className="text-[11px] text-slate-300">
                          {b.type === 'temporary' ? 'Geçici' : 'Kalıcı'} · {b.reason}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          runAction('IP engeli kaldırılıyor...', () =>
                            manageIpBlock(adminSessionToken, { ip: b.ip, action: 'unblock' }).then(() => {})
                          )
                        }
                        className="min-h-[32px] px-2.5 rounded-lg bg-emerald-500/20 text-emerald-100 text-[11px] cursor-pointer"
                      >
                        Kaldır
                      </button>
                    </div>
                  ))}
                  {(overview?.blockedIps || []).length === 0 && (
                    <p className="text-xs text-slate-400">Engellenmiş IP adresi yok.</p>
                  )}
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-5 space-y-3">
                <h3 className="font-display text-sm font-bold text-white">Son Güvenlik Olayları</h3>
                <div className="space-y-2 max-h-[380px] overflow-y-auto custom-scrollbar">
                  {(overview?.securityLogs || []).map((log) => (
                    <div
                      key={log.id}
                      className="px-3 py-2.5 rounded-xl bg-sky-950/45 border border-sky-400/15 text-xs flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-white truncate">
                          {log.eventType} ({log.outcome})
                        </p>
                        <p className="text-[11px] text-slate-400 font-mono-tabular truncate">
                          IP: {log.ipMasked} · {log.userAgentSummary}
                        </p>
                      </div>
                      <span className="text-[10px] font-mono-tabular text-slate-400 shrink-0">
                        {new Date(log.createdAtMs).toLocaleTimeString('tr-TR')}
                      </span>
                    </div>
                  ))}
                  {(overview?.securityLogs || []).length === 0 && (
                    <p className="text-xs text-slate-400">Henüz güvenlik olayı kaydedilmedi.</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 7: SUPPORT CENTER */}
        {activeTab === 'support' && (
          <div className="glass-panel rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-[260px_1fr] min-h-[420px]">
            <aside className="border-b md:border-b-0 md:border-r border-sky-400/15 p-3 space-y-2 overflow-y-auto custom-scrollbar max-h-60 md:max-h-[540px]">
              {tickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTicketId(t.id)}
                  className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                    selectedTicketId === t.id
                      ? 'bg-sky-500/20 border-sky-300/45'
                      : 'bg-sky-950/35 border-sky-400/15'
                  }`}
                >
                  <p className="text-xs font-bold text-white truncate">{t.userName}</p>
                  <p className="text-[11px] text-sky-200 truncate">{t.subject}</p>
                  <p className="text-[10px] text-slate-400 mt-1">{t.status}</p>
                </button>
              ))}
              {tickets.length === 0 && (
                <p className="text-xs text-slate-400 p-2">Destek talebi yok.</p>
              )}
            </aside>

            <div className="flex flex-col p-4">
              {activeTicket ? (
                <>
                  <div className="pb-3 border-b border-sky-400/15 flex items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-bold text-white">
                        {activeTicket.subject}
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        Kullanıcı: {activeTicket.userName} ({activeTicket.userId})
                      </p>
                    </div>
                    {activeTicket.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() =>
                          updateSupportTicketStatus(activeTicket.id, 'resolved').catch(() => {})
                        }
                        className="min-h-[34px] px-3 rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-xs text-emerald-100 cursor-pointer whitespace-nowrap"
                      >
                        Çözüldü İşaretle
                      </button>
                    )}
                  </div>
                  <div className="flex-1 py-3 space-y-2.5 overflow-y-auto custom-scrollbar max-h-[340px]">
                    {ticketReplies.map((r) => (
                      <div
                        key={r.id}
                        className={`p-3 rounded-2xl text-xs max-w-[85%] ${
                          r.senderRole === 'admin'
                            ? 'bg-sky-500/20 border border-sky-400/35 ml-auto text-sky-50'
                            : 'bg-slate-800/80 border border-slate-600/35 mr-auto text-slate-100'
                        }`}
                      >
                        <p className="text-[10px] font-semibold text-sky-300 mb-1">
                          {r.senderName}
                        </p>
                        <p className="whitespace-pre-wrap break-words">{r.text}</p>
                      </div>
                    ))}
                  </div>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!adminReplyText.trim()) return;
                      const txt = adminReplyText;
                      setAdminReplyText('');
                      await replySupportTicket({
                        ticketId: activeTicket.id,
                        ticketOwnerId: activeTicket.userId,
                        senderId: adminUid,
                        senderName: 'LOVE SYNC Yönetici',
                        senderRole: 'admin',
                        text: txt,
                      });
                    }}
                    className="pt-2 border-t border-sky-400/15 flex gap-2"
                  >
                    <input
                      type="text"
                      value={adminReplyText}
                      onChange={(e) => setAdminReplyText(e.target.value)}
                      placeholder="Kullanıcıya yanıt yaz..."
                      className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white"
                    />
                    <button
                      type="submit"
                      className="min-h-[42px] px-4 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      Yanıtla
                    </button>
                  </form>
                </>
              ) : (
                <p className="text-xs text-slate-400 m-auto">Görüntülemek için bir talep seçin.</p>
              )}
            </div>
          </div>
        )}

        {/* TAB 8: SYSTEM SETTINGS */}
        {activeTab === 'settings' && (
          <form onSubmit={handleSaveSettings} className="glass-panel rounded-2xl p-5 space-y-5 max-w-2xl">
            <div className="space-y-3">
              {(
                [
                  ['maintenanceMode', 'Bakım Modu (Normal kullanıcı erişimini geçici durdur)'],
                  ['allowRegistrations', 'Yeni Kullanıcı Kayıtlarına İzin Ver'],
                  ['allowRoomCreation', 'Yeni Oda Oluşturmaya İzin Ver'],
                  ['allowVideoUpload', 'Video Yükleme Özelliğini Aç'],
                  ['allowCamera', 'Canlı Kamera Görüşmesine İzin Ver'],
                  ['allowMic', 'Mikrofon Konuşmasına İzin Ver'],
                  ['allowAnnouncements', 'Canlı Duyuru Akışını Aç'],
                  ['aiGuardianEnabled', 'AI Guardian Otonom Hata İzleme Aktif'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl bg-sky-950/45 border border-sky-400/15 cursor-pointer"
                >
                  <span className="text-xs sm:text-sm text-white">{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settingsDraft[key])}
                    onChange={(e) =>
                      setSettingsDraft((prev) => ({ ...prev, [key]: e.target.checked }))
                    }
                    className="w-5 h-5 accent-sky-400 cursor-pointer"
                  />
                </label>
              ))}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-sky-200">Bakım Modu Mesajı</label>
              <input
                type="text"
                value={settingsDraft.maintenanceMessage || ''}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({ ...prev, maintenanceMessage: e.target.value }))
                }
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs text-sky-200">Kullanıcı Başına Max Oda</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={settingsDraft.maxRoomsPerUser}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      maxRoomsPerUser: Number(e.target.value),
                    }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white font-mono-tabular"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-sky-200">Maksimum Video Yükleme (MB)</label>
                <input
                  type="number"
                  min={10}
                  max={2048}
                  value={settingsDraft.maxUploadMb}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, maxUploadMb: Number(e.target.value) }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#030b20]/90 border border-sky-400/25 text-xs text-white font-mono-tabular"
                />
              </div>
            </div>

            <button
              type="submit"
              className="min-h-[46px] px-6 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-xs cursor-pointer"
            >
              Ayarları Kaydet ve Yayınla
            </button>
          </form>
        )}

        {/* TAB 9: IMMUTABLE AUDIT LOGS */}
        {activeTab === 'audit' && (
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white">
                Değiştirilemez Yönetici İşlem Kayıtları
              </h3>
              <span className="text-[11px] text-sky-300">Salt Okunur Denetim İzi</span>
            </div>
            <div className="space-y-2 max-h-[540px] overflow-y-auto custom-scrollbar">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="p-3 rounded-xl bg-sky-950/45 border border-sky-400/15 text-xs flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-semibold text-white">
                      {log.actionType} {log.targetId ? `→ ${log.targetId}` : ''}
                    </p>
                    <p className="text-slate-300">{log.details}</p>
                    <p className="text-[10px] text-slate-400">Yönetici: {log.adminEmail}</p>
                  </div>
                  <span className="text-[10px] font-mono-tabular text-slate-400">
                    {toMs(log.createdAt)
                      ? new Date(toMs(log.createdAt)).toLocaleString('tr-TR')
                      : 'Az önce'}
                  </span>
                </div>
              ))}
              {auditLogs.length === 0 && (
                <p className="text-xs text-slate-400">Henüz işlem kaydı bulunmuyor.</p>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
