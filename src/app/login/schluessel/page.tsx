import type { Metadata } from "next";
import { KeyLoginForm } from "@/components/key-login";
export const metadata: Metadata = {
  title: "Zugangsschlüssel",
  robots: { index: false, follow: false },
};
export default function KeyLoginPage() {
  return <KeyLoginForm />;
}
