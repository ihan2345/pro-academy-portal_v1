import { readdirSync, readFileSync } from "node:fs";
export function productSchemaFiles() {
  const files = readdirSync("supabase/migrations").sort();
  return [
    ...files
      .filter((f) => f < "202609230010")
      .map((f) => `supabase/migrations/${f}`),
    "supabase/release/001-onboarding-mail.sql",
    ...readdirSync("supabase/camp")
      .filter((f) => /^\d{3}-/.test(f) && f !== "001-down.sql")
      .sort()
      .map((f) => `supabase/camp/${f}`),
    ...files
      .filter((f) => f >= "202609230010")
      .map((f) => `supabase/migrations/${f}`),
    ...[
      "002-v2-backfill-mail.sql",
      "005-training-notifications.sql",
      "006-manual-training-recipient-exception.sql",
      "007-staff-training-confirmations.sql",
      "008-training-planning-grace.sql",
      "009-parent-email-preference.sql",
      "016-calendar-backfills.sql",
      "017-trial-training.sql",
      "011-subscription-package-changes.sql",
      "014-completed-subscription-reviews.sql",
      "015-legacy-tariff-confirmation.sql",
      "018-trial-profiles-feedback.sql",
      "019-trial-release-rules.sql",
      "020-trial-camp-access.sql",
      "021-trial-platform-switch.sql",
      "022-product-management.sql",
      "023-product-checkout-hardening.sql",
      "024-product-catalog-isolation.sql",
      "025-product-payment-consistency.sql",
      "026-product-grant-preview.sql",
      "027-product-workflows.sql",
      "028-product-payment-review.sql",
      "029-product-production-shop.sql",
      "030-stripe-notice-decisions.sql",
      "031-product-guest-checkout.sql",
      "032-product-presentation.sql",
      "033-camp-unified-checkout.sql",
      "034-gift-cards.sql",
      "035-gift-order-status.sql",
      "036-gift-account-links.sql",
      "037-gift-validity.sql",
      "038-gift-invoice-payments.sql",
      "039-gift-denominations.sql",
      "040-product-shop-search.sql",
      "041-product-showcase-embed.sql",
      "042-camp-booking-option.sql",
      "043-central-camp-booking-option.sql",
      "044-parent-activation-camp-benefits.sql",
      "045-camp-profile-sync.sql",
      "046-camp-parent-new-child.sql",
      "047-camp-stacked-discounts.sql",
      "048-camp-direct-checkout-product.sql",
      "049-camp-customer-activation.sql",
      "050-notice-decisions.sql",
      "051-trial-past-assignment.sql",
      "056-trial-bell-events.sql",
      "057-parent-auto-mail.sql",
      "058-participant-mail-state.sql",
      "059-auth-display-name.sql",
      "060-activity-details.sql",
      "061-viewer-role.sql",
      "062-invitation-wave.sql",
      "063-auth-display-name-gaps.sql",
      "064-portal-bell-events.sql",
      "065-online-time.sql",
      "066-theme-switch.sql",
      "067-rls-speed.sql",
      "068-parent-email-priority.sql",
      "069-key-login.sql",
      "070-camp-sold-out.sql",
    ].map((f) => `supabase/release/${f}`),
  ];
}
export async function applyProductSchema(exec) {
  for (const path of productSchemaFiles()) {
    try {
      await exec(readFileSync(path, "utf8"));
    } catch (e) {
      throw new Error(`${path}: ${e.message}`, { cause: e });
    }
  }
}
