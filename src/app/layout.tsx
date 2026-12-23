import type { Metadata, Viewport } from "next";
import "./globals.css";
// Design 2026 (Vorschau): Schalter in src/design-2026/flag.ts (false = altes Design).
import "@/design-2026/design-2026.css";
import "@/design-2026/experience.css";
import "@/design-2026/interactions.css";
import "@/design-2026/sheets.css";
import "@/design-2026/pages.css";
import "@/design-2026/layout.css";
import "@/design-2026/settings.css";
import "@/design-2026/navigation.css";
import "@/design-2026/motion.css";
// Dunkel-Modus: zuletzt laden; greift nur mit <html data-theme="dark">.
import "@/design-2026/dark-theme.generated.css";
import "@/design-2026/dark-theme.css";
import { THEME_BOOT_SCRIPT } from "@/design-2026/theme";
import { DESIGN_2026 } from "@/design-2026/flag";
import { NavProgress } from "@/design-2026/nav-pending";
import { Inter } from "next/font/google";
const design2026Font = Inter({
  subsets: ["latin"],
  variable: "--font-d26",
  display: "swap",
});
import { ProfileListStateProvider } from "@/components/profile-list-state";
export const metadata: Metadata = {
  title: "ProAcademy · Dein Trainingsportal",
  description:
    "Trainingsplanung, Fortschritt und Berichte für die ProAcademy Familie.",
  manifest: "/manifest.webmanifest",
  robots: { index: false, follow: false },
  icons: { icon: "/brand/favicon-32.png", apple: "/brand/icon-192.png" },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0B0F1A",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="de"
      data-design={DESIGN_2026 ? "2026" : undefined}
      className={design2026Font.variable}
      suppressHydrationWarning
    >
      <head>
        {DESIGN_2026 && (
          <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        )}
      </head>
      <body>
        <ProfileListStateProvider>{children}</ProfileListStateProvider>
        {DESIGN_2026 && <NavProgress />}
      </body>
    </html>
  );
}
