import { useEffect, useRef } from 'react'
import type { Participant } from '../api/types'

export interface ParticipantsQuery {
  data: Participant[] | undefined
  refetch: () => unknown
}

/**
 * Nome de cada participante pelo id. Um id desconhecido é de alguém que entrou no grupo
 * depois da busca: os participantes são buscados de novo, uma vez por id.
 */
export function useParticipantNames({ data, refetch }: ParticipantsQuery, ids: string[]) {
  const names = new Map(data?.map((participant) => [participant.id, participant.name]))
  const searched = useRef(new Set<string>())
  const unknownKey = data ? [...new Set(ids.filter((id) => !names.has(id)))].join() : ''

  useEffect(() => {
    const fresh = unknownKey.split(',').filter((id) => id && !searched.current.has(id))
    if (fresh.length === 0) return
    fresh.forEach((id) => searched.current.add(id))
    void refetch()
  }, [unknownKey, refetch])

  return (id: string) => names.get(id) ?? 'Nome indisponível'
}
