# RastreaEmendas

Plataforma web para rastreabilidade da execução de emendas parlamentares
destinadas ao estado da Paraíba.

## Componentes

- `frontend`: interface React.
- `backend`: API REST Node.js organizada como monolito modular.
- `etl`: pipeline Python de extração, transformação e carga.
- `backend/prisma`: contrato do banco PostgreSQL usado pela API, com o histórico de migrations.

A API e o ETL são executáveis independentes. Eles se integram pelo PostgreSQL,
sem compartilhar código de execução. As decisões e regras de dependência estão
documentadas em [docs/arquitetura-monolito-modular.md](docs/arquitetura-monolito-modular.md).

O mapa completo de pastas e os comandos por fonte estão em
[docs/estrutura-do-projeto.md](docs/estrutura-do-projeto.md).

## Back-end

```text
backend/src/
├── modules/
│   ├── federal-amendments/
│   │   ├── amendments/
│   │   ├── analytics/
│   │   ├── execution/
│   │   ├── exports/
│   │   ├── locations/
│   │   ├── organizations/
│   │   ├── parliamentarians/
│   │   └── traceability/
│   └── state-amendments/
├── shared/
└── app.ts
```

Na pasta `backend`, use `npm run dev` para desenvolvimento, `npm run build`
para compilar e `npm test` para executar a verificação automatizada.

Erros internos devolvem uma mensagem genérica, sem detalhe do banco ou do
Prisma; rotas desconhecidas devolvem 404 em JSON; e as listagens aceitam
`limit`/`offset`, com no máximo 500 itens por página.

## Executar localmente

Com PostgreSQL e as dependências instaladas, configure `DATABASE_URL` no
`.env` da raiz (SQLAlchemy) e em `backend/.env` (Prisma), além de
`PORTAL_API_KEY` no `.env` da raiz. Nunca versione esses arquivos.
Em dois terminais, execute `npm run dev` em `backend` e em `frontend`.
A interface abre em http://localhost:5173 e a API em http://localhost:4000.
`GET /health` verifica a conexão com o banco.

Instale as dependências em cada componente: `npm install` em `backend` e em
`frontend`, e `pip install -r etl/requirements.txt` na raiz. As versões do
ETL estão fixadas em `etl/requirements.txt` (compatíveis com Python 3.10).
No `backend`, gere o cliente do Prisma com `npm run prisma:generate`.

## Banco de dados (Prisma)

O esquema está em `backend/prisma/schema.prisma` e o histórico de migrations
em `backend/prisma/migrations/` (PostgreSQL, ver `migration_lock.toml`).
A migration inicial é `20261204230500_init`. Confira o estado do banco com
`npx prisma migrate status` na pasta `backend`.

Para criar uma nova migration em um banco de desenvolvimento:

```text
npx prisma migrate dev --name <nome>
```

Se o banco já tem as tabelas criadas fora das migrations, não use
`migrate reset`: ele apaga os dados. Gere a migration sem tocar no banco
e marque-a como aplicada:

```text
npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script | Out-File -Encoding utf8 prisma/migrations/<timestamp>_init/migration.sql
npx prisma migrate resolve --applied <timestamp>_init
```

No PowerShell do Windows, o redirecionamento `>` grava em UTF-16LE; use
`Out-File -Encoding utf8`, como acima, para gerar o `migration.sql` em UTF-8.

## RF-01: coleta e atualização

A carga local de 2023 e as verificações dos RF-01 a RF-05 estão registradas em
[docs/validacao-2023.md](docs/validacao-2023.md).

Na raiz, com o ambiente Python ativado:

```text
python -m etl.federal --years 2023-2026
python -m etl.federal --years 2023-2026 --refresh
python -m etl.federal.load_transferegov --years 2023-2026
python -m etl.state --years 2023-2026
python -m etl.state --years 2023-2026 --refresh
python -m etl.federal.enrich_documentos --years 2023
python -m etl.federal.load_favorecidos --years 2023
python -m etl.federal.load_nacionais --years 2023-2026
python -m etl.federal.load_despesas --years 2023
```

A carga federal lê também o arquivo aberto de emendas da CGU para incluir as
emendas "MÚLTIPLO" aplicadas inteiras na Paraíba; `--refresh` baixa esse arquivo
de novo. `load_nacionais` roda depois de `load_favorecidos` e guarda à parte as
emendas aplicadas em vários estados, com o que entes da Paraíba receberam
(ver [docs/emendas-multiplo-nacionais.md](docs/emendas-multiplo-nacionais.md)).

A primeira execução federal reutiliza o cache disponível. `--refresh` consulta
novamente listagens, detalhes de emendas e documentos; só substitui cada arquivo
de cache depois da respectiva consulta completa. A carga federal principal
atualiza e insere registros e remove os registros obsoletos do ano carregado,
isto é, os que desapareceram da fonte. Uma carga nova vazia não limpa nada,
e os dados estaduais não são tocados. Os demais carregadores federais
continuam só inserindo e atualizando (`load_nacionais` já substitui o ano).
Uma linha malformada é registrada e ignorada, sem derrubar a carga do ano.
Os valores e favorecidos dos documentos exigem o enriquecimento separado:
`python -m etl.federal.enrich_documentos` (pendentes) ou
`python -m etl.federal.enrich_documentos --retry-all` (também os já enriquecidos).
`--years 2023` restringe o enriquecimento às emendas daquele exercício,
incluindo os documentos executados em anos posteriores. Reexecutar o comando
retoma os documentos pendentes; uma resposta vazia da fonte continua pendente.
Os arquivos mensais de despesas são gravados apenas depois de um download
completo e válido, e cada mês é substituído em uma única transação.
O ETL estadual salva os registros brutos da CODATA antes da transformação em
`data/raw/state/pb/listagem_emendas_<ano>.json` e
`data/raw/state/pb/execucao_emendas_<ano>.json`. Por padrão, reutiliza os arquivos
existentes; `--refresh` consulta novamente os dois endpoints para os anos
selecionados. Cada cache é substituído de forma atômica somente após a coleta
completa. Falhas preservam o arquivo anterior e interrompem a respectiva carga,
sem usar silenciosamente dados antigos. Os arquivos JSON contêm os registros
originais; a data de modificação indica quando foram salvos. O cache não expira
automaticamente nem mantém histórico de versões.
A coleta estadual e o Transferegov usam tentativas com espera exponencial. A substituição da execução estadual de cada
ano é transacional: uma falha na inserção desfaz também a exclusão anterior.
Não existe agendamento automático dessas rotinas.

## RF-02 a RF-05: consulta

- A listagem federal filtra município, função, parlamentar, órgão/UG e exercício
  (2023 a 2026, ou todos). Um resultado vazio pode significar ausência de carga.
- O detalhe mantém as três fases da execução visíveis, mesmo sem documentos.
- A distribuição por função usa alocações; a distribuição por UG usa documentos
  da respectiva fase. Valores ausentes são identificados e totais incompletos
  são marcados como parciais. As duas bases podem ter abrangências e datas de
  atualização diferentes; seus totais não são necessariamente conciliados.
- Painel e detalhe mostram a diferença empenhado menos pago e a relação entre
  eles. A diferença não é tratada como saldo disponível ou dívida comprovada;
  pagamentos podem incluir restos a pagar. Com empenhado zero, a razão não é
  calculada.
- Nas emendas federais, o pago é o **pago até hoje**: o que a CGU registra no
  ano da emenda mais os restos a pagar quitados nos anos seguintes. O saldo
  \"ainda a pagar\" é empenhado menos pago e restos cancelados; o campo de restos
  inscritos da CGU não é usado, porque nas emendas de 2024 ele conta o saldo duas
  vezes. O
  liquidado continua sendo só o do ano da emenda.
- O recorte é pelo exercício da emenda (2023 a 2026). Restos a pagar de emendas
  anteriores, ainda pagos nesse período, ficam fora; o tamanho dessa lacuna está
  em [docs/emendas-multiplo-nacionais.md](docs/emendas-multiplo-nacionais.md).

As telas de visão geral e consulta permitem escolher a origem federal (CGU)
ou estadual (CODATA). A origem estadual consulta a listagem e execução carregadas
pelo ETL estadual, vinculadas por ano e número da emenda, com filtros por
beneficiário, parlamentar, função, órgão e exercício. A cobertura territorial
por municípios permanece nas fontes federais.

Contratos, limites e verificações da consulta estadual estão em
[docs/consulta-estadual.md](docs/consulta-estadual.md).

Verificações: `npm test` em `backend` (34 testes), `npm run build` e
`npm run test:ui` em `frontend`, e
`python -m unittest discover -s etl/tests -v` na raiz (46 testes).

Pessoas físicas não são identificadas: a interface mostra só a contagem e o
valor do grupo, e o CSV de `/export/destinos` agrega o grupo sem nomes.
Links de fonte e de documento só são ativados quando são HTTP(S) sem
credenciais; um valor como `javascript:` não vira link. As exportações de
documentos por emenda e de emendas nacionais ainda expõem o nome do
favorecido; a máscara nelas é um passo pendente.

## Evidências complementares

A tela de Municípios inclui [mapa interativo da Paraíba](docs/mapa-municipios.md),
com os 223 municípios, filtros de exercício/origem e vínculos federais e estaduais.

O detalhe federal e estadual integra convênios, contratos, entidades citadas,
relatórios do Transferegov, gastos locais e medições candidatas do SICONV.
Cada registro mostra fonte, coleta, regra de vínculo e seu grau de confirmação.
Há importação de documentos revisados para solicitação original e entrega.
Consulte [cargas, revisão documental e limites](docs/evidencias-complementares.md).

```text
python -m etl.evidence --years 2023-2026
python -m etl.evidence --years 2023-2026 --sources siconv,queue
```

## Arquitetura e testes de integração

Consulte [KISS, SOLID e padrões GoF](docs/arquitetura-monolito-modular.md) e
[a suíte E2E com PostgreSQL real](docs/testes-e2e.md). Execute
`npm run test:e2e` na pasta `frontend` para validar desktop e celular
em um schema temporário, preservando a base original.
