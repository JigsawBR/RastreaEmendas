import { Router } from "express";
import { listMunicipalities } from "../application/list-municipalities.js";
import { paginate, parseListPagination } from "../../../../shared/http/pagination.js";

export const municipalitiesRouter = Router();

// GET /municipios?ano=&limit=&offset=
// São 223 municípios mais os baldes de estado/múltiplo; o teto de 500 itens
// cobre a lista inteira e impede que a resposta cresça sem limite.
municipalitiesRouter.get("/", async (req, res) => {
  const ano = req.query.ano ? Number(req.query.ano) : undefined;
  const { limit, offset } = parseListPagination(req.query);
  const page = paginate(await listMunicipalities(ano), { limit, offset });
  res.json({ ano: ano ?? null, total: page.total, limit: page.limit, offset: page.offset, items: page.items });
});
