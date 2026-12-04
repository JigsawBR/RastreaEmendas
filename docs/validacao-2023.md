# Carga e validação do exercício de 2023

Conferência atualizada em 31/10/2026 na base local, depois da carga completa de
29–30/10/2026. O recorte federal inclui as emendas com localidade da Paraíba na
CGU e as emendas "MÚLTIPLO" que o arquivo aberto da CGU aponta como aplicadas
só na Paraíba (ver [emendas-multiplo-nacionais.md](emendas-multiplo-nacionais.md)).
A primeira conferência, de 05/10/2026, só tinha o recorte explícito: 81 emendas
e R$ 187,0 mi empenhados.

## Dados disponíveis

- 178 emendas federais, 19 parlamentares e 25 localidades.
- 178 alocações, preservando o grão emenda × função × localidade:
  - 51 emendas com município explícito (R$ 58,1 mi empenhados);
  - 30 no balde "PARAÍBA (UF)" (R$ 128,9 mi);
  - 97 "MÚLTIPLO", repartidas entre vários municípios da PB (R$ 657,8 mi).
- 5.755 documentos distintos, com 6.119 vínculos a emendas.
- 2.272 vínculos de empenho, 1.686 de liquidação e 2.161 de pagamento.
- Todos os documentos foram detalhados, e as 46 UGs executoras têm nome resolvido.
- Nenhum empenho ou pagamento ficou sem valor informado. Em 1.660 registros
  de liquidação, a fonte não informou o valor; o banco mantém `NULL`.
- Cadeia completa (empenho, liquidação e pagamento) em 175 das 178 emendas
  (98,3%).

| Indicador das alocações de 2023 | Valor |
| --- | ---: |
| Empenhado | R$ 844.859.363,43 |
| Liquidado no ano da emenda | R$ 639.120.097,58 |
| Pago no ano da emenda | R$ 638.280.740,90 |
| Restos a pagar pagos nos anos seguintes | R$ 179.299.585,29 |
| **Pago até hoje** | **R$ 817.580.326,19** |
| Restos a pagar cancelados | R$ 5.541,24 |
| Ainda a pagar (empenhado − pago até hoje − cancelado) | R$ 27.273.496,00 |
| Relação pago até hoje / empenhado | 96,77% |

O "pago até hoje" é o que o sistema mostra desde 30/10/2026. Contando só o
pago no ano da emenda, a relação seria 75,55%. O campo "restos inscritos" da
CGU não entra no cálculo, porque seu significado muda entre exercícios: nas
emendas de 2023 e 2025 ele coincide com o saldo a pagar, mas nas de 2024 soma
o saldo do fim de 2024 ao saldo atual, contando o mesmo valor duas vezes
(R$ 222,2 mi inscritos contra R$ 49,1 mi a pagar).

Também estão carregadas 532 emendas estaduais e 524 registros estaduais de
execução, 385 planos e 394 empenhos do Transferegov, 1.341 registros de
favorecidos e 1.591 linhas de despesas federais dos 12 meses de 2023. À parte
do recorte, 24 emendas nacionais de 2023 têm favorecido na Paraíba. Essas bases
são complementares: seus valores não devem ser somados entre si.

## RF-01 a RF-05

| RF | Implementação e conferência |
| --- | --- |
| RF-01 | ETLs da CGU (API e arquivos abertos), Transferegov e portal estadual executados para 2023 a 2026. Enriquecimento retomável; nova execução confirmou zero documentos pendentes. Downloads completos e validados antes de publicar o cache; substituição mensal transacional. |
| RF-02 | 2023 disponível nos seletores. Filtros de exercício, município, parlamentar, função e órgão conferidos na API, além de filtros combinados na interface. As emendas estaduais têm consulta própria. |
| RF-03 | Cadeias das 178 emendas disponíveis. Os três estágios continuam disponíveis quando uma fase não tem documentos. Documentos de execução posterior permanecem ligados à emenda de 2023. |
| RF-04 | Função usa alocações; UG usa documentos de cada fase. Valores ausentes e totais parciais são identificados, e empenhos não são apresentados como pagamentos efetivados. |
| RF-05 | Painel e detalhe mostram empenhado, pago até hoje (com a parte paga no ano e a parte paga depois) e o que ainda falta pagar. A soma dos documentos de pagamento não é usada como total: 252 ordens bancárias da base pagam mais de uma emenda. |

Os testes do ETL e do back-end passaram, assim como a compilação, a
verificação da interface e os testes de ponta a ponta. A revalidação dos
valores na carga de 29/10/2026 não encontrou divergências, e nenhuma alocação
de 2023 precisou de correção em `correcao_alocacao`.
Quantidade de emendas nos demais exercícios: 189 em 2024, 177 em 2025 e 145 em
2026.

## Cobertura e atualização

As linhas de 2023 que o arquivo aberto da CGU marca com UF Paraíba estão todas
na base. A conferência cruzada de 30/10/2026 não encontrou nenhuma faltando.
Emendas "Nacional" ou repartidas entre estados ficam fora dos totais e
aparecem em `/emendas-nacionais`. Emendas de exercícios anteriores a 2023
pagas a partir de 2023 ficam fora do recorte, por decisão com o orientador.

Para renovar listagens, documentos e o arquivo aberto, use
`python -m etl.federal --years 2023 --refresh` e depois
`python -m etl.federal.enrich_documentos --years 2023`. Os totais dos
documentos podem divergir das alocações por incluírem execução em outros
exercícios e documentos compartilhados entre emendas.
