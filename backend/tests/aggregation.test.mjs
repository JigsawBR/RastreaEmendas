import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../dist/app.js";
import { prisma } from "../dist/shared/infrastructure/database/prisma.js";

test("municipios agrega grafias com acento, caixa e espacos diferentes", async () => {
  const originals = [];
  const stub = (model, fn) => {
    originals.push([model, model.findMany]);
    model.findMany = fn;
  };
  stub(prisma.emenda_alocacao, async () => [
    { localidade_gasto: "João Pessoa", codigo_emenda: "20240001", valor_empenhado: 100, valor_liquidado: 50, valor_pago: 40, valor_resto_pago: 0 },
    { localidade_gasto: "JOAO PESSOA ", codigo_emenda: "20240002", valor_empenhado: 50, valor_liquidado: 25, valor_pago: 20, valor_resto_pago: 0 },
    { localidade_gasto: "João Pessoa - PB", codigo_emenda: "20240003", valor_empenhado: 10, valor_liquidado: 5, valor_pago: 5, valor_resto_pago: 0 },
    { localidade_gasto: "SOUSA", codigo_emenda: "20240004", valor_empenhado: 7, valor_liquidado: 0, valor_pago: 0, valor_resto_pago: 0 },
  ]);
  stub(prisma.despesa_mensal, async () => []);
  stub(prisma.transferegov_plano_acao, async () => []);
  stub(prisma.documento_despesa, async () => []);
  const server = buildApp().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/municipios`);
    assert.equal(response.status, 200);
    const { items } = await response.json();
    const joaoPessoa = items.filter((item) => item.localidade === "João Pessoa");
    assert.equal(joaoPessoa.length, 1, "grafias do mesmo municipio nao podem se dividir em duas linhas");
    assert.equal(joaoPessoa[0].quantidadeEmendas, 3);
    assert.equal(joaoPessoa[0].valorEmpenhado, 160);
    assert.equal(joaoPessoa[0].valorPago, 65);
    assert.equal(items.find((item) => item.localidade === "SOUSA").quantidadeEmendas, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const [model, original] of originals) model.findMany = original;
    await prisma.$disconnect();
  }
});

test("orgaos nao funde nomes iguais com codigos distintos", async () => {
  const originals = [];
  const stub = (model, fn) => {
    originals.push([model, model.findMany]);
    model.findMany = fn;
  };
  stub(prisma.documento_despesa, async () => [
    { orgao_executor: "111111", codigo_emenda: "20240001", valor_documento: 100 },
    { orgao_executor: "222222", codigo_emenda: "20240002", valor_documento: 50 },
    { orgao_executor: null, codigo_emenda: "20240003", valor_documento: 10 },
    { orgao_executor: "999999", codigo_emenda: "20240004", valor_documento: 5 },
  ]);
  stub(prisma.unidade_gestora, async ({ where }) => {
    assert.deepEqual(where.codigo.in, ["111111", "222222", "999999"]);
    return [
      { codigo: "111111", codigo_orgao: "36000", nome_orgao: "MINISTÉRIO DA SAÚDE", nome: "FUNDO NACIONAL DE SAÚDE" },
      { codigo: "222222", codigo_orgao: "25000", nome_orgao: "MINISTÉRIO DA SAÚDE", nome: "SECRETARIA DE SAÚDE" },
    ];
  });
  const server = buildApp().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/orgaos`);
    assert.equal(response.status, 200);
    const { items } = await response.json();
    assert.equal(items.length, 3, "nomes iguais com codigos distintos nao podem ser fundidos");
    const saude = items.filter((item) => item.nomeOrgao === "MINISTÉRIO DA SAÚDE");
    assert.equal(saude.length, 2);
    assert.deepEqual(
      saude.map((item) => [item.codigoOrgao, item.valorEmpenhado]).sort(),
      [["25000", 50], ["36000", 100]],
    );
    const desconhecido = items.find((item) => item.nomeOrgao === "Órgão não identificado");
    assert.equal(desconhecido.codigoOrgao, null);
    assert.equal(desconhecido.documentos, 2);
    assert.equal(desconhecido.valorEmpenhado, 15);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const [model, original] of originals) model.findMany = original;
    await prisma.$disconnect();
  }
});
