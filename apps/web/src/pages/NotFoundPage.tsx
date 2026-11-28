import { BackLink } from '../components/BackLink'
import { useDocumentTitle } from '../lib/useDocumentTitle'

export function NotFoundPage() {
  useDocumentTitle('Página não encontrada')

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">Página não encontrada</h1>
      <BackLink />
    </div>
  )
}
