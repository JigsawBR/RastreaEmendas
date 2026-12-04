import type { Prisma } from "@prisma/client";
import type { AmendmentFilters } from "../application/amendment-query.js";
import {
  MUNICIPAL_TRANSFER,
  executorFilter,
  matchingAuthors,
  matchingFunctions,
  matchingPlaces,
  pbLocalidadeFilter,
} from "./amendment-filters.js";
export async function buildAmendmentQuery(filters: AmendmentFilters) {
  const [functions, authors, places, executor] = await Promise.all([
    filters.funcao ? matchingFunctions(filters.funcao) : undefined,
    filters.parlamentar ? matchingAuthors(filters.parlamentar) : undefined,
    filters.municipio ? matchingPlaces(filters.municipio) : undefined,
    executorFilter(filters.orgao),
  ]);
  const inParaiba: Prisma.emenda_alocacaoWhereInput = {
    ...pbLocalidadeFilter(),
    ...(functions ? { funcao: { in: functions } } : {}),
  };
  // Most of the money has no municipality in the locality ("MÚLTIPLO",
  // "PARAÍBA (UF)"), so an amendment also belongs to a municipality when one of
  // its commitments went to that city hall or municipal fund.
  const transfers: Prisma.documento_despesaWhereInput | undefined = places && {
    ...MUNICIPAL_TRANSFER,
    municipio_favorecido: { in: places.recipients },
  };
  const allocation: Prisma.emenda_alocacaoWhereInput = places
    ? {
        AND: [inParaiba, { OR: [
          { localidade_gasto: { in: places.localities } },
          { emenda: { documento_despesa: { some: transfers } } },
        ] }],
      }
    : inParaiba;
  const amendment: Prisma.emendaWhereInput = {
    ...executor,
    ...(filters.ano ? { ano: filters.ano } : {}),
    ...(authors ? { nome_autor: { in: authors } } : {}),
    emenda_alocacao: { some: allocation },
  };
  return { amendment, allocation, transfers };
}
