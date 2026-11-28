# ADR 0001: Dinheiro em centavos (inteiros)

- **Status:** aceito
- **Data:** 2026-11-28

## Contexto

O Rachaí divide contas entre pessoas. Números de ponto flutuante não representam com
exatidão a maioria das frações decimais (`0.1 + 0.2` não é `0.3`), e os erros se
acumulam em somas e divisões. Um centavo que some ou aparece é um defeito visível.

## Decisão

Todo valor monetário é um **inteiro em centavos** de real (R$ 12,34 é `1234`). Vale para
o banco, a API, as regras de negócio, o frontend e os testes. Float nunca é usado para
dinheiro.

| Onde | Regra |
| --- | --- |
| Banco | coluna `BIGINT` |
| API (Pydantic) | inteiro estrito: rejeita `12.34`, `1234.0` e `"1234"` |
| Nomes | sufixo `_cents` (por exemplo, `amount_cents`) |
| Python | divisão inteira (`//` e `%`), nunca `/` |
| Web | converte para `R$` só para exibir |
| Entrada na tela | converte o texto digitado em centavos sem passar por float (nada de `parseFloat(x) * 100`) |

### Divisão com resto

A soma das partes é sempre igual ao total. Ao dividir um valor positivo `total` entre
`n` pessoas, cada uma recebe `total // n`, e os `total % n` centavos restantes são
distribuídos um a um, em uma ordem estável.

Exemplo: R$ 10,00 entre 3 pessoas resulta em `334`, `333` e `333`.

A ordem estável e os limites de valor (mínimo, máximo, zero e negativos) são definidos no
contrato de cada funcionalidade.

## Consequências

- Cálculos exatos e testes simples, comparando inteiros.
- A conversão para exibição e a leitura da entrada ficam concentradas no frontend.
- Em JavaScript, os valores precisam ficar dentro de `Number.MAX_SAFE_INTEGER`; a API
  deve impor limites bem abaixo disso.
- Suportar outras moedas, com número diferente de casas decimais, exigirá um novo ADR.
