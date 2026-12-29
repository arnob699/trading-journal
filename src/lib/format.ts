export function formatCurrency(amount: number, currency = "USD"): string {
  const num = Number(amount || 0);
  const abs = Math.abs(num).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const prefix = currency === "USD" ? "$" : `${currency} `;
  return num < 0 ? `-${prefix}${abs}` : `${prefix}${abs}`;
}

export function formatSignedCurrency(amount: number, currency = "USD"): string {
  const num = Number(amount || 0);
  const abs = Math.abs(num).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const prefix = currency === "USD" ? "$" : `${currency} `;
  if (num > 0) return `+${prefix}${abs}`;
  if (num < 0) return `-${prefix}${abs}`;
  return `${prefix}0.00`;
}

export function pnlTextClass(amount: number): string {
  if (amount > 0) return "text-[var(--pos)]";
  if (amount < 0) return "text-[var(--neg)]";
  return "text-[var(--muted)]";
}

export function formatPhaseLabel(phase: string | null): string {
  if (!phase) return "—";
  return phase.charAt(0).toUpperCase() + phase.slice(1);
}
