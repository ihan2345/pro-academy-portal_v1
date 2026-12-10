/** Format des Zugangsschlüssels: genau 32 Buchstaben/Ziffern. */
export const KEY_LOGIN_PATTERN = /^[A-Za-z0-9]{32}$/;
/** Schlüssel-Konten liegen auf dieser Domain und dürfen keinen E-Mail-Code anfordern. */
export const KEY_LOGIN_DOMAIN = "schluessel.proacademy-ak.com";
export function isKeyLoginEmail(email: string) {
  return email.trim().toLowerCase().endsWith(`@${KEY_LOGIN_DOMAIN}`);
}
