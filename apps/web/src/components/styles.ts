const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700'

// Alvos de toque com pelo menos 44px de altura.
export const styles = {
  focusRing,
  primaryButton: `min-h-11 rounded-lg bg-emerald-700 px-4 font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-600 ${focusRing}`,
  secondaryButton: `min-h-11 rounded-lg border border-slate-500 bg-white px-4 font-semibold text-slate-900 hover:bg-slate-100 disabled:cursor-not-allowed disabled:border-slate-400 disabled:text-slate-500 ${focusRing}`,
  // `text-base` (16px) evita o zoom automático do iPhone ao tocar no campo.
  input: `min-h-11 w-full min-w-0 rounded-lg border bg-white px-3 text-base text-slate-900 [&[readonly]]:bg-slate-100 disabled:bg-slate-100 ${focusRing}`,
  dangerButton: `min-h-11 rounded-lg bg-red-700 px-4 font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:bg-slate-600 ${focusRing}`,
  dangerOutlineButton: `min-h-11 rounded-lg border border-red-700 bg-white px-4 font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:border-slate-400 disabled:text-slate-500 ${focusRing}`,
  empty: 'rounded-lg border border-dashed border-slate-400 p-4 text-slate-600',
  // Link de seção do grupo; o atual fica preenchido. Em tela estreita, quebra a linha.
  tab: `flex min-h-11 flex-auto items-center justify-center rounded-lg border border-emerald-700 px-2 text-sm font-semibold sm:text-base text-emerald-800 aria-[current=page]:bg-emerald-700 aria-[current=page]:text-white ${focusRing}`,
  card: 'rounded-lg border border-slate-300 bg-white',
  fieldError: 'text-sm font-medium text-red-700',
  backLink: `inline-flex min-h-11 items-center self-start rounded font-semibold text-emerald-800 underline underline-offset-4 ${focusRing}`,
}
