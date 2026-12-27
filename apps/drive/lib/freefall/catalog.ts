/**
 * What Freefall sells. One credit is worth ten paise of what speech recognition
 * and AI cost us, so a plan can never cost more than it brings in. When all of
 * it is used, about 25 % of the Starter price and 15 % of the Plus price stay
 * after GST and payment fees.
 */
export interface FreefallPlan {
  slug: string;
  name: string;
  pricePaise: number;
  /** Given with every monthly payment. They end with that month. */
  credits: number;
  /** The variable that holds the ID of the plan at Razorpay. */
  env: string;
}

export interface FreefallPack {
  slug: string;
  name: string;
  pricePaise: number;
  /** Paid once. They stay until they are used. */
  credits: number;
}

export const FREEFALL_PLANS: readonly FreefallPlan[] = [
  { slug: "starter", name: "Starter", pricePaise: 29_900, credits: 1_700, env: "RZP_FREEFALL_STARTER_MONTHLY" },
  { slug: "plus", name: "Plus", pricePaise: 59_900, credits: 4_000, env: "RZP_FREEFALL_PLUS_MONTHLY" },
];

export const FREEFALL_PACKS: readonly FreefallPack[] = [
  { slug: "small", name: "600 extra credits", pricePaise: 9_900, credits: 600 },
  { slug: "large", name: "1,700 extra credits", pricePaise: 24_900, credits: 1_700 },
];

export function freefallPlan(slug: string | null | undefined) {
  return FREEFALL_PLANS.find((plan) => plan.slug === slug) ?? null;
}

export function freefallPack(slug: string | null | undefined) {
  return FREEFALL_PACKS.find((pack) => pack.slug === slug) ?? null;
}
