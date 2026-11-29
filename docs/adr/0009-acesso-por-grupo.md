# ADR 0009: Acesso por grupo, com dono e membros

- **Status:** aceito
- **Data:** 2026-11-28

## Contexto

O dono do projeto escolheu "membros por e-mail": o dono do grupo adiciona o e-mail de
pessoas cadastradas, que veem e lançam no grupo. Já existem grupos criados sem login.

## Decisão

- Quem cria o grupo é o dono. O acesso fica na tabela `group_members`, com o papel `owner`
  ou `member`, e no máximo um dono por grupo.
- Membros veem tudo do grupo, adicionam participantes e lançam, editam e excluem despesas.
  Só o dono gerencia membros. O dono não sai do grupo.
- Quem não tem acesso recebe o mesmo `404` de um grupo que não existe.
- Conta e participante não são ligados.
- Grupos antigos ficam sem dono e invisíveis. A migração não apaga nem atribui nada; um
  comando local, executado somente à mão, entrega os grupos sem dono a uma conta. Sobre os
  dados do dono do projeto, só com a aprovação dele.

## Consequências

- Depois que o login for implementado, os grupos antigos somem da tela até o comando ser
  executado.
- Atribuir automaticamente à primeira conta foi descartado: quem se cadastrasse primeiro na
  rede ficaria com os dados.
- Não há transferência de dono nem convite por link. Grupo cujo dono perdeu a senha segue
  acessível aos membros, mas ninguém pode gerenciar os membros.
- Qualquer membro pode excluir despesas, inclusive as lançadas por outra pessoa, e não há
  registro de quem fez.
- Os membros veem o e-mail uns dos outros.
