"use client";
// Design 2026: Schlüssel-Zugang „test-admin“ (nur Super-Admins, Release 069).
// Status, Sperren/Entsperren, neuen Schlüssel erzeugen (Klartext nur einmal
// sichtbar) und die letzten Anmeldungen/Fehlversuche aus dem Audit-Log.
import { useEffect, useState } from "react";
import {
  Copy,
  KeyRound,
  Lock,
  LockOpen,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";

type Account = {
  label: string;
  email: string;
  active: boolean;
  linked: boolean;
  rotated_at: string;
  last_used_at: string | null;
};
type Event = { at: string; action: string; reason: string | null };
type Overview = {
  ready: boolean;
  accounts?: Account[];
  failed_last_hour?: number;
  events?: Event[];
  key?: string;
  error?: string;
};
const berlin = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("de-DE", {
        timeZone: "Europe/Berlin",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }) + " Uhr"
    : "—";
const actionLabel: Record<string, string> = {
  key_login_success: "Anmeldung",
  key_login_failed: "Fehlversuch",
  key_login_locked: "Gesperrt",
  key_login_unlocked: "Entsperrt",
  key_login_rotated: "Neuer Schlüssel",
  key_login_auto_locked: "Automatisch gesperrt",
};

export function KeyAccessView() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<{ label: string; key: string } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);

  async function call(body?: { action: string; label: string }) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/key-login", {
        method: body ? "POST" : "GET",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      });
      const result: Overview = await response.json();
      if (!response.ok) throw new Error(result.error || "Fehler");
      if (result.key && body) {
        setFresh({ label: body.label, key: result.key });
        setCopied(false);
      }
      setData({ ...result, key: undefined });
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Schlüssel-Zugang nicht verfügbar.",
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void call();
  }, []);

  return (
    <div className="d26-experience d26-settings-hub d26-online-time">
      <header className="d26-ot-head">
        <div>
          <h3>Schlüssel-Zugang</h3>
          <p>
            Anmeldung unter <b>/login/schluessel</b> nur mit einem
            32-Zeichen-Schlüssel, ohne E-Mail-Code. Gespeichert ist nur ein
            Hash. Nur für Super-Admins sichtbar.
          </p>
        </div>
        <button
          type="button"
          className="d26-ot-refresh"
          onClick={() => void call()}
          disabled={busy}
          aria-label="Neu laden"
        >
          <RefreshCw size={16} className={busy ? "is-spinning" : ""} />
        </button>
      </header>

      {error && (
        <p className="d26-set-alert" role="alert">
          <TriangleAlert size={16} /> {error}
        </p>
      )}
      {data && !data.ready && (
        <p className="d26-set-alert" role="status">
          <TriangleAlert size={16} /> Der Schlüssel-Zugang funktioniert erst,
          wenn Release 069 in der Datenbank ausgeführt ist.
        </p>
      )}
      {fresh && (
        <div className="d26-card d26-set-tile" role="status">
          <KeyRound size={18} />
          <b
            style={{
              fontFamily: "ui-monospace, monospace",
              wordBreak: "break-all",
              userSelect: "all",
            }}
          >
            {fresh.key}
          </b>
          <span>
            Neuer Schlüssel für {fresh.label}. Wird nur jetzt angezeigt, bitte
            sicher aufbewahren. Der alte Schlüssel gilt nicht mehr.
          </span>
          <button
            type="button"
            className="d26-set-more"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(fresh.key);
                setCopied(true);
              } catch {}
            }}
          >
            <Copy size={14} /> {copied ? "Kopiert" : "Kopieren"}
          </button>
        </div>
      )}

      <div className="d26-settings-group">
        <div className="d26-settings">
          {(data?.accounts ?? []).map((a) => (
            <div key={a.label} className="d26-setting d26-set-line">
              <span
                className={`d26-setting-icon tone-${a.active ? "green" : "orange"}`}
              >
                {a.active ? <ShieldCheck size={17} /> : <Lock size={17} />}
              </span>
              <span className="d26-setting-main">
                <b>
                  {a.label} · {a.active ? "aktiv" : "gesperrt"}
                </b>
                <small>
                  Admin · zuletzt angemeldet {berlin(a.last_used_at)} ·
                  Schlüssel vom {berlin(a.rotated_at)}
                </small>
              </span>
              <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="d26-set-more"
                  disabled={busy}
                  onClick={() =>
                    void call({
                      action: a.active ? "lock" : "unlock",
                      label: a.label,
                    })
                  }
                >
                  {a.active ? <Lock size={14} /> : <LockOpen size={14} />}{" "}
                  {a.active ? "Sperren" : "Entsperren"}
                </button>
                <button
                  type="button"
                  className="d26-set-more"
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Neuen Schlüssel für ${a.label} erzeugen? Der alte gilt sofort nicht mehr, angemeldete Sitzungen enden.`,
                      )
                    )
                      void call({ action: "rotate", label: a.label });
                  }}
                >
                  <KeyRound size={14} /> Neu erzeugen
                </button>
              </span>
            </div>
          ))}
        </div>
        {data?.ready && (
          <p className="d26-set-foot">
            Fehlversuche in den letzten 60 Minuten: {data.failed_last_hour ?? 0}{" "}
            (ab 31 wird automatisch gesperrt).
          </p>
        )}
      </div>

      {!!data?.events?.length && (
        <div className="d26-settings-group">
          <div className="d26-settings">
            {data.events.map((e, i) => (
              <div key={i} className="d26-setting d26-set-line">
                <span className="d26-setting-main">
                  <b>{actionLabel[e.action] ?? e.action}</b>
                  <small>
                    {berlin(e.at)}
                    {e.reason ? ` · ${e.reason}` : ""}
                  </small>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
