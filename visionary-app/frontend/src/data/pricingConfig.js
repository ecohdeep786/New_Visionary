// Public previews are in rupees. Payments and account access use the server catalog.
export const PLANS = [
  { id: "start", name: "Start", monthly: 0, annualTotal: 0 },
  {
    id: "personal", name: "Personal", monthly: 299, annualTotal: 2990,
    audience: "For one person",
    detail: "One adult manages the subscription from their own account.",
  },
  {
    id: "family", name: "Family", monthly: 499, annualTotal: 4990,
    audience: "For up to six family members",
    detail: "One adult manages billing and invites family members. Each person keeps a separate account.",
  },
];

export function formatPrice(plan, period) {
  const amount = period === "annual" ? plan.annualTotal : plan.monthly;
  return new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2,
  }).format(amount);
}

export const AUDIENCE_PATHS = [
  { label: "Students", to: "/student" },
  { label: "Teachers", to: "/teacher" },
  { label: "Parents", to: "/parent" },
  { label: "Professionals", to: "/professional" },
  { label: "Organizations", to: "/organization" },
];

export const PRICING_FAQ = [
  {
    q: "What can I do with a free account?",
    a: "Adults can create a profile, choose a role and revisit any learning history saved to their account. Registration is free and requires no payment card.",
  },
  {
    q: "What does a billing preview include?",
    a: "You can compare the proposed prices and billing periods here. Where test checkout is available, an adult with a completed profile can review the terms in their account. Test checkout uses test payment details and collects no real money.",
  },
  {
    q: "Does a plan unlock learning tools?",
    a: "Guided lessons, project tools and plan usage allowances are still in development. Previewing a plan gives you a look at billing only.",
  },
  {
    q: "Does Family share learning history?",
    a: "Family membership shares billing. It gives the plan owner no access to another member’s conversations or learning history. Guardian reports are in development and require separate permission.",
  },
];
