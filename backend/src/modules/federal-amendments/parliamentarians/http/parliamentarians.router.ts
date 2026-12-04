import { Router } from "express";
import { paidToDate } from "../../amendments/domain/payments.js";
import { pbLocalidadeFilter } from "../../amendments/infrastructure/amendment-filters.js";
import { prisma } from "../../../../shared/infrastructure/database/prisma.js";
import { paginate, parseListPagination } from "../../../../shared/http/pagination.js";

export const parliamentariansRouter = Router();

// GET /parlamentares?ano=&limit=&offset=
// Os itens são paginados com teto de 500; os valores agregados não mudam.
parliamentariansRouter.get("/", async (req, res) => {
  const ano = req.query.ano ? Number(req.query.ano) : undefined;
  const { limit, offset } = parseListPagination(req.query);

  const alocacoes = await prisma.emenda_alocacao.findMany({
    where: {
      ...pbLocalidadeFilter(),
      ...(ano ? { emenda: { ano } } : {}),
    },
    include: { emenda: true },
  });

  const map = new Map<string, {
    nomeAutor: string;
    autor: string | null;
    quantidadeEmendas: Set<string>;
    valorEmpenhado: number;
    valorLiquidado: number;
    valorPago: number;
  }>();

  for (const a of alocacoes) {
    const key = a.emenda.nome_autor ?? "Sem autor";
    const acc = map.get(key) ?? {
      nomeAutor: key,
      autor: a.emenda.autor,
      quantidadeEmendas: new Set<string>(),
      valorEmpenhado: 0,
      valorLiquidado: 0,
      valorPago: 0,
    };
    acc.quantidadeEmendas.add(a.codigo_emenda);
    acc.valorEmpenhado += Number(a.valor_empenhado ?? 0);
    acc.valorLiquidado += Number(a.valor_liquidado ?? 0);
    acc.valorPago += paidToDate(a);
    map.set(key, acc);
  }

  const page = paginate(
    Array.from(map.values())
      .map((m) => ({
        nomeAutor: m.nomeAutor,
        autor: m.autor,
        quantidadeEmendas: m.quantidadeEmendas.size,
        valorEmpenhado: m.valorEmpenhado,
        valorLiquidado: m.valorLiquidado,
        valorPago: m.valorPago,
      }))
      .sort((a, b) => b.valorEmpenhado - a.valorEmpenhado),
    { limit, offset },
  );

  res.json({ ano: ano ?? null, total: page.total, limit: page.limit, offset: page.offset, items: page.items });
});
