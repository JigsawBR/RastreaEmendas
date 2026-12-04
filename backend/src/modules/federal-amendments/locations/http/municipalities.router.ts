import { Router } from "express";
import { listMunicipalities } from "../application/list-municipalities.js";

export const municipalitiesRouter = Router();

// GET /municipios?ano=
municipalitiesRouter.get("/", async (req, res) => {
  const ano = req.query.ano ? Number(req.query.ano) : undefined;
  res.json({ ano: ano ?? null, items: await listMunicipalities(ano) });
});
