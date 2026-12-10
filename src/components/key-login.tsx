"use client";
import { useState } from "react";
import { ArrowRight, KeyRound } from "lucide-react";
import { Brand } from "./portal";
import { SiteFooter } from "./site-footer";
import { KEY_LOGIN_PATTERN } from "@/lib/key-login";

const FAILED =
  "Der Schlüssel konnte gerade nicht geprüft werden. Bitte prüfe deine Internetverbindung und versuche es erneut.";

/** Anmeldung nur mit dem 32-Zeichen-Zugangsschlüssel (Konto test-admin). */
export function KeyLoginForm() {
  const [key, setKey] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [show, setShow] = useState(false);
  const clean = key.replace(/[^A-Za-z0-9]/g, "");
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Brand />
        <h1>Zugangsschlüssel</h1>
        <p>
          Gib den 32-stelligen Schlüssel ein. Er führt direkt in den
          Admin-Bereich.
        </p>
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy || !KEY_LOGIN_PATTERN.test(clean)) return;
            setBusy(true);
            setMessage("");
            try {
              const response = await fetch("/api/auth/key", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ key: clean }),
              });
              const result = await response.json().catch(() => null);
              if (!response.ok || !result?.redirect)
                throw new Error(
                  typeof result?.error === "string" ? result.error : FAILED,
                );
              setKey("");
              window.location.assign(result.redirect);
            } catch (error) {
              setMessage(error instanceof Error ? error.message : FAILED);
              setBusy(false);
            }
          }}
        >
          <label>
            Schlüssel ({clean.length}/32)
            <input
              type={show ? "text" : "password"}
              name="access-key"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              required
              maxLength={40}
              value={key}
              onChange={(event) => setKey(event.target.value.trim())}
              disabled={busy}
              style={{
                fontFamily: "ui-monospace, monospace",
                letterSpacing: 1,
              }}
            />
          </label>
          <button
            type="button"
            className="text-button"
            onClick={() => setShow((v) => !v)}
          >
            {show ? "Schlüssel verbergen" : "Schlüssel anzeigen"}
          </button>
          {message && (
            <p role="alert" className="error-message">
              {message}
            </p>
          )}
          <button
            className="primary-button"
            disabled={busy || !KEY_LOGIN_PATTERN.test(clean)}
          >
            {busy ? "Wird geprüft …" : "Anmelden"}
            <ArrowRight size={18} />
          </button>
        </form>
        <p className="auth-note">
          <KeyRound
            size={16}
            style={{
              display: "inline",
              verticalAlign: "middle",
              marginRight: 6,
            }}
          />{" "}
          Jede Anmeldung wird protokolliert. Nach zu vielen Fehlversuchen wird
          der Schlüssel automatisch gesperrt.
        </p>
      </section>
      <SiteFooter compact />
    </main>
  );
}
