# ADR 0016: Migração da Sprint 5 sem apagar dados

- **Status:** aceito
- **Data:** 2026-11-30

## Contexto

Já existem contas por e-mail, participantes sem conta, membros e grupos sem dono. Nada pode
ser apagado. O banco não sabe qual participante corresponde a qual conta.

## Decisão

- A migração do banco **só acrescenta** colunas e a tabela de convites, e torna o e-mail
  opcional. Não adivinha vínculos.
- **Conta antiga:** atualiza o cadastro uma vez, com e-mail e senha antiga, informando
  nome, telefone e senha nova. Todas passam, assim, a cumprir a regra nova.
- **Líder antigo:** assume cada grupo escolhendo qual participante é, ou criando um.
- **Membros antigos:** voltam por convite.
- **Participantes sem conta:** ficam inativos, com o histórico, até um convite com
  `participant_id`.
- **Grupos sem dono:** `assign_groups --phone` registra a liderança pendente.
- `group_members` permanece. Removê-la, ou apagar e-mails antigos, é outra decisão, com a
  aprovação do dono do projeto.

Descartados: criar um participante automático para cada membro, o que duplicaria pessoas no
mesmo grupo; deixar participantes antigos entrarem em despesas novas, o que contraria o
pedido de só aparecer depois de aceitar.

## Consequências

- Depois de atualizar, **os grupos somem até o líder concluir** os passos, e os membros
  perdem o acesso até novo convite.
- Enquanto os convites não forem aceitos, o líder só consegue lançar despesas entre os
  ativos; dívidas antigas continuam visíveis e podem ser quitadas.
- Uma conta antiga cuja senha foi esquecida não consegue se atualizar.
- Voltar à versão anterior depois de usar a nova exige restaurar a cópia feita antes.
- Atualizar uma instalação com dados reais exige **cópia de segurança antes e aprovação do
  dono do projeto**: o Compose aplica a migração sozinho ao subir.
