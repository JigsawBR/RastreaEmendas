// Nenhuma listagem JSON devolve mais que MAX_LIST_LIMIT itens por requisição:
// sem teto, uma listagem varre a tabela inteira em memória a cada chamada.
// `limit` e `offset` já são validados como inteiros por `validateQuery`; aqui
// eles só são limitados ao teto e normalizados quando ausentes ou inválidos.
export const DEFAULT_LIST_LIMIT = 500;
export const MAX_LIST_LIMIT = 500;

export function parseListPagination(query: { limit?: unknown; offset?: unknown }): {
  limit: number;
  offset: number;
} {
  const rawLimit = Number(query.limit ?? DEFAULT_LIST_LIMIT);
  const limit =
    Number.isSafeInteger(rawLimit) && rawLimit >= 1
      ? Math.min(rawLimit, MAX_LIST_LIMIT)
      : DEFAULT_LIST_LIMIT;
  const rawOffset = Number(query.offset ?? 0);
  const offset =
    Number.isSafeInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
  return { limit, offset };
}

export function paginate<T>(
  items: readonly T[],
  { limit, offset }: { limit: number; offset: number },
): { total: number; limit: number; offset: number; items: T[] } {
  return {
    total: items.length,
    limit,
    offset,
    items: items.slice(offset, offset + limit),
  };
}

// Exportações CSV varrem muitos registros por desenho; mesmo assim há um teto
// para a exportação não crescer sem limite, e a escrita é feita em páginas
// para não montar o arquivo inteiro em memória.
export const EXPORT_PAGE_SIZE = 1000;
export const EXPORT_MAX_AMENDMENTS = 50000;
export const EXPORT_MAX_RECIPIENTS_PER_GROUP = 5000;
