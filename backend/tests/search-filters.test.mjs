import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../dist/app.js";
import { prisma } from "../dist/shared/infrastructure/database/prisma.js";
import { matchesSearch, matchingValues } from "../dist/shared/text/search.js";
import { buildMunicipalityMap } from "../dist/modules/federal-amendments/locations/territory.js";

test("busca textual ignora acentos e caixa nos dois sentidos", () => {
  assert.ok(matchesSearch("Saúde", "saude"));
  assert.ok(matchesSearch("MINISTERIO DA SAUDE", "Saúde"));
  assert.ok(!matchesSearch(null, "saude"));
  assert.deepEqual(matchingValues(["Saúde", "Educação", null, "Saúde"], "SAUDE"), ["Saúde"]);
});

test("repasses a prefeituras dão município às emendas sem localidade municipal", () => {
  const result = buildMunicipalityMap([], [], [], [], [], [], [
    { municipio_favorecido: "CAJAZEIRAS", codigo_emenda: "A", valor_documento: 100 },
    { municipio_favorecido: "CAJAZEIRAS", codigo_emenda: "A", valor_documento: "50.5" },
    { municipio_favorecido: "CAJAZEIRAS", codigo_emenda: "B", valor_documento: null },
    { municipio_favorecido: null, codigo_emenda: "C", valor_documento: 10 },
  ]);
  const cajazeiras = result.items.find(item => item.municipio === "Cajazeiras");
  assert.equal(cajazeiras.federal.repasseEmpenhado, 150.5);
  assert.equal(cajazeiras.federal.emendasRepasse, 2);
  assert.equal(cajazeiras.federal.comRecursos, true);
  assert.equal(result.items.find(item => item.municipio === "Sousa").federal.comRecursos, false);
});

test("filtro federal por município alcança a localidade e o repasse à prefeitura", async () => {
  const originals = [];
  const stub = (model, method, fn) => { originals.push([model, method, model[method]]); model[method] = fn; };
  stub(prisma.emenda_alocacao, "groupBy", async ({ by }) => by.includes("localidade_gasto")
    ? [{ localidade_gasto: "CAJAZEIRAS - PB" }, { localidade_gasto: "CAJAZEIRINHAS - PB" }, { localidade_gasto: "MÚLTIPLO" }]
    : by.length === 1 ? [{ funcao: "Saúde" }, { funcao: "Educação" }] : [{ codigo_emenda: "M", funcao: "Saúde" }]);
  let transferWhere;
  stub(prisma.documento_despesa, "groupBy", async ({ by, where }) => {
    if (by.includes("municipio_favorecido")) return [{ municipio_favorecido: "CAJAZEIRAS" }, { municipio_favorecido: "CAJAZEIRINHAS" }, { municipio_favorecido: null }];
    if (by.includes("estagio")) return [{ codigo_emenda: "M", estagio: "Empenho", orgao_executor: "123456" }];
    transferWhere = where;
    return [{ codigo_emenda: "M", _sum: { valor_documento: "250000.00" } }];
  });
  const row = { codigo_emenda: "M", ano: 2024, tipo_emenda: null, numero_emenda: "0001", nome_autor: "X", autor: null,
    emenda_alocacao: [{ localidade_gasto: "MÚLTIPLO", funcao: "Saúde", valor_empenhado: 1000000, valor_liquidado: 0, valor_pago: 0 }] };
  let where;
  stub(prisma.emenda, "count", async args => { where = args.where; return 1; });
  stub(prisma.emenda, "findMany", async () => [row]);
  const server = buildApp().listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  const get = async path => (await fetch(`http://127.0.0.1:${server.address().port}${path}`)).json();
  try {
    const exact = await get("/emendas?municipio=cajazeiras&funcao=saude");
    const [inParaiba, place] = where.emenda_alocacao.some.AND;
    assert.deepEqual(inParaiba.funcao, { in: ["Saúde"] }, "função sem acento encontra a grafia da fonte");
    assert.deepEqual(place.OR[0], { localidade_gasto: { in: ["CAJAZEIRAS - PB"] } }, "nome oficial casa exato, sem Cajazeirinhas");
    assert.deepEqual(place.OR[1].emenda.documento_despesa.some, {
      estagio: "Empenho", destino_recurso: "municipio", uf_favorecido: "PB", municipio_favorecido: { in: ["CAJAZEIRAS"] },
    });
    assert.deepEqual(transferWhere.codigo_emenda, { in: ["M"] });
    assert.equal(exact.items[0].repasseMunicipio, 250000);
    assert.deepEqual(exact.items[0].rastreabilidade, { atendidos: 3, total: 5, ausentes: ["liquidacao", "pagamento"] });
    await get("/emendas?municipio=cajaz");
    assert.deepEqual(where.emenda_alocacao.some.AND[1].OR[0].localidade_gasto.in, ["CAJAZEIRAS - PB", "CAJAZEIRINHAS - PB"], "trecho de nome busca por substring");
    const plain = await get("/emendas");
    assert.equal(plain.items[0].repasseMunicipio, undefined, "sem filtro de município não há repasse a informar");
  } finally {
    await new Promise(resolve => server.close(resolve));
    for (const [model, method, original] of originals) model[method] = original;
    await prisma.$disconnect();
  }
});
