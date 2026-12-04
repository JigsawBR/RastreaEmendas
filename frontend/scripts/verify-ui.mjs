import assert from "node:assert/strict";
import { createServer } from "vite";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
});
const summary = {
  ano: 2024,
  totalEmendas: 1,
  totalParlamentares: 1,
  totalLocalidades: 1,
  valorEmpenhado: 1000000,
  valorLiquidado: 750000,
  valorPago: 600000,
  valorPagoExercicio: 450000,
  valorRestoPago: 150000,
  valorCancelado: 0,
  valorAPagar: 400000,
  taxaExecucao: 0.6,
  porFuncao: ["Saúde", "Educação", "Cultura", "Esporte", "Turismo", "Urbanismo", "Defesa", "Ciência"]
    .map((funcao, i) => ({ funcao, empenhado: 800000 - i * 100000, pago: 100000 })),
};
const item = {
  codigoEmenda: "20240001",
  numeroEmenda: "001",
  ano: 2024,
  nomeAutor: "Parlamentar de teste",
  tipoEmenda: "Individual",
  localidades: ["João Pessoa - PB"],
  funcoes: ["Saúde"],
  valorEmpenhado: 1000000,
  valorLiquidado: 750000,
  valorPago: 600000,
  rastreabilidade: { atendidos: 4, total: 5, ausentes: ["liquidacao"] },
  repasseMunicipio: 250000,
};
const payments = { valorPagoExercicio: 450000, valorRestoPago: 150000, valorCancelado: 0, valorAPagar: 400000 };
async function render(module, url, populate, props = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  populate(client);
  const { default: Component } = await server.ssrLoadModule(module);
  const output = renderToStaticMarkup(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(
        MemoryRouter,
        { initialEntries: [url] },
        React.createElement(
          Routes,
          null,
          React.createElement(Route, {
            path: module.includes("StateAmendmentDetail")
              ? "/emendas-estaduais/:ano/:numero"
              : module.includes("AmendmentDetail")
                ? "/emendas/:codigo"
                : "*",
            element: React.createElement(Component, props),
          }),
        ),
      ),
    ),
  );
  assert.ok(!output.includes("NaN"), "Valores não podem produzir NaN");
  client.clear();
  return output;
}
try {
  const { quantileBreaks, classOf, classLabels } = await server.ssrLoadModule("/src/features/territory/scale.ts");
  const evenly = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  assert.deepEqual(quantileBreaks(evenly), [30, 50, 70, 90], "quintis ignoram zero");
  assert.deepEqual([0, 10, 30, 100].map((v) => classOf(v, [30, 50, 70, 90])), [0, 1, 2, 5]);
  assert.deepEqual(quantileBreaks([5, 5, 5, 5, 9]), [9], "valores repetidos fundem faixas");
  assert.equal(classLabels([5, 5, 5, 5, 9], [9]).length, 2);
  assert.deepEqual(quantileBreaks([0, 0]), []);
  assert.deepEqual(classLabels([0], []), []);
  const home = await render("/src/pages/Home.tsx", "/?ano=2024", (c) => {
    c.setQueryData(["resumo", "federal", 2024], summary);
    c.setQueryData(["orgaos", 2024], { ano: 2024, items: [
      { codigoOrgao: "36000", nomeOrgao: "MINISTERIO DA SAUDE", emendas: 2, documentos: 3, documentosSemValor: 0, valorEmpenhado: 900000 },
      { codigoOrgao: null, nomeOrgao: "Órgão não identificado", emendas: 1, documentos: 1, documentosSemValor: 0, valorEmpenhado: 1000 },
    ] });
    c.setQueryData(["parlamentares", 2024], { ano: 2024, items: [
      { nomeAutor: "Parlamentar de teste", quantidadeEmendas: 1, valorEmpenhado: 1000000, valorLiquidado: 750000, valorPago: 600000 },
    ] });
  });
  assert.match(home, /Por órgão executor/);
  assert.ok(home.includes("orgao=36000"), "o órgão federal filtra pelo código, como o estadual");
  assert.ok(!home.includes("orgao=%C3%93rg%C3%A3o"), "órgão não identificado não vira filtro");
  assert.match(home, /Por parlamentar/);
  assert.ok(home.includes("parlamentar=Parlamentar%20de%20teste"));
  assert.match(home, /1 emenda · pago/);
  assert.match(home, /Do compromisso ao pagamento/);
  assert.match(home, /60,0%/, "percentual no formato brasileiro");
  assert.match(home, /Pago até hoje/, "o pago federal inclui restos a pagar");
  assert.match(home, /em anos seguintes/);
  assert.match(home, /Ainda a pagar: R\$\s400\.000,00/);
  assert.match(home, /Por função/);
  assert.match(home, /Demais funções \(2\)/, "a cauda de funções é agrupada");
  assert.ok(!home.includes("Defesa"), "só as seis maiores funções aparecem por nome");
  assert.match(home, /Encontre uma emenda/);
  assert.ok(home.includes("/emendas?origem=federal&amp;ano=2024"));
  assert.ok(home.indexOf("Encontre uma emenda") < home.indexOf("Empenhado"), "a busca vem antes dos indicadores");
  // Destinos: a barra e os grupos expandem, e pessoas físicas não são
  // identificadas pelo nome (só o CPF é mascarado na fonte).
  const destino = {
    ano: 2024,
    valorTotal: 1500,
    grupos: [
      { destino: "municipio", rotulo: "Repasse a município", descricao: "Empenhos destinados a uma prefeitura ou fundo municipal.", documentos: 1, missingValueCount: 0, valor: 1000, favorecidos: [{ nome: "PREFEITURA MUNICIPAL DE TESTE", municipio: "Cajazeiras", uf: "PB", codigoIbge: "2503704", valor: 1000 }] },
      { destino: "pessoa_fisica", rotulo: "Pessoa física", descricao: "O CPF é mascarado na fonte, então o favorecido não é identificável.", documentos: 2, missingValueCount: 0, valor: 500, favorecidos: [{ nome: "FULANO DE TAL", municipio: "João Pessoa", uf: "PB", codigoIbge: "2507507", valor: 500 }] },
    ],
  };
  const homeDestino = await render("/src/pages/Home.tsx", "/?ano=2024", (c) => {
    c.setQueryData(["resumo", "federal", 2024], summary);
    c.setQueryData(["destino", 2024], destino);
  });
  assert.match(homeDestino, /Destinação dos empenhos/);
  assert.ok(homeDestino.includes('aria-expanded="false"'), "o grupo de destinos expande e colapsa");
  // Os favorecidos só são renderizados com o grupo expandido (o SSR parte do
  // estado colapsado), então o conteúdo expandido é verificado renderizando
  // o componente com os grupos abertos.
  const destinoAberto = await render(
    "/src/features/federal-amendments/components/FundingDestinations.tsx",
    "/?ano=2024",
    (c) => c.setQueryData(["destino", 2024], destino),
    { ano: 2024, defaultAberto: true },
  );
  assert.match(destinoAberto, /PREFEITURA MUNICIPAL DE TESTE/, "outros destinos continuam listando o favorecido");
  assert.ok(!destinoAberto.includes("FULANO DE TAL"), "pessoa física não é identificada pelo nome");
  assert.match(destinoAberto, /identidade não identificável/, "pessoa física aparece só agregada");
  assert.ok(destinoAberto.includes('aria-expanded="true"'), "o grupo aberto marca aria-expanded");
  const zero = await render("/src/pages/Home.tsx", "/?ano=2024", (c) =>
    c.setQueryData(["resumo", "federal", 2024], {
      ...summary,
      valorEmpenhado: 0,
    }),
  );
  assert.match(zero, /empenhado zero/);
  const empty = await render("/src/pages/Home.tsx", "/?ano=2024", (c) =>
    c.setQueryData(["resumo", "federal", 2024], {
      ...summary,
      totalEmendas: 0,
    }),
  );
  assert.match(empty, /não comprova ausência/);
  const list = await render(
    "/src/pages/EmendasList.tsx",
    "/emendas?ano=2024&municipio=Jo%C3%A3o+Pessoa&pagina=2",
    (c) => {
      c.setQueryData(
        [
          "emendas",
          "federal",
          {
            ano: 2024,
            municipio: "João Pessoa",
            parlamentar: undefined,
            funcao: undefined,
            orgao: undefined,
            limit: 20,
            offset: 20,
          },
        ],
        { items: [item], total: 41, limit: 20, offset: 20 },
      );
      c.setQueryData(["resumo", "federal", 2024], summary);
    },
  );
  assert.match(list, /João Pessoa/);
  assert.match(list, /Página 2 de 3/);
  assert.match(list, /Exportar CSV/);
  assert.match(list, /COMPLETUDE/);
  assert.match(list, /4\/5/, "selo do RF-08 na lista");
  assert.match(list, /Falta: liquidação/, "a lista diz qual critério falta");
  assert.match(list, /Empenhado para a prefeitura ou fundos do município: R\$\s250\.000,00/);
  assert.match(list, /Ordenar por/);
  assert.ok(list.includes("001 / 2024"));
  const sorted = await render(
    "/src/pages/EmendasList.tsx",
    "/emendas?ano=2024&ordem=rastreabilidade",
    (c) => {
      c.setQueryData(
        ["emendas", "federal", { ano: 2024, ordem: "rastreabilidade", limit: 20, offset: 0 }],
        { items: [item], total: 1, limit: 20, offset: 0 },
      );
      c.setQueryData(["resumo", "federal", 2024], summary);
    },
  );
  assert.ok(sorted.includes('<option value="rastreabilidade" selected="">'), "ordem vem da URL");
  assert.match(sorted, /1 emendas encontradas/, "a consulta foi feita com a ordem da URL");
  const detail = await render(
    "/src/features/federal-amendments/pages/AmendmentDetail.tsx",
    {
      pathname: "/emendas/20240001",
      state: {
        backTo: "/emendas?ano=2024&municipio=Jo%C3%A3o+Pessoa&pagina=2",
      },
    },
    (c) => {
      c.setQueryData(["emenda", "20240001"], {
        ...item,
        ...payments,
        alocacoes: [],
      });
      c.setQueryData(["cadeia", "20240001"], {
        totalDocumentos: 1,
        estagios: ["Empenho", "Liquidação", "Pagamento"].map((estagio) => ({
          estagio,
          quantidade: estagio === "Pagamento" ? 1 : 0,
          documentos:
            estagio === "Pagamento"
              ? [
                  {
                    codigoDocumento: "000001000012024OB000001",
                    valorDocumento: null,
                    data: null,
                    orgaoExecutor: null,
                    nomeOrgaoExecutor: null,
                    nomeFavorecido: null,
                  },
                ]
              : [],
        })),
      });
      c.setQueryData(["dist", "20240001"], { porFuncao: [], porOrgao: [] });
      c.setQueryData(["rastr", "20240001"], {
        score: 0.2,
        atendidos: 1,
        total: 5,
        criterios: [
          { nome: "pagamento", atendido: true },
          { nome: "orgao_executor", atendido: false },
        ],
      });
    },
  );
  assert.match(detail, /Liquidação/);
  assert.match(detail, /Não informado/);
  assert.match(detail, /soma parcial/);
  assert.match(detail, /Órgão executor/);
  assert.ok(detail.includes("municipio=Jo%C3%A3o+Pessoa"));
  assert.match(detail, /Emenda 001 · Parlamentar de teste/, "título identifica o autor");
  assert.ok(!detail.includes("Por que os valores pagos diferem"), "sem valor nos documentos não há comparação");
  assert.match(detail, /Pago até hoje/);
  assert.match(detail, /Ainda a pagar/);
  assert.match(detail, /R\$\s150\.000,00\)/, "restos pagos depois do ano da emenda");
  assert.match(detail, /R\$\s400\.000,00 empenhados nesta emenda não foram pagos/);
  const gap = await render(
    "/src/features/federal-amendments/pages/AmendmentDetail.tsx",
    "/emendas/20240001",
    (c) => {
      c.setQueryData(["emenda", "20240001"], { ...item, ...payments, alocacoes: [] });
      c.setQueryData(["cadeia", "20240001"], {
        totalDocumentos: 1,
        estagios: ["Empenho", "Liquidação", "Pagamento"].map((estagio) => ({
          estagio,
          quantidade: estagio === "Pagamento" ? 1 : 0,
          documentos: estagio === "Pagamento"
            ? [{ codigoDocumento: "1", valorDocumento: 900000, data: null, orgaoExecutor: null, nomeOrgaoExecutor: null, nomeFavorecido: null }]
            : [],
        })),
      });
    },
  );
  assert.match(gap, /Por que os valores pagos diferem/);
  assert.match(gap, /R\$\s600\.000,00 pagos até hoje/);
  assert.match(gap, /somam R\$\s900\.000,00/);
  // Evidências: a URL da fonte passa pela mesma validação do documento —
  // um valor `javascript:` não vira link, e uma fonte válida continua abrindo.
  const detailEvidence = await render(
    "/src/features/federal-amendments/pages/AmendmentDetail.tsx",
    "/emendas/20240001",
    (c) => {
      c.setQueryData(["emenda", "20240001"], { ...item, ...payments, alocacoes: [] });
      c.setQueryData(["cadeia", "20240001"], {
        totalDocumentos: 0,
        estagios: ["Empenho", "Liquidação", "Pagamento"].map((estagio) => ({ estagio, quantidade: 0, documentos: [] })),
      });
      c.setQueryData(["dist", "20240001"], { porFuncao: [], porOrgao: [] });
      c.setQueryData(["rastr", "20240001"], { score: 0, atendidos: 0, total: 5, criterios: [] });
      c.setQueryData(["evidence", "federal", 2024, "20240001"], {
        evidencias: [
          { id: "ev-1", fonte: "transferegov_specials", tipo: "local_payment", status: "declared", titulo: "Despesa local E2E", fonteUrl: "javascript:alert(1)", coletadoEm: "2026-10-15T12:00:00Z", regraVinculo: "Relatório → plano.", dados: { nome: "Fornecedor E2E Local", papel: "recebedor_declarado", documentoUrl: "https://example.gov.br/termo.pdf" } },
          { id: "ev-2", fonte: "transferegov_specials", tipo: "local_payment", status: "declared", titulo: "Outra despesa", fonteUrl: "https://example.gov.br/fonte.zip", coletadoEm: "2026-10-15T12:00:00Z", regraVinculo: "Relatório → plano.", dados: { nome: "Outro fornecedor", papel: "recebedor_declarado" } },
        ],
        cobertura: [{ fonte: "transferegov_specials", registrosConsultados: 3, evidenciasNoExercicio: 2, coletadoEm: "2026-10-15T12:00:00Z", escopo: "Plano E2E" }],
        observacao: "Observação de teste.",
      });
    },
  );
  assert.ok(!detailEvidence.includes("javascript:"), "fonteUrl inválida não vira link");
  assert.match(detailEvidence, /Baixar fonte \(ZIP\)/, "fonte válida em ZIP continua com link");
  assert.match(detailEvidence, /Abrir documento ou contrato/, "documento válido continua com link");
  const sources = await render(
    "/src/pages/DataSources.tsx",
    "/sobre-os-dados",
    (c) =>
      c.setQueryData(
        ["source-coverage", "federal"],
        [2023, 2024, 2025, 2026].map((year) => ({ year, summary })),
      ),
  );
  const nationalItem = {
    codigoEmenda: "202650410002", ano: 2024, tipoEmenda: "Emenda de Comissão", nomeAutor: "COM. DA SAUDE",
    numeroEmenda: "0002", localidades: "MÚLTIPLO", funcoes: "Saúde", valorEmpenhadoTotal: 1456477433,
    valorPagoTotal: 1000, recebidoEntes: 116950387, recebidoPrivados: 0, municipios: 223,
  };
  const privateOnlyItem = {
    ...nationalItem, codigoEmenda: "202327150013", tipoEmenda: "Emenda Individual - Transferências com Finalidade Definida",
    nomeAutor: "AUTOR", localidades: "Nacional", funcoes: "Cultura", recebidoEntes: 0, recebidoPrivados: 3000000, municipios: 0,
  };
  const nationalList = {
    ano: 2024, totalEmendas: 2, emendasComEntes: 1, recebidoEntes: 116950387, recebidoPrivados: 3000000,
    items: [nationalItem, privateOnlyItem],
  };
  const national = await render(
    "/src/features/federal-amendments/pages/NationalAmendments.tsx",
    "/emendas-nacionais?ano=2024",
    (c) => c.setQueryData(["emendas-nacionais", 2024], nationalList),
  );
  assert.match(national, /não entram nos totais da Paraíba/);
  assert.match(national, /R\$\s116\.950\.387,00/, "valor recebido na PB");
  assert.match(national, /Empenhado em todas as UFs/, "o valor da emenda inteira é só contexto");
  assert.ok(national.indexOf("RECEBIDO NA PB") < national.indexOf("EMENDA INTEIRA"));
  assert.match(national, /Nenhum ente público/, "emenda só com privados aparece, sem somar à PB");
  assert.match(national, /R\$\s3\.000\.000,00 a entidades privadas com sede na PB/);
  assert.match(national, /1 com ente público da PB · 1 só com entidades privadas/);
  const homeNational = await render("/src/pages/Home.tsx", "/?ano=2024", (c) => {
    c.setQueryData(["resumo", "federal", 2024], summary);
    c.setQueryData(["emendas-nacionais", 2024], nationalList);
  });
  assert.match(homeNational, /Além do recorte: emendas nacionais/);
  assert.match(homeNational, /não está somado aos indicadores acima/);
  assert.match(homeNational, /1<!-- --> emendas aplicadas|1 emendas aplicadas/, "a Home conta só as que chegaram a entes públicos");
  assert.ok(homeNational.includes("/emendas-nacionais?ano=2024"));
  const multiple = await render(
    "/src/pages/EmendasList.tsx",
    "/emendas?origem=federal&ano=2024",
    (c) => c.setQueryData(
      ["emendas", "federal", { ano: 2024, parlamentar: undefined, municipio: undefined, funcao: undefined, orgao: undefined, limit: 20, offset: 0 }],
      { items: [{ ...item, localidades: ["MÚLTIPLO"] }], total: 1, limit: 20, offset: 0 },
    ),
  );
  assert.match(multiple, /Vários municípios da PB/, "MÚLTIPLO não aparece cru na lista");
  assert.match(multiple, /Ver as emendas nacionais com recurso na Paraíba/);

  assert.match(sources, /Preparar atualização/);
  assert.match(sources, /não inicia uma carga no servidor/);
  assert.match(sources, /data não registrada/);

  const stateSummary = {
    ...summary,
    totalBeneficiarios: 1,
    emendasSemExecucao: 1,
    linhasSemListagem: 0,
    valorDestinado: 1000000,
    valorPago: null,
    valorLiquidado: null,
    valoresAusentes: { empenhado: 1, liquidado: 1, pago: 1 },
    totalLinhasExecucao: 1,
    porFuncao: [{ funcao: "Saúde", empenhado: null, pago: null }],
    porOrgao: [{ orgao: "SECRETARIA DE ESTADO DA SAUDE", codigoOrgao: "250001", empenhado: null, pago: null }],
    porParlamentar: [{ parlamentar: "Deputada de teste", emendas: 2, empenhado: 500, pago: null }],
    destinos: {
      emendasComMunicipioBeneficiado: 1,
      porDestino: [
        { destino: "municipal_transfer", rotulo: "", emendas: 1, valorEmpenhadoLiquido: 700 },
        { destino: "private_nonprofit", rotulo: "", emendas: 1, valorEmpenhadoLiquido: 200 },
        { destino: "private_for_profit", rotulo: "", emendas: 1, valorEmpenhadoLiquido: 100 },
      ],
    },
  };
  const stateHome = await render(
    "/src/pages/Home.tsx",
    "/?ano=2024&origem=estadual",
    (c) => c.setQueryData(["resumo", "estadual", 2024], stateSummary),
  );
  assert.match(stateHome, /Fonte: CODATA/);
  assert.match(stateHome, /Não informado/);
  assert.match(stateHome, /dados ausentes ou parciais/);
  assert.ok(stateHome.includes("origem=estadual&amp;ano=2024&amp;orgao=250001"), "órgão estadual filtra pelo código");
  assert.match(stateHome, /2 emendas · pago não informado/);
  assert.ok(stateHome.includes("origem=estadual"));
  assert.ok(!stateHome.includes("Ver os favorecidos de cada destino"), "detalhe de favorecidos é só federal");
  assert.match(stateHome, /Transferências a municípios/);
  assert.match(stateHome, /70,0%/, "participação de cada destino na legenda");
  assert.equal((stateHome.match(/Entidades privadas</g) ?? []).length, 1, "com e sem fins lucrativos se agrupam");
  assert.ok(stateHome.indexOf("Transferências a municípios") < stateHome.indexOf("Entidades privadas<"), "ordem fixa dos destinos");
  const stateItem = {
    ...item,
    numeroEmenda: "0001/2024",
    localidades: [],
    rastreabilidade: { atendidos: null, total: 5 },
    beneficiarioFinal: "Hospital de teste",
    secretaria: "Saúde",
    objeto: "Objeto",
    valorDestinado: 1000,
    valorPago: null,
    valoresAusentes: { empenhado: 0, liquidado: 0, pago: 1 },
    totalLinhasExecucao: 1,
  };
  const stateList = await render(
    "/src/pages/EmendasList.tsx",
    "/emendas?origem=estadual&ano=2024&beneficiario=Hospital",
    (c) => {
      c.setQueryData(
        [
          "emendas",
          "estadual",
          {
            ano: 2024,
            parlamentar: undefined,
            beneficiario: "Hospital",
            funcao: undefined,
            orgao: undefined,
            limit: 20,
            offset: 0,
          },
        ],
        { items: [stateItem], total: 1, limit: 20, offset: 0 },
      );
      c.setQueryData(["resumo", "estadual", 2024], stateSummary);
    },
  );
  assert.match(stateList, /DESTINO/);
  assert.match(stateList, /Município beneficiado/);
  assert.match(stateList, /Hospital de teste/, "sem transferência a município, mostra o beneficiário");
  assert.match(stateList, /Não avaliável/, "RF-08 estadual sem documentos importados");
  assert.match(stateList, /Emenda 0001\/2024</, "número estadual não repete o ano");
  assert.ok(!stateList.includes("0001/2024 / 2024"));
  assert.match(stateList, /Não informado/);
  assert.ok(stateList.includes("/emendas-estaduais/2024/0001%2F2024"));
  assert.ok(stateList.includes("/api/estaduais/export/emendas"));
  assert.ok(!stateList.includes("Nome da localidade"));
  const stateDetail = await render(
    "/src/features/state-amendments/pages/StateAmendmentDetail.tsx",
    {
      pathname: "/emendas-estaduais/2024/001",
      state: {
        backTo: "/emendas?origem=estadual&beneficiario=Hospital&pagina=2",
      },
    },
    (c) =>
      c.setQueryData(["state-amendment", "2024", "001"], {
        ...stateItem,
        ano: 2024,
        numeroEmenda: "001",
        execucoes: [],
        porFuncao: [],
        porOrgao: [],
        municipiosBeneficiados: ["Cajazeiras"],
        destinos: [
          { credor: "PREFEITURA MUNICIPAL DE CAJAZEIRAS", documentoCredor: "1", modalidadeAplicacao: "40",
            destino: "municipal_transfer", destinoRotulo: "Transferência ao município", municipioCredor: "Cajazeiras",
            municipioBeneficiado: "Cajazeiras", codigoIbge: "2503704", codigoIbgeCredor: "2503704", valorEmpenhadoLiquido: 100, notas: 1 },
          { credor: "ASSOCIAÇÃO", documentoCredor: "2", modalidadeAplicacao: "50",
            destino: "private_nonprofit", destinoRotulo: "Entidade privada sem fins lucrativos", municipioCredor: "João Pessoa",
            municipioBeneficiado: null, codigoIbge: null, codigoIbgeCredor: "2507507", valorEmpenhadoLiquido: 50, notas: 2 },
        ],
        rastreabilidade: {
          avaliavel: false,
          score: null,
          motivo: "Execução agregada sem documentos individualizados.",
        },
      }),
  );
  assert.match(stateDetail, /RF-08 · não avaliável/);
  assert.match(stateDetail, /Execução agregada sem documentos/);
  assert.match(stateDetail, /Não calculável/);
  assert.ok(stateDetail.includes("beneficiario=Hospital&amp;pagina=2"));
  assert.match(stateDetail, /Município beneficiado:<\/strong> Cajazeiras/);
  assert.match(stateDetail, /Onde está o recurso/);
  assert.match(stateDetail, />João Pessoa<\/a>.*Sede do favorecido/s, "sede da entidade aparece com o papel certo");
  assert.ok(stateDetail.indexOf(">Cajazeiras</a>") < stateDetail.indexOf(">João Pessoa</a>"), "beneficiado antes da sede");
  assert.match(stateDetail, /não indica benefício à cidade/);
  const stateCoverage = await render(
    "/src/pages/DataSources.tsx",
    "/sobre-os-dados?origem=estadual",
    (c) =>
      c.setQueryData(
        ["source-coverage", "estadual"],
        [2023, 2024, 2025, 2026].map((year) => ({
          year,
          summary: stateSummary,
        })),
      ),
  );
  assert.match(stateCoverage, /Cobertura da consulta estadual/);
  assert.ok(stateCoverage.includes("origem=estadual"));
  assert.ok(!stateCoverage.includes("integração às telas de consulta ainda"));

  console.log(
    "Verificação da interface: visão geral, consulta, detalhe, fontes e estados de dados passaram.",
  );
} finally {
  await server.close();
}
