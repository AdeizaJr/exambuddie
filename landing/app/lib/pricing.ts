// Server-side pricing fetch: reads the admin-configured prices from the backend.
// Falls back to defaults if the backend is unreachable so the landing page never breaks.
export interface PricingData {
  daily_ngn: number;
  weekly_ngn: number;
  monthly_ngn: number;
  term_ngn: number;
  yearly_ngn: number;
}

const DEFAULTS: PricingData = {
  daily_ngn: 100,
  weekly_ngn: 500,
  monthly_ngn: 1500,
  term_ngn: 3500,
  yearly_ngn: 12000,
};

export async function getPricing(): Promise<PricingData> {
  const apiUrl = process.env.API_URL;
  if (!apiUrl) return DEFAULTS;
  try {
    const res = await fetch(`${apiUrl}/api/pricing`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return DEFAULTS;
    const data = await res.json();
    return { ...DEFAULTS, ...data };
  } catch {
    return DEFAULTS;
  }
}
