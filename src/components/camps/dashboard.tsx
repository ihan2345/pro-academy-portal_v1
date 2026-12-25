"use client";
import {
  CampBookingOptionFields,
  CampBookingOptionEditor,
} from "./booking-option-editor";
import type { BookingOption } from "@/lib/camps/booking-option";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, Plus, RefreshCw, Users } from "lucide-react";
import { Temporal } from "@js-temporal/polyfill";
import {
  type Camp,
  type Offer,
  maximumSeats,
  money,
  childBookingStatus,
  campRegistrationClosedReason,
  campEditState,
} from "@/lib/camps/domain";
import { CampError, campApi, date } from "./shared";
import { CampDiscountCopy } from "./discount-copy";
import { CampBenefitsEditor } from "./benefits-editor";
import { CampOverview } from "./overview";
import { CampArchive, CampManagementActions } from "./management";
import { BookingStatusButton } from "./booking-status";
import { StripeReview } from "./stripe-review";
import { FreeCampReview } from "./free-review";
import { DESIGN_2026 } from "@/design-2026/flag";
import { CampHead } from "@/design-2026/camp-head";
import { CampChips } from "@/design-2026/camp-chips";
import { loadCached, useCached } from "@/design-2026/swr";
type Booking = {
  id: string;
  camp_id: string;
  player_id: string;
  parent_data?: { name: string; email: string; phone: string };
  child_data: {
    first_name: string;
    last_name: string;
    birth_date?: string;
    age_at_booking?: number;
    age_recorded_on?: string;
    gender: string;
    clothing_size: string;
  };
  status: string;
  attendance_status?: string;
  customer_group?: string;
  paid_amount: number;
  review_reason?: string;
  invitation_requested_at?: string;
};
type Report = {
  booking_id: string;
  content: string;
  visible_to_parent?: boolean;
  updated_at: string;
};
type Data = {
  role: string;
  local_stripe_review?: boolean;
  locations: { id: string; name: string; address: string | null }[];
  camps: (Camp & { occupied?: number })[];
  bookings: Booking[];
  offers: Offer[];
  plans: {
    id: string;
    name: string;
    generation: string;
    billing_interval: string;
    camp_benefit_percent: number | null;
  }[];
  reports: Report[];
  children: {
    id: string;
    first_name: string;
    last_name: string;
    percent: number;
  }[];
};
const statusLabel: Record<string, string> = {
  draft: "In Vorbereitung",
  open: "Anmeldung offen",
  closed: "Anmeldung geschlossen",
  archived: "Archiviert",
  paid: "Gebucht",
  review: "Klärung erforderlich",
  cancelled: "Teilnahme entfernt",
  refunded: "Erstattet",
};
function berlin(value: string) {
  return Temporal.PlainDateTime.from(value)
    .toZonedDateTime("Europe/Berlin", { disambiguation: "reject" })
    .toInstant()
    .toString();
}
export function NewCamp({
  saved,
  locations,
  camp,
  offers = [],
}: {
  camp?: Camp;
  offers?: Offer[];
  saved: () => void;
  locations: Data["locations"];
}) {
  const [bookingOption, setBookingOption] = useState<BookingOption | null>(
    camp?.booking_option ?? null,
  );
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [id] = useState(() => camp?.id ?? crypto.randomUUID()),
    [days, setDays] = useState(() =>
      camp
        ? camp.days.map((d) => {
            const start = Temporal.Instant.from(d.starts_at).toZonedDateTimeISO(
              "Europe/Berlin",
            );
            const end = Temporal.Instant.from(d.ends_at).toZonedDateTimeISO(
              "Europe/Berlin",
            );
            return {
              date: start.toPlainDate().toString(),
              start: start.toPlainTime().toString({ smallestUnit: "minute" }),
              end: end.toPlainTime().toString({ smallestUnit: "minute" }),
            };
          })
        : [{ date: "", start: "09:00", end: "15:00" }],
    ),
    [link, setLink] = useState("");
  return (
    <form
      className="camp-panel camp-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setError("");
        setBusy(true);
        try {
          const f = new FormData(e.currentTarget),
            early = f.get("early_until") as string;
          const body = {
            id,
            booking_option: bookingOption,
            member_benefits_enabled:
              f.get("member_benefits_enabled") === "true",
            title: f.get("title"),
            ...(camp
              ? {
                  location: f.get("location"),
                  expected_state: JSON.stringify(campEditState(camp)),
                }
              : { location_id: f.get("location_id") }),
            description: f.get("description"),
            capacity: Number(f.get("capacity")),
            buffer_percent: Number(f.get("buffer")),
            min_age: Number(f.get("min_age")),
            max_age: Number(f.get("max_age")),
            status: f.get("status"),
            days: days.map((d, i) => ({
              starts_at: berlin(
                `${f.get("day-date-" + i)}T${f.get("day-start-" + i)}`,
              ),
              ends_at: berlin(
                `${f.get("day-date-" + i)}T${f.get("day-end-" + i)}`,
              ),
            })),
            early_bird_until: early ? berlin(early) : null,
            main_amount: f.get("amount")
              ? Math.round(Number(f.get("amount")) * 100)
              : undefined,
            early_amount:
              early && f.get("early_amount")
                ? Math.round(Number(f.get("early_amount")) * 100)
                : undefined,
          };
          const result = await campApi(camp ? "update" : "save", body);
          if (result.url) setLink(result.url);
          saved();
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2>{camp ? "Camp bearbeiten" : "Neues Camp"}</h2>
      <p>
        {camp
          ? "Passe die Angaben dieses Camps an und speichere die Änderungen."
          : "Lege Termine, Plätze und Preise fest. Nach dem Speichern erhältst du den Buchungslink für dein Camp."}
      </p>
      <div className="camp-grid">
        <label>
          Campname
          <input name="title" required defaultValue={camp?.title} />
        </label>
        <label>
          Ort / Adresse
          {camp ? (
            <input name="location" required defaultValue={camp.location} />
          ) : (
            <select
              name="location_id"
              required
              defaultValue=""
              disabled={!locations.length}
            >
              <option value="" disabled>
                Standort auswählen
              </option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                  {location.address ? ` · ${location.address}` : ""}
                </option>
              ))}
            </select>
          )}
          {!camp && !locations.length && (
            <span>Es ist noch kein aktiver Standort hinterlegt.</span>
          )}
        </label>
        <label>
          Reguläre Plätze
          <input
            type="number"
            name="capacity"
            defaultValue={camp?.capacity ?? 30}
            min="1"
            required
          />
        </label>
        <label>
          Zusätzlicher Puffer in %
          <input
            type="number"
            name="buffer"
            defaultValue={camp?.buffer_percent ?? 10}
            min="0"
            max="20"
            required
          />
        </label>
        <label>
          Mindestalter
          <input
            type="number"
            name="min_age"
            defaultValue={camp?.min_age ?? 6}
            required
          />
        </label>
        <label>
          Höchstalter
          <input
            type="number"
            name="max_age"
            defaultValue={camp?.max_age ?? 16}
            required
          />
        </label>
        <label>
          Gelten Abo-Vorteile?
          <select
            name="member_benefits_enabled"
            defaultValue={String(camp?.member_benefits_enabled === true)}
          >
            <option value="false">Nein</option>
            <option value="true">Ja</option>
          </select>
        </label>
        <label>
          Normalpreis in €
          <input
            type="number"
            name="amount"
            min="0.50"
            step="0.01"
            disabled={!!camp}
            defaultValue={
              offers.find((o) => o.kind === "main")
                ? offers.find((o) => o.kind === "main")!.amount / 100
                : undefined
            }
          />
        </label>
        <label>
          Frühbucherpreis in €
          <input
            type="number"
            name="early_amount"
            min="0.50"
            step="0.01"
            disabled={!!camp}
            defaultValue={
              offers.find((o) => o.kind === "early")
                ? offers.find((o) => o.kind === "early")!.amount / 100
                : undefined
            }
          />
        </label>
        <label>
          Frühbucher bis
          <input
            type="datetime-local"
            name="early_until"
            defaultValue={
              camp?.early_bird_until
                ? Temporal.Instant.from(camp.early_bird_until)
                    .toZonedDateTimeISO("Europe/Berlin")
                    .toPlainDateTime()
                    .toString({ smallestUnit: "minute" })
                : ""
            }
          />
        </label>
        <label>
          Anmeldestatus
          <select name="status" defaultValue={camp?.status ?? "draft"}>
            <option value="draft">In Vorbereitung</option>
            <option value="open">Anmeldung offen</option>
            {camp && (
              <>
                <option value="closed">Anmeldung geschlossen</option>
                <option value="archived">Archiviert</option>
              </>
            )}
          </select>
        </label>
      </div>
      <label>
        Beschreibung
        <textarea
          name="description"
          rows={3}
          defaultValue={camp?.description}
        />
      </label>
      {camp && (
        <p className="camp-muted">
          Bestehende Zahlungsangebote und bereits gebuchte Preise bleiben
          unverändert. Änderungen an Terminen versenden keine automatische
          Änderungsnachricht.
        </p>
      )}
      <CampBookingOptionFields
        value={bookingOption}
        onChange={setBookingOption}
        disabled={busy}
      />
      <h3>Trainingstage · deutsche Ortszeit</h3>
      {days.map((d, i) => (
        <div className="camp-grid" key={i}>
          <label>
            Tag {i + 1}
            <input
              name={"day-date-" + i}
              type="date"
              required
              value={d.date}
              onInput={(e) =>
                setDays(
                  days.map((x, j) =>
                    j === i ? { ...x, date: e.currentTarget.value } : x,
                  ),
                )
              }
              onChange={(e) =>
                setDays(
                  days.map((x, j) =>
                    j === i ? { ...x, date: e.target.value } : x,
                  ),
                )
              }
            />
          </label>
          <label>
            Beginn
            <input
              name={"day-start-" + i}
              type="time"
              required
              value={d.start}
              onChange={(e) =>
                setDays(
                  days.map((x, j) =>
                    j === i ? { ...x, start: e.target.value } : x,
                  ),
                )
              }
            />
          </label>
          <label>
            Ende
            <input
              name={"day-end-" + i}
              type="time"
              required
              value={d.end}
              onChange={(e) =>
                setDays(
                  days.map((x, j) =>
                    j === i ? { ...x, end: e.target.value } : x,
                  ),
                )
              }
            />
          </label>
          {days.length > 1 && (
            <button
              type="button"
              className="text-button"
              onClick={() => setDays(days.filter((_, j) => j !== i))}
            >
              Tag entfernen
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        className="secondary-button"
        onClick={() =>
          setDays([...days, { date: "", start: "09:00", end: "15:00" }])
        }
      >
        Trainingstag hinzufügen
      </button>
      <CampError message={error} />
      <button
        className="primary-button"
        disabled={busy || (!camp && !locations.length)}
      >
        {busy
          ? "Wird gespeichert …"
          : camp
            ? "Änderungen speichern"
            : "Camp speichern"}
      </button>
      {link && (
        <div className="camp-success">
          <p>Camp gespeichert. Dein Formularlink:</p>
          <Link href={link}>{link}</Link>
          <button
            type="button"
            className="text-button"
            onClick={() => navigator.clipboard.writeText(link)}
          >
            Link kopieren
          </button>
        </div>
      )}
    </form>
  );
}
export function CampEditButton({
  camp,
  offers,
  locations,
  saved,
}: {
  camp: Camp;
  offers: Offer[];
  locations: Data["locations"];
  saved: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <section className="camp-details">
      <button
        type="button"
        className="secondary-button"
        aria-expanded={editing}
        onClick={() => setEditing(!editing)}
      >
        {editing ? "Bearbeitung schließen" : "Camp bearbeiten"}
      </button>
      {editing && (
        <NewCamp
          key={camp.id}
          camp={camp}
          offers={offers.filter((o) => o.camp_id === camp.id)}
          locations={locations}
          saved={() => {
            void saved().then(() => setEditing(false));
          }}
        />
      )}
    </section>
  );
}
export function CampDashboard({
  loginHref = "/login",
  campId = "",
  view = "overview",
}: {
  loginHref?: string;
  campId?: string;
  view?: "overview" | "mitglieder" | "pruefung";
}) {
  const router = useRouter();
  const selected = campId;
  // Zwischenspeicher (stale-while-revalidate): Beim Wechsel zwischen Camps
  // (Chips) und der Übersicht stehen die zuletzt geladenen Zahlen sofort da,
  // frische Werte kommen still im Hintergrund.
  const cached = useCached<Data>("camp:dashboard", () => campApi("dashboard"), {
    maxAge: Infinity,
  });
  const data = cached.data ?? null;
  const [player, setPlayer] = useState(""),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [creating, setCreating] = useState(false),
    [showRemoved, setShowRemoved] = useState(false),
    [busy, setBusy] = useState(false),
    [readiness, setReadiness] = useState<{
      checks: { name: string; status: string; detail: string }[];
    } | null>(null);
  // Nach Änderungen immer frisch laden, beim Öffnen an eine laufende Ladung
  // anhängen.
  async function load(force = true) {
    setError("");
    try {
      await loadCached<Data>("camp:dashboard", () => campApi("dashboard"), {
        force,
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function action(path: string, body: unknown) {
    setBusy(true);
    setError("");
    try {
      const r = await campApi(path, body);
      setMessage(
        path === "reconcile"
          ? `${r.checked} Zahlungen geprüft.${r.errors.length ? " " + r.errors.join(" ") : ""}`
          : (r.message ?? "Gespeichert."),
      );
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const team = data?.role === "admin" || data?.role === "staff",
    camp = data?.camps.find((c) => c.id === selected),
    bookings = data?.bookings.filter((b) => b.camp_id === selected) ?? [],
    paid = bookings.filter((b) => b.status === "paid"),
    allChildrenBooked =
      !!data?.children.length &&
      data.children.every((c) => childBookingStatus(bookings, c.id)),
    visibleMembers = bookings.filter(
      (b) =>
        (b.status === "paid" ||
          (data?.role === "admin" &&
            showRemoved &&
            b.status === "cancelled")) &&
        (!player || b.player_id === player),
    );
  return (
    <div className="camp-dashboard">
      {campId && (
        <Link className="camp-back-link" href="/camps">
          ← Alle Camps
        </Link>
      )}
      {DESIGN_2026 && !campId ? (
        <CampHead
          team={team}
          camps={data?.camps ?? []}
          bookings={data?.bookings ?? []}
          actions={
            team && (
              <button
                className="d26-btn is-primary"
                onClick={() => setCreating(!creating)}
              >
                <Plus size={17} />
                {creating ? "Formular schließen" : "Camp erstellen"}
              </button>
            )
          }
        />
      ) : (
        <div className="page-heading">
          <div>
            <div className="camp-eyebrow">GEMEINSAM AUF DEN PLATZ</div>
            <h1>
              {camp?.title ?? "Camps"}
              <span className="greeting-dot">.</span>
            </h1>
            <p>
              {team
                ? "Planung, Buchungen und Berichte an einem Ort."
                : "Deine Camp-Termine, Buchungen und Vorteile."}
            </p>
          </div>
          {team && (
            <button
              className="primary-button"
              onClick={() => setCreating(!creating)}
            >
              <Plus size={17} />
              {creating ? "Formular schließen" : "Camp erstellen"}
            </button>
          )}
        </div>
      )}
      <CampError message={error} />
      {message && (
        <p role="status" className="camp-success">
          {message}
        </p>
      )}
      {creating && data && (
        <NewCamp locations={data.locations} saved={() => void load()} />
      )}
      {!data ? (
        <p role="status">
          {error ? (
            <Link href={loginHref}>Zum Kundenzugang</Link>
          ) : (
            "Camps werden geladen …"
          )}
        </p>
      ) : (
        <>
          {!data.camps.length && (
            <section className="camp-panel">
              <h2>Noch kein Camp angelegt</h2>
              <p>
                {team
                  ? "Lege dein erstes Camp mit Terminen, Preisen und Buchungslink an."
                  : "Hier erscheinen kommende Camps und deine Buchungen."}
              </p>
            </section>
          )}
          {!campId && !!data.camps.length && (
            <CampOverview camps={data.camps} offers={data.offers ?? []} />
          )}
          {!!campId && !!data.camps.length && DESIGN_2026 && (
            <CampChips
              camps={data.camps}
              selected={selected}
              statusLabel={statusLabel}
            />
          )}
          {!!campId && !!data.camps.length && !DESIGN_2026 && (
            <label className="camp-select">
              Camp auswählen
              <select
                value={selected}
                onChange={(e) => {
                  router.push(`/camps/${e.target.value}`);
                }}
              >
                <option value="" disabled>
                  Camp auswählen
                </option>
                <optgroup label="Camps">
                  {data.camps
                    .filter((c) => c.status !== "archived")
                    .map((c) => (
                      <option value={c.id} key={c.id}>
                        {c.title} ·{" "}
                        {new Date(c.days[0].starts_at) < new Date()
                          ? "Vergangen"
                          : statusLabel[c.status]}
                      </option>
                    ))}
                </optgroup>
                {!!data.camps.some((c) => c.status === "archived") && (
                  <optgroup label="Archivierte Camps">
                    {data.camps
                      .filter((c) => c.status === "archived")
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title} · Archiviert
                        </option>
                      ))}
                  </optgroup>
                )}
              </select>
            </label>
          )}
          {camp && (
            <>
              <nav
                className="camp-actions camp-navigation"
                aria-label="Camp-Bereiche"
              >
                <Link
                  className="secondary-button"
                  href={`/camps/${camp.id}`}
                  aria-current={view === "overview" ? "page" : undefined}
                >
                  Übersicht
                </Link>
                {team && (
                  <Link
                    className="secondary-button"
                    href={`/camps/${camp.id}/mitglieder`}
                    aria-current={view === "mitglieder" ? "page" : undefined}
                  >
                    <Users size={17} aria-hidden="true" />
                    Mitglieder ({paid.length})
                  </Link>
                )}
                {team && data.local_stripe_review && (
                  <Link
                    className="secondary-button"
                    href={`/camps/${camp.id}/pruefung`}
                    aria-current={view === "pruefung" ? "page" : undefined}
                  >
                    Kinder zur Prüfung / Angaben ergänzen
                  </Link>
                )}
              </nav>
              {view === "pruefung" && data.role === "admin" && (
                <FreeCampReview
                  campId={camp.id}
                  onApproved={() => void load()}
                />
              )}
              {view === "pruefung" &&
                (team && data.local_stripe_review ? (
                  <StripeReview
                    campId={camp.id}
                    onImported={() => void load()}
                  />
                ) : (
                  <CampError message="Die Prüfung ist für diesen Zugang nicht verfügbar." />
                ))}
              {view === "mitglieder" && !team && (
                <CampError message="Die Mitgliederübersicht ist nur für das Academy-Team verfügbar." />
              )}
              {view === "overview" && (
                <>
                  <section className="camp-panel">
                    <div className="camp-actions">
                      <h2>{camp.title}</h2>
                      <span className="badge">{statusLabel[camp.status]}</span>
                      {camp.sold_out_at && (
                        <span className="badge camp-sold-out-badge">
                          Ausverkauft
                        </span>
                      )}
                    </div>
                    <p>{camp.location}</p>
                    <p>{camp.description}</p>
                    {camp.days.map((d, i) => (
                      <p key={i}>
                        Tag {i + 1}: {date(d.starts_at)} – {date(d.ends_at)}
                      </p>
                    ))}
                    {team ? (
                      <>
                        <div className="camp-metrics">
                          <div>
                            <b>
                              {camp.occupied ?? paid.length} /{" "}
                              {maximumSeats(camp)}
                            </b>
                            <span>Belegt / inkl. Puffer</span>
                          </div>
                          <div>
                            <b>
                              {Math.round(
                                ((camp.occupied ?? paid.length) /
                                  maximumSeats(camp)) *
                                  100,
                              )}{" "}
                              %
                            </b>
                            <span>Belegung</span>
                          </div>
                          {[
                            ["subscriber", "Aktives Abo"],
                            ["none", "Ohne Abo"],
                            ["new", "Neukunde"],
                          ].map(([g, label]) => (
                            <div key={g}>
                              <b>
                                {
                                  paid.filter((b) => b.customer_group === g)
                                    .length
                                }
                              </b>
                              <span>{label}</span>
                            </div>
                          ))}
                          {DESIGN_2026 &&
                            (camp.occupied ?? paid.length) > paid.length && (
                              <div>
                                <b>
                                  {(camp.occupied ?? paid.length) - paid.length}
                                </b>
                                <span>In Prüfung</span>
                              </div>
                            )}
                        </div>
                        <p className="camp-muted">
                          {camp.capacity} reguläre Plätze +{" "}
                          {maximumSeats(camp) - camp.capacity} zusätzliche
                          Plätze als Puffer. Ein Platz ist nach erfolgreicher
                          Zahlung gebucht.
                        </p>
                        <CampEditButton
                          camp={camp}
                          offers={data.offers}
                          locations={data.locations}
                          saved={async () => {
                            await load();
                            setMessage("Camp-Einstellungen gespeichert.");
                          }}
                        />
                        <CampBookingOptionEditor
                          key={`${camp.id}:${camp.booking_option_version ?? 0}`}
                          camp={camp}
                          onChanged={async () => {
                            await load();
                            setMessage(
                              "Buchungsoption gespeichert. Shop und Camp-Buchungslink übernehmen die Einstellung automatisch.",
                            );
                          }}
                        />
                        <CampManagementActions
                          camp={camp}
                          admin={data.role === "admin"}
                          linked={
                            data.offers.some((o) => o.camp_id === camp.id) ||
                            bookings.length > 0
                          }
                          onChanged={async (deleted) => {
                            await load();
                            setMessage(
                              deleted
                                ? "Camp-Entwurf gelöscht."
                                : camp.status === "archived"
                                  ? "Camp aus dem Archiv geholt. Die Anmeldung bleibt geschlossen."
                                  : "Camp archiviert. Buchungen bleiben erhalten.",
                            );
                            if (deleted) router.replace("/camps");
                          }}
                        />
                        <details className="camp-details">
                          <summary>Buchungslink & Verwaltung</summary>
                          <div className="camp-actions">
                            <a
                              className="secondary-button"
                              href={`/camps/${camp.id}/kundenliste`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              Kundenliste exportieren ↗
                            </a>
                            {camp.status !== "archived" && (
                              <button
                                className={
                                  camp.sold_out_at
                                    ? "secondary-button camp-sold-out-toggle is-active"
                                    : "secondary-button camp-sold-out-toggle"
                                }
                                disabled={busy}
                                aria-pressed={!!camp.sold_out_at}
                                title={
                                  camp.sold_out_at
                                    ? "Markierung aufheben: Camp ist wieder buchbar."
                                    : "Shop und Website zeigen „Ausverkauft“, neue Buchungen werden gesperrt."
                                }
                                onClick={() =>
                                  action("sold-out", {
                                    id: camp.id,
                                    sold_out: !camp.sold_out_at,
                                  })
                                }
                              >
                                {camp.sold_out_at
                                  ? "Ausverkauft aufheben"
                                  : "Als ausverkauft markieren"}
                              </button>
                            )}
                            {camp.status !== "archived" && (
                              <>
                                <Link
                                  className="primary-button"
                                  href={`/camp/buchung/${camp.id}`}
                                >
                                  Buchungsformular öffnen
                                </Link>
                                <button
                                  className="secondary-button"
                                  onClick={async () => {
                                    await navigator.clipboard.writeText(
                                      `${location.origin}/camp/buchung/${camp.id}`,
                                    );
                                    setMessage("Formularlink kopiert.");
                                  }}
                                >
                                  <Copy size={16} />
                                  Link kopieren
                                </button>
                              </>
                            )}
                            <button
                              className="secondary-button"
                              disabled={busy}
                              onClick={() =>
                                action("reconcile", { id: camp.id })
                              }
                            >
                              <RefreshCw size={16} />
                              Zahlungen jetzt prüfen
                            </button>
                            <button
                              className="secondary-button"
                              disabled={busy || camp.status === "archived"}
                              title={
                                camp.status === "archived"
                                  ? "Camp zuerst aus dem Archiv holen."
                                  : undefined
                              }
                              onClick={() =>
                                action("status", {
                                  id: camp.id,
                                  status:
                                    camp.status === "open" ? "closed" : "open",
                                })
                              }
                            >
                              {camp.status === "open"
                                ? "Anmeldung schließen"
                                : "Anmeldung öffnen"}
                            </button>
                          </div>
                          <div className="camp-actions">
                            <button
                              className="secondary-button"
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                setError("");
                                try {
                                  setReadiness(
                                    await campApi(`readiness?id=${camp.id}`),
                                  );
                                } catch (e) {
                                  setError((e as Error).message);
                                } finally {
                                  setBusy(false);
                                }
                              }}
                            >
                              Release prüfen
                            </button>
                          </div>
                          {readiness && (
                            <section
                              aria-label="Release-Prüfung"
                              className="camp-readiness"
                            >
                              <h3>Release-Prüfung</h3>
                              <p>
                                Diese Prüfung liest die Konfiguration und
                                Zahlungsangebote. Sie veröffentlicht nichts.
                              </p>
                              {readiness.checks.map((check) => (
                                <div key={check.name} className="camp-booking">
                                  <strong>{check.name}</strong>{" "}
                                  <span className="badge">
                                    {check.status === "ok"
                                      ? "Geprüft"
                                      : check.status === "deferred"
                                        ? "Zurückgestellt"
                                        : "Offen"}
                                  </span>
                                  <p>{check.detail}</p>
                                </div>
                              ))}
                            </section>
                          )}
                          <p className="camp-muted">
                            Schließen sperrt das Academy-Formular. Stripe-Links
                            müssen separat deaktiviert werden.
                          </p>
                          {data.offers
                            .filter((o) => o.camp_id === camp.id)
                            .map((o) => (
                              <p key={o.id}>
                                {o.kind === "early"
                                  ? "Frühbucher"
                                  : "Normalpreis"}
                                : {money(o.amount)} ·{" "}
                                <a
                                  target="_blank"
                                  rel="noreferrer"
                                  href={`https://dashboard.stripe.com/${camp.payment_mode === "test" ? "test/" : ""}${o.stripe_payment_link_id ? `payment_links/${o.stripe_payment_link_id}` : `products/${o.stripe_product_id}`}`}
                                >
                                  Zahlungsangebot verwalten
                                </a>
                              </p>
                            ))}
                        </details>
                      </>
                    ) : allChildrenBooked ? (
                      <BookingStatusButton
                        status={
                          data.children.every(
                            (c) =>
                              childBookingStatus(bookings, c.id) === "paid",
                          )
                            ? "paid"
                            : "review"
                        }
                      />
                    ) : (
                      !campRegistrationClosedReason(camp) && (
                        <Link
                          className="primary-button"
                          href={`/camp/buchung/${camp.id}`}
                        >
                          {data.children.some((c) =>
                            childBookingStatus(bookings, c.id),
                          )
                            ? "Weiteres Kind anmelden"
                            : "Für dieses Camp buchen"}
                        </Link>
                      )
                    )}
                  </section>
                  {!team && (
                    <section className="camp-panel">
                      <h2>Meine Kinder & Buchungsstatus</h2>
                      {data.children.map((c) => (
                        <div className="camp-actions" key={c.id}>
                          <b>
                            {c.first_name} {c.last_name}
                          </b>
                          {childBookingStatus(bookings, c.id) ? (
                            <BookingStatusButton
                              status={childBookingStatus(bookings, c.id)!}
                            />
                          ) : campRegistrationClosedReason(camp) ? (
                            <button
                              type="button"
                              className="secondary-button"
                              disabled
                              title={campRegistrationClosedReason(camp)!}
                            >
                              Anmeldung geschlossen
                            </button>
                          ) : camp.member_benefits_enabled !== true ? (
                            <Link
                              className="primary-button"
                              href={`/camp/buchung/${camp.id}`}
                            >
                              Camp buchen
                            </Link>
                          ) : c.percent ? (
                            <CampDiscountCopy
                              key={`${camp.id}:${c.id}`}
                              campId={camp.id}
                              playerId={c.id}
                              closedReason={campRegistrationClosedReason(camp)}
                            />
                          ) : (
                            <span>Kein aktiver Abo-Vorteil</span>
                          )}
                        </div>
                      ))}
                    </section>
                  )}
                </>
              )}
              {((team && view === "mitglieder") ||
                (!team && view === "overview")) && (
                <section className="camp-panel">
                  <h2>
                    {team ? "Teilnehmende Kinder" : "Meine Kinder & Berichte"}
                  </h2>
                  {!team && (
                    <label>
                      Kind auswählen
                      <select
                        value={player}
                        onChange={(e) => setPlayer(e.target.value)}
                      >
                        <option value="">Alle Kinder</option>
                        {data.children.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.first_name} {c.last_name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {data.role === "admin" &&
                    bookings.some((b) => b.status === "cancelled") && (
                      <label className="camp-inline-checkbox">
                        <input
                          type="checkbox"
                          checked={showRemoved}
                          onChange={(e) => setShowRemoved(e.target.checked)}
                        />
                        Entfernte Teilnahmen anzeigen
                      </label>
                    )}
                  {!visibleMembers.length && (
                    <p>Noch keine bestätigten Teilnahmen für dieses Camp.</p>
                  )}
                  {visibleMembers.map((b) => {
                    const report = data.reports.find(
                      (r) => r.booking_id === b.id,
                    );
                    return (
                      <article className="camp-booking" key={b.id}>
                        <div className="camp-actions">
                          <h3>
                            {b.child_data.first_name} {b.child_data.last_name}
                          </h3>
                          <span className="badge">{statusLabel[b.status]}</span>
                        </div>
                        {data.role === "admin" &&
                          ["paid", "review", "refunded"].includes(b.status) && (
                            <button
                              className="secondary-button"
                              disabled={busy}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `${b.child_data.first_name} ${b.child_data.last_name} aus diesem Camp entfernen? Der Platz wird freigegeben. Elternkonto, Spielerprofil und Zahlungsnachweis bleiben erhalten. Eine Erstattung wird nicht ausgelöst.`,
                                  )
                                )
                                  void action("remove-member", {
                                    booking_id: b.id,
                                  });
                              }}
                            >
                              Aus Camp entfernen
                            </button>
                          )}
                        {b.paid_amount != null && <p>{money(b.paid_amount)}</p>}
                        {team && (
                          <details className="camp-details">
                            <summary>Angaben & Camp-Bericht</summary>
                            <p>
                              {b.parent_data?.name} · {b.parent_data?.email} ·{" "}
                              {b.parent_data?.phone}
                            </p>
                            <p>
                              {b.child_data.birth_date
                                ? `Geboren: ${b.child_data.birth_date}`
                                : `Alter bei Buchung: ${b.child_data.age_at_booking ?? "–"} (${b.child_data.age_recorded_on ?? "–"})`}{" "}
                              · {b.child_data.gender} · Größe{" "}
                              {b.child_data.clothing_size}
                            </p>
                            {b.review_reason && (
                              <CampError message={b.review_reason} />
                            )}{" "}
                            {b.invitation_requested_at && (
                              <p>
                                Portalzugang angefragt · Einladung ausstehend.
                              </p>
                            )}
                            {b.status === "paid" && (
                              <label>
                                Teilnahme am Camp
                                <select
                                  value={b.attendance_status ?? "planned"}
                                  disabled={busy}
                                  onChange={(e) =>
                                    void action("attendance", {
                                      booking_id: b.id,
                                      status: e.target.value,
                                    })
                                  }
                                >
                                  <option value="planned">
                                    Geplant · automatische Bestätigung nach
                                    Pufferzeit
                                  </option>
                                  <option
                                    value="attended"
                                    disabled={camp.days.some(
                                      (d) => Date.parse(d.ends_at) > Date.now(),
                                    )}
                                  >
                                    Teilgenommen
                                  </option>
                                  <option value="absent">
                                    Nicht teilgenommen
                                  </option>
                                  <option value="excused">Entschuldigt</option>
                                </select>
                              </label>
                            )}
                            {b.status === "paid" && (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  const f = new FormData(e.currentTarget);
                                  void action("report", {
                                    booking_id: b.id,
                                    content: f.get("content"),
                                    visible_to_parent:
                                      f.get("visible") === "on",
                                  });
                                }}
                              >
                                <label>
                                  Camp-Bericht
                                  <textarea
                                    name="content"
                                    defaultValue={report?.content ?? ""}
                                    rows={3}
                                    required
                                  />
                                </label>
                                <label className="camp-check">
                                  <input
                                    name="visible"
                                    type="checkbox"
                                    defaultChecked={
                                      report?.visible_to_parent ?? false
                                    }
                                  />
                                  Im Elternportal sichtbar
                                </label>
                                <button
                                  className="secondary-button"
                                  disabled={busy}
                                >
                                  Bericht speichern
                                </button>
                              </form>
                            )}
                          </details>
                        )}
                        {!team &&
                          (report ? (
                            <div className="camp-report">{report.content}</div>
                          ) : (
                            <p>
                              {Date.parse(camp.days[0].starts_at) > Date.now()
                                ? "Dein Camp steht bevor. Den Ablauf findest du oben."
                                : "Der Camp-Bericht ist noch nicht verfügbar."}
                            </p>
                          ))}
                      </article>
                    );
                  })}
                </section>
              )}
            </>
          )}
          {campId && !camp && (
            <CampError message="Dieses Camp ist nicht verfügbar." />
          )}
          {team && view === "overview" && (
            <CampArchive
              camps={data.camps.filter((c) => c.status === "archived")}
              admin={data.role === "admin"}
              linkedIds={[
                ...data.offers.map((o) => o.camp_id),
                ...data.bookings.map((b) => b.camp_id),
              ]}
              onChanged={() => load()}
            />
          )}
          {data.role === "admin" && view === "overview" && (
            <CampBenefitsEditor plans={data.plans} />
          )}
        </>
      )}
    </div>
  );
}
