import { prisma } from "../../../../shared/infrastructure/database/prisma.js";
import { describeNationalAmendment, type NationalRecipient } from "../domain/national-amendment.js";

// Shared by the listing and its CSV export: the amendments spanning several
// states, with what Paraíba recipients received from each.
export async function listNationalAmendments(ano?: number) {
  const where = ano ? { ano } : {};
  const [amendments, recipients] = await Promise.all([
    prisma.emenda_nacional.findMany({ where }),
    prisma.emenda_nacional_destino.findMany({ where }),
  ]);
  const byAmendment = new Map<string, NationalRecipient[]>();
  for (const recipient of recipients) {
    byAmendment.set(recipient.codigo_emenda, [...(byAmendment.get(recipient.codigo_emenda) ?? []), recipient]);
  }
  const items = amendments
    .map((amendment) => describeNationalAmendment(amendment, byAmendment.get(amendment.codigo_emenda) ?? []))
    .sort((a, b) => b.recebidoEntes - a.recebidoEntes || b.recebidoPrivados - a.recebidoPrivados);
  return { items, recipients };
}
