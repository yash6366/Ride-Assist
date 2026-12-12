export function formatInr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return '₹0';
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}

export function formatDateTimeIst(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatDateIst(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatPlanLabel(planCode: string): string {
  switch (planCode) {
    case 'free_trial_24h':
      return 'Free Trial (24h)';
    case 'monthly_199':
      return 'Monthly (₹199)';
    case 'yearly_1999':
      return 'Yearly (₹1,999)';
    case 'none':
      return 'No Plan';
    default:
      return planCode;
  }
}

export function formatVehicleLabel(vehicleType: string): string {
  switch (vehicleType) {
    case 'auto':
      return 'Auto Rickshaw';
    case 'bike':
      return 'Bike / Moto';
    case 'cab_mini':
      return 'Cab Mini';
    case 'cab_sedan':
      return 'Cab Sedan';
    case 'cab_suv':
      return 'Cab SUV';
    case 'ev':
      return 'Electric Vehicle';
    case 'other':
      return 'Other';
    default:
      return vehicleType === '-' ? '—' : vehicleType;
  }
}
