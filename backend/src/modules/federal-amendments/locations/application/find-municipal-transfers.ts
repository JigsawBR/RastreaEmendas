import { prisma } from "../../../../shared/infrastructure/database/prisma.js";
import { MUNICIPAL_TRANSFER } from "../../amendments/infrastructure/amendment-filters.js";

export type MunicipalTransfer = { municipio_favorecido: string | null; codigo_emenda: string; valor_documento: unknown };

// Commitments of the year's amendments to city halls and municipal funds of
// Paraíba: the only federal value that names a municipality for the amendments
// whose locality is "MÚLTIPLO" or "PARAÍBA (UF)".
export const findMunicipalTransfers = (ano?: number): Promise<MunicipalTransfer[]> =>
  prisma.documento_despesa.findMany({
    where: { ...MUNICIPAL_TRANSFER, ...(ano ? { emenda: { ano } } : {}) },
    select: { municipio_favorecido: true, codigo_emenda: true, valor_documento: true },
  });
