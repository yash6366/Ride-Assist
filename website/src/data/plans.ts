export type PlanId = 'monthly' | 'yearly'

/** Backend subscription_plans.code values accepted by /website/payments/create-order. */
export type PlanCode = 'monthly_199' | 'yearly_1999'

export type Plan = { id: PlanId; code: PlanCode; name: string; price: number; duration: string; days: number }

/**
 * Display prices only. The amount actually charged always comes from the
 * order the backend creates, so keep these in step with the backend's plans.
 */
export const plans: Plan[] = [
  { id: 'monthly', code: 'monthly_199', name: 'Monthly', price: 199, duration: '30 days', days: 30 },
  { id: 'yearly', code: 'yearly_1999', name: 'Yearly', price: 1999, duration: '365 days', days: 365 },
]

export function findPlan(id: string | null) {
  return plans.find((plan) => plan.id === id)
}

export function formatRupees(amount: number) {
  return `₹${amount.toLocaleString('en-IN')}`
}
