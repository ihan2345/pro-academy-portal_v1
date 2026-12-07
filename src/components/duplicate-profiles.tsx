"use client";
import { useEffect, useState } from "react";
import { Modal } from "./portal";

type Duplicate = {
  id: string;
  full_name: string;
  created_at: string;
  has_login: boolean;
  children: string[];
};
type Result = { can_merge: boolean; has_login: boolean; rows: Duplicate[] };

/**
 * Hinweis im Elternprofil (nur Admins): weitere aktive Profile mit derselben
 * E-Mail. Super-Admins können sie in dieses Profil zusammenführen
 * (Release 068, merge_parent_profiles). Ohne Dubletten wird nichts gezeigt.
 */
export function DuplicateProfiles({
  parentId,
  parentName,
  merged,
}: {
  parentId: string;
  parentName: string;
  merged: () => void;
}) {
  const [result, setResult] = useState<Result | null>(null),
    [choice, setChoice] = useState<Duplicate | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    fetch(`/api/parent-profiles/${parentId}/duplicates`, {
      cache: "no-store",
      signal: abort.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!abort.signal.aborted) setResult(d);
      })
      .catch(() => undefined);
    return () => abort.abort();
  }, [parentId, done]);
  async function merge() {
    if (!choice) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/parent-profiles/${parentId}/merge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from: choice.id }),
      });
      const data = await res.json();
      if (!res.ok)
        throw new Error(data.error ?? "Zusammenführen fehlgeschlagen.");
      setDone(
        `„${choice.full_name}“ wurde übernommen und archiviert.${data.login_moved ? " Der Login hängt jetzt an diesem Profil." : ""}`,
      );
      setChoice(null);
      merged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (done && !result?.rows.length)
    return (
      <section className="panel profile-duplicates" role="status">
        <p>{done}</p>
      </section>
    );
  if (!result?.rows.length) return null;
  return (
    <section className="panel profile-duplicates">
      <h2>Weiteres Elternprofil mit derselben E-Mail</h2>
      <p>
        Die Familie kann sich nur mit einem Profil anmelden. Kinder am anderen
        Profil sieht sie im Portal nicht.
        {result.can_merge
          ? " Zusammenführen holt Kinder, Stripe-Kunden, Abos und Buchungen in dieses Profil und archiviert das andere."
          : " Zusammenführen dürfen nur Super-Admins."}
      </p>
      <ul>
        {result.rows.map((r) => (
          <li key={r.id}>
            <span>
              <strong>{r.full_name}</strong>
              {" · "}
              {r.children.length ? r.children.join(", ") : "keine Kinder"}
              {r.has_login ? " · hat Login" : " · kein Login"}
            </span>
            {result.can_merge && (
              <button
                className="secondary-button"
                disabled={result.has_login && r.has_login}
                title={
                  result.has_login && r.has_login
                    ? "Beide Profile haben einen Login"
                    : undefined
                }
                onClick={() => {
                  setError("");
                  setChoice(r);
                }}
              >
                Hierher zusammenführen
              </button>
            )}
          </li>
        ))}
      </ul>
      {done && <p role="status">{done}</p>}
      {choice && (
        <Modal
          title="Profile zusammenführen"
          close={() => {
            if (!busy) setChoice(null);
          }}
        >
          <p>
            <strong>{choice.full_name}</strong> wird in{" "}
            <strong>{parentName}</strong> übernommen.
          </p>
          <p>
            Kinder ({choice.children.join(", ") || "keine"}), Stripe-Kunden,
            Abos, Camp-Buchungen und Probetraining hängen danach an diesem
            Profil.
            {choice.has_login
              ? " Der Login des anderen Profils wird hierher übertragen."
              : ""}{" "}
            Das andere Profil wird archiviert, nicht gelöscht. Stripe selbst
            wird nicht geändert.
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
              onClick={() => setChoice(null)}
            >
              Abbrechen
            </button>
            <button className="primary-button" disabled={busy} onClick={merge}>
              {busy ? "Wird zusammengeführt …" : "Zusammenführen"}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
