import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import type { MunicipiosResponse } from "../api";
import { formatBRL, formatInt } from "../../../shared/lib/format";
import MunicipalityMap from "../../territory/MunicipalityMap";
import { OngoingYearNotice, PageHeading, QueryState } from "../../../shared/components/DesignSystem";
import { YEARS, readYear } from "../../../shared/lib/years";

type Row = MunicipiosResponse["items"][number];
// One source per column: they are complementary and must not be summed.
const orders = {
  repasseEmpenhado: "Repasses a prefeitura e fundos",
  valorEmpenhado: "Alocações com localidade",
  transferegovValor: "Planos especiais",
  despesaEmpenhado: "Execução mensal",
  localidade: "Nome do município",
} as const;
type Order = keyof typeof orders;
const PREVIEW = 20;
const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const money = (value: number) => (value > 0 ? formatBRL(value) : "—");

export default function Municipios() {
  // The year lives in the URL so that a map view can be linked and reloaded.
  const [search, setSearch] = useSearchParams();
  const ano = readYear(search.get("ano"));
  const setAno = (year: number) => setSearch({ ano: String(year) }, { replace: true });
  const [order, setOrder] = useState<Order>("repasseEmpenhado");
  const [term, setTerm] = useState("");
  const [showAll, setShowAll] = useState(false);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["municipios", ano],
    queryFn: () => api.municipios(ano),
  });

  // The state and "MÚLTIPLO" rows are not municipalities and are orders of
  // magnitude larger than any of them, so they stay out of the table.
  const estadual = data?.items.find((i) => i.tipo === "estado");
  const multiplo = data?.items.find((i) => i.tipo === "multiplo");
  const municipios = useMemo(() => {
    const rows = (data?.items ?? []).filter((i) => i.tipo === "municipio" && plain(i.localidade).includes(plain(term.trim())));
    return [...rows].sort((a: Row, b: Row) =>
      order === "localidade" ? a.localidade.localeCompare(b.localidade, "pt-BR") : b[order] - a[order] || a.localidade.localeCompare(b.localidade, "pt-BR"));
  }, [data, order, term]);
  const visible = showAll || term.trim() ? municipios : municipios.slice(0, PREVIEW);

  return (
    <div className="page-stack">
      <PageHeading
        title="Municípios"
        scope={`Território · 223 municípios · Exercício ${ano}`}
        description="Distribuição territorial das emendas federais e estaduais, conforme os vínculos identificados nas fontes públicas."
        actions={
          <label className="field">
            Exercício
            <select aria-label="Exercício dos municípios" value={ano} onChange={(e) => setAno(Number(e.target.value))}>
              {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
        }
      />
      <OngoingYearNotice year={ano} />
      <MunicipalityMap year={ano} />
      <section className="panel" aria-labelledby="municipality-table-title">
        <div className="results-header">
          <div>
            <h2 id="municipality-table-title">Emendas federais por município</h2>
            <p className="muted small">
              {data ? formatInt(municipios.length) + " municípios com algum registro federal em " + ano : "Comparação entre os municípios"}
              {" · "}cada coluna vem de uma fonte; os valores não devem ser somados.
            </p>
          </div>
          <div className="results-actions">
            <label className="field inline-field">
              Filtrar município
              <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Ex.: Cajazeiras" />
            </label>
            <label className="field inline-field">
              Ordenar por
              <select value={order} onChange={(e) => setOrder(e.target.value as Order)}>
                {Object.entries(orders).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {data && <a className="button secondary" href={api.exportMunicipiosUrl(ano)}>Exportar CSV</a>}
          </div>
        </div>
        <QueryState loading={isLoading} error={isError} retry={() => void refetch()} />
        {data && (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>MUNICÍPIO</th>
                  <th><abbr title="Empenhos das emendas do exercício para a prefeitura ou fundos municipais">REPASSES A PREFEITURA E FUNDOS</abbr></th>
                  <th><abbr title="Alocações em que a CGU informa o município como localidade do gasto">ALOCAÇÕES COM LOCALIDADE</abbr></th>
                  <th><abbr title="Planos de ação das transferências especiais (Transferegov): valor previsto">PLANOS ESPECIAIS</abbr></th>
                  <th><abbr title="Despesa mensal dos arquivos abertos, pelo ano do gasto">EXECUÇÃO MENSAL</abbr></th>
                  <th><span className="sr-only">Consultar</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((m) => (
                  <tr key={m.localidade}>
                    <td>{m.localidade}</td>
                    <td className="amount">
                      {money(m.repasseEmpenhado)}
                      {m.emendasRepasse > 0 && <small>{formatInt(m.emendasRepasse)} {m.emendasRepasse === 1 ? "emenda" : "emendas"} · empenhado</small>}
                    </td>
                    <td className="amount">
                      {money(m.valorEmpenhado)}
                      {m.quantidadeEmendas > 0 && <small>{formatInt(m.quantidadeEmendas)} {m.quantidadeEmendas === 1 ? "emenda" : "emendas"} · pago {money(m.valorPago)}</small>}
                    </td>
                    <td className="amount">
                      {money(m.transferegovValor)}
                      {m.planosTransferegov > 0 && <small>{formatInt(m.planosTransferegov)} {m.planosTransferegov === 1 ? "plano" : "planos"} · previsto</small>}
                    </td>
                    <td className="amount">
                      {money(m.despesaEmpenhado)}
                      {m.despesaEmpenhado > 0 && <small>pago {money(m.despesaPago)}</small>}
                    </td>
                    <td>
                      <Link
                        to={`/emendas?origem=federal&ano=${ano}&municipio=${encodeURIComponent(m.localidade)}`}
                        aria-label={"Ver as emendas federais de " + m.localidade}
                      >
                        Ver emendas →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && municipios.length === 0 && <p className="muted small">Nenhum município corresponde ao filtro.</p>}
        {data && !term.trim() && municipios.length > PREVIEW && (
          <div className="filter-actions">
            <button className="button secondary" onClick={() => setShowAll(!showAll)}>
              {showAll ? `Mostrar só os ${PREVIEW} primeiros` : `Mostrar os ${formatInt(municipios.length)} municípios`}
            </button>
          </div>
        )}
        <p className="muted small">
          Repasses: empenhos cujo favorecido é a prefeitura ou um fundo municipal; é o que dá município às emendas
          registradas como MÚLTIPLO ou PARAÍBA (UF). Alocações: localidade do gasto declarada na emenda. Planos
          especiais: transferências da EC 105 no Transferegov, valor previsto. Execução mensal: despesa por município
          nos arquivos abertos, pelo ano do gasto.
        </p>
      </section>
      {estadual && (
        <div className="notice">
          <strong className="notice-title">
            Sem município definido: {formatBRL(estadual.valorEmpenhado)} empenhados em{" "}
            {formatInt(estadual.quantidadeEmendas)} emendas
          </strong>
          <p>
            A localidade dessas emendas de {ano} é &ldquo;PARAÍBA (UF)&rdquo;. Essa classificação não diz, sozinha, quem
            executou a despesa nem quais cidades foram atendidas; os favorecidos estão nos documentos de cada emenda.
          </p>
        </div>
      )}
      {multiplo && multiplo.quantidadeEmendas > 0 && (
        <div className="notice">
          <strong className="notice-title">
            Repartidas entre vários municípios da Paraíba: {formatBRL(multiplo.valorEmpenhado)} empenhados em{" "}
            {formatInt(multiplo.quantidadeEmendas)} emendas
          </strong>
          <p>
            A localidade dessas emendas de {ano} é &ldquo;MÚLTIPLO&rdquo;. O arquivo aberto da CGU confirma que todo o
            valor foi aplicado na Paraíba, mas não nomeia os municípios: eles aparecem na coluna de repasses, pelas
            prefeituras e fundos municipais que receberam os empenhos.
          </p>
        </div>
      )}
    </div>
  );
}
