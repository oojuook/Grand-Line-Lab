// Fixed public catalog only: no server imports, secrets, SDK or engine.
export const PUBLIC_PLAN_CATALOG = {
  monthly: {amount: 1000, currency: 'sgd', name: 'Monthly subscription', price: 'SGD 10 / month', detail: 'Recurring. Cancel any time in the billing portal.'},
  yearly: {amount: 10000, currency: 'sgd', name: 'Annual subscription', price: 'SGD 100 / year', detail: 'Recurring. Works out to two months free.'},
  prepaid_month: {amount: 1000, currency: 'sgd', name: 'One month, prepaid', price: 'SGD 10 once', detail: 'One-time payment. One calendar month of access, stackable.'},
  prepaid_year: {amount: 10000, currency: 'sgd', name: 'One year, prepaid', price: 'SGD 100 once', detail: 'One-time payment. Twelve calendar months of access, stackable.'},
} as const;
export type PlanKey = keyof typeof PUBLIC_PLAN_CATALOG;
export const PLANS_PUBLIC = (Object.keys(PUBLIC_PLAN_CATALOG) as PlanKey[]).map(key => ({key, ...PUBLIC_PLAN_CATALOG[key]}));
