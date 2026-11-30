"use client";
// Sofort-Anzeige beim Seitenwechsel: Sobald ein Menü-Link geklickt ist und
// die neue Seite noch vom Server kommt, erscheint oben ein schmaler Ladebalken
// und der geklickte Punkt pulsiert leicht. Die alte Seite bleibt sichtbar,
// bis die neue fertig ist (kein Flackern, kein leerer Bildschirm).
// Nur Anzeige: keine Daten, keine Abfragen.
import { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

const ATTR = "data-nav-pending";
// Sicherheitsnetz, falls die Seite gleich bleibt (z. B. Umleitung zurück).
const MAX_MS = 12000;
let stopTimer: ReturnType<typeof setTimeout> | undefined;

function showBar() {
  document.documentElement.setAttribute(ATTR, "");
  clearTimeout(stopTimer);
  stopTimer = setTimeout(hideBar, MAX_MS);
}
function hideBar() {
  clearTimeout(stopTimer);
  document.documentElement.removeAttribute(ATTR);
}

/** In einen <Link> legen: meldet „lädt“, solange dessen Seitenwechsel läuft. */
export function NavPending() {
  const { pending } = useLinkStatus();
  const mounted = useRef(true);
  // Muss vor dem nächsten Effekt stehen: React räumt in dieser Reihenfolge auf.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!pending) return;
    showBar();
    return () => {
      // Normalfall: Wechsel fertig → pending wird false → Balken weg.
      // Verschwindet der Link vorher (z. B. Menü-Sheet schließt), bleibt der
      // Balken, bis NavProgress die neue Seite sieht.
      if (mounted.current) hideBar();
    };
  }, [pending]);
  // Fester, unsichtbarer Marker (keine Layout-Verschiebung); CSS lässt
  // damit den geklickten Link pulsieren.
  return (
    <span
      aria-hidden="true"
      className={pending ? "d26-nav-pending-on" : undefined}
      style={{ display: "none" }}
    />
  );
}

/** Einmal im Layout: blendet den Balken aus, sobald die neue Seite da ist. */
export function NavProgress() {
  const path = usePathname();
  useEffect(() => {
    hideBar();
  }, [path]);
  return <div className="d26-nav-progress" aria-hidden="true" />;
}
