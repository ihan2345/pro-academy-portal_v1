import "server-only";
import type { ProductContext } from "@/lib/products/domain";
import type { CampPricing } from "@/lib/products/camp-pricing";
import { personalCampAmount } from "@/lib/products/camp-pricing";
import { childBenefit } from "@/lib/camps/service";
import { campSeats, campSeatsScarce, maximumSeats } from "@/lib/camps/domain";
import { serviceDb } from "../service-db";
import { checked } from "./context";

export async function campPricingForCatalog(
  offerIds: string[],
  ctx: ProductContext,
  player?: string,
  newChild = false,
) {
  const result = new Map<
    string,
    CampPricing & { price_id: string; amount: number }
  >();
  if (!offerIds.length) return result;
  const child =
    !newChild && ctx.role === "parent"
      ? ctx.children.find(
          (c) =>
            c.id ===
            (player || (ctx.children.length === 1 ? ctx.children[0].id : "")),
        )
      : undefined;
  const db = serviceDb();
  // One offer query for the page; resolve a child's benefit once for all camp cards.
  const offers = checked<any[]>(
    await db
      .from("camp_offers")
      .select("id,kind,stripe_price_id,amount,codes,camps!inner(*)")
      .in("id", [...new Set(offerIds)]),
  );
  const enabled = offers.some(
    (offer) => offer.camps.member_benefits_enabled === true,
  );
  const [plans, benefit] = enabled
    ? await Promise.all([
        db
          .from("plans")
          .select("camp_benefit_percent")
          .or("is_camp.is.null,is_camp.eq.false")
          .in("camp_benefit_percent", [10, 15, 20]),
        child && !child.reserved
          ? childBenefit(child.id)
          : Promise.resolve({ percent: 0 }),
      ])
    : [{ data: [], error: null }, { percent: 0 }];
  const available = checked(plans).length > 0;
  // Belegung je Camp einmal lesen; nach außen nur bei hoher Auslastung zeigen.
  const campIds = [...new Set(offers.map((offer) => offer.camps.id as string))];
  const occupancy = new Map(
    await Promise.all(
      campIds.map(
        async (id) =>
          [
            id,
            Number(
              checked(await db.rpc("camp_occupied_seats", { camp_id: id })),
            ),
          ] as const,
      ),
    ),
  );
  for (const offer of offers) {
    const deadline = offer.camps.early_bird_until;
    const currentKind =
      deadline && Date.now() < Date.parse(deadline) ? "early" : "main";
    if (offer.kind !== currentKind) continue;
    const early =
      offer.kind === "early" && deadline && Date.now() < Date.parse(deadline);
    const percent =
      offer.camps.member_benefits_enabled === true &&
      benefit.percent &&
      offer.codes?.[String(benefit.percent)]
        ? benefit.percent
        : 0;
    result.set(offer.id, {
      price_id: offer.stripe_price_id,
      amount: offer.amount,
      early_until: early ? deadline : null,
      benefit_available:
        offer.camps.member_benefits_enabled === true &&
        available &&
        Object.keys(offer.codes ?? {}).some((p) =>
          ["10", "15", "20"].includes(p),
        ),
      percent,
      personal_amount: percent
        ? personalCampAmount(offer.amount, percent)
        : null,
      child_name: child?.first_name ?? null,
      seats: (() => {
        const maximum = maximumSeats(offer.camps);
        // Per Klick ausverkauft: Platzanzeige zeigt „Ausgebucht“.
        if (offer.camps.sold_out_at) return campSeats(maximum, maximum);
        const occupied = occupancy.get(offer.camps.id) ?? 0;
        return campSeatsScarce(occupied, maximum)
          ? campSeats(occupied, maximum)
          : null;
      })(),
    });
  }
  return result;
}
