import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { errorMessage, hasCode, mayHaveBeenSaved } from '../api/errors'
import { useGroupCache, useGroups, useMembers, useRemoveMember } from '../api/queries'
import { useSession } from '../api/session'
import type { Member } from '../api/types'
import { useConfirmations } from '../components/confirmation'
import { ConfirmPanel } from '../components/ConfirmPanel'
import { MemberForm } from '../components/MemberForm'
import { QueryList } from '../components/QueryList'
import { styles } from '../components/styles'
import { useGroupContext } from './groupContext'

const ROLES = { owner: 'Dono', member: 'Membro' }

export function MembersSection() {
  const { groupId } = useGroupContext()
  const me = useSession().data?.user
  const members = useMembers(groupId)
  const groupName = useGroups().data?.find((group) => group.id === groupId)?.name
  const removeMember = useRemoveMember(groupId)
  const cache = useGroupCache(groupId)
  const navigate = useNavigate()
  // Uma confirmação por vez no grupo.
  const [target, setTarget] = useState<Member | null>(null)
  const confirmations = useConfirmations()
  const keyOf = (member: Member) => `member:${member.user_id}`
  const confirming = target && confirmations.current === keyOf(target) ? target : null
  const [panelError, setPanelError] = useState<string | null>(null)
  // Aviso que continua na tela depois que a confirmação fecha.
  const [notice, setNotice] = useState<{ message: string; failed: boolean } | null>(null)
  const noticeRef = useRef<HTMLParagraphElement>(null)
  const sending = useRef(false)

  useEffect(() => {
    if (notice) noticeRef.current?.focus()
  }, [notice])

  const myRole = members.data?.find((member) => member.user_id === me?.id)?.role
  const owner = myRole === 'owner'
  const busy = removeMember.isPending

  function close() {
    if (target) confirmations.close(keyOf(target))
    setTarget(null)
  }

  function open(member: Member) {
    setNotice(null)
    setPanelError(null)
    removeMember.reset()
    setTarget(member)
    confirmations.open(keyOf(member))
  }

  function finish(message: string, failed = false) {
    close()
    setNotice({ message, failed })
  }

  function confirm(member: Member) {
    if (sending.current) return
    sending.current = true
    setPanelError(null)
    const leaving = member.user_id === me?.id

    function left() {
      // Navega antes de apagar o grupo, para a tela não o procurar de novo.
      void navigate('/', { replace: true, state: { notice: 'left', name: groupName } })
      cache.forget()
    }

    removeMember.mutate(member.user_id, {
      onSuccess: () => {
        if (leaving) return left()
        cache.removeMember(member.user_id)
        finish(`${member.email} foi removido do grupo.`)
      },
      onError: (error) => {
        if (hasCode(error, 'member_not_found')) {
          cache.removeMember(member.user_id)
          finish(errorMessage(error), true)
        } else if (hasCode(error, 'owner_required') || hasCode(error, 'owner_cannot_leave')) {
          finish(errorMessage(error), true)
        } else {
          setPanelError(
            mayHaveBeenSaved(error)
              ? `Não deu para confirmar. Confira a lista antes de tentar de novo. ${errorMessage(error)}`
              : errorMessage(error),
          )
        }
        // A lista, o papel ou o próprio acesso podem ter mudado.
        cache.refresh()
      },
      onSettled: () => {
        sending.current = false
      },
    })
  }

  const panel = confirming && (
    <ConfirmPanel
      title={
        confirming.user_id === me?.id
          ? `Sair do grupo “${groupName ?? 'este grupo'}”?`
          : `Remover ${confirming.email} do grupo?`
      }
      description={
        confirming.user_id === me?.id
          ? 'Você deixa de ver o grupo. Só o dono pode adicionar você de novo.'
          : 'A conta deixa de ver o grupo. Participantes e despesas não mudam.'
      }
      confirmLabel={confirming.user_id === me?.id ? 'Sair' : 'Remover'}
      pendingLabel={confirming.user_id === me?.id ? 'Saindo…' : 'Removendo…'}
      pending={busy}
      error={panelError}
      onConfirm={() => confirm(confirming)}
      onCancel={close}
    />
  )

  return (
    <div className="flex flex-col gap-6">
      {owner && (
        <MemberForm
          groupId={groupId}
          onOwnerRequired={(message) => finish(message, true)}
        />
      )}

      <section aria-labelledby="members-title" className="flex flex-col gap-3">
        <h2 id="members-title" className="text-lg font-semibold">
          Membros{members.data ? ` (${members.data.length})` : ''}
        </h2>
        <p
          ref={noticeRef}
          role={notice?.failed ? 'alert' : 'status'}
          tabIndex={-1}
          className={
            notice
              ? `rounded-lg border p-3 text-sm font-medium wrap-anywhere ${notice.failed ? 'border-red-700 bg-red-50 text-red-800' : 'border-emerald-700 bg-emerald-50 text-emerald-900'}`
              : 'sr-only'
          }
        >
          {notice?.message}
        </p>
        <QueryList query={members} loadingMessage="Carregando membros…" emptyMessage="Sem membros.">
          {(items) => (
            <ul aria-labelledby="members-title" className={`divide-y divide-slate-200 ${styles.card}`}>
              {items.map((member) => (
                <li key={member.user_id} className="flex flex-col gap-2 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    <div className="min-w-0">
                      <p className="font-semibold wrap-anywhere">{member.email}</p>
                      <p className="text-sm text-slate-600">
                        {ROLES[member.role]}
                        {member.user_id === me?.id && ' (você)'}
                      </p>
                    </div>
                    {owner && member.role !== 'owner' && confirming?.user_id !== member.user_id && (
                      <button
                        type="button"
                        onClick={() => open(member)}
                        disabled={confirmations.busy}
                        aria-label={`Remover ${member.email}`}
                        className={styles.dangerOutlineButton}
                      >
                        Remover
                      </button>
                    )}
                  </div>
                  {confirming?.user_id === member.user_id && panel}
                </li>
              ))}
            </ul>
          )}
        </QueryList>
        {myRole === 'member' && confirming?.user_id !== me?.id && (
          <button
            type="button"
            onClick={() => open(members.data!.find((member) => member.user_id === me?.id)!)}
            disabled={confirmations.busy}
            className={styles.dangerOutlineButton}
          >
            Sair do grupo
          </button>
        )}
      </section>
    </div>
  )
}
