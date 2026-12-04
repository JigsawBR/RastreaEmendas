import type { Prisma } from "@prisma/client";
import { prisma } from "../../../../shared/infrastructure/database/prisma.js";
import { matchesSearch, matchingValues } from "../../../../shared/text/search.js";
import { findMunicipalityCode, municipalityKey, municipalityName } from "../../../../shared/territory/municipalities.js";

// Match executor UG codes as well as registered UG/agency names and codes.
// Only the UGs that executed some document are compared, in memory, so the
// match can ignore accents.
export async function executorFilter(orgao?: string): Promise<Prisma.emendaWhereInput> {
  const term = orgao?.trim();
  if (!term) return {};
  const executors = await prisma.documento_despesa.groupBy({ by: ["orgao_executor"] });
  const codes = executors.flatMap((row) => (row.orgao_executor ? [row.orgao_executor] : []));
  const units = codes.length
    ? await prisma.unidade_gestora.findMany({
        where: { codigo: { in: codes } },
        select: { codigo: true, codigo_orgao: true, nome: true, nome_orgao: true },
      })
    : [];
  const matched = units
    .filter((unit) => unit.codigo === term || unit.codigo_orgao === term
      || matchesSearch(unit.nome, term) || matchesSearch(unit.nome_orgao, term))
    .map((unit) => unit.codigo);
  return { documento_despesa: { some: {
    orgao_executor: { in: [...new Set([term, ...matched])] },
  } } };
}

export const PB_STATE_BUCKET = "PARAÍBA (UF)";
// The ETL only stores a "MÚLTIPLO" row when the open data places it entirely in
// PB (several municipalities, none named by the API); see etl.federal.abrangencia.
export const PB_MULTIPLE_BUCKET = "MÚLTIPLO";

// Filtro reutilizavel para restringir alocacoes ao estado da PB.
// Localidades vem como "MUNICIPIO - PB", "PARAIBA (UF)" ou "MÚLTIPLO".
export function pbLocalidadeFilter(): Prisma.emenda_alocacaoWhereInput {
  return {
    OR: [
      { localidade_gasto: { endsWith: " - PB" } },
      { localidade_gasto: PB_STATE_BUCKET },
      { localidade_gasto: PB_MULTIPLE_BUCKET },
    ],
  };
}

// Commitments to a city hall or municipal fund of Paraíba. Only for these the
// recipient's municipality is the beneficiary; a supplier's address is not.
export const MUNICIPAL_TRANSFER = {
  estagio: "Empenho",
  destino_recurso: "municipio",
  uf_favorecido: "PB",
} as const satisfies Prisma.documento_despesaWhereInput;

/**
 * Stored spellings of a municipality in the two places that name one: the CGU
 * locality of the allocation and the municipal recipient of a commitment. An
 * official name (or IBGE code) matches exactly, so "Areia" does not bring
 * "Areial"; anything else is a substring search.
 */
export async function matchingPlaces(term: string) {
  const [localities, recipients] = await Promise.all([
    prisma.emenda_alocacao.groupBy({ by: ["localidade_gasto"], where: pbLocalidadeFilter() }),
    prisma.documento_despesa.groupBy({ by: ["municipio_favorecido"], where: MUNICIPAL_TRANSFER }),
  ]);
  const code = findMunicipalityCode(term);
  const official = code ? municipalityKey(municipalityName(code) ?? term) : null;
  const matches = (value: string | null) =>
    !!value && (official ? municipalityKey(value) === official : matchesSearch(value, term));
  return {
    localities: localities.map((row) => row.localidade_gasto).filter(matches),
    recipients: recipients.map((row) => row.municipio_favorecido).filter((value): value is string => matches(value)),
  };
}

export async function matchingFunctions(term: string) {
  const rows = await prisma.emenda_alocacao.groupBy({ by: ["funcao"] });
  return matchingValues(rows.map((row) => row.funcao), term);
}

export async function matchingAuthors(term: string) {
  const rows = await prisma.emenda.groupBy({ by: ["nome_autor"] });
  return matchingValues(rows.map((row) => row.nome_autor), term);
}
