# ADR 0016: Migração da Sprint 5 sem apagar dados

- **Status:** aceito
- **Data:** 2026-11-30

## Contexto

Já existem contas por e-mail, participantes sem conta, membros e grupos sem dono. A
mudança não pode apagar nada do que existe. O banco não sabe qual participante
corresponde a qual conta.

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
- **Conta antiga com senha esquecida:** um comando local,
  [`reset_legacy_password`](../api.md#conta-antiga-com-a-senha-esquecida), cria uma senha
  temporária, só para conta ainda sem telefone, com confirmação e somente à mão. Não abre
  nada pela rede, e quem pode executá-lo já tem acesso ao banco.
- "Nada é apagado" vale para a migração. Excluir um participante nunca usado, ação que
  existe desde a Sprint 4 ([ADR 0011](0011-editar-e-excluir-grupos-e-participantes.md)),
  continua.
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
- Uma conta antiga cuja senha foi esquecida depende de quem administra o computador, que
  pode assim assumir qualquer conta ainda não atualizada: é preciso confirmar pessoalmente
  quem pediu. O comando não vale para conta com telefone; quem perde senha e código dessa
  conta continua sem recuperação ([ADR 0015](0015-senhas-e-recuperacao.md)).
- Voltar à versão anterior depois de usar a nova exige restaurar a cópia feita antes.
- Atualizar uma instalação com dados reais exige **cópia de segurança antes e aprovação do
  dono do projeto**: o Compose aplica a migração sozinho ao subir.
