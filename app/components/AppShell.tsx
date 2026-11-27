import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import {
  LayoutDashboard,
  FileText,
  Users,
  Database,
  UserCog,
  ShieldCheck,
  LogOut,
  Check,
  ChevronDown,
  ChevronsUpDown,
  Menu,
  X,
  type LucideIcon,
} from "lucide-react";
import { useAuthStore, switchRoleQuick } from "~/lib/api";
import { ICON_VERSION } from "~/lib/icon-version.generated";
import { REJECTED_FILTER, ROLE_LABELS, STATUS_LABELS } from "~/lib/constants";
import { usePermohonanCounts } from "~/lib/use-counts";
import type { Role } from "~/lib/types";

const LOGO_MARK = `${import.meta.env.BASE_URL}logo-mark.png?v=${ICON_VERSION}`;

interface AppShellProps {
  children: ReactNode;
  title?: string;
  actions?: ReactNode;
  /** Kept so existing pages still compile; the shell no longer shows a subtitle. */
  subtitle?: string;
  /** On the page of one permohonan: its status, so the sidebar highlights the matching item (e.g. "mk" -> Moderasi ketua). */
  permohonanStatus?: string;
  /** A narrow page (a form): the title and the content share one centred column of this width. */
  narrow?: "xl" | "2xl";
}

// ─── the menu: sections (level 1, a label), items (level 2, with an icon), sub-items (level 3, text only) ───
interface Leaf {
  label: string;
  /** a path, optionally with a query ("/permohonan?status=acc") */
  to: string;
  /** the permission needed to see it (Ijin page) */
  perm?: string;
  /** a status: the number of permohonan in it is shown beside the link, but only to someone who has `countPerm` */
  countKey?: string;
  countPerm?: string;
  /** query parameters that must NOT be present for this link to be the current page ("Semua": no status filter) */
  noParam?: string[];
}
interface Item {
  label: string;
  icon: LucideIcon;
  /** an item with children but no `to` only opens and closes */
  to?: string;
  end?: boolean;
  perm?: string;
  /** opens by itself when the page loads; the others stay closed until the current page is inside them or they are clicked */
  defaultOpen?: boolean;
  children?: Leaf[];
}
interface Section {
  label?: string;
  /** only the Admin role sees this section */
  adminOnly?: boolean;
  items: Item[];
}

// A number beside a status is a to-do count, so only the people who act on that status see it (it is "0" when nothing waits):
// MW is for the Wakil to moderate, MK for the Ketua to moderate, DS for whoever completes it (fills in the distribution).
const COUNTED_STATUSES: Record<string, string> = {
  mw: "moderasi.wakil",
  mk: "moderasi.ketua",
  ds: "penyaluran.isi",
};

const SECTIONS: Section[] = [
  { items: [{ label: "Dashboard", icon: LayoutDashboard, to: "/", end: true }] },
  {
    label: "Pendistribusian",
    items: [
      {
        label: "Permohonan",
        icon: FileText,
        to: "/permohonan",
        defaultOpen: true,
        children: [
          { label: "Tambah", to: "/permohonan/baru", perm: "permohonan.buat" },
          // the workflow, by full name: waiting for the Amil, the Wakil, the Ketua; approved; rejected (by the Wakil or the Ketua); archived
          ...["aa", "mw", "mk", "ds"].map((key) => ({ label: STATUS_LABELS[key], to: `/permohonan?status=${key}`, countKey: COUNTED_STATUSES[key] ? key : undefined, countPerm: COUNTED_STATUSES[key] })),
          { label: "Ditolak", to: `/permohonan?status=${REJECTED_FILTER}` },
          { label: STATUS_LABELS.ar, to: "/permohonan?status=ar" },
          { label: "Semua", to: "/permohonan", noParam: ["status"] },
        ],
      },
      { label: "Mustahik", icon: Users, to: "/mustahik" },
    ],
  },
  {
    label: "Administratif",
    adminOnly: true,
    items: [
      {
        label: "Master Data",
        icon: Database,
        children: [
          { label: "Program", to: "/master/program" },
          { label: "Asnaf", to: "/master/asnaf" },
          { label: "Jenis Dana", to: "/master/jenis-dana" },
        ],
      },
      { label: "User", icon: UserCog, to: "/user" },
      { label: "Ijin", icon: ShieldCheck, to: "/izin" },
    ],
  },
];

const ROLES: Role[] = ["admin", "amil", "wakil", "ketua"];

function initials(name?: string) {
  if (!name) return "?";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/** "Ahmad Fauzi (Amil Pelaksana)" -> "Ahmad Fauzi": the role is shown on its own line. */
function plainName(name?: string) {
  return (name ?? "").replace(/\s*\(.*\)\s*$/, "").trim();
}

/** Is this sub-item the page being shown? A query in `to` (a status) must match too. */
/** The pages of one permohonan (detail, asesmen, penyaluran, riwayat, penerima, keputusan), not the list or the new form. */
const PERMOHONAN_PAGE = /^\/permohonan\/\d+(\/|$)/;

function leafActive(leaf: Leaf, pathname: string, search: string, status?: string) {
  const [path, query = ""] = leaf.to.split("?");
  // on a permohonan's own page the item of its status is the current one, whichever way it was reached
  if (status && PERMOHONAN_PAGE.test(pathname)) {
    const wanted = new URLSearchParams(query).get("status");
    return !!wanted && wanted.split(",").includes(status);
  }
  if (pathname !== path) return false;
  const want = new URLSearchParams(query);
  const have = new URLSearchParams(search);
  if (leaf.noParam?.some((k) => have.has(k))) return false;
  for (const [k, v] of want) if (have.get(k) !== v) return false;
  return true;
}

const rowBase = "flex items-center rounded-lg text-sm font-medium transition-colors";
const rowTone = (active: boolean) => (active ? "bg-slate-100 text-emerald-700" : "text-slate-700 hover:bg-slate-100 hover:text-slate-900");

function ItemRow({ item, perms, status }: { item: Item; perms: string[]; status?: string }) {
  const { pathname, search } = useLocation();
  const counts = usePermohonanCounts((s) => s.counts);
  const children = (item.children ?? []).filter((c) => !c.perm || perms.includes(c.perm));
  const childActive = children.some((c) => leafActive(c, pathname, search, status));
  const within = item.to
    ? item.end
      ? pathname === item.to
      : pathname === item.to || pathname.startsWith(`${item.to}/`)
    : childActive;
  // the sidebar follows the URL: a group is open when it is marked defaultOpen (Permohonan) or when the current page is one of
  // its sub-items; otherwise it opens when clicked
  const [open, setOpen] = useState(!!item.defaultOpen || childActive);
  useEffect(() => {
    if (childActive) setOpen(true);
  }, [childActive]);

  const Icon = item.icon;
  const icon = <Icon className="h-5 w-5 shrink-0 text-slate-400" />;

  // a plain item: one link
  if (children.length === 0) {
    return (
      <Link to={item.to!} className={`${rowBase} gap-3.5 px-4 py-3 ${rowTone(within)}`}>
        {icon}
        {item.label}
      </Link>
    );
  }

  // an item that opens: highlighted itself only when none of its sub-items is the current page; a closed group shows that the
  // current page is inside it
  const self = (within && !childActive) || (!open && childActive);
  return (
    <div>
      {item.to ? (
        <div className={`${rowBase} ${rowTone(self)}`}>
          <Link to={item.to} onClick={() => setOpen(true)} className="flex flex-1 items-center gap-3.5 py-3 pl-4">
            {icon}
            {item.label}
          </Link>
          <button
            type="button"
            aria-label={`${open ? "Tutup" : "Buka"} ${item.label}`}
            aria-expanded={open}
            onClick={(e) => {
              e.stopPropagation();
              setOpen((v) => !v);
            }}
            className="px-4 py-3 text-slate-400"
          >
            <ChevronDown className={`h-4 w-4 transition-transform ${open ? "" : "-rotate-90"}`} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((v) => !v);
          }}
          className={`${rowBase} w-full justify-between px-4 py-3 ${rowTone(self)}`}
        >
          <span className="flex items-center gap-3.5">
            {icon}
            {item.label}
          </span>
          <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${open ? "" : "-rotate-90"}`} />
        </button>
      )}

      {open && (
        <div className="mt-1 ml-[1.625rem] space-y-0.5 border-l border-slate-200 pl-3">
          {children.map((c) => (
            <Link
              key={c.to}
              to={c.to}
              className={`flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                leafActive(c, pathname, search, status) ? "bg-slate-100 font-medium text-emerald-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {c.label}
              {c.countKey && c.countPerm && perms.includes(c.countPerm) && (
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-xs font-semibold ${
                    (counts[c.countKey] ?? 0) > 0 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-400"
                  }`}
                >
                  {counts[c.countKey] ?? 0}
                </span>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function ProfileMenu() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState<Role | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  if (!user) return null;

  const switchRole = async (role: Role) => {
    if (user.role === role || switching) return;
    setSwitching(role);
    try {
      await switchRoleQuick(role);
    } catch {
      // ignore error
    } finally {
      setSwitching(null);
    }
  };

  return (
    <div className="relative border-t border-slate-200 p-4" ref={ref}>
      {open && (
        <div className="absolute inset-x-4 bottom-full z-50 mb-2 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
          <div className="px-3 py-1.5 text-xs font-medium text-slate-500">Peran</div>
          {ROLES.map((r) => (
            <button
              key={r}
              type="button"
              disabled={switching !== null}
              onClick={() => switchRole(r)}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
            >
              <span>{ROLE_LABELS[r]}</span>
              {user.role === r && <Check className="h-4 w-4 text-emerald-600" />}
            </button>
          ))}
          <div className="my-1.5 border-t border-slate-100" />
          <button
            type="button"
            onClick={() => {
              logout();
              navigate("/login");
            }}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm text-rose-600 transition hover:bg-rose-50"
          >
            <LogOut className="h-4 w-4" />
            Keluar
          </button>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 rounded-xl p-2.5 text-left transition hover:bg-slate-50"
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-950 text-xs font-semibold text-white">
            {initials(plainName(user.name))}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-semibold text-slate-950">{plainName(user.name)}</span>
            <span className="mt-0.5 truncate text-xs text-slate-500">{ROLE_LABELS[user.role]}</span>
          </span>
        </span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-slate-400" />
      </button>
    </div>
  );
}

function Sidebar({ onNavigate, status }: { onNavigate?: () => void; status?: string }) {
  const perms = useAuthStore((s) => s.user?.permissions) ?? [];
  const isAdmin = useAuthStore((s) => s.user?.role === "admin");
  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-20 shrink-0 items-center gap-3.5 border-b border-slate-200 px-6">
        <img src={LOGO_MARK} alt="" className="h-10 w-10 rounded-md object-contain" />
        <div className="leading-tight">
          <p className="text-base font-bold tracking-tight text-slate-950">BAZNAS</p>
          <p className="mt-1 text-xs text-slate-500">System Management</p>
        </div>
      </div>

      <nav aria-label="Menu utama" className="flex-1 space-y-7 overflow-y-auto px-4 py-6" onClick={onNavigate}>
        {SECTIONS.filter((section) => !section.adminOnly || isAdmin).map((section, i) => {
          const items = section.items.filter((it) => !it.perm || perms.includes(it.perm));
          if (items.length === 0) return null;
          return (
            <div key={section.label ?? i}>
              {section.label && <p className="px-4 pb-3 text-xs font-medium text-slate-500">{section.label}</p>}
              <div className="space-y-1.5">
                {items.map((item) => (
                  <ItemRow key={item.label} item={item} perms={perms} status={status} />
                ))}
              </div>
            </div>
          );
        })}
      </nav>

      <ProfileMenu />
    </div>
  );
}

export function AppShell({ children, title, actions, permohonanStatus, narrow }: AppShellProps) {
  const [drawer, setDrawer] = useState(false);
  const location = useLocation();
  const refreshCounts = usePermohonanCounts((s) => s.refresh);

  // the numbers beside the status links: fresh whenever a page opens, and every 30 seconds
  useEffect(() => {
    refreshCounts();
    const timer = setInterval(refreshCounts, 30_000);
    return () => clearInterval(timer);
  }, [refreshCounts]);

  useEffect(() => {
    setDrawer(false);
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-40 hidden w-72 border-r border-slate-200 lg:block">
        <Sidebar status={permohonanStatus} />
      </aside>

      {/* Phone: a slim bar with the menu button, the sidebar slides in */}
      <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-5 lg:hidden">
        <div className="flex items-center gap-3">
          <img src={LOGO_MARK} alt="" className="h-8 w-8 rounded-md object-contain" />
          <span className="text-sm font-bold text-slate-950">BAZNAS</span>
        </div>
        <button type="button" onClick={() => setDrawer(true)} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label="Buka menu">
          <Menu className="h-5 w-5" />
        </button>
      </header>
      {drawer && (
        <div className="no-print fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-2xl">
            <Sidebar onNavigate={() => setDrawer(false)} status={permohonanStatus} />
            <button
              type="button"
              onClick={() => setDrawer(false)}
              className="absolute top-5 right-3 rounded-md p-1.5 text-slate-400 hover:bg-slate-100"
              aria-label="Tutup menu"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      {/* Page */}
      <main className="min-w-0 lg:pl-72">
        <div className={`p-4 sm:p-6 lg:p-8 ${narrow ? (narrow === "xl" ? "mx-auto max-w-xl" : "mx-auto max-w-2xl") : ""}`}>
          {(title || actions) && (
            <div className="mb-10 flex flex-wrap items-center justify-between gap-4">
              {title && <h1 className="text-3xl font-bold tracking-tight text-slate-950">{title}</h1>}
              {actions && <div className="flex items-center gap-3">{actions}</div>}
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
