import { Router } from "express";
import { prisma } from "../../../../shared/infrastructure/database/prisma.js";

export const organizationsRouter = Router();

// GET /orgaos?ano=
// Empenhos das emendas do exercicio agrupados pelo orgao da unidade gestora
// que os emitiu (os 6 primeiros digitos do documento). Mesma base de "para onde
// foi o dinheiro" e do filtro por orgao da consulta, entao os numeros conversam.
organizationsRouter.get("/", async (req, res) => {
  const ano = req.query.ano ? Number(req.query.ano) : undefined;

  const documentos = await prisma.documento_despesa.findMany({
    where: { estagio: "Empenho", ...(ano ? { emenda: { ano } } : {}) },
    select: { orgao_executor: true, codigo_emenda: true, valor_documento: true },
  });
  const codigos = [...new Set(documentos.flatMap((d) => (d.orgao_executor ? [d.orgao_executor] : [])))];
  const unidades = codigos.length
    ? await prisma.unidade_gestora.findMany({
        where: { codigo: { in: codigos } },
        select: { codigo: true, codigo_orgao: true, nome_orgao: true, nome: true },
      })
    : [];
  const porCodigo = new Map(unidades.map((u) => [u.codigo, u]));

  type Agg = {
    codigoOrgao: string | null;
    nomeOrgao: string;
    emendas: Set<string>;
    documentos: number;
    documentosSemValor: number;
    valorEmpenhado: number;
  };
  const orgaos = new Map<string, Agg>();
  for (const d of documentos) {
    const unidade = d.orgao_executor ? porCodigo.get(d.orgao_executor) : undefined;
    const codigoOrgao = unidade?.codigo_orgao ?? null;
    const nome = unidade?.nome_orgao ?? unidade?.nome ?? "Órgão não identificado";
    // agrupa pelo codigo do orgao: orgaos distintos com o mesmo nome nao se
    // fundem. Sem codigo conhecido, o nome e a chave (balde unico de
    // "Órgão não identificado", com codigoOrgao null).
    const key = codigoOrgao ?? nome;
    const acc = orgaos.get(key) ?? {
      codigoOrgao,
      nomeOrgao: nome,
      emendas: new Set<string>(),
      documentos: 0,
      documentosSemValor: 0,
      valorEmpenhado: 0,
    };
    acc.emendas.add(d.codigo_emenda);
    acc.documentos += 1;
    if (d.valor_documento == null) acc.documentosSemValor += 1;
    acc.valorEmpenhado += Number(d.valor_documento ?? 0);
    orgaos.set(key, acc);
  }

  res.json({
    ano: ano ?? null,
    items: Array.from(orgaos.values())
      .map((o) => ({ ...o, emendas: o.emendas.size }))
      .sort((a, b) => b.valorEmpenhado - a.valorEmpenhado),
  });
});
