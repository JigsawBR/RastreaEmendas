import { Router } from "express";
import type { Response } from "express";
import { findAmendments } from "../../amendments/application/find-amendments.js";
import { paidToDate } from "../../amendments/domain/payments.js";
import { listFundingDestinations } from "../../execution/application/list-funding-destinations.js";
import { listMunicipalities } from "../../locations/application/list-municipalities.js";
import { listNationalAmendments } from "../../national/application/list-national-amendments.js";
import { isPublicRecipient } from "../../national/domain/national-amendment.js";
import { getManagingUnitNames } from "../../organizations/application/get-managing-unit-names.js";
import { prisma } from "../../../../shared/infrastructure/database/prisma.js";
import { serializeCsv } from "../../../../shared/serialization/csv.js";

export const exportRouter = Router();

// RF-07: every view has the records behind it as a CSV.
function sendCsv(res: Response, filename: string, headers: string[], rows: Record<string, unknown>[]) {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(serializeCsv(headers, rows.map((row) => headers.map((header) => row[header]))));
}

const yearOf = (value: unknown) => (value ? Number(value) : undefined);
const amount = (value: unknown) => (value == null ? null : Number(value));

// GET /export/emendas?ano=&parlamentar=&municipio=&funcao=
// RF-07: exporta a lista filtrada em CSV.
exportRouter.get("/emendas", async (req, res) => {
  const ano = req.query.ano ? Number(req.query.ano) : undefined;
  const parlamentar = req.query.parlamentar as string | undefined;
  const municipio = req.query.municipio as string | undefined;
  const funcao = req.query.funcao as string | undefined;

  const { rows: emendas } = await findAmendments({
    ano,
    parlamentar,
    municipio,
    funcao,
    orgao: req.query.orgao as string | undefined,
  });

  const rows: Record<string, unknown>[] = [];
  for (const e of emendas) {
    for (const a of e.emenda_alocacao) {
      rows.push({
        codigo_emenda: e.codigo_emenda,
        ano: e.ano,
        tipo_emenda: e.tipo_emenda,
        nome_autor: e.nome_autor,
        localidade_gasto: a.localidade_gasto,
        funcao: a.funcao,
        subfuncao: a.subfuncao,
        valor_empenhado: a.valor_empenhado ? Number(a.valor_empenhado) : 0,
        valor_liquidado: a.valor_liquidado ? Number(a.valor_liquidado) : 0,
        valor_pago: paidToDate(a),
        valor_pago_no_exercicio: a.valor_pago ? Number(a.valor_pago) : 0,
        valor_restos_pagos: a.valor_resto_pago ? Number(a.valor_resto_pago) : 0,
        valor_restos_cancelados: a.valor_resto_cancelado ? Number(a.valor_resto_cancelado) : 0,
      });
    }
  }

  sendCsv(res, "emendas.csv", [
    "codigo_emenda",
    "ano",
    "tipo_emenda",
    "nome_autor",
    "localidade_gasto",
    "funcao",
    "subfuncao",
    "valor_empenhado",
    "valor_liquidado",
    "valor_pago",
    "valor_pago_no_exercicio",
    "valor_restos_pagos",
    "valor_restos_cancelados",
  ], rows);
});

// GET /export/emendas/:codigo/documentos
// The documents of the three phases shown in the amendment detail.
exportRouter.get("/emendas/:codigo/documentos", async (req, res) => {
  const codigo = req.params.codigo;
  if (!await prisma.emenda.findUnique({ where: { codigo_emenda: codigo } })) {
    return res.status(404).json({ error: "emenda_nao_encontrada" });
  }
  const documentos = await prisma.documento_despesa.findMany({
    where: { codigo_emenda: codigo },
    orderBy: [{ estagio: "asc" }, { data: "asc" }],
  });
  const nomesUg = await getManagingUnitNames(documentos.map((d) => d.orgao_executor));
  sendCsv(res, `emenda-${codigo.replace(/[^\w-]/g, "")}-documentos.csv`, [
    "codigo_emenda", "fase", "codigo_documento", "data", "especie", "unidade_gestora", "nome_unidade_gestora",
    "favorecido", "municipio_favorecido", "uf_favorecido", "destino_recurso", "valor_documento", "observacao",
  ], documentos.map((d) => ({
    codigo_emenda: d.codigo_emenda,
    fase: d.estagio,
    codigo_documento: d.codigo_documento,
    data: d.data ? d.data.toISOString().slice(0, 10) : null,
    especie: d.especie_tipo,
    unidade_gestora: d.orgao_executor,
    nome_unidade_gestora: d.orgao_executor ? nomesUg.get(d.orgao_executor) ?? null : null,
    favorecido: d.nome_favorecido,
    municipio_favorecido: d.municipio_favorecido,
    uf_favorecido: d.uf_favorecido,
    destino_recurso: d.destino_recurso,
    valor_documento: amount(d.valor_documento),
    observacao: d.observacao,
  })));
});

// GET /export/destinos?ano=  |  /export/destinos?codigo=
// Every recipient behind "para onde foi o dinheiro", not only the ten largest.
exportRouter.get("/destinos", async (req, res) => {
  const codigo = typeof req.query.codigo === "string" && req.query.codigo ? req.query.codigo : undefined;
  const grupos = await listFundingDestinations(
    codigo ? { codigo_emenda: codigo } : { ano: yearOf(req.query.ano) },
    Infinity,
  );
  sendCsv(res, "destinos.csv", ["destino", "favorecido", "municipio_favorecido", "uf_favorecido", "valor_empenhado"],
    grupos.flatMap((grupo) => grupo.favorecidos.map((f) => ({
      destino: grupo.rotulo,
      favorecido: f.nome,
      municipio_favorecido: f.municipio,
      uf_favorecido: f.uf,
      valor_empenhado: f.valor,
    }))));
});

// GET /export/municipios?ano=
exportRouter.get("/municipios", async (req, res) => {
  const items = await listMunicipalities(yearOf(req.query.ano));
  sendCsv(res, "municipios.csv", [
    "localidade", "tipo", "emendas_com_localidade", "alocacao_empenhado", "alocacao_pago",
    "emendas_com_repasse", "repasse_prefeitura_empenhado", "planos_especiais", "planos_especiais_valor",
    "despesa_mensal_empenhado", "despesa_mensal_pago",
  ], items.map((m) => ({
    localidade: m.localidade,
    tipo: m.tipo,
    emendas_com_localidade: m.quantidadeEmendas,
    alocacao_empenhado: m.valorEmpenhado,
    alocacao_pago: m.valorPago,
    emendas_com_repasse: m.emendasRepasse,
    repasse_prefeitura_empenhado: m.repasseEmpenhado,
    planos_especiais: m.planosTransferegov,
    planos_especiais_valor: m.transferegovValor,
    despesa_mensal_empenhado: m.despesaEmpenhado,
    despesa_mensal_pago: m.despesaPago,
  })));
});

// GET /export/emendas-nacionais?ano=
// One line per Paraíba recipient of each amendment spanning several states.
exportRouter.get("/emendas-nacionais", async (req, res) => {
  const { items, recipients } = await listNationalAmendments(yearOf(req.query.ano));
  const amendments = new Map(items.map((item) => [item.codigoEmenda, item]));
  sendCsv(res, "emendas-nacionais.csv", [
    "codigo_emenda", "ano", "tipo_emenda", "nome_autor", "funcoes", "localidades", "favorecido", "natureza_juridica",
    "esfera", "ente_publico", "municipio_favorecido", "valor_recebido", "emenda_empenhado_todas_ufs",
  ], recipients.flatMap((recipient) => {
    const amendment = amendments.get(recipient.codigo_emenda);
    return amendment ? [{
      codigo_emenda: amendment.codigoEmenda,
      ano: amendment.ano,
      tipo_emenda: amendment.tipoEmenda,
      nome_autor: amendment.nomeAutor,
      funcoes: amendment.funcoes,
      localidades: amendment.localidades,
      favorecido: recipient.nome_favorecido ?? recipient.codigo_favorecido,
      natureza_juridica: recipient.natureza_juridica,
      esfera: recipient.esfera,
      ente_publico: isPublicRecipient(recipient) ? "sim" : "não",
      municipio_favorecido: recipient.municipio_favorecido,
      valor_recebido: amount(recipient.valor_recebido),
      emenda_empenhado_todas_ufs: amendment.valorEmpenhadoTotal,
    }] : [];
  }));
});
