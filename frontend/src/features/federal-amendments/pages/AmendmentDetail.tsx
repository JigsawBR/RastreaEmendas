import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "react-router-dom";
import { api } from "../api";
import type { DestinoResponse, EmendaDetail } from "../api";
import PlacesMap from "../../territory/PlacesMap";
import type { OutsidePlace, Place } from "../../territory/PlacesMap";
import {
  formatBRL,
  formatBRLCompact,
  formatDate,
  formatLocality,
  formatPct,
} from "../../../shared/lib/format";
import {
  Badge,
  Metric,
  PageHeading,
  QueryState,
  ValueBar,
} from "../../../shared/components/DesignSystem";
import DestinoDoDinheiro from "../components/FundingDestinations";
import { EvidencePanel } from "../../../shared/components/EvidencePanel";
const phases = ["Empenho", "Liquidação", "Pagamento"];
const criterionLabels: Record<string, string> = {
  empenho: "Empenho",
  liquidacao: "Liquidação",
  pagamento: "Pagamento",
  funcao: "Função",
  orgao_executor: "Órgão executor",
};
const descriptions = [
  "Compromisso assumido",
  "Despesa verificada",
  "Desembolso registrado",
];
// Where the money of one amendment is: the CGU locality and the city hall
// transfers are beneficiaries; other recipients only have a registered seat.
// Individuals are left out of the map (masked identity, no public relevance).
function amendmentPlaces(e: EmendaDetail, destination: DestinoResponse | undefined) {
  const places: Place[] = [];
  const byLocality = new Map<string, { name: string; value: number }>();
  for (const a of e.alocacoes) {
    if (!a.codigoIbge) continue;
    const locality = byLocality.get(a.codigoIbge) ?? { name: a.localidadeGasto.replace(/ - PB$/, ""), value: 0 };
    locality.value += a.valorEmpenhado;
    byLocality.set(a.codigoIbge, locality);
  }
  for (const [code, { name, value }] of byLocality)
    places.push({ code, name, role: "beneficiary", who: "Localidade da emenda", basis: "Alocação da CGU (empenhado)", value });
  const outside: OutsidePlace[] = [];
  let people = 0;
  for (const group of destination?.grupos ?? []) {
    if (group.destino === "pessoa_fisica") { people += group.favorecidos.length; continue; }
    for (const f of group.favorecidos) {
      if (f.codigoIbge)
        places.push({ code: f.codigoIbge, name: f.municipio, role: group.destino === "municipio" ? "beneficiary" : "seat", who: f.nome, basis: group.rotulo + " (empenho)", value: f.valor });
      else if (f.uf && f.uf !== "PB")
        outside.push({ who: f.nome, where: `${f.municipio ?? "Município não informado"} (${f.uf})`, value: f.valor });
    }
  }
  return { places, outside, people };
}
export default function EmendaDetail() {
  const { codigo = "" } = useParams();
  const location = useLocation();
  const returnPath = (location.state as { backTo?: string } | null)?.backTo;
  const backTo = returnPath?.startsWith("/emendas?") ? returnPath : "/emendas";
  const [selected, setSelected] = useState("Pagamento");
  const detail = useQuery({
    queryKey: ["emenda", codigo],
    queryFn: () => api.emenda(codigo),
  });
  const chain = useQuery({
    queryKey: ["cadeia", codigo],
    queryFn: () => api.cadeia(codigo),
  });
  const distribution = useQuery({
    queryKey: ["dist", codigo],
    queryFn: () => api.distribuicao(codigo),
  });
  const trace = useQuery({
    queryKey: ["rastr", codigo],
    queryFn: () => api.rastreabilidade(codigo),
  });
  // Same key as the destination panel below, so the request is shared.
  const destination = useQuery({
    queryKey: ["destino", codigo],
    queryFn: () => api.destinoEmenda(codigo),
  });
  if (!detail.data)
    return (
      <div className="page-stack">
        <Link to={backTo}>← Voltar à consulta filtrada</Link>
        <QueryState
          loading={detail.isLoading}
          error={detail.isError}
          retry={() => void detail.refetch()}
        />
      </div>
    );
  const e = detail.data;
  const stage = chain.data?.estagios.find((s) => s.estagio === selected);
  const { places, outside, people } = amendmentPlaces(e, destination.data);
  // The cards come from the CGU allocation of the year; the phases below sum
  // documents of any date. Payments of later years (restos a pagar) make them
  // differ, which reads as an error unless it is said explicitly.
  const paymentDocs = chain.data?.estagios
    .find((s) => s.estagio === "Pagamento")
    ?.documentos.filter((d) => d.valorDocumento !== null);
  const paidInDocuments = paymentDocs?.reduce((sum, d) => sum + (d.valorDocumento ?? 0), 0);
  const paymentGap =
    paidInDocuments !== undefined && paymentDocs!.length > 0 &&
    Math.abs(paidInDocuments - e.valorPago) >= 1;
  return (
    <div className="page-stack">
      <PageHeading
        title={
          "Emenda " + (e.numeroEmenda ?? e.codigoEmenda) +
          (e.nomeAutor ? " · " + e.nomeAutor : "")
        }
        description={
          <>
            {e.tipoEmenda ?? "Modalidade não informada"} / Exercício {e.ano} /
            Código {e.codigoEmenda}
          </>
        }
      />
      <Link to={backTo}>← Voltar à consulta filtrada</Link>
      <div className="metrics">
        <Metric
          icon="committed" label="Empenhado"
          value={formatBRLCompact(e.valorEmpenhado)}
          context={"Alocação de " + e.ano}
        />
        <Metric
          icon="liquidated" label="Liquidado"
          value={formatBRLCompact(e.valorLiquidado)}
          context={"No ano da emenda (" + e.ano + ")"}
        />
        <Metric
          icon="paid" label="Pago até hoje"
          value={formatBRLCompact(e.valorPago)}
          context={
            (e.valorEmpenhado > 0
              ? formatPct(e.valorPago / e.valorEmpenhado) + " do empenhado"
              : "Relação não calculável: empenhado zero") +
            (e.valorRestoPago > 0 ? " · " + formatBRLCompact(e.valorRestoPago) + " pagos depois de " + e.ano : "")
          }
        />
        <Metric
          icon="difference" label="Ainda a pagar"
          value={formatBRLCompact(e.valorAPagar)}
          context={
            e.valorCancelado > 0
              ? "Empenhado − pago − " + formatBRLCompact(e.valorCancelado) + " cancelados"
              : "Empenhado − pago até hoje"
          }
        />
      </div>
      <div className="notice">
        {paymentGap ? (
          <>
            <strong>Por que os valores pagos diferem?</strong> Os cartões acima
            mostram o que a CGU registra nas alocações da emenda:{" "}
            {formatBRL(e.valorPago)} pagos até hoje. Os documentos de pagamento
            abaixo somam {formatBRL(paidInDocuments!)}; um mesmo documento pode
            pagar mais de uma emenda ou faltar na consulta de documentos.{" "}
          </>
        ) : null}
        O pago até hoje soma o pago em {e.ano} ({formatBRL(e.valorPagoExercicio)}) e os restos a pagar quitados nos
        anos seguintes ({formatBRL(e.valorRestoPago)}). O liquidado é só o de {e.ano}: a CGU não informa a
        liquidação dos restos.
        {e.valorAPagar > 0 && e.ano < new Date().getFullYear() &&
          ` Até hoje, ${formatBRL(e.valorAPagar)} empenhados nesta emenda não foram pagos.`}
      </div>
      <section className="panel">
        <h2>Onde está o recurso</h2>
        <p className="panel-subtitle">
          Localidade informada pela CGU e municípios dos favorecidos dos empenhos
        </p>
        <QueryState loading={destination.isLoading} error={destination.isError} retry={() => void destination.refetch()} />
        {!destination.isLoading && (
          <PlacesMap
            year={e.ano}
            places={places}
            outside={outside}
            note={
              "Até 10 maiores favorecidos por tipo de destino." +
              (people > 0 ? ` ${people} pessoa(s) física(s) não aparecem no mapa.` : "") +
              (e.alocacoes.some((a) => a.localidadeGasto === "MÚLTIPLO")
                ? " A CGU registra esta emenda como repartida entre vários municípios da PB, sem nomeá-los; os municípios vêm das prefeituras e fundos que receberam os empenhos."
                : e.alocacoes.some((a) => !a.codigoIbge) ? " Localidades como PARAÍBA (UF) não correspondem a um município." : "")
            }
          />
        )}
      </section>
      <section className="panel">
        <h2>Como o recurso avançou</h2>
        <p className="muted small">
          Soma dos documentos de cada fase, de qualquer data. A presença das
          fases não comprova conciliação individual.
        </p>
        <QueryState
          loading={chain.isLoading}
          error={chain.isError}
          retry={() => void chain.refetch()}
        />
        <div className="phase-grid">
          {phases.map((phase, i) => {
            const s = chain.data?.estagios.find((s) => s.estagio === phase);
            const missing =
              s?.documentos.filter((d) => d.valorDocumento === null).length ??
              0;
            const known =
              s?.documentos.filter((d) => d.valorDocumento !== null) ?? [];
            const total = known.reduce(
              (sum, d) => sum + (d.valorDocumento ?? 0),
              0,
            );
            return (
              <button
                key={phase}
                className="panel phase-card"
                onClick={() => setSelected(phase)}
                aria-pressed={selected === phase}
                aria-controls="phase-documents"
              >
                <Badge warning={!!s && s.quantidade === 0}>
                  {"0" + (i + 1)} / {phase}
                </Badge>
                <strong>
                  {!s
                    ? chain.isError
                      ? "Dados indisponíveis"
                      : "Aguardando dados"
                    : known.length === 0
                      ? "Não informado"
                      : formatBRL(total)}
                </strong>
                <p>{descriptions[i]}</p>
                <small>
                  {s
                    ? s.quantidade + (s.quantidade === 1 ? " documento" : " documentos")
                    : chain.isError
                      ? "Consulta indisponível"
                      : "Consulta em andamento"}
                  {missing > 0 && " · soma parcial"}
                </small>
              </button>
            );
          })}
        </div>
        <div className="documents" id="phase-documents">
          <div className="results-header">
            <h3>Documentos de {selected.toLocaleLowerCase("pt-BR")}</h3>
            {!!chain.data?.totalDocumentos && (
              <a className="button secondary" href={api.exportDocumentosUrl(codigo)}>
                Exportar documentos (CSV)
              </a>
            )}
          </div>
          {stage && stage.quantidade === 0 && (
            <p className="muted small">
              Nenhum documento desta fase foi encontrado na base carregada. Isso
              não comprova que a despesa nunca chegou a esta fase.
            </p>
          )}
          {stage && stage.quantidade > 0 && (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Documento</th>
                    <th>Data</th>
                    <th>Órgão / UG</th>
                    <th>Favorecido</th>
                    <th>Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {stage.documentos.map((d) => (
                    <Fragment key={d.codigoDocumento}>
                      <tr>
                        <td>
                          {d.codigoDocumentoResumido ?? d.codigoDocumento}
                        </td>
                        <td>{d.data ? formatDate(d.data) : "Não informada"}</td>
                        <td>
                          {d.nomeOrgaoExecutor ?? "Nome não informado"}
                          <small>UG {d.orgaoExecutor ?? "não informada"}</small>
                        </td>
                        <td>{d.nomeFavorecido ?? "Não informado"}</td>
                        <td className="amount">
                          {d.valorDocumento === null
                            ? "Não informado"
                            : formatBRL(d.valorDocumento)}
                        </td>
                      </tr>
                      {d.observacao && (
                        <tr>
                          <td colSpan={5} className="muted small">
                            {d.observacao}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
      <QueryState
        loading={distribution.isLoading}
        error={distribution.isError}
        retry={() => void distribution.refetch()}
      />
      {distribution.data && (
        <div className="two-columns">
          <section className="panel">
            <h2>Distribuição por função</h2>
            {distribution.data.porFuncao.length === 0 && (
              <p className="muted">
                Nenhuma função encontrada na base carregada.
              </p>
            )}
            {distribution.data.porFuncao.map((f) => (
              <div className="distribution-item" key={f.funcao}>
                <ValueBar
                  label={f.funcao + " · empenhado"}
                  value={f.empenhado}
                  max={Math.max(f.empenhado, f.pago)}
                />
                <ValueBar
                  label={f.funcao + " · pago"}
                  value={f.pago}
                  max={Math.max(f.empenhado, f.pago)}
                />
              </div>
            ))}
            <p className="muted small">
              Fonte do indicador: alocações da emenda.
            </p>
          </section>
          <section className="panel">
            <h2>Distribuição por órgão executor</h2>
            {distribution.data.porOrgao.length === 0 && (
              <p className="muted">
                Nenhum órgão executor encontrado na base carregada.
              </p>
            )}
            {distribution.data.porOrgao.map((o) => (
              <div className="distribution-item" key={o.orgaoExecutor}>
                <h3>
                  {o.nomeOrgao ?? "Nome não informado"} · UG {o.orgaoExecutor}
                </h3>
                <ValueBar
                  label="Empenhado"
                  value={o.empenhado}
                  max={Math.max(o.empenhado ?? 0, o.pago ?? 0)}
                  partial={o.empenhosSemValor > 0}
                />
                <ValueBar
                  label="Pago"
                  value={o.pago}
                  max={Math.max(o.empenhado ?? 0, o.pago ?? 0)}
                  partial={o.pagamentosSemValor > 0}
                />
                {o.empenhosSemValor + o.pagamentosSemValor > 0 && (
                  <p className="partial small">
                    {o.empenhosSemValor + o.pagamentosSemValor} documentos sem
                    valor informado.
                  </p>
                )}
              </div>
            ))}
            <p className="muted small">
              Fonte: documentos de despesa. Valores ausentes aparecem como não
              informados; somas incompletas, como parciais. O recorte pode
              diferir das alocações.
            </p>
          </section>
        </div>
      )}
      <section className="panel">
        <h2>Completude da cadeia</h2>
        <QueryState
          loading={trace.isLoading}
          error={trace.isError}
          retry={() => void trace.refetch()}
        />
        {trace.data && (
          <>
            <Badge warning={trace.data.atendidos !== trace.data.total}>
              {formatPct(trace.data.score)} · {trace.data.atendidos} de{" "}
              {trace.data.total} critérios presentes
            </Badge>
            <div className="criteria">
              {trace.data.criterios.map((c) => (
                <Badge key={c.nome} warning={!c.atendido}>
                  {c.atendido ? "✓" : "Ausente:"}{" "}
                  {criterionLabels[c.nome] ?? c.nome}
                </Badge>
              ))}
            </div>
            <p className="muted small">
              Função vem da alocação e órgão executor, do código do documento:
              os dois estão presentes sempre que a emenda tem algum documento.
              O que diferencia as emendas são as três fases.
            </p>
            <p className="muted small">
              Completude não certifica regularidade, entrega do serviço ou
              conciliação dos valores.
            </p>
          </>
        )}
      </section>
      <details className="panel extra-details">
        <summary>Localidades, restos a pagar e destino dos pagamentos</summary>
        <p className="muted small">
          Código: {e.codigoEmenda} · Pago em {e.ano}: {formatBRL(e.valorPagoExercicio)} · Restos pagos
          depois: {formatBRL(e.valorRestoPago)} · Restos cancelados: {formatBRL(e.valorCancelado)}
        </p>
        <p className="muted small">
          Localidades:{" "}
          {[...new Set(e.alocacoes.map((a) => formatLocality(a.localidadeGasto)))].join(", ") ||
            "Não informadas"}
        </p>
        <DestinoDoDinheiro codigoEmenda={codigo} />
      </details>
      <EvidencePanel origin="federal" year={e.ano} number={codigo} />
    </div>
  );
}
