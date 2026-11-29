/** O destino guardado no estado da navegação, ou a lista de grupos. */
export function returnPath(state: unknown): string {
  const from = (state as { from?: unknown } | null)?.from
  // Só caminhos deste site: `//outro.endereco` levaria para fora.
  return typeof from === 'string' && /^\/(?!\/)/.test(from) ? from : '/'
}
