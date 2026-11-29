const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700'

// Alvos de toque com pelo menos 44px de altura.
export const styles = {
  focusRing,
  primaryButton: `min-h-11 rounded-lg bg-emerald-700 px-4 font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-600 ${focusRing}`,
  secondaryButton: `min-h-11 rounded-lg border border-slate-500 bg-white px-4 font-semibold text-slate-900 hover:bg-slate-100 ${focusRing}`,
  // `text-base` (16px) evita o zoom automático do iPhone ao tocar no campo.
  input: `min-h-11 w-full min-w-0 rounded-lg border bg-white px-3 text-base text-slate-900 [&[readonly]]:bg-slate-100 disabled:bg-slate-100 ${focusRing}`,
  // Link de seção do grupo; o atual fica preenchido.
  tab: `flex min-h-11 items-center justify-center rounded-lg border border-emerald-700 px-3 font-semibold text-emerald-800 aria-[current=page]:bg-emerald-700 aria-[current=page]:text-white ${focusRing}`,
  card: 'rounded-lg border border-slate-300 bg-white',
  fieldError: 'text-sm font-medium text-red-700',
  backLink: `inline-flex min-h-11 items-center self-start rounded font-semibold text-emerald-800 underline underline-offset-4 ${focusRing}`,
}
