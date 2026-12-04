import { paidToDate } from "../../amendments/domain/payments.js";
import { PB_MULTIPLE_BUCKET, PB_STATE_BUCKET as UF_BUCKET, pbLocalidadeFilter } from "../../amendments/infrastructure/amendment-filters.js";
import { prisma } from "../../../../shared/infrastructure/database/prisma.js";
import { findMunicipalTransfers } from "./find-municipal-transfers.js";
import { municipalityKey } from "../territory.js";

// "CAMPINA GRANDE - PB" -> "CAMPINA GRANDE"; "PARAÍBA (UF)" e "MÚLTIPLO"
// ficam como estao, porque nao sao municipios
function normalizeLocalidade(localidade: string): string {
  if (localidade === UF_BUCKET || localidade === PB_MULTIPLE_BUCKET) return localidade;
  return localidade.replace(/ - PB$/, "");
}

const tipoLocalidade = (localidade: string) =>
  localidade === UF_BUCKET ? "estado" : localidade === PB_MULTIPLE_BUCKET ? "multiplo" : "municipio";

// Transferegov usa "MUNICIPIO DE JOAO PESSOA" (sem acento) ou o nome puro
function normalizeBeneficiario(nome: string): string {
  return nome.replace(/^MUNICIPIO D[EOA] /, "");
}

// chave de agregacao normalizada (sem acentos, em maiusculas, sem espacos
// extras), para casar "JOÃO PESSOA" com "Joao Pessoa" ou "JOAO  PESSOA"

// RF-06: agregado por localidade (municipio ou UF), cruzando quatro fontes:
// - emenda_alocacao (localidade do gasto declarada na emenda)
// - documento_despesa (empenhos a prefeituras e fundos municipais; e o que
//   da municipio as emendas "MÚLTIPLO" e "PARAÍBA (UF)")
// - despesa_mensal (execucao orcamentaria mensal por municipio; linhas sem
//   municipio sao gastos estaduais/nao municipalizados e caem no bucket UF)
// - transferegov_plano_acao (transferencias especiais EC 105, beneficiario
//   explicito; "ESTADO DA PARAIBA" cai no bucket UF)
export async function listMunicipalities(ano?: number) {
  const [alocacoes, despesas, planos, repasses] = await Promise.all([
    prisma.emenda_alocacao.findMany({
      where: {
        ...pbLocalidadeFilter(),
        ...(ano ? { emenda: { ano } } : {}),
      },
      select: {
        localidade_gasto: true,
        codigo_emenda: true,
        valor_empenhado: true,
        valor_liquidado: true,
        valor_pago: true,
        valor_resto_pago: true,
      },
    }),
    prisma.despesa_mensal.findMany({
      where: {
        uf: "PB",
        ...(ano ? { ano_mes: { startsWith: String(ano) } } : {}),
      },
      select: {
        municipio: true,
        nome_autor_emenda: true,
        valor_empenhado: true,
        valor_liquidado: true,
        valor_pago: true,
      },
    }),
    prisma.transferegov_plano_acao.findMany({
      where: {
        uf_beneficiario: "PB",
        // same year criterion as the map: the amendment's exercise
        ...(ano ? { ano_emenda: ano } : {}),
      },
      select: {
        nome_beneficiario: true,
        nome_parlamentar: true,
        valor_custeio: true,
        valor_investimento: true,
      },
    }),
    findMunicipalTransfers(ano),
  ]);

  type Acc = {
    localidade: string;
    emendas: Set<string>;
    valorEmpenhado: number;
    valorLiquidado: number;
    valorPago: number;
    emendasRepasse: Set<string>;
    repasseEmpenhado: number;
    autoresDespesa: Set<string>;
    despesaEmpenhado: number;
    despesaLiquidado: number;
    despesaPago: number;
    planosTransferegov: number;
    parlamentaresTransferegov: Set<string>;
    transferegovValor: number;
  };

  const map = new Map<string, Acc>();
  const getAcc = (localidade: string): Acc => {
    const nome = normalizeLocalidade(localidade);
    const key = municipalityKey(nome);
    let acc = map.get(key);
    if (acc) {
      // prefere o nome acentuado quando as fontes divergem
      if (acc.localidade !== nome && municipalityKey(acc.localidade) === acc.localidade && municipalityKey(nome) !== nome) {
        acc.localidade = nome;
      }
      return acc;
    }
    acc = {
      localidade: nome,
      emendas: new Set(),
      valorEmpenhado: 0,
      valorLiquidado: 0,
      valorPago: 0,
      emendasRepasse: new Set(),
      repasseEmpenhado: 0,
      autoresDespesa: new Set(),
      despesaEmpenhado: 0,
      despesaLiquidado: 0,
      despesaPago: 0,
      planosTransferegov: 0,
      parlamentaresTransferegov: new Set(),
      transferegovValor: 0,
    };
    map.set(key, acc);
    return acc;
  };

  for (const a of alocacoes) {
    const acc = getAcc(a.localidade_gasto);
    acc.emendas.add(a.codigo_emenda);
    acc.valorEmpenhado += Number(a.valor_empenhado ?? 0);
    acc.valorLiquidado += Number(a.valor_liquidado ?? 0);
    acc.valorPago += paidToDate(a);
  }

  for (const r of repasses) {
    const municipio = r.municipio_favorecido?.trim();
    if (!municipio) continue;
    const acc = getAcc(municipio);
    acc.emendasRepasse.add(r.codigo_emenda);
    acc.repasseEmpenhado += Number(r.valor_documento ?? 0);
  }

  for (const d of despesas) {
    const acc = getAcc(d.municipio?.trim() ? d.municipio : UF_BUCKET);
    if (d.nome_autor_emenda) acc.autoresDespesa.add(d.nome_autor_emenda);
    acc.despesaEmpenhado += Number(d.valor_empenhado ?? 0);
    acc.despesaLiquidado += Number(d.valor_liquidado ?? 0);
    acc.despesaPago += Number(d.valor_pago ?? 0);
  }

  for (const p of planos) {
    const nome = p.nome_beneficiario?.trim();
    if (!nome) continue;
    const acc = getAcc(
      nome === "ESTADO DA PARAIBA" ? UF_BUCKET : normalizeBeneficiario(nome),
    );
    acc.planosTransferegov += 1;
    if (p.nome_parlamentar) acc.parlamentaresTransferegov.add(p.nome_parlamentar);
    acc.transferegovValor +=
      Number(p.valor_custeio ?? 0) + Number(p.valor_investimento ?? 0);
  }

  const largest = (m: Acc) =>
    Math.max(m.valorEmpenhado, m.repasseEmpenhado, m.despesaEmpenhado, m.transferegovValor);
  return Array.from(map.values())
    .sort((a, b) => largest(b) - largest(a))
    .map((m) => ({
      localidade: m.localidade,
      tipo: tipoLocalidade(m.localidade),
      quantidadeEmendas: m.emendas.size,
      valorEmpenhado: m.valorEmpenhado,
      valorLiquidado: m.valorLiquidado,
      valorPago: m.valorPago,
      emendasRepasse: m.emendasRepasse.size,
      repasseEmpenhado: m.repasseEmpenhado,
      autoresDespesa: m.autoresDespesa.size,
      despesaEmpenhado: m.despesaEmpenhado,
      despesaLiquidado: m.despesaLiquidado,
      despesaPago: m.despesaPago,
      planosTransferegov: m.planosTransferegov,
      parlamentaresTransferegov: m.parlamentaresTransferegov.size,
      transferegovValor: m.transferegovValor,
    }));
}
