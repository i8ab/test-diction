// Modern admin panel: accounts, activity log, invite & backup tools.
// عزل الإجراءات: المودال يجلب الحسابات والسجلات بنفسه عبر useAdminAccounts.
import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { tr } from "../../lib/config/i18n";
import { formatBacSummary } from "../../lib/config/baccalaureate";
import { INK, CARD, BRASS, labelStyle, inputStyle, errorStyle, primaryBtnStyle } from "../../lib/config/theme";
import { translateAdminError, LOG_ACTION_META, LOG_SECTIONS } from "../../lib/state/logs";
import { downloadFullBackup } from "../../lib/utils/backupUtils";
import { useAdminAccounts } from "../../lib/hooks/useAdminAccounts";
import {
  XIcon, CheckIcon, LoaderIcon, PlusIcon, EditIcon, TrashIcon, LinkIcon,
  BookIcon, ChevronIcon, CopyIcon, DownloadIcon, UsersIcon, SettingsIcon, KeyIcon,
} from "../common/Icons";
import { GenderBadge } from "../common/GenderUI";
import { BodyScrollLock } from "../../lib/utils/useBodyScrollLock";

function initials(name) {
  const p = String(name || "?").trim().split(/\s+/).filter(Boolean);
  if (!p.length) return "?";
  if (p.length === 1) return p[0].slice(0, 2).toUpperCase();
  return (p[0][0] + p[p.length - 1][0]).toUpperCase();
}


/** Normalize stored role for UI (legacy "user" → student). */
function normalizeAccountRole(role) {
  if (role === "admin") return "admin";
  if (role === "teacher") return "teacher";
  return "student";
}

function accountRoleLabel(role, isAr) {
  const r = normalizeAccountRole(role);
  if (r === "admin") return tr(isAr, "Admin", "مسؤول");
  if (r === "teacher") return tr(isAr, "Teacher", "معلّم");
  return tr(isAr, "Student", "طالب");
}

function StatPill({ label, value, accent }) {
  return (
    <div
      style={{
        flex: "1 1 90px",
        minWidth: 88,
        padding: "12px 12px",
        borderRadius: 14,
        background: "var(--input-bg)",
        border: "1px solid rgba(var(--border-rgb),0.12)",
      }}
    >
      <div style={{ fontSize: 22, fontWeight: 800, color: accent || INK, letterSpacing: "-0.02em" }}>{value}</div>
      <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", marginTop: 2 }}>{label}</div>
    </div>
  );
}

function AdminModal({
  // props اختيارية كقيمة أولية / بعد التعديلات — المودال يجلب بياناته بنفسه
  accounts: accountsProp,
  entries,
  myAccountCode,
  logs: logsProp,
  onClearLogs,
  onClose,
  onAdd,
  onEdit,
  onDelete,
  onResetPassword,
  isAr,
  onOpenAiPdf,
}) {
  const [backupDone, setBackupDone] = useState(false);
  const [tab, setTab] = useState("accounts"); // accounts | log | tools
  const [mode, setMode] = useState("list"); // list | add | edit | added
  const [editingCode, setEditingCode] = useState(null);
  const [formName, setFormName] = useState("");
  const [formRole, setFormRole] = useState("student");
  const [formStatus, setFormStatus] = useState("active");
  const [formUsername, setFormUsername] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [newAccountName, setNewAccountName] = useState("");
  const [newAccountCode, setNewAccountCode] = useState("");
  const [newAccountUsername, setNewAccountUsername] = useState("");
  const [resetTarget, setResetTarget] = useState(null);
  const [deletingCode, setDeletingCode] = useState(null);
  // Removing an account was one tap on an icon with no name. It now takes a
  // second tap on a button that says what it will do.
  const [confirmDeleteCode, setConfirmDeleteCode] = useState(null);
  useEffect(() => {
    if (!confirmDeleteCode) return;
    const t = setTimeout(() => setConfirmDeleteCode(null), 5000);
    return () => clearTimeout(t);
  }, [confirmDeleteCode]);
  const [codeCopied, setCodeCopied] = useState(false);
  const [logFilter, setLogFilter] = useState("all");
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [query, setQuery] = useState("");

  // ——— جلب مستقل عبر hook (عزل الإجراءات) ———
  const {
    accounts: fetchedAccounts,
    logs: fetchedLogs,
    loading: loadingData,
    error: fetchError,
    refresh: refreshAccounts,
    setAccounts,
    setLogs,
  } = useAdminAccounts({ enabled: true });

  // نفضّل البيانات المجلبة؛ ونستخدم props كـ fallback بعد عمليات الأب
  const accounts =
    fetchedAccounts.length > 0
      ? fetchedAccounts
      : Array.isArray(accountsProp)
        ? accountsProp
        : [];
  const logs =
    fetchedLogs.length > 0
      ? fetchedLogs
      : Array.isArray(logsProp)
        ? logsProp
        : [];
  const loadError = fetchError
    ? tr(isAr, "Could not load admin data.", "تعذر تحميل بيانات الإدارة.")
    : "";

  // مزامنة props الواردة بعد عمليات الإضافة/التعديل/الحذف من الأب
  useEffect(() => {
    if (Array.isArray(accountsProp) && accountsProp.length) setAccounts(accountsProp);
  }, [accountsProp, setAccounts]);
  useEffect(() => {
    if (Array.isArray(logsProp)) setLogs(logsProp);
  }, [logsProp, setLogs]);

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key !== "Escape") return;
      if (mode !== "list") {
        setError("");
        setConfirmClearLogs(false);
        setMode("list");
      } else {
        onClose();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, mode]);

  function startAdd() {
    setFormName("");
    setFormUsername("");
    setFormRole("student");
    setError("");
    setMode("add");
  }
  function startEdit(account) {
    setEditingCode(account.code);
    setFormName(account.name);
    setFormUsername(account.username || "");
    setFormRole(normalizeAccountRole(account.role));
    setFormStatus(account.status === "blocked" ? "blocked" : (account.status === "pending" ? "pending" : "active"));
    setError("");
    setMode("edit");
  }

  function goBack() {
    setError("");
    setConfirmClearLogs(false);
    if (mode === "list") onClose();
    else setMode("list");
  }

  async function submitAdd(e) {
    e.preventDefault();
    // A disabled button is a rendering state, not a lock: a second tap in the
    // same frame would otherwise create the account twice.
    if (saving) return;
    setSaving(true);
    setError("");
    let result;
    try {
      result = await onAdd(formName, formRole, formUsername);
    } catch (_) {
      result = { error: isAr ? "تعذّر الحفظ — حاول مرة أخرى." : "Could not save — try again." };
    } finally {
      setSaving(false);
    }
    if (result && result.error) {
      setError(translateAdminError(result.error, isAr));
      return;
    }
    setNewAccountName(formName.trim());
    setNewAccountUsername(result.username || formUsername);
    setNewAccountCode(result.temporaryPassword || "");
    setMode("added");
    // The panel's list is a snapshot from when it opened; refetch so the account
    // just created is already there when the admin closes the confirmation.
    refreshAccounts?.({ fresh: true }).catch(() => {});
  }

  async function submitEdit(e) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    let result;
    try {
      result = await onEdit(editingCode, { name: formName, role: formRole, username: formUsername, status: formStatus });
    } catch (_) {
      result = { error: isAr ? "تعذّر الحفظ — حاول مرة أخرى." : "Could not save — try again." };
    } finally {
      setSaving(false);
    }
    if (result && result.error) {
      setError(translateAdminError(result.error, isAr));
      return;
    }
    setMode("list");
  }

  async function copyText(text, setFlag) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch (_) {}
      document.body.removeChild(ta);
    }
    setFlag(true);
    setTimeout(() => setFlag(false), 1800);
  }

  function handleClearLogsClick() {
    if (!confirmClearLogs) {
      setConfirmClearLogs(true);
      return;
    }
    onClearLogs && onClearLogs();
    setConfirmClearLogs(false);
    setLogFilter("all");
  }

  const stats = useMemo(() => {
    const list = accounts || [];
    return {
      total: list.length,
      admins: list.filter((a) => a.role === "admin").length,
      teachers: list.filter((a) => a.role === "teacher").length,
      pending: list.filter((a) => a.status === "pending").length,
      words: (entries || []).length,
    };
  }, [accounts, entries]);

  const sortedLogs = useMemo(() => [...(logs || [])].sort((a, b) => b.at - a.at), [logs]);
  const activeSection = LOG_SECTIONS.find((s) => s.key === logFilter) || LOG_SECTIONS[0];
  const filteredLogs = useMemo(
    () => sortedLogs.filter((entry) => activeSection.match(entry.action)),
    [sortedLogs, activeSection]
  );

  const filteredAccounts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = accounts || [];
    if (!q) return list;
    return list.filter(
      (a) =>
        (a.name || "").toLowerCase().includes(q) ||
        (a.username || "").toLowerCase().includes(q) ||
        (a.code || "").toLowerCase().includes(q)
    );
  }, [accounts, query]);

  const title =
    mode === "add"
      ? tr(isAr, "Add account", "إضافة حساب")
      : mode === "added"
      ? tr(isAr, "Account created", "تم إنشاء الحساب")
      : mode === "edit"
      ? tr(isAr, "Edit account", "تعديل الحساب")
      : tr(isAr, "Admin panel", "لوحة التحكم");

  const tabs = [
    { id: "accounts", label: tr(isAr, "Accounts", "الحسابات"), icon: UsersIcon },
    { id: "log", label: tr(isAr, "Activity", "النشاط"), icon: BookIcon },
    { id: "tools", label: tr(isAr, "Tools", "أدوات"), icon: SettingsIcon },
  ];

  return createPortal(
    <div
      onClick={goBack}
      className="modal-backdrop"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.5)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        zIndex: 5000,
      }}
    >
      <BodyScrollLock />
      <div
        onClick={(e) => e.stopPropagation()}
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-modal-title"
        style={{
          width: "100%",
          maxWidth: "min(560px, 100%)",
          maxHeight: "min(92dvh, 920px)",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          background: CARD,
          borderRadius: "var(--modal-radius, 20px)",
          padding: 0,
          boxShadow: "0 24px 60px -16px rgba(0,0,0,0.45)",
          border: "1px solid rgba(var(--border-rgb),0.12)",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "18px 18px 14px",
            background: "linear-gradient(135deg, color-mix(in srgb, var(--accent-1) 18%, transparent), color-mix(in srgb, var(--accent-2) 10%, transparent))",
            borderBottom: "1px solid rgba(var(--border-rgb),0.1)",
            flexShrink: 0,
            zIndex: 2,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
            <div>
              <h2 id="admin-modal-title" style={{ fontFamily: "'Fraunces', serif", fontSize: 20, fontWeight: 700, color: INK, margin: 0 }}>
                {title}
              </h2>
              {mode === "list" && (
                <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "var(--muted-strong)" }}>
                  {tr(isAr, "Manage members, activity, and backups", "إدارة الأعضاء والنشاط والنسخ الاحتياطي")}
                </p>
              )}
            </div>
            <button
              onClick={goBack}
              aria-label={mode === "list" ? tr(isAr, "Close", "إغلاق") : tr(isAr, "Back", "رجوع")}
              style={{
                border: "none",
                background: "var(--input-bg)",
                cursor: "pointer",
                color: "var(--icon-muted)",
                width: 40,
                height: 40,
                borderRadius: 12,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <XIcon size={18} />
            </button>
          </div>

          {/* مؤشر تحميل البيانات الخاصة بلوحة الإدارة */}
          {loadingData && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12, color: "var(--muted)", fontSize: 13, fontWeight: 600 }}>
              <LoaderIcon size={16} />
              {tr(isAr, "Loading admin data…", "جاري تحميل بيانات الإدارة…")}
            </div>
          )}
          {loadError && !loadingData && (
            <div style={{ marginTop: 12, color: "var(--danger)", fontSize: 13, fontWeight: 600 }}>{loadError}</div>
          )}

          {mode === "list" && (
            <>
              <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
                <StatPill label={tr(isAr, "Accounts", "حسابات")} value={stats.total} accent="var(--accent-1)" />
                <StatPill label={tr(isAr, "Admins", "مسؤولون")} value={stats.admins} accent={BRASS} />
                <StatPill label={tr(isAr, "Teachers", "معلّمون")} value={stats.teachers} accent="var(--accent-1)" />
                <StatPill label={tr(isAr, "Pending", "معلّق")} value={stats.pending} accent={stats.pending ? "var(--danger)" : "var(--muted)"} />
                <StatPill label={tr(isAr, "Words", "كلمات")} value={stats.words} />
              </div>
              <div
                style={{
                  display: "flex",
                  gap: 4,
                  marginTop: 14,
                  padding: 4,
                  borderRadius: 12,
                  background: "var(--input-bg)",
                  border: "1px solid rgba(var(--border-rgb),0.1)",
                }}
              >
                {tabs.map((t) => {
                  const Icon = t.icon;
                  const on = tab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTab(t.id)}
                      style={{
                        flex: 1,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 6,
                        padding: "9px 8px",
                        borderRadius: 10,
                        border: "none",
                        cursor: "pointer",
                        fontWeight: 700,
                        fontSize: 12.5,
                        background: on ? CARD : "transparent",
                        color: on ? "var(--accent-1)" : "var(--muted-strong)",
                        boxShadow: on ? "0 2px 8px rgba(0,0,0,0.08)" : "none",
                      }}
                    >
                      <Icon size={14} />
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", WebkitOverflowScrolling: "touch", overscrollBehavior: "contain" }}>

        <div style={{ padding: "14px 18px 20px" }}>
          {mode === "list" && tab === "accounts" && (
            <>
              <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={tr(isAr, "Search name or username…", "ابحث بالاسم أو اليوزرنيم…")}
                  style={{ ...inputStyle, flex: 1, minWidth: 140, margin: 0, borderRadius: 12 }}
                />
                <button
                  onClick={startAdd}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "0 16px",
                    minHeight: 44,
                    fontSize: 14,
                    fontWeight: 700,
                    color: "var(--on-accent, #fff)",
                    background: "linear-gradient(135deg, var(--accent-1), var(--accent-2))",
                    border: "none",
                    borderRadius: "var(--r-organic, 12px 14px 11px 13px)",
                    cursor: "pointer",
                    boxShadow: "0 6px 16px -6px color-mix(in srgb, var(--accent-1) 55%, transparent)",
                  }}
                >
                  <PlusIcon size={15} /> {tr(isAr, "Add", "إضافة")}
                </button>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {filteredAccounts.length === 0 && (
                  <p style={{ fontSize: 13, color: "var(--muted-strong)", textAlign: "center", padding: 24 }}>
                    {tr(isAr, "No accounts match.", "مفيش حسابات مطابقة.")}
                  </p>
                )}
                {filteredAccounts.map((a) => {
                  const pending = a.status === "pending";
                  const isYou = a.code === myAccountCode;
                  return (
                    <div
                      key={a.code}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        padding: "12px 12px",
                        borderRadius: 14,
                        border: "1px solid rgba(var(--border-rgb),0.12)",
                        background: isYou ? "color-mix(in srgb, var(--accent-1) 8%, var(--card))" : "var(--input-bg)",
                      }}
                    >
                      <div
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 12,
                          flexShrink: 0,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontWeight: 800,
                          fontSize: 13,
                          color: "var(--on-accent, #fff)",
                          overflow: "hidden",
                          background:
                            normalizeAccountRole(a.role) === "admin"
                              ? `linear-gradient(135deg, ${BRASS}, #c9a227)`
                              : normalizeAccountRole(a.role) === "teacher"
                              ? "linear-gradient(135deg, #2d6a4f, #40916c)"
                              : "linear-gradient(135deg, var(--accent-1), var(--accent-2))",
                        }}
                        aria-hidden="true"
                      >
                        {a.avatar ? (
                          <img
                            src={a.avatar}
                            alt=""
                            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                          />
                        ) : (
                          initials(a.name)
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 14.5, fontWeight: 700, color: INK, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.name}</span>
                          {isYou && (
                            <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 999, background: "var(--accent-1-soft)", color: "var(--accent-1)" }}>
                              {tr(isAr, "You", "أنت")}
                            </span>
                          )}
                          {(a.gender === "male" || a.gender === "female") && (
                            <GenderBadge gender={a.gender} isAr={isAr} size="sm" />
                          )}
                          {pending && (
                            <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 999, background: "var(--danger-bg)", color: "var(--danger)" }}>
                              {tr(isAr, "Pending", "معلّق")}
                            </span>
                          )}
                          {a.status === "blocked" && (
                            <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 999, background: "var(--danger-bg)", color: "var(--danger)" }}>
                              {tr(isAr, "Blocked", "محظور")}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--muted-strong)", fontFamily: "ui-monospace, monospace", marginTop: 2 }} dir="ltr">
                          @{a.username || "—"}
                        </div>
                        <div style={{ fontSize: 11.5, fontWeight: 700, color: normalizeAccountRole(a.role) === "admin" ? BRASS : normalizeAccountRole(a.role) === "teacher" ? "var(--accent-1)" : "var(--muted)", marginTop: 2 }}>
                          {accountRoleLabel(a.role, isAr)}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
                        <button
                          onClick={() => startEdit(a)}
                          title={tr(isAr, "Edit", "تعديل")}
                          aria-label={tr(isAr, `Edit ${a.name}`, `تعديل ${a.name}`)}
                          style={{
                            border: "none",
                            background: CARD,
                            color: "var(--icon-muted)",
                            borderRadius: 10,
                            width: 36,
                            height: 36,
                            cursor: "pointer",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
                          }}
                        >
                          <EditIcon size={14} />
                        </button>
                        <button
                          onClick={async () => {
                            setResetTarget({ account: a, busy: true });
                            let result;
                            try {
                              result = await onResetPassword?.(a);
                            } catch (_) {
                              result = { error: isAr ? "تعذّر إعادة التعيين." : "Reset failed." };
                            }
                            setResetTarget(
                              result && result.ok
                                ? { account: a, password: result.temporaryPassword, busy: false }
                                : { account: a, error: result?.error || "Reset failed.", busy: false }
                            );
                          }}
                          title={tr(isAr, "Reset password", "إعادة تعيين كلمة المرور")}
                          aria-label={tr(isAr, `Reset password for ${a.name}`, `إعادة تعيين كلمة المرور لـ ${a.name}`)}
                          style={{
                            border: "none",
                            background: CARD,
                            color: "var(--icon-muted)",
                            borderRadius: 10,
                            width: 36,
                            height: 36,
                            cursor: "pointer",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
                          }}
                        >
                          <KeyIcon size={14} />
                        </button>
                        <button
                          disabled={deletingCode === a.code}
                          onClick={() => {
                            // Parent applies optimistic UI + background save,
                            // so the row vanishes without waiting on the server.
                            if (deletingCode === a.code) return;
                            if (confirmDeleteCode !== a.code) {
                              setConfirmDeleteCode(a.code);
                              return;
                            }
                            setConfirmDeleteCode(null);
                            setDeletingCode(a.code);
                            // The row disappears from the list optimistically,
                            // but the button stays disabled until the delete
                            // actually settles: clearing it in the same tick
                            // made the guard decorative and the "Deleting…"
                            // state invisible.
                            Promise.resolve(onDelete(a.code))
                              .catch(() => {})
                              .finally(() => setDeletingCode(null));
                          }}
                          title={
                            deletingCode === a.code
                              ? tr(isAr, "Deleting…", "جاري الحذف…")
                              : confirmDeleteCode === a.code
                                ? tr(isAr, "Tap again to remove", "دوس تاني للإزالة")
                                : tr(isAr, "Remove", "إزالة")
                          }
                          aria-label={tr(isAr, `Remove ${a.name}`, `إزالة ${a.name}`)}
                          style={{
                            border: "none",
                            background:
                              deletingCode === a.code || confirmDeleteCode === a.code ? "var(--danger-bg)" : CARD,
                            color:
                              deletingCode === a.code || confirmDeleteCode === a.code
                                ? "var(--danger)"
                                : "var(--icon-muted)",
                            borderRadius: 10,
                            width: 36,
                            height: 36,
                            cursor: deletingCode === a.code ? "wait" : "pointer",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
                            opacity: deletingCode === a.code ? 0.6 : 1,
                          }}
                        >
                          {confirmDeleteCode === a.code ? (
                            <span style={{ fontSize: 11, fontWeight: 800, padding: "0 4px" }}>
                              {tr(isAr, "Remove?", "إزالة؟")}
                            </span>
                          ) : (
                            <TrashIcon size={14} />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {mode === "list" && tab === "log" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, gap: 8, flexWrap: "wrap" }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "var(--muted-strong)" }}>
                  {filteredLogs.length} {tr(isAr, "events", "حدث")}
                </div>
                {sortedLogs.length > 0 && (
                  <button
                    onClick={handleClearLogsClick}
                    onBlur={() => setConfirmClearLogs(false)}
                    style={{
                      padding: "6px 12px",
                      fontSize: 12,
                      fontWeight: 700,
                      color: confirmClearLogs ? "#fff" : "var(--danger)",
                      background: confirmClearLogs ? "var(--danger)" : "transparent",
                      border: "1px solid var(--danger)",
                      borderRadius: 10,
                      cursor: "pointer",
                    }}
                  >
                    {confirmClearLogs
                      ? tr(isAr, "Confirm clear", "تأكيد المسح")
                      : tr(isAr, "Clear log", "مسح السجل")}
                  </button>
                )}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
                {LOG_SECTIONS.map((s) => {
                  const active = s.key === logFilter;
                  return (
                    <button
                      key={s.key}
                      onClick={() => setLogFilter(s.key)}
                      style={{
                        padding: "6px 12px",
                        fontSize: 12,
                        fontWeight: 700,
                        color: active ? "var(--on-accent, #fff)" : "var(--icon-muted)",
                        background: active ? "linear-gradient(135deg, var(--accent-1), var(--accent-2))" : "var(--input-bg)",
                        border: "none",
                        borderRadius: 20,
                        cursor: "pointer",
                      }}
                    >
                      {tr(isAr, s.label, s.labelAr)}
                    </button>
                  );
                })}
              </div>
              {filteredLogs.length === 0 ? (
                <p style={{ fontSize: 13, color: "var(--muted-strong)", textAlign: "center", padding: 28 }}>
                  {sortedLogs.length === 0
                    ? tr(isAr, "No activity recorded yet.", "لا يوجد نشاط مسجل بعد.")
                    : tr(isAr, "No activity in this section yet.", "لا يوجد نشاط في هذا القسم بعد.")}
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: "52vh", overflowY: "auto" }}>
                  {filteredLogs.map((entry) => {
                    const meta = LOG_ACTION_META[entry.action] || {
                      label: entry.action,
                      labelAr: entry.action,
                      color: "var(--muted-strong)",
                    };
                    return (
                      <div
                        key={entry.id}
                        style={{
                          padding: "10px 12px",
                          borderRadius: 12,
                          border: "1px solid rgba(var(--border-rgb),0.1)",
                          background: "var(--input-bg)",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 800,
                              color: meta.color,
                              textTransform: "uppercase",
                              letterSpacing: "0.04em",
                              padding: "2px 8px",
                              borderRadius: 6,
                              background: "color-mix(in srgb, currentColor 12%, transparent)",
                            }}
                          >
                            {tr(isAr, meta.label, meta.labelAr)}
                          </span>
                          <span style={{ fontSize: 11, color: "var(--muted)", flexShrink: 0 }}>
                            {new Date(entry.at).toLocaleString()}
                          </span>
                        </div>
                        <div style={{ fontSize: 13, color: INK, marginTop: 6, lineHeight: 1.4 }}>{entry.message}</div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {mode === "list" && tab === "tools" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div
                style={{
                  padding: 16,
                  borderRadius: 16,
                  background: "var(--input-bg)",
                  border: "1px solid rgba(var(--border-rgb),0.12)",
                }}
              >
                <div style={{ fontWeight: 800, fontSize: 14, color: INK, marginBottom: 6 }}>
                  {tr(isAr, "Invite link", "رابط الدعوة")}
                </div>
                <p style={{ margin: "0 0 12px", fontSize: 12.5, color: "var(--muted-strong)", lineHeight: 1.45 }}>
                  {tr(
                    isAr,
                    "Anyone with this link can request an account. You must approve them before they can sign in.",
                    "أي حد معاه الرابط يقدر يطلب حساب. لازم توافق عليه قبل ما يسجّل دخول."
                  )}
                </p>
                <button
                  onClick={() =>
                    copyText(`${window.location.origin}${window.location.pathname}?invite=1`, setInviteCopied)
                  }
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    width: "100%",
                    minHeight: 44,
                    borderRadius: 12,
                    border: "none",
                    cursor: "pointer",
                    fontWeight: 700,
                    fontSize: 13,
                    color: inviteCopied ? "var(--success)" : "#fff",
                    background: inviteCopied
                      ? "var(--success-bg)"
                      : "linear-gradient(135deg, var(--accent-1), var(--accent-2))",
                  }}
                >
                  {inviteCopied ? <CheckIcon size={15} /> : <LinkIcon size={15} />}
                  {inviteCopied ? tr(isAr, "Copied!", "تم النسخ!") : tr(isAr, "Copy invite link", "نسخ رابط الدعوة")}
                </button>
              </div>

              {typeof onOpenAiPdf === "function" && (
                <div
                  style={{
                    padding: 16,
                    borderRadius: 16,
                    background: "var(--input-bg)",
                    border: "1px solid rgba(var(--border-rgb),0.12)",
                  }}
                >
                  <div style={{ fontWeight: 800, fontSize: 14, color: INK, marginBottom: 6 }}>
                    {tr(isAr, "AI Book Extractor", "استخراج كلمات من كتاب")}
                  </div>
                  <p style={{ margin: "0 0 12px", fontSize: 12.5, color: "var(--muted-strong)", lineHeight: 1.45 }}>
                    {tr(
                      isAr,
                      "Upload an English PDF textbook. AI extracts key vocabulary with Arabic meanings, synonyms and antonyms from the book.",
                      "ارفع كتاب إنجليزي PDF. الذكاء الاصطناعي هيستخرج الكلمات المهمة مع معانيها بالعربي والمرادفات والمضادات من الكتاب."
                    )}
                  </p>
                  <button
                    onClick={() => {
                      onClose();
                      onOpenAiPdf();
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 8,
                      width: "100%",
                      minHeight: 44,
                      borderRadius: 12,
                      border: "none",
                      cursor: "pointer",
                      fontWeight: 700,
                      fontSize: 13,
                      color: "var(--on-accent, #fff)",
                      background: "linear-gradient(135deg, var(--accent-1), var(--accent-2))",
                    }}
                  >
                    <BookIcon size={15} />
                    {tr(isAr, "Upload PDF & Extract", "رفع PDF واستخراج")}
                  </button>
                </div>
              )}

              <div
                style={{
                  padding: 16,
                  borderRadius: 16,
                  background: "var(--input-bg)",
                  border: "1px solid rgba(var(--border-rgb),0.12)",
                }}
              >
                <div style={{ fontWeight: 800, fontSize: 14, color: INK, marginBottom: 6 }}>
                  {tr(isAr, "Full backup", "نسخة احتياطية كاملة")}
                </div>
                <p style={{ margin: "0 0 12px", fontSize: 12.5, color: "var(--muted-strong)", lineHeight: 1.45 }}>
                  {tr(
                    isAr,
                    "Downloads words, accounts, and the activity log as a file on your device. Nothing is uploaded.",
                    "ينزّل الكلمات والحسابات وسجل النشاط كملف على جهازك. مش بيترفع لأي سيرفر."
                  )}
                </p>
                <button
                  onClick={() => {
                    downloadFullBackup({ entries, accounts, logs });
                    setBackupDone(true);
                    setTimeout(() => setBackupDone(false), 1800);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    width: "100%",
                    minHeight: 44,
                    borderRadius: 12,
                    border: "1px solid rgba(var(--border-rgb),0.2)",
                    cursor: "pointer",
                    fontWeight: 700,
                    fontSize: 13,
                    color: backupDone ? "var(--success)" : INK,
                    background: CARD,
                  }}
                >
                  {backupDone ? <CheckIcon size={15} /> : <DownloadIcon size={15} />}
                  {backupDone ? tr(isAr, "Downloaded", "تم التنزيل") : tr(isAr, "Download backup", "تنزيل النسخة")}
                </button>
              </div>
            </div>
          )}

          {(mode === "add" || mode === "edit") && (
            <form onSubmit={mode === "add" ? submitAdd : submitEdit}>
              <label style={labelStyle} htmlFor="acct-form-name">
                {tr(isAr, "Display name", "الاسم الظاهر")}
              </label>
              <input
                id="acct-form-name"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                style={{ ...inputStyle, borderRadius: 12 }}
               
                autoCapitalize="off"
                autoCorrect="off"
              />
              <label style={labelStyle} htmlFor="acct-form-username">
                {tr(isAr, "Username", "اسم المستخدم")}
              </label>
              <input
                id="acct-form-username"
                value={formUsername}
                onChange={(e) => setFormUsername(e.target.value.replace(/\s/g, "").toLowerCase())}
                style={{ ...inputStyle, fontFamily: "ui-monospace, monospace", borderRadius: 12 }}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                dir="ltr"
                placeholder={tr(isAr, "e.g. omar_23", "مثال: omar_23")}
              />
              <label style={labelStyle} htmlFor="acct-form-role">
                {tr(isAr, "Role", "الدور")}
              </label>
              <select
                id="acct-form-role"
                value={normalizeAccountRole(formRole)}
                onChange={(e) => setFormRole(e.target.value)}
                style={{ ...inputStyle, borderRadius: 12, fontFamily: "inherit" }}
              >
                <option value="student">{tr(isAr, "Student", "طالب")}</option>
                <option value="teacher">{tr(isAr, "Teacher", "معلّم")}</option>
                <option value="admin">{tr(isAr, "Admin", "مسؤول")}</option>
              </select>
              {mode === "edit" && (
                <>
                  <label style={labelStyle} htmlFor="acct-form-status">
                    {tr(isAr, "Access", "الوصول للموقع")}
                  </label>
                  <select
                    id="acct-form-status"
                    value={formStatus === "pending" ? "active" : formStatus}
                    onChange={(e) => setFormStatus(e.target.value)}
                    style={{ ...inputStyle, borderRadius: 12, fontFamily: "inherit" }}
                  >
                    <option value="active">{tr(isAr, "Allowed — can open the site", "مسموح — يقدر يفتح الموقع")}</option>
                    <option value="blocked">{tr(isAr, "Blocked — cannot open the site", "محظور — مش يقدر يفتح الموقع")}</option>
                  </select>
                  <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--muted)", lineHeight: 1.4 }}>
                    {tr(isAr, "Blocked users are logged out and cannot sign in until you allow them again.", "المحظورون بيتسجل خروجهم ومش يقدروا يدخلوا لحد ما تسمح لهم تاني.")}
                  </p>
                  {(() => {
                    const editing = accounts.find((a) => a.code === editingCode);
                    if (!editing) return null;
                    const bacLine = editing.role === "teacher" ? "" : formatBacSummary(editing, isAr);
                    const hasGender = editing.gender === "male" || editing.gender === "female";
                    const hasBirth = editing.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(String(editing.birthDate));
                    if (!bacLine && !hasGender && !hasBirth) return null;
                    return (
                      <div
                        style={{
                          marginTop: 16,
                          padding: "12px 14px",
                          borderRadius: 12,
                          background: "var(--input-bg)",
                          border: "1px solid rgba(var(--border-rgb),0.12)",
                        }}
                      >
                        <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", letterSpacing: "0.04em", textTransform: "uppercase", marginBottom: 8 }}>
                          {tr(isAr, "Profile details", "تفاصيل الملف")}
                        </div>
                        {hasGender && (
                          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                            <span style={{ fontSize: 12.5, color: "var(--muted-strong)", minWidth: 72 }}>
                              {tr(isAr, "Gender", "الجنس")}
                            </span>
                            <GenderBadge gender={editing.gender} isAr={isAr} size="sm" />
                          </div>
                        )}
                        {hasBirth && (
                          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                            <span style={{ fontSize: 12.5, color: "var(--muted-strong)", minWidth: 72 }}>
                              {tr(isAr, "Birth date", "الميلاد")}
                            </span>
                            <span style={{ fontSize: 13, fontWeight: 600, color: INK, fontFamily: "ui-monospace, monospace" }} dir="ltr">
                              {editing.birthDate}
                            </span>
                          </div>
                        )}
                        {bacLine && (
                          <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                            <span style={{ fontSize: 12.5, color: "var(--muted-strong)", minWidth: 72, flexShrink: 0 }}>
                              {tr(isAr, "Path", "المسار")}
                            </span>
                            <span style={{ fontSize: 13, fontWeight: 600, color: INK, lineHeight: 1.4 }}>
                              {bacLine}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </>
              )}
              {error && (
                <div style={errorStyle} role="alert" aria-live="assertive">
                  {error}
                </div>
              )}
              <div style={{ display: "flex", gap: 8, marginTop: 20 }}>
                <button
                  type="button"
                  onClick={() => setMode("list")}
                  style={{
                    flex: 1,
                    padding: "12px 14px",
                    fontSize: 14,
                    fontWeight: 700,
                    color: "var(--icon-muted)",
                    background: "var(--input-bg)",
                    border: "none",
                    borderRadius: 12,
                    cursor: "pointer",
                  }}
                >
                  {tr(isAr, "Cancel", "إلغاء")}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  style={{
                    ...primaryBtnStyle,
                    marginTop: 0,
                    flex: 1,
                    borderRadius: 12,
                    background: "linear-gradient(135deg, var(--accent-1), var(--accent-2))",
                  }}
                >
                  {saving ? <LoaderIcon size={16} /> : <CheckIcon size={16} />} {tr(isAr, "Save", "حفظ")}
                </button>
              </div>
            </form>
          )}

          {resetTarget && (
            <div style={{ marginTop: 8 }}>
              <p style={{ color: "var(--muted-strong)", fontSize: 14, margin: "0 0 12px", lineHeight: 1.5 }}>
                {resetTarget.busy
                  ? tr(isAr, "Resetting…", "جاري إعادة التعيين…")
                  : resetTarget.error
                  ? resetTarget.error
                  : tr(
                      isAr,
                      `New temporary password for ${resetTarget.account?.name || ""}. It is shown once; every session that account had is now signed out.`,
                      `كلمة مرور مؤقتة جديدة لـ ${resetTarget.account?.name || ""}. تظهر مرة واحدة، وكل الجلسات القديمة للحساب ده اتقفلت.`
                    )}
              </p>
              {resetTarget.password && (
                <div
                  onClick={() => copyText(resetTarget.password, setCodeCopied)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") copyText(resetTarget.password, setCodeCopied);
                  }}
                  style={{
                    textAlign: "center",
                    padding: "18px 12px",
                    background: codeCopied ? "var(--success-bg)" : "var(--input-bg)",
                    border: `1px dashed ${codeCopied ? "var(--success)" : "rgba(var(--border-rgb),0.3)"}`,
                    borderRadius: 16,
                    marginBottom: 12,
                    cursor: "pointer",
                    userSelect: "none",
                    fontFamily: "monospace",
                    fontSize: 18,
                    wordBreak: "break-all",
                    color: INK,
                  }}
                >
                  {resetTarget.password}
                </div>
              )}
              <button
                onClick={() => setResetTarget(null)}
                style={{ ...primaryBtnStyle, borderRadius: 12 }}
              >
                {tr(isAr, "Done", "تم")}
              </button>
            </div>
          )}

          {mode === "added" && (
            <div>
              <p style={{ color: "var(--muted-strong)", fontSize: 14, margin: "0 0 14px", lineHeight: 1.5 }}>
                {tr(
                  isAr,
                  `“${newAccountName}” is ready. Username: ${newAccountUsername || ""}. Give them this temporary password — it is shown once. They can change it from My account after signing in.`,
                  `«${newAccountName}» جاهز. اسم المستخدم: ${newAccountUsername || ""}. سلّمه كلمة المرور المؤقتة دي — تظهر مرة واحدة، ويقدر يغيّرها من حسابي بعد الدخول.`
                )}
              </p>
              <div
                onClick={() => copyText(newAccountCode, setCodeCopied)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    copyText(newAccountCode, setCodeCopied);
                  }
                }}
                style={{
                  textAlign: "center",
                  padding: "20px 12px",
                  background: codeCopied ? "var(--success-bg)" : "var(--input-bg)",
                  border: `1px dashed ${codeCopied ? "var(--success)" : "rgba(var(--border-rgb),0.3)"}`,
                  borderRadius: 16,
                  marginBottom: 8,
                  cursor: "pointer",
                  userSelect: "none",
                }}
              >
                <span style={{ fontFamily: "'Fraunces', serif", fontSize: 28, fontWeight: 700, letterSpacing: "0.08em", color: INK }}>
                  {newAccountCode}
                </span>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  fontSize: 12,
                  color: codeCopied ? "var(--success)" : "var(--muted)",
                  marginBottom: 18,
                }}
              >
                {codeCopied ? (
                  <>
                    <CheckIcon size={13} /> {tr(isAr, "Copied", "تم النسخ")}
                  </>
                ) : (
                  <>
                    <CopyIcon size={13} /> {tr(isAr, "Tap to copy", "اضغط للنسخ")}
                  </>
                )}
              </div>
              <button
                onClick={() => setMode("list")}
                style={{
                  ...primaryBtnStyle,
                  borderRadius: 12,
                  background: "linear-gradient(135deg, var(--accent-1), var(--accent-2))",
                }}
              >
                {tr(isAr, "Done", "تم")}
              </button>
            </div>
          )}
        </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default AdminModal;
