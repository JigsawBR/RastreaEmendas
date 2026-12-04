import test from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../dist/app.js";
import { prisma } from "../dist/shared/infrastructure/database/prisma.js";

const originals = [];
const stub = (model, method, fn) => {
  originals.push([model, method, model[method]]);
  model[method] = fn;
};
const restore = () => {
  for (const [model, method, original] of originals.splice(0)) model[method] = original;
};

async function withServer(fn) {
  const server = buildApp().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    restore();
    await prisma.$disconnect();
  }
}

test("rota desconhecida devolve 404 em JSON, não HTML do Express", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/rota-que-nao-existe`);
    assert.equal(res.status, 404);
    assert.match(res.headers.get("content-type") ?? "", /application\/json/);
    assert.deepEqual(await res.json(), { error: "rota_nao_encontrada" });
  });
});

test("health degradado não vaza o detalhe do erro do banco", async () => {
  stub(prisma, "$queryRaw", async () => {
    throw new Error("segredo-do-banco-xyz");
  });
  await withServer(async (base) => {
    const res = await fetch(`${base}/health`);
    assert.equal(res.status, 503);
    const body = await res.text();
    assert.equal(body.includes("segredo-do-banco-xyz"), false);
    assert.deepEqual(JSON.parse(body), { status: "degraded", db: "down" });
  });
});

test("erro 500 devolve mensagem genérica, sem detalhe interno", async () => {
  stub(prisma.emenda, "findUnique", async () => {
    throw new Error("detalhe interno do Prisma 12345");
  });
  await withServer(async (base) => {
    const res = await fetch(`${base}/emendas/QUALQUER`);
    assert.equal(res.status, 500);
    const body = await res.text();
    assert.equal(body.includes("detalhe interno"), false);
    assert.equal(body.includes("12345"), false);
    assert.deepEqual(JSON.parse(body), {
      error: "internal_error",
      message: "Erro interno. Tente novamente mais tarde.",
    });
  });
});

test("emendas nacionais paginam e limitam a 500 itens", async () => {
  const amendment = (codigo) => ({
    codigo_emenda: codigo,
    ano: 2024,
    tipo_emenda: null,
    nome_autor: "X",
    numero_emenda: "0001",
    localidades: "PB",
    funcoes: "Saúde",
    valor_empenhado_total: 100,
    valor_pago_total: 0,
  });
  stub(prisma.emenda_nacional, "findMany", async () => [
    amendment("A"),
    amendment("B"),
    amendment("C"),
  ]);
  stub(prisma.emenda_nacional_destino, "findMany", async () => []);
  await withServer(async (base) => {
    const page = await (await fetch(`${base}/emendas-nacionais?limit=1`)).json();
    assert.equal(page.totalEmendas, 3);
    assert.equal(page.limit, 1);
    assert.equal(page.offset, 0);
    assert.equal(page.items.length, 1);
    const capped = await (await fetch(`${base}/emendas-nacionais?limit=9999`)).json();
    assert.equal(capped.limit, 500, "limit acima do teto é limitado a 500");
    assert.equal(capped.items.length, 3);
  });
});

test("parlamentares paginam com total fora da página", async () => {
  const allocation = (autor, codigo) => ({
    codigo_emenda: codigo,
    valor_empenhado: 10,
    valor_liquidado: 0,
    valor_pago: 0,
    emenda: { nome_autor: autor, autor: null },
  });
  stub(prisma.emenda_alocacao, "findMany", async () => [
    allocation("A", "1"),
    allocation("B", "2"),
    allocation("C", "3"),
  ]);
  await withServer(async (base) => {
    const page = await (await fetch(`${base}/parlamentares?limit=2`)).json();
    assert.equal(page.total, 3);
    assert.equal(page.limit, 2);
    assert.equal(page.items.length, 2);
  });
});

test("exportação de destinos escreve CSV em streaming", async () => {
  const doc = (favorecido, valor) => ({
    destino_recurso: "municipio",
    nome_favorecido: favorecido,
    municipio_favorecido: "João Pessoa",
    uf_favorecido: "PB",
    valor_documento: valor,
  });
  stub(prisma.documento_despesa, "findMany", async () => [
    doc("PREFEITURA DE JOÃO PESSOA", 100),
    doc("FUNDO MUNICIPAL DE SAÚDE", 50),
  ]);
  await withServer(async (base) => {
    const res = await fetch(`${base}/export/destinos?ano=2024`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/csv/);
    // res.text() decodes with TextDecoder, which strips a leading BOM, so
    // the raw bytes are checked: the endpoint must emit the BOM (csvHeader)
    // followed by the header line.
    const bytes = new Uint8Array(await res.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    assert.ok(body.startsWith("\uFEFFdestino;favorecido;"));
    assert.ok(body.includes("PREFEITURA DE JOÃO PESSOA"));
    assert.ok(body.includes("FUNDO MUNICIPAL DE SAÚDE"));
  });
});

test("exportação de destinos não identifica pessoas físicas no CSV", async () => {
  const doc = (destino, favorecido, valor) => ({
    destino_recurso: destino,
    nome_favorecido: favorecido,
    municipio_favorecido: "João Pessoa",
    uf_favorecido: "PB",
    valor_documento: valor,
  });
  stub(prisma.documento_despesa, "findMany", async () => [
    doc("pessoa_fisica", "FULANO DE TAL", 100),
    doc("pessoa_fisica", "BELTRANO DE TAL", 50),
    doc("municipio", "PREFEITURA DE JOÃO PESSOA", 200),
  ]);
  await withServer(async (base) => {
    const res = await fetch(`${base}/export/destinos?ano=2024`);
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.equal(body.includes("FULANO DE TAL"), false);
    assert.equal(body.includes("BELTRANO DE TAL"), false);
    assert.ok(body.includes("PREFEITURA DE JOÃO PESSOA"));
    // uma linha agregada preserva quantidade e valor, sem nenhum nome
    assert.match(body, /Pessoa física — identidade não identificável \(CPF mascarado na fonte; 2 empenhos\)/);
    assert.ok(body.includes('"150"'));
  });
});
