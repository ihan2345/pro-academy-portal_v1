"use client";
// Design 2026: Pop-up „Bewertet uns auf Google“ für Eltern (mit QR-Code).
//
// Erscheint automatisch auf der Eltern-Startseite („Heute“), aber nur, wenn
// - ein Google-Bewertungslink eingetragen ist (GOOGLE_REVIEW_URL),
// - die Familie schon mehrere Trainings wirklich besucht hat,
// - das Portal an mehreren verschiedenen Tagen geöffnet wurde,
// - und die Eltern es nicht weggeklickt haben.
// „Später“ (oder Schließen) blendet es für 14 Tage aus, „Jetzt bewerten“ und
// „Nicht mehr zeigen“ dauerhaft. Gemerkt wird das im Browser (pro Gerät),
// es braucht keine Datenbank-Änderung.
import { useEffect, useMemo, useState } from "react";
import qrcode from "qrcode-generator";
import { ExternalLink, Star } from "lucide-react";
import { isAttended } from "@/lib/domain";
import type { PortalData } from "@/lib/types";
import { Sheet } from "./ui";

/**
 * Link zur Google-Bewertung („Rezension schreiben“), z. B. aus dem
 * Google-Unternehmensprofil: „Mehr Rezensionen erhalten“ →
 * https://g.page/r/…/review. Leer = Pop-up ist aus.
 */
export const GOOGLE_REVIEW_URL = "";
/** Nur für die Design-Vorschau, damit QR-Code und Knopf sichtbar sind. */
const PREVIEW_URL = "https://g.page/r/PLATZHALTER/review";

const STORE = "d26-google-review-v1";
const MIN_ATTENDED = 3;
const MIN_DAYS = 3;
const SNOOZE_DAYS = 14;
const DELAY_MS = 2500;

type Stored = {
  days: number;
  lastDay: string;
  snoozeUntil?: number;
  done?: "rated" | "never";
};

function read(): Stored {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? "null");
    if (s && typeof s.days === "number") return s;
  } catch {}
  return { days: 0, lastDay: "" };
}
function write(s: Stored) {
  try {
    localStorage.setItem(STORE, JSON.stringify(s));
  } catch {}
}
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** Zählt einen Besuch je Kalendertag und sagt, ob das Pop-up jetzt dran ist. */
export function reviewDue(
  stored: Stored,
  attended: number,
  now = Date.now(),
): boolean {
  if (stored.done) return false;
  if (stored.snoozeUntil && stored.snoozeUntil > now) return false;
  return attended >= MIN_ATTENDED && stored.days >= MIN_DAYS;
}

function QrCode({ value }: { value: string }) {
  const svg = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  }, [value]);
  return (
    <div
      className="d26-review-qr"
      role="img"
      aria-label="QR-Code zur Google-Bewertung"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function GoogleReviewPrompt({ data }: { data: PortalData }) {
  const preview =
    typeof location !== "undefined" &&
    location.pathname.startsWith("/design-vorschau");
  const url = GOOGLE_REVIEW_URL || (preview ? PREVIEW_URL : "");
  const [open, setOpen] = useState(false);
  const ids = useMemo(
    () => new Set(data.players.map((p) => p.id)),
    [data.players],
  );
  const attended = useMemo(
    () =>
      data.events.reduce(
        (n, e) =>
          n +
          e.participants.filter(
            (p) => ids.has(p.player_id) && isAttended(p.status),
          ).length,
        0,
      ),
    [data.events, ids],
  );

  useEffect(() => {
    if (!url || data.read_only) return;
    const forced =
      preview && new URLSearchParams(location.search).has("bewertung");
    const s = read();
    const day = today();
    if (s.lastDay !== day) {
      s.days += 1;
      s.lastDay = day;
      write(s);
    }
    if (!forced && !reviewDue(s, attended)) return;
    const t = setTimeout(() => setOpen(true), forced ? 300 : DELAY_MS);
    return () => clearTimeout(t);
    // Nur einmal pro Seitenaufruf prüfen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!url) return null;
  const finish = (patch: Partial<Stored>) => {
    write({ ...read(), ...patch });
    setOpen(false);
  };
  const later = () =>
    finish({ snoozeUntil: Date.now() + SNOOZE_DAYS * 86400000 });
  const first = data.players[0]?.first_name;

  return (
    <Sheet
      open={open}
      onClose={later}
      eyebrow="Eure Meinung zählt"
      title="Gefällt euch die ProAcademy?"
      footer={
        <div className="d26-review-actions">
          <a
            className="d26-btn is-primary"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => finish({ done: "rated" })}
          >
            <Star size={16} fill="currentColor" /> Jetzt auf Google bewerten
            <ExternalLink size={14} />
          </a>
          <div>
            <button type="button" className="d26-btn" onClick={later}>
              Später
            </button>
            <button
              type="button"
              className="d26-btn is-quiet"
              onClick={() => finish({ done: "never" })}
            >
              Nicht mehr zeigen
            </button>
          </div>
        </div>
      }
    >
      <div className="d26-review-hero">
        <div className="d26-review-stars" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <Star
              key={i}
              size={26}
              fill="currentColor"
              style={{ animationDelay: `${120 + i * 70}ms` }}
            />
          ))}
        </div>
        <p>
          {first ? `${first} war schon ein paar Mal bei uns im Training. ` : ""}
          Wenn ihr zufrieden seid, hilft uns eine kurze Google-Bewertung sehr:
          So finden andere Familien zu uns. Dauert keine Minute.
        </p>
      </div>
      <div className="d26-review-card">
        <QrCode value={url} />
        <div>
          <strong>Oder QR-Code scannen</strong>
          <span>
            Mit der Handykamera scannen, dann öffnet sich direkt die
            Google-Bewertung von ProAcademy.
          </span>
        </div>
      </div>
    </Sheet>
  );
}
