"use client";
import { GiftAccountOverview } from "./products/gift-account";
import { useEffect, useRef, useState } from "react";
import { loadCached, peekCached, setCached } from "@/design-2026/swr";
import Link from "next/link";
import { useProfileListState } from "./profile-list-state";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  Stamp,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { Modal, Badge } from "./portal";
import { DuplicateProfiles } from "./duplicate-profiles";
import { api } from "./team";
import { MonthCalendar } from "./month-calendar";
import {
  familyStatus,
  childInitials,
  childCardTheme,
  type ParentProfile,
  type ProfileListRow,
  type ProfileUnit,
} from "@/lib/parent-profile";
import {
  durationLabel,
  formatDate,
  formatTime,
  STATUS_LABELS,
} from "@/lib/domain";
import { calendarDate } from "@/lib/calendar";
import type { ProfileFinances } from "@/lib/server/parent-profile-finances";
import {
  accessLabel,
  invitationLabel,
  type ProfileAccess,
} from "@/lib/profile-access";
import {
  ProfileStripePayments,
  ProfileSubscriptionStatus,
} from "./profile-finance-details";
import "./parent-profile-details.css";
import { DESIGN_2026 } from "@/design-2026/flag";
import { FamilyHero } from "@/design-2026/family";
import { StampCardInline } from "@/design-2026/stamp-card-inline";
import {
  ParentListFilters,
  ParentListHead,
  useParentChipCounts,
} from "@/design-2026/people-heads";
import { CountUp } from "@/design-2026/ui";
import "@/design-2026/parent-list.css";

/**
 * Design 2026: Einladung direkt am Elternprofil. Nutzt dieselbe Admin-Aktion
 * wie die Elternliste der Zentrale (manuelle Freigabe, keine Automatik).
 */
function InviteAction({
  parentId,
  access,
}: {
  parentId: string;
  access: ProfileAccess;
}) {
  const [state, setState] = useState<
    "idle" | "confirm" | "busy" | "pending" | "held" | "error"
  >("idle");
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (state !== "confirm") return;
    const t = setTimeout(() => setState("idle"), 5000);
    return () => clearTimeout(t);
  }, [state]);
  if (access.activated || access.invitation.status === "accepted") return null;
  const again =
    access.invitation.status !== "none" ||
    state === "pending" ||
    state === "held";
  const stop = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <>
      <button
        type="button"
        className={`profile-invite-action${state === "confirm" ? " is-confirm" : ""}`}
        disabled={state === "busy"}
        onClick={async (e) => {
          stop(e);
          if (state !== "confirm") return setState("confirm");
          setState("busy");
          try {
            const result = await api("admin/invite", { parent_id: parentId });
            setState(result.status === "pending" ? "pending" : "held");
            setMessage(
              result.status === "pending"
                ? "Einladung zum Versand eingeplant."
                : "Einladung vorgemerkt, der Versand ist gesperrt.",
            );
          } catch (error) {
            setState("error");
            setMessage((error as Error).message);
          }
        }}
      >
        <Mail size={13} />
        {state === "busy"
          ? "Wird gesendet …"
          : state === "confirm"
            ? "Wirklich senden?"
            : again
              ? "Erneut einladen"
              : "Einladung senden"}
      </button>
      {message && (
        <small role="status" className={state === "error" ? "is-error" : ""}>
          {message}
        </small>
      )}
    </>
  );
}

function ProfileAccessStatus({
  access,
  parentId,
}: {
  access?: ProfileAccess;
  parentId?: string;
}) {
  if (!access) return null;
  return (
    <span className="profile-access-status">
      <span
        className={`profile-access-badge ${access.activated ? "active" : "inactive"}`}
      >
        {accessLabel(access)}
      </span>
      <span className={`profile-access-badge ${access.invitation.status}`}>
        {invitationLabel(access)}
      </span>
      {DESIGN_2026 && parentId && (
        <InviteAction parentId={parentId} access={access} />
      )}
      {access.invitation.sent_at && (
        <small>Gesendet {formatDate(access.invitation.sent_at)}</small>
      )}
      {access.invitation.accepted_at && (
        <small>Angenommen {formatDate(access.invitation.accepted_at)}</small>
      )}
      {access.last_seen_at && (
        <small>Zuletzt im Portal aktiv {formatDate(access.last_seen_at)}</small>
      )}
    </span>
  );
}

function money(amount: number, currency: string) {
  return currency.toLowerCase() === "eur"
    ? new Intl.NumberFormat("de-DE", {
        style: "currency",
        currency: "EUR",
      }).format(amount / 100)
    : `${amount.toLocaleString("de-DE")} ${currency.toUpperCase()} (kleinste Währungseinheit)`;
}
async function request(path: string, body?: unknown, signal?: AbortSignal) {
  const res = await fetch(`/api/parent-profiles/${path}`, {
    cache: "no-store",
    signal,
    ...(body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Anfrage fehlgeschlagen.");
  return data;
}
type ListPage = {
  rows: ProfileListRow[];
  total?: number | null;
  more: boolean;
};
const listPath = (
  search: string,
  offset: number,
  includeInactive: boolean,
  sort: string,
  campOnly: boolean,
) =>
  `list?search=${encodeURIComponent(search)}&offset=${offset}&includeInactive=${includeInactive}&sort=${sort}&campOnly=${campOnly}`;
/** Lädt Listen-Seiten nacheinander vor (still, ohne den Server zu fluten). */
function prefetchSequential(paths: string[]) {
  void (async () => {
    for (const path of paths) {
      const key = `parents-list:${path}`;
      const known = peekCached(key);
      if (known.data && Date.now() - known.at < 60000) continue;
      await loadCached(key, () => request(path)).catch(() => undefined);
    }
  })();
}

/** Design 2026: Portalstatus einer Familie in einem Wort plus Details. */
function portalState(access?: ProfileAccess) {
  if (!access) return { tone: "off", label: "Unbekannt", tip: "" };
  const details = [
    invitationLabel(access),
    access.invitation.sent_at &&
      `gesendet ${formatDate(access.invitation.sent_at)}`,
    access.invitation.accepted_at &&
      `angenommen ${formatDate(access.invitation.accepted_at)}`,
    access.last_seen_at &&
      `zuletzt im Portal ${formatDate(access.last_seen_at)}`,
    !access.activated &&
      access.signed_up_at &&
      `eingeloggt ${formatDate(access.signed_up_at)}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return access.activated
    ? { tone: "on", label: "Portal aktiv", tip: details }
    : access.signed_up_at
      ? { tone: "signed", label: "Angemeldet, nicht aktiv", tip: details }
      : { tone: "off", label: "Nicht angemeldet", tip: details };
}

const ONLINE_MS = 5 * 60000,
  IDLE_MS = 30 * 60000;
function presenceOf(at?: string | null) {
  const t = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(t)) return "off";
  const age = Date.now() - t;
  return age < ONLINE_MS ? "live" : age < IDLE_MS ? "idle" : "off";
}
const initialsOf = (name: string) =>
  name
    .replace(/^Familie\s+/i, "")
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

function ParentRows2026({
  rows,
  base,
  offset,
  total,
  more,
  loading,
  refreshing,
  error,
  sort,
  search,
  setOffset,
}: {
  rows: ProfileListRow[];
  base: string;
  offset: number;
  total: number | null;
  more: boolean;
  loading: boolean;
  refreshing: boolean;
  error: string;
  sort: string;
  search: string;
  setOffset: (n: number) => void;
}) {
  const admin = /(^|\/)admin\//.test(base);
  const pages = total ? Math.max(1, Math.ceil(total / 25)) : null;
  const page = Math.floor(offset / 25) + 1;
  const go = (n: number) => {
    setOffset(n);
    document
      .querySelector(".d26-plist-rows")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return (
    <section className="d26-plist-card" aria-busy={loading}>
      <header className="d26-plist-status" role="status">
        <span>
          {total === null ? (
            "Elternprofile werden geladen …"
          ) : (
            <>
              <b>
                <CountUp value={total} duration={600} />
              </b>{" "}
              {total === 1 ? "Familie" : "Familien"}
              {total > 0 && (
                <>
                  {" "}
                  · {offset + 1}–{offset + rows.length}
                </>
              )}
            </>
          )}
        </span>
        <span className={`d26-plist-sync${refreshing ? " is-on" : ""}`}>
          <RefreshCw size={12} />
          {refreshing ? "wird aktualisiert …" : "aktuell"}
        </span>
      </header>
      {error && (
        <p role="alert" className="profile-error d26-plist-error">
          {error}
        </p>
      )}
      <div className="d26-plist-rows">
        {loading && !rows.length ? (
          Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="d26-plist-row is-skeleton" aria-hidden>
              <span className="d26-plist-avatar" />
              <span className="d26-plist-main">
                <i />
                <i />
              </span>
            </div>
          ))
        ) : !error && rows.length === 0 ? (
          <p className="d26-empty d26-plist-empty">
            {search
              ? `Keine Familie passt zu „${search}“.`
              : "Keine passenden Elternprofile in dieser Auswahl."}
          </p>
        ) : (
          rows.map((r, i) => {
            const st = familyStatus(r.months);
            const portal = portalState(r.portal_access);
            const seen = r.portal_access?.last_seen_at ?? r.last_seen_at;
            const live = presenceOf(seen);
            return (
              <Link
                className={`d26-plist-row${refreshing ? " is-stale" : ""}`}
                href={`${base}/${r.id}`}
                key={r.id}
                style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}
              >
                <span className={`d26-plist-avatar ${st.tier}`}>
                  {initialsOf(r.name)}
                  {live !== "off" && (
                    <i
                      className={`d26-plist-dot is-${live}`}
                      aria-label={
                        live === "live" ? "Gerade online" : "Vor Kurzem online"
                      }
                    />
                  )}
                </span>
                <span className="d26-plist-main">
                  <strong>{r.name}</strong>
                  <small>{r.email}</small>
                  <span className="d26-plist-tags">
                    <span
                      className={`d26-plist-tag is-${portal.tone}`}
                      data-tip={portal.tip || undefined}
                    >
                      {portal.label}
                    </span>
                    {r.portal_access &&
                      !r.portal_access.activated &&
                      r.portal_access.invitation.status !== "none" && (
                        <span className="d26-plist-tag is-invite">
                          {invitationLabel(r.portal_access)}
                        </span>
                      )}
                    {admin && r.portal_access && (
                      <span
                        className="d26-plist-invite"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                      >
                        <InviteAction
                          parentId={r.id}
                          access={r.portal_access}
                        />
                      </span>
                    )}
                  </span>
                </span>
                <span className="d26-plist-kids">
                  <b>
                    {r.children} {r.children === 1 ? "Kind" : "Kinder"}
                  </b>
                  <span className="d26-plist-products">
                    {r.products.length ? (
                      r.products.map((p) => (
                        <em key={p} className={`is-${childCardTheme([p])}`}>
                          {p}
                        </em>
                      ))
                    ) : (
                      <em className="is-none">Kein aktuelles Abo</em>
                    )}
                  </span>
                </span>
                {sort === "revenue" && (
                  <span className="d26-plist-revenue">
                    <b>{r.revenue == null ? "–" : money(r.revenue, "eur")}</b>
                    <small>
                      {r.revenue == null ? "nicht eindeutig" : "Gesamtumsatz"}
                    </small>
                  </span>
                )}
                <span
                  className={`profile-tier ${st.tier} d26-plist-tier`}
                  data-tip={`${r.months} ${r.months === 1 ? "Statusmonat" : "Statusmonate"} gesamt`}
                >
                  {st.label}
                  <small>
                    {r.months} {r.months === 1 ? "Monat" : "Monate"}
                  </small>
                </span>
                <ChevronRight size={18} className="d26-plist-go" />
              </Link>
            );
          })
        )}
      </div>
      {(offset > 0 || more) && (
        <nav className="d26-plist-pager" aria-label="Seiten">
          <button
            type="button"
            className="d26-chip"
            disabled={!offset}
            onClick={() => go(Math.max(0, offset - 25))}
          >
            <ChevronLeft size={15} /> Zurück
          </button>
          <span>
            Seite <b>{page}</b>
            {pages ? ` von ${pages}` : ""}
          </span>
          <button
            type="button"
            className="d26-chip"
            disabled={!more}
            onClick={() => go(offset + 25)}
          >
            Weiter <ChevronRight size={15} />
          </button>
        </nav>
      )}
    </section>
  );
}

export function ProfileList({ base }: { base: string }) {
  const {
    search,
    setSearch,
    sort,
    setSort,
    includeInactive,
    setIncludeInactive,
    campOnly,
    setCampOnly,
    offset,
    setOffset,
  } = useProfileListState();
  const [rows, setRows] = useState<ProfileListRow[]>([]),
    [total, setTotal] = useState<number | null>(null),
    [more, setMore] = useState(false),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [refreshing, setRefreshing] = useState(false);
  // Zwischenspeicher (stale-while-revalidate): zuletzt geladene Liste für
  // diese Filter sofort, frische Daten still im Hintergrund. Danach werden
  // Nachbarseiten und die anderen Sortierungen vorgeladen, damit Blättern
  // und Chip-Wechsel ohne Wartezeit laufen.
  useEffect(() => {
    const path = listPath(search, offset, includeInactive, sort, campOnly);
    const apply = (d: ListPage) => {
      setRows(d.rows);
      setTotal(d.total ?? null);
      setMore(d.more);
      setLoading(false);
    };
    const key = `parents-list:${path}`;
    const hit = peekCached<ListPage>(key).data;
    if (hit) apply(hit);
    else setLoading(true);
    setRefreshing(!!hit);
    setError("");
    let live = true;
    const timer = setTimeout(
      () => {
        loadCached(key, () => request(path))
          .then((d: ListPage) => {
            if (!live) return;
            apply(d);
            const next: string[] = [];
            if (d.more)
              next.push(
                listPath(search, offset + 25, includeInactive, sort, campOnly),
              );
            if (offset)
              next.push(
                listPath(
                  search,
                  Math.max(0, offset - 25),
                  includeInactive,
                  sort,
                  campOnly,
                ),
              );
            for (const other of ["name", "months", "newest"])
              if (other !== sort)
                next.push(
                  listPath(search, 0, includeInactive, other, campOnly),
                );
            prefetchSequential(next);
          })
          .catch((e) => {
            if (live && !hit) setError(e.message);
          })
          .finally(() => {
            if (live) {
              setLoading(false);
              setRefreshing(false);
            }
          });
      },
      hit ? 0 : 250,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [search, offset, includeInactive, sort, campOnly]);
  const counts = useParentChipCounts(search, includeInactive, campOnly);
  if (DESIGN_2026)
    return (
      <div className="parent-profile d26-plist">
        <ParentListHead
          rows={rows}
          total={total}
          loading={loading}
          base={base}
          search={search}
          includeInactive={includeInactive}
          campOnly={campOnly}
        />
        <div className="d26-plist-bar">
          <label className="d26-search">
            <Search size={16} />
            <input
              aria-label="Eltern nach Name oder E-Mail suchen"
              placeholder="Familie, Name oder E-Mail suchen"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
              }}
            />
            {search && (
              <button
                type="button"
                className="d26-plist-clear"
                aria-label="Suche leeren"
                onClick={() => {
                  setSearch("");
                  setOffset(0);
                }}
              >
                <X size={14} />
              </button>
            )}
          </label>
        </div>
        <ParentListFilters
          campOnly={campOnly}
          sort={sort}
          includeInactive={includeInactive}
          revenue={base.startsWith("/admin/")}
          counts={counts}
          set={(patch) => {
            if (patch.campOnly !== undefined) {
              setCampOnly(patch.campOnly);
              if (patch.campOnly) setIncludeInactive(true);
            }
            if (patch.sort !== undefined) setSort(patch.sort);
            if (patch.includeInactive !== undefined)
              setIncludeInactive(patch.includeInactive);
            setOffset(0);
          }}
        />
        <ParentRows2026
          rows={rows}
          base={base}
          offset={offset}
          total={total}
          more={more}
          loading={loading}
          refreshing={refreshing}
          error={error}
          sort={sort}
          search={search}
          setOffset={setOffset}
        />
      </div>
    );
  return (
    <div className="parent-profile">
      {DESIGN_2026 ? (
        <ParentListHead
          rows={rows}
          total={total}
          loading={loading}
          base={base}
          search={search}
          includeInactive={includeInactive}
          campOnly={campOnly}
        />
      ) : (
        <div className="page-heading">
          <div>
            <div className="eyebrow">ACADEMY · FAMILIEN</div>
            <h1>
              Elternprofile<span className="greeting-dot">.</span>
            </h1>
            <p>Kontakte, Kinder und ihre Entwicklung an einem Ort.</p>
          </div>
        </div>
      )}
      <label className="search-input profile-search">
        <Search size={18} />
        <input
          aria-label="Eltern nach Name oder E-Mail suchen"
          placeholder="Name oder E-Mail suchen"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setOffset(0);
          }}
        />
      </label>
      {DESIGN_2026 ? (
        <ParentListFilters
          campOnly={campOnly}
          sort={sort}
          includeInactive={includeInactive}
          revenue={base.startsWith("/admin/")}
          set={(patch) => {
            if (patch.campOnly !== undefined) {
              setCampOnly(patch.campOnly);
              if (patch.campOnly) setIncludeInactive(true);
            }
            if (patch.sort !== undefined) setSort(patch.sort);
            if (patch.includeInactive !== undefined)
              setIncludeInactive(patch.includeInactive);
            setOffset(0);
          }}
        />
      ) : (
        <>
          <div className="profile-filters">
            <label>
              Familien
              <select
                aria-label="Elternprofile nach Campteilnahme filtern"
                value={campOnly ? "camp" : "all"}
                onChange={(e) => {
                  setCampOnly(e.target.value === "camp");
                  if (e.target.value === "camp") setIncludeInactive(true);
                  setOffset(0);
                }}
              >
                <option value="all">Alle Familien</option>
                <option value="camp">Campfamilien</option>
              </select>
            </label>
            <label>
              Sortierung
              <select
                aria-label="Elternprofile sortieren"
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value);
                  setOffset(0);
                }}
              >
                <option value="name">A–Z</option>
                <option value="months">Platzierung (Gesamtmonate)</option>
                {base.startsWith("/admin/") && (
                  <option value="revenue">Umsatz (höchster zuerst)</option>
                )}
                <option value="newest">Neu–Alt</option>
              </select>
            </label>
          </div>
          {sort === "revenue" && (
            <p className="profile-muted">
              Gesamtumsatz aus Stripe-Zahlungen inklusive Camps, abzüglich
              Erstattungen. Nicht eindeutig belegbare Euro-Umsätze stehen am
              Ende.
            </p>
          )}
          <label className="profile-inactive-filter">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => {
                setIncludeInactive(e.target.checked);
                setOffset(0);
              }}
            />
            Eltern ohne aktives Abo zusätzlich anzeigen
          </label>
        </>
      )}
      <p className="profile-muted">
        {total === null
          ? "25 Profile pro Seite"
          : `${total} passende Elternprofile · ${rows.length ? offset + 1 : 0}–${offset + rows.length} auf dieser Seite`}{" "}
        · Konten ohne aktivierten Portalzugang sind bei dieser Auswahl
        eingeschlossen.
      </p>
      {error && (
        <p role="alert" className="profile-error">
          {error}
        </p>
      )}
      <div className="profile-list" aria-busy={loading}>
        {loading ? (
          <p role="status">Elternprofile werden geladen …</p>
        ) : !error && rows.length === 0 ? (
          <p>Keine passenden Elternprofile gefunden.</p>
        ) : (
          !error &&
          rows.map((r) => (
            <Link
              className="panel profile-list-row"
              href={`${base}/${r.id}`}
              key={r.id}
            >
              <span className="profile-list-icon">
                <UserRound size={22} />
              </span>
              <span>
                <strong>{r.name}</strong>
                <span className="profile-muted">{r.email}</span>
                <ProfileAccessStatus
                  access={r.portal_access}
                  parentId={/(^|\/)admin\//.test(base) ? r.id : undefined}
                />
                {sort === "revenue" && (
                  <span className="profile-muted">
                    Gesamtumsatz:{" "}
                    {r.revenue == null
                      ? "Nicht eindeutig verfügbar"
                      : money(r.revenue, "eur")}
                  </span>
                )}
              </span>
              <span>
                {r.children} Kinder
                <span className="profile-muted">
                  {r.products.join(" · ") || "Kein aktuelles Abo"}
                </span>
              </span>
              <span className={`profile-tier ${familyStatus(r.months).tier}`}>
                {familyStatus(r.months).label}
                <small className="profile-muted">{r.months} Gesamtmonate</small>
              </span>
              <ArrowRight size={18} />
            </Link>
          ))
        )}
      </div>
      <div className="profile-actions">
        <button
          className="secondary-button"
          disabled={!offset || loading}
          onClick={() => setOffset(Math.max(0, offset - 25))}
        >
          Zurück
        </button>
        <span>Seite {Math.floor(offset / 25) + 1}</span>
        <button
          className="secondary-button"
          disabled={!more || loading}
          onClick={() => setOffset(offset + 25)}
        >
          Weiter
        </button>
      </div>
    </div>
  );
}
function UnitRows({ units }: { units: ProfileUnit[] }) {
  return (
    <div className="profile-unit-list">
      {units.map((u) => (
        <article key={u.id} className="profile-unit">
          <div className="profile-unit-date">
            {u.day
              ? formatDate(`${u.day}T12:00:00Z`, {
                  day: "2-digit",
                  month: "short",
                })
              : "Undatiert"}
            <small>{u.starts_at ? formatTime(u.starts_at) : "Nachtrag"}</small>
          </div>
          <div>
            <strong>{u.title}</strong>
            <p>
              {u.child_name} · {u.trial ? "Probetraining" : u.event_type}
              {u.location ? ` · ${u.location}` : ""}
            </p>
          </div>
          <Badge tone={u.status.startsWith("attended") ? "green" : "neutral"}>
            {u.cancelled
              ? "Abgesagt"
              : u.status === "planned" &&
                  u.starts_at &&
                  u.starts_at < new Date().toISOString()
                ? "Bestätigung ausstehend"
                : STATUS_LABELS[u.status]}
          </Badge>
        </article>
      ))}
      {!units.length && (
        <p className="profile-muted">Keine Einheiten in dieser Auswahl.</p>
      )}
    </div>
  );
}
export function ProfileView({
  initial,
  base,
  full = false,
}: {
  initial: ParentProfile;
  base: string;
  full?: boolean;
}) {
  const router = useRouter();
  const [data, setData] = useState(initial),
    [window, setWindow] = useState<"month" | "all">("month"),
    [selected, setSelected] = useState(""),
    [editing, setEditing] = useState(false),
    [unlinking, setUnlinking] = useState<string | null>(null),
    [editingChild, setEditingChild] = useState<string | null>(null),
    [stampChild, setStampChild] = useState(""),
    [archiving, setArchiving] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [finance, setFinance] = useState<ProfileFinances | null>(null),
    [financeBusy, setFinanceBusy] = useState(false),
    [financeError, setFinanceError] = useState(""),
    [financeAttempt, setFinanceAttempt] = useState(0),
    [financeWindow, setFinanceWindow] = useState<"month" | "all" | "payments">(
      "month",
    );
  const [child, setChild] = useState(""),
    [period, setPeriod] = useState("all"),
    [state, setState] = useState("all"),
    [offset, setOffset] = useState(0),
    [units, setUnits] = useState(initial.units),
    [more, setMore] = useState(false),
    [unitsBusy, setUnitsBusy] = useState(false),
    [unitsError, setUnitsError] = useState("");
  const cards = useRef<HTMLDivElement>(null),
    status = familyStatus(data.months);
  const trialChildren = data.trial_children ?? [];
  const trialIds = new Set(trialChildren.map((c) => c.id));
  const regularChildren = data.children.filter((c) => !trialIds.has(c.id));
  const childCount =
    regularChildren.filter((c) => !c.archived).length + trialIds.size;
  const cardCount = regularChildren.length + trialChildren.length;
  useEffect(() => {
    if (data.role !== "admin" || full) return;
    const abort = new AbortController();
    // Zuletzt geladene Finanzen dieser Familie sofort zeigen, dann frisch.
    const key = `parent-finance:${data.id}`;
    const hit = peekCached<Parameters<typeof setFinance>[0]>(key).data;
    setFinance(hit ?? null);
    setFinanceError("");
    setFinanceBusy(!hit);
    const timer = setTimeout(
      async () => {
        try {
          const result = await request(`${data.id}/finances`, {}, abort.signal);
          setCached(key, result);
          if (!abort.signal.aborted) setFinance(result);
        } catch (e) {
          if (!abort.signal.aborted && !hit)
            setFinanceError((e as Error).message);
        } finally {
          if (!abort.signal.aborted) setFinanceBusy(false);
        }
      },
      financeAttempt ? 0 : 1500,
    );
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [data.id, data.role, full, financeAttempt]);
  useEffect(() => {
    setData(initial);
    setUnits(initial.units);
  }, [initial]);
  useEffect(() => {
    if (!full && !selected) {
      setUnits(initial.units);
      return;
    }
    const abort = new AbortController();
    setUnitsBusy(true);
    setUnitsError("");
    const params = new URLSearchParams({
      child,
      period,
      state,
      offset: String(full ? offset : 0),
      day: selected,
      limit: full ? "25" : "5",
    });
    request(`${initial.id}/units?${params}`, undefined, abort.signal)
      .then((d) => {
        setUnits(d.units);
        setMore(d.more);
      })
      .catch((e) => {
        if (!abort.signal.aborted) setUnitsError(e.message);
      })
      .finally(() => {
        if (!abort.signal.aborted) setUnitsBusy(false);
      });
    return () => abort.abort();
  }, [full, selected, child, period, state, offset, initial]);
  const canEdit = data.role === "admin" || data.role === "parent";
  const locked =
    data.role === "parent" &&
    !!data.next_edit_at &&
    Date.parse(data.next_edit_at) > Date.now();
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await request(`${data.id}/contact`, {
        phone: String(form.get("phone") ?? ""),
        city: String(form.get("city") ?? ""),
      });
      setData(await request(data.id));
      setEditing(false);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function archive() {
    if (!archiving) return;
    setBusy(true);
    setError("");
    try {
      await request(`${data.id}/archive`, { child_id: archiving });
      setData(await request(data.id));
      setArchiving(null);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function changeChild(action: "unlink" | "child", input: unknown) {
    setBusy(true);
    setError("");
    try {
      await request(`${data.id}/${action}`, input);
      setData(await request(data.id));
      setUnlinking(null);
      setEditingChild(null);
      setStampChild("");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const editableChild = data.children.find((c) => c.id === editingChild);
  const stampChildren = data.children.filter((c) => !c.archived);
  const chosenStampChild =
    stampChildren.find((c) => c.id === stampChild)?.id ?? stampChildren[0]?.id;
  const stampRef = useRef<HTMLElement>(null);
  // Klick auf den Stempel einer Kinderkarte: Kind wählen und zur Karte.
  function showStamp(id: string) {
    setStampChild(id);
    const el = stampRef.current;
    if (!el) return;
    el.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "start",
    });
    el.classList.remove("is-flash");
    void el.offsetWidth;
    el.classList.add("is-flash");
  }
  const filters = (
    <>
      <select
        aria-label="Kind filtern"
        value={child}
        onChange={(e) => {
          setChild(e.target.value);
          setOffset(0);
        }}
      >
        <option value="">Alle Kinder</option>
        {data.children.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
        {(data.trial_children ?? []).map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} (Probetraining)
          </option>
        ))}
      </select>
      <select
        aria-label="Zeitraum filtern"
        value={period}
        onChange={(e) => {
          setPeriod(e.target.value);
          setOffset(0);
        }}
      >
        <option value="all">Gesamter Zeitraum</option>
        <option value="month">Aktueller Monat</option>
      </select>
      <select
        aria-label="Einheitenstatus filtern"
        value={state}
        onChange={(e) => {
          setState(e.target.value);
          setOffset(0);
        }}
      >
        <option value="all">Alle Einheiten</option>
        <option value="planned">Geplant</option>
        <option value="past">Vergangen</option>
      </select>
    </>
  );
  return (
    <div className="parent-profile">
      <nav className="profile-breadcrumb" aria-label="Profilnavigation">
        <Link href={data.role === "parent" ? "/" : base}>
          <ArrowLeft size={16} />
          {data.role === "parent" ? "Übersicht" : "Elternprofile"}
        </Link>
        <span>/</span>
        <Link href={data.role === "parent" ? "/profil" : `${base}/${data.id}`}>
          {data.name}
        </Link>
        {full && <span>/ Einheiten</span>}
      </nav>
      {!full && data.role === "admin" && (
        <DuplicateProfiles
          parentId={data.id}
          parentName={data.name}
          merged={async () => {
            try {
              setData(await request(data.id));
            } catch {}
            router.refresh();
          }}
        />
      )}
      {full ? (
        <>
          <div className="page-heading">
            <div>
              <h1>
                Alle Einheiten<span className="greeting-dot">.</span>
              </h1>
              <p>Die Trainingshistorie deiner Auswahl.</p>
            </div>
          </div>
          <div className="profile-filters">{filters}</div>
        </>
      ) : (
        <>
          {DESIGN_2026 ? (
            <FamilyHero
              data={data}
              status={status}
              childCount={childCount}
              canEdit={canEdit}
              locked={locked}
              onEdit={() => {
                setError("");
                setEditing(true);
              }}
              access={
                data.role !== "parent" ? (
                  <ProfileAccessStatus
                    access={data.portal_access}
                    parentId={data.role === "admin" ? data.id : undefined}
                  />
                ) : undefined
              }
            />
          ) : (
            <>
              <section className="panel profile-hero">
                <div className={`profile-avatar-ring ${status.tier}`}>
                  <span>
                    <UserRound size={38} />
                  </span>
                </div>
                <div className="profile-identity">
                  <div className="eyebrow">DEINE ACADEMY-FAMILIE</div>
                  <h1>{data.name}</h1>
                  {data.role !== "parent" && (
                    <ProfileAccessStatus access={data.portal_access} />
                  )}
                  <div className="profile-contacts">
                    <span>
                      <Mail size={15} />
                      {data.email}
                    </span>
                    <span>
                      <Phone size={15} />
                      {data.phone || "Telefon nicht hinterlegt"}
                    </span>
                    <span>
                      <MapPin size={15} />
                      {data.city || "Ort nicht hinterlegt"}
                    </span>
                    <span>
                      <Users size={15} />
                      {childCount} {childCount === 1 ? "Kind" : "Kinder"}
                    </span>
                  </div>
                </div>
                {canEdit && (
                  <div className="profile-edit">
                    <button
                      className="secondary-button"
                      disabled={locked}
                      onClick={() => {
                        setError("");
                        setEditing(true);
                      }}
                    >
                      Kontaktdaten bearbeiten
                    </button>
                    {locked && (
                      <small>
                        Erneut bearbeitbar ab{" "}
                        {formatDate(data.next_edit_at!, {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </small>
                    )}
                  </div>
                )}
              </section>
              {data.has_subscription_history !== false && (
                <section className={`panel profile-status ${status.tier}`}>
                  <div>
                    <span className="eyebrow">FAMILIENSTATUS</span>
                    <h2>{status.label}</h2>
                    <p>
                      {status.tier === "ultimate"
                        ? "Ultimativ Status erreicht"
                        : `Noch ${status.remaining} Monate bis ${status.next}`}
                    </p>
                  </div>
                  <div className="profile-progress-area">
                    <strong>
                      {status.tier === "ultimate"
                        ? `${data.months} Statusmonate`
                        : `${data.months} / ${status.target} Monate`}
                    </strong>
                    <div
                      className="profile-progress"
                      role="progressbar"
                      aria-label="Familienstatus"
                      aria-valuemin={0}
                      aria-valuemax={status.target}
                      aria-valuenow={Math.min(data.months, status.target)}
                    >
                      <span style={{ width: `${status.progress}%` }} />
                    </div>
                    {data.earned_months !== undefined && (
                      <p className="profile-muted">
                        {data.earned_months} aktive Abo-Monate
                        {data.deducted_months
                          ? ` − ${data.deducted_months} Monate Inaktivitätsabzug`
                          : " · kein Inaktivitätsabzug"}
                      </p>
                    )}
                    <small>{data.history_note}</small>
                  </div>
                </section>
              )}
            </>
          )}
          <div className="profile-section-heading">
            <div>
              <h2>Zugeordnete Kinder</h2>
              <p className="profile-muted">
                Training, Entwicklung und gemeinsame Zeit.
              </p>
            </div>
            <div className="segmented" aria-label="Trainingszeitraum">
              {(["month", "all"] as const).map((w) => (
                <button
                  key={w}
                  className={window === w ? "selected" : ""}
                  aria-pressed={window === w}
                  onClick={() => setWindow(w)}
                >
                  {w === "month" ? "Aktueller Monat" : "Gesamt"}
                </button>
              ))}
            </div>
            {cardCount > 1 && (
              <div className="profile-arrows">
                <button
                  className="icon-button"
                  aria-label="Vorherige Kinderkarte"
                  onClick={() =>
                    cards.current?.scrollBy({
                      left: -340,
                      behavior: matchMedia("(prefers-reduced-motion: reduce)")
                        .matches
                        ? "instant"
                        : "smooth",
                    })
                  }
                >
                  <ChevronLeft />
                </button>
                <button
                  className="icon-button"
                  aria-label="Nächste Kinderkarte"
                  onClick={() =>
                    cards.current?.scrollBy({
                      left: 340,
                      behavior: matchMedia("(prefers-reduced-motion: reduce)")
                        .matches
                        ? "instant"
                        : "smooth",
                    })
                  }
                >
                  <ChevronRight />
                </button>
              </div>
            )}
          </div>
          {!data.backfills_available && (
            <p role="status" className="profile-error">
              Nachträge sind derzeit nicht verfügbar. Trainingswerte können
              unvollständig sein.
            </p>
          )}
          <div
            className="profile-children"
            ref={cards}
            tabIndex={0}
            aria-label="Kinderkarten"
          >
            {regularChildren.map((c) => (
              <article
                className={`panel profile-child premium-child ${childCardTheme(c.products)}${data.role === "parent" ? "" : " is-linked"}`}
                key={c.id}
              >
                {data.role !== "parent" && (
                  <Link
                    href={`/${data.role === "admin" ? "admin" : "team"}/spieler/${c.id}`}
                    className="profile-child-card-link"
                    aria-label={`Spielerprofil von ${c.name} öffnen`}
                    prefetch={false}
                  />
                )}
                <div className="profile-child-head">
                  <span className="child-avatar">
                    {childInitials(c.first_name, c.last_name)}
                  </span>
                  <div>
                    <h3>{c.name}</h3>
                    <small>{c.age}</small>
                  </div>
                  {c.archived && <Badge>Archiviert</Badge>}
                  {!c.archived && !full && (
                    <button
                      type="button"
                      className="profile-child-stamp-link"
                      onClick={() => showStamp(c.id)}
                      aria-label={`Stempelkarte von ${c.name} anzeigen`}
                      title="Stempelkarte anzeigen"
                    >
                      <Stamp size={18} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <p className="profile-product">
                  {c.products.join(" · ") || "Kein aktuelles Abo"}
                </p>
                <p className="profile-muted">
                  Mitglied seit {c.since ? formatDate(c.since) : "–"} ·{" "}
                  {c.months} Monate
                </p>
                <div className="profile-metrics">
                  <div>
                    <strong>{c.stats[window].count}</strong>
                    <span>Trainingseinheiten</span>
                  </div>
                  <div>
                    <strong>{durationLabel(c.stats[window].minutes)}</strong>
                    <span>Trainingszeit</span>
                  </div>
                  <div>
                    <strong>{c.camps ?? "–"}</strong>
                    <span>Besuchte Camps · gesamt</span>
                  </div>
                </div>
                {(data.role === "admin" ||
                  (data.role === "parent" && !c.archived)) && (
                  <div className="profile-child-actions">
                    <button
                      className="child-edit-button"
                      onClick={() => {
                        setError("");
                        setEditingChild(c.id);
                      }}
                    >
                      Angaben des Kindes bearbeiten
                    </button>
                    {data.role === "admin" && (
                      <div>
                        {!c.archived && (
                          <button
                            className="profile-archive"
                            onClick={() => {
                              setError("");
                              setArchiving(c.id);
                            }}
                          >
                            Kind archivieren
                          </button>
                        )}
                        <button
                          className="profile-archive"
                          onClick={() => {
                            setError("");
                            setUnlinking(c.id);
                          }}
                        >
                          Kind vom Elternteil lösen
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            ))}
            {trialChildren.map((c) => (
              <article
                className="panel profile-child premium-child trial"
                key={c.id}
              >
                <div className="profile-child-head">
                  <span className="child-avatar">
                    {childInitials(c.first_name, c.last_name)}
                  </span>
                  <div>
                    <h3>{c.name}</h3>
                    <small>{c.age}</small>
                  </div>
                </div>
                <p className="profile-product">Probetraining</p>
                <Badge>
                  {c.confirmed
                    ? "Teilnahme bestätigt"
                    : ({
                        new: "Anfrage eingegangen",
                        contacted: "Kontakt aufgenommen",
                        planned: "Termin geplant",
                        attended: "Teilgenommen",
                        closed: "Abgeschlossen",
                      }[c.status] ?? "Anfrage eingegangen")}
                </Badge>
                <p className="profile-muted">
                  Termine und persönliches Feedback findest du im
                  Probetraining-Bereich.
                </p>
                <div className="profile-child-actions">
                  <Link
                    className="child-edit-button"
                    href={
                      data.role === "parent"
                        ? "/probetraining/willkommen"
                        : `/${data.role === "admin" ? "admin" : "team"}/probetraining?request=${c.request_id}`
                    }
                  >
                    Probetraining öffnen →
                  </Link>
                </div>
              </article>
            ))}
            {!cardCount && <p>Noch keine Kinder zugeordnet.</p>}
          </div>
          {!data.camps_available && (
            <p className="profile-muted">
              Camp-Teilnahmedaten sind derzeit nicht verfügbar.
            </p>
          )}
          {data.role === "parent" && <GiftAccountOverview compact />}
          {data.role === "admin" && (
            <section className="panel profile-finances">
              <div className="profile-section-heading">
                <div>
                  <h2>Finanzübersicht</h2>
                  <p className="profile-muted">
                    Erfolgreiche Stripe-Zahlungen abzüglich Erstattungen.
                  </p>
                </div>
                <button
                  className="secondary-button"
                  disabled={financeBusy}
                  onClick={() => setFinanceAttempt((n) => n + 1)}
                >
                  {financeBusy
                    ? "Wird geladen …"
                    : finance
                      ? "Aktualisieren"
                      : "Erneut versuchen"}
                </button>
              </div>
              {financeError && (
                <p role="alert" className="profile-error">
                  {financeError}
                </p>
              )}
              {finance && (
                <>
                  <div className="profile-finance-toolbar">
                    <div className="segmented">
                      {(["month", "all"] as const).map((w) => (
                        <button
                          key={w}
                          className={financeWindow === w ? "selected" : ""}
                          onClick={() => setFinanceWindow(w)}
                        >
                          {w === "month" ? "Aktueller Monat" : "Gesamt"}
                        </button>
                      ))}
                      <button
                        className={
                          financeWindow === "payments" ? "selected" : ""
                        }
                        onClick={() => setFinanceWindow("payments")}
                      >
                        Stripe-Zahlungen
                      </button>
                    </div>
                    <ProfileSubscriptionStatus data={finance.subscriptions} />
                  </div>
                  {!finance.complete && (
                    <p className="profile-error">
                      Daten unvollständig – keine verlässlichen Gesamtsummen
                      verfügbar.
                    </p>
                  )}
                  {financeWindow === "payments" && (
                    <ProfileStripePayments data={finance} money={money} />
                  )}
                  {financeWindow !== "payments" &&
                    finance.complete &&
                    finance.currencies.map((c) => (
                      <div className="profile-money" key={c.currency}>
                        <div>
                          <span>Aboausgaben</span>
                          <strong>
                            {c[financeWindow === "month" ? "month" : "all"]
                              .subscriptions === null
                              ? "Zuordnung offen"
                              : money(
                                  c[financeWindow === "month" ? "month" : "all"]
                                    .subscriptions!,
                                  c.currency,
                                )}
                          </strong>
                        </div>
                        <div>
                          <span>Gesamtausgaben</span>
                          <strong>
                            {money(
                              c[financeWindow === "month" ? "month" : "all"]
                                .total,
                              c.currency,
                            )}
                          </strong>
                        </div>
                      </div>
                    ))}
                  {financeWindow !== "payments" &&
                    finance.complete &&
                    !finance.currencies.length && (
                      <p>Keine vereinnahmten Stripe-Zahlungen gefunden.</p>
                    )}
                  {finance.notes.map((n) => (
                    <p key={n} className="profile-muted">
                      {n}
                    </p>
                  ))}
                  <small>
                    Stand{" "}
                    {formatDate(finance.checked_at, {
                      day: "2-digit",
                      month: "2-digit",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}{" "}
                    · Erstattungen zählen im Monat der Erstattung.
                  </small>
                </>
              )}
            </section>
          )}
        </>
      )}
      <div className={full ? "panel profile-units" : "profile-calendar-layout"}>
        {!full && (
          <div>
            <MonthCalendar
              month={data.month}
              selected={selected}
              today={calendarDate()}
              counts={
                new Map(
                  Object.entries(data.calendar).map(([d, c]) => [
                    d,
                    c.attended + c.planned,
                  ]),
                )
              }
              markers={data.calendar}
              select={(d) => setSelected(selected === d ? "" : d)}
            />
            <p className="profile-calendar-legend">
              <span>● Teilgenommen</span>
              <span>● Geplant</span>
            </p>
          </div>
        )}
        <section className={full ? "" : "panel profile-units"}>
          <div className="profile-section-heading">
            <h2>
              Einheiten
              {selected ? ` · ${formatDate(`${selected}T12:00:00Z`)}` : ""}
            </h2>
            {selected && (
              <button
                className="secondary-button"
                onClick={() => setSelected("")}
              >
                Datum zurücksetzen
              </button>
            )}
          </div>
          {unitsError ? (
            <p role="alert" className="profile-error">
              {unitsError}
            </p>
          ) : unitsBusy ? (
            <p role="status">Einheiten werden geladen …</p>
          ) : (
            <UnitRows units={units} />
          )}
          <div className="profile-actions">
            {full ? (
              <>
                <button
                  className="secondary-button"
                  disabled={!offset || unitsBusy}
                  onClick={() => setOffset(Math.max(0, offset - 25))}
                >
                  Zurück
                </button>
                <span>Seite {Math.floor(offset / 25) + 1}</span>
                <button
                  className="secondary-button"
                  disabled={!more || unitsBusy}
                  onClick={() => setOffset(offset + 25)}
                >
                  Weiter
                </button>
              </>
            ) : (
              <Link
                className="secondary-button"
                href={`${data.role === "parent" ? "/profil" : `${base}/${data.id}`}/einheiten`}
              >
                Alle Einheiten <ArrowRight size={16} />
              </Link>
            )}
          </div>
        </section>
      </div>
      {!full && chosenStampChild && (
        <StampCardInline
          ref={stampRef}
          kids={stampChildren.map((c) => ({ id: c.id, name: c.name }))}
          childId={chosenStampChild}
          onChildChange={setStampChild}
          fullHref={
            data.role === "parent"
              ? "/stempelkarte"
              : data.role === "admin"
                ? "/admin/stempelkarten"
                : "/team/stempelkarten"
          }
          className="profile-stamp-picker"
        />
      )}
      {editableChild && (
        <Modal
          title="Angaben des Kindes bearbeiten"
          close={() => {
            if (!busy) setEditingChild(null);
          }}
        >
          <form
            className="profile-form"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              void changeChild("child", {
                child_id: editableChild.id,
                first_name: String(form.get("first_name")),
                last_name: String(form.get("last_name")),
                birth_year: form.get("birth_year")
                  ? Number(form.get("birth_year"))
                  : null,
                team: String(form.get("team")),
                gender: form.get("gender") || null,
                club: String(form.get("club") ?? ""),
                position: String(form.get("position") ?? ""),
                strong_foot: form.get("strong_foot") || null,
                height_cm: form.get("height_cm")
                  ? Number(form.get("height_cm"))
                  : null,
                development_goals: String(form.get("development_goals") ?? ""),
              });
            }}
          >
            <p className="profile-muted">
              Diese Angaben werden direkt im Kinderprofil gespeichert und gelten
              auch in den anderen Ansichten.
            </p>
            <label>
              Vorname
              <input
                name="first_name"
                required
                maxLength={100}
                defaultValue={editableChild.first_name}
              />
            </label>
            <label>
              Nachname
              <input
                name="last_name"
                required
                maxLength={100}
                defaultValue={editableChild.last_name}
              />
            </label>
            <label>
              Geburtsjahr
              <input
                name="birth_year"
                type="number"
                min={1990}
                max={2100}
                defaultValue={editableChild.birth_year ?? ""}
              />
            </label>
            <label>
              Altersklasse
              <input
                name="team"
                maxLength={40}
                defaultValue={editableChild.team}
              />
            </label>
            <p className="profile-muted">
              Die folgenden Angaben sind freiwillig und können jederzeit wieder
              entfernt werden.
            </p>
            <label>
              Geschlecht (optional)
              <select name="gender" defaultValue={editableChild.gender ?? ""}>
                <option value="">Keine Angabe</option>
                <option value="männlich">Männlich</option>
                <option value="weiblich">Weiblich</option>
                <option value="divers">Divers</option>
              </select>
            </label>
            <label>
              Verein (optional)
              <input
                name="club"
                maxLength={120}
                defaultValue={editableChild.club ?? ""}
              />
            </label>
            <label>
              Position (optional)
              <input
                name="position"
                maxLength={80}
                placeholder="z. B. Mittelfeld oder Torwart"
                defaultValue={editableChild.position ?? ""}
              />
            </label>
            <label>
              Starker Fuß (optional)
              <select
                name="strong_foot"
                defaultValue={editableChild.strong_foot ?? ""}
              >
                <option value="">Keine Angabe</option>
                <option value="rechts">Rechts</option>
                <option value="links">Links</option>
                <option value="beidfüßig">Beidfüßig</option>
              </select>
            </label>
            <label>
              Größe in cm (optional)
              <input
                name="height_cm"
                type="number"
                min={50}
                max={250}
                step={1}
                defaultValue={editableChild.height_cm ?? ""}
              />
            </label>
            <label>
              Entwicklungsziele (optional)
              <textarea
                name="development_goals"
                rows={4}
                maxLength={2000}
                placeholder="Was möchte dein Kind im Training verbessern?"
                defaultValue={editableChild.development_goals ?? ""}
              />
            </label>
            {error && (
              <p role="alert" className="profile-error">
                {error}
              </p>
            )}
            <button className="primary-button" disabled={busy}>
              {busy ? "Wird gespeichert …" : "Änderungen speichern"}
            </button>
          </form>
        </Modal>
      )}
      {unlinking && (
        <Modal
          title="Kind vom Elternteil lösen"
          close={() => {
            if (!busy) setUnlinking(null);
          }}
        >
          <p>
            Sind Sie sicher, dass Sie{" "}
            <strong>
              {data.children.find((c) => c.id === unlinking)?.name}
            </strong>{" "}
            vom Elternteil <strong>{data.name}</strong> lösen möchten?
          </p>
          <p>
            Dieser Elternteil verliert den Zugriff auf das Kind. Das
            Kinderprofil und seine Historie bleiben erhalten. Das Kind kann
            anschließend neu verknüpft werden. Abos und Buchungen werden nicht
            gekündigt.
          </p>
          {error && (
            <p role="alert" className="profile-error">
              {error}
            </p>
          )}
          <div className="profile-actions">
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() => setUnlinking(null)}
            >
              Abbrechen
            </button>
            <button
              className="danger-button"
              disabled={busy}
              onClick={() =>
                void changeChild("unlink", { child_id: unlinking })
              }
            >
              {busy ? "Wird gelöst …" : "Verknüpfung lösen"}
            </button>
          </div>
        </Modal>
      )}
      {editing && (
        <Modal
          title="Kontaktdaten bearbeiten"
          close={() => {
            if (!busy) setEditing(false);
          }}
        >
          <form onSubmit={save} className="profile-form">
            <p className="profile-muted">
              E-Mail: {data.email} · unveränderbar
            </p>
            <label>
              Telefonnummer
              <input
                name="phone"
                type="tel"
                maxLength={50}
                defaultValue={data.phone ?? ""}
              />
            </label>
            <label>
              Ort
              <input
                name="city"
                maxLength={120}
                defaultValue={data.city ?? ""}
              />
            </label>
            {data.role === "parent" && (
              <p>Änderungen sind einmal innerhalb von sieben Tagen möglich.</p>
            )}
            {error && (
              <p role="alert" className="profile-error">
                {error}
              </p>
            )}
            <button className="primary-button" disabled={busy}>
              {busy ? "Wird gespeichert …" : "Speichern"}
            </button>
          </form>
        </Modal>
      )}
      {archiving && (
        <Modal
          title="Kind archivieren"
          close={() => {
            if (!busy) setArchiving(null);
          }}
        >
          <p>
            <strong>
              {data.children.find((c) => c.id === archiving)?.name}
            </strong>{" "}
            wirklich archivieren?
          </p>
          <p>
            Das Kind wird aus aktiven Ansichten ausgeblendet. Abos, bestehende
            Termine und Campbuchungen werden dadurch nicht gekündigt oder
            storniert. Historie und Zuordnung bleiben erhalten.
          </p>
          {error && (
            <p role="alert" className="profile-error">
              {error}
            </p>
          )}
          <div className="profile-actions">
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() => setArchiving(null)}
            >
              Abbrechen
            </button>
            <button className="danger-button" disabled={busy} onClick={archive}>
              Archivieren
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
