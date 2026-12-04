import argparse
import logging

from etl.shared.years import parse_years
from collections import Counter
from decimal import Decimal

from sqlalchemy import delete, select, text

from etl.federal.abrangencia import is_multiplo_na_uf, multiplo_na_uf
from etl.federal.api_client import PortalClient
from etl.federal.extract import VALOR_FIELDS, fetch_documentos, fetch_emenda, fetch_emendas, grain
from etl.federal.opendata import download_emendas_zip, read_emendas
from etl.shared.load import get_engine, init_db, upsert_rows
from etl.shared.models import DocumentoDespesa, Emenda, EmendaAlocacao
from etl.federal.transform import (
    is_localidade_uf,
    parse_brl,
    transform_alocacao,
    transform_documento,
    transform_emenda,
)
from etl.federal.validate_empenhos import aplicar_correcoes

logger = logging.getLogger("etl")

UF_NOMES = {"PB": "PARAÍBA"}

# assinatura da corrupcao intermitente da API: o valor errado e o certo / 10.000
CORRUPTION_FACTOR = Decimal(10000)

TOTAIS_SQL = text("""
    SELECT COALESCE(SUM(a.valor_empenhado), 0), COALESCE(SUM(a.valor_pago), 0)
    FROM emenda_alocacao a JOIN emenda e ON e.codigo_emenda = a.codigo_emenda
    WHERE e.ano = :ano
""")


def revalidate_valores(client: PortalClient, year: int, rows: list[dict], *, refresh: bool = False) -> list[dict]:
    """Cross-check the values from the year listing against fetch_emenda.

    The detail wins by default: it is sampled several times and the listing is
    read from a cache that may be weeks old, so a plain divergence usually means
    the figure was updated at the source. The exception is the corruption
    signature (listing == detail x 10,000), where the detail lost every sample
    and the listing holds the real value. Every divergence is logged as evidence.
    """
    codigos = sorted({r["codigoEmenda"] for r in rows if str(r.get("codigoEmenda", "")).isdigit()})
    detalhe: dict[tuple[str, str, str, str], dict] = {}
    for i, codigo in enumerate(codigos, start=1):
        try:
            for r in fetch_emenda(client, codigo, refresh=refresh):
                detalhe[grain(r)] = r
        except Exception as exc:
            logger.warning("Year %d: falha ao revalidar %s: %s", year, codigo, exc)
        if i % 20 == 0:
            logger.info("Year %d: valores revalidados para %d/%d emendas", year, i, len(codigos))

    revalidadas: list[dict] = []
    divergentes = sem_correspondencia = 0
    delta = Decimal(0)
    for row in rows:
        ref = detalhe.get(grain(row))
        if ref is None:
            sem_correspondencia += 1
            revalidadas.append(row)
            continue

        corrigida = dict(row)
        diff: list[str] = []
        for campo in VALOR_FIELDS:
            na_listagem, no_detalhe = parse_brl(row.get(campo)), parse_brl(ref.get(campo))
            if no_detalhe is None or na_listagem is None or no_detalhe == na_listagem:
                continue
            detalhe_corrompido = na_listagem == no_detalhe * CORRUPTION_FACTOR
            if not detalhe_corrompido:
                corrigida[campo] = ref[campo]
            diff.append(
                f"{campo}: listagem {row[campo]!r} x detalhe {ref[campo]!r} -> "
                f"{'listagem (detalhe corrompido)' if detalhe_corrompido else 'detalhe'}"
            )
            if campo == "valorEmpenhado":
                delta += (na_listagem if detalhe_corrompido else no_detalhe) - na_listagem
        if diff:
            divergentes += 1
            logger.warning(
                "Divergencia %s (%s / %s): %s",
                row["codigoEmenda"], row.get("localidadeDoGasto"), row.get("funcao"),
                "; ".join(diff),
            )
        revalidadas.append(corrigida)

    logger.info(
        "Year %d: %d/%d linhas divergentes | %d sem correspondencia | "
        "delta empenhado R$ %s",
        year, divergentes, len(rows), sem_correspondencia, f"{delta:,.2f}",
    )
    return revalidadas


def transformar_linhas(rows: list[dict], year: int) -> tuple[dict[str, dict], list[dict], int]:
    """Transforma as linhas do ano, ignorando as malformadas.

    Uma linha invalida nao pode derrubar a carga do ano inteiro: ela e
    registrada com o motivo e descartada, e a contagem volta no log de
    `run_year`. As linhas validas nao mudam. A emenda e a alocacao de uma
    mesma linha sao transformadas juntas, para uma linha nao entrar pela
    metade (emenda sem alocacao) quando so uma das duas falha.
    """
    emendas: dict[str, dict] = {}
    alocacoes: list[dict] = []
    ignoradas = 0
    for row in rows:
        try:
            emenda = transform_emenda(row)
            alocacao = transform_alocacao(row)
        except Exception as exc:
            ignoradas += 1
            logger.warning("Year %d: linha malformada ignorada (%s): %r", year, exc, row)
            continue
        emendas[emenda["codigo_emenda"]] = emenda
        alocacoes.append(alocacao)
    return emendas, alocacoes, ignoradas


def remover_obsoletos(
    engine, year: int, codigos: set[str], graos: set[tuple[str, str, str, str]],
) -> dict[str, int]:
    """Remove do ano as linhas que sumiram da fonte.

    So toca `emenda`, `emenda_alocacao` e `documento_despesa` do ano
    carregado: os dados estaduais vivem em tabelas proprias
    (`emenda_estadual`, `state_amendment_destination`,
    `state_expense_document`) e nunca sao tocados aqui. `correcao_alocacao`
    tambem nao: e a evidencia de uma correcao ja confirmada, e reaplicar a
    correcao se a emenda voltar a fonte depende dela.

    Sem linhas frescas nao ha limpeza: uma fonte vazia e tratada como falha
    de coleta, nao como "todas as emendas sumiram". Os documentos de
    emendas mantidas tambem nao sao removidos: o endpoint de documentos e
    consultado por emenda, e uma pagina vazia transitoria seria
    indistinguivel de "sem mais documentos".
    """
    removidos = {"emendas": 0, "alocacoes": 0, "documentos": 0}
    if not codigos:
        logger.warning("Year %d: nenhuma emenda fresca; limpeza do ano ignorada", year)
        return removidos
    with engine.begin() as conn:
        existentes = {c for (c,) in conn.execute(
            select(Emenda.codigo_emenda).where(Emenda.ano == year)
        )}
        removidas = existentes - codigos
        graos_existentes = conn.execute(
            select(
                EmendaAlocacao.id,
                EmendaAlocacao.codigo_emenda,
                EmendaAlocacao.localidade_gasto,
                EmendaAlocacao.funcao,
                EmendaAlocacao.subfuncao,
            )
            .join(Emenda, Emenda.codigo_emenda == EmendaAlocacao.codigo_emenda)
            .where(Emenda.ano == year)
        ).all()
        ids_obsoletos = [
            r.id for r in graos_existentes
            if r.codigo_emenda in removidas
            or (r.codigo_emenda, r.localidade_gasto, r.funcao, r.subfuncao) not in graos
        ]
        # ordem respeita as FKs: documento e alocacao referenciam emenda
        if removidas:
            removidos["documentos"] = conn.execute(
                delete(DocumentoDespesa).where(DocumentoDespesa.codigo_emenda.in_(removidas))
            ).rowcount
        if ids_obsoletos:
            removidos["alocacoes"] = conn.execute(
                delete(EmendaAlocacao).where(EmendaAlocacao.id.in_(ids_obsoletos))
            ).rowcount
        if removidas:
            removidos["emendas"] = conn.execute(
                delete(Emenda).where(Emenda.codigo_emenda.in_(removidas))
            ).rowcount
    if removidos["emendas"] or removidos["alocacoes"] or removidos["documentos"]:
        logger.info(
            "Year %d: removidos %d emendas, %d alocacoes e %d documentos obsoletos",
            year, removidos["emendas"], removidos["alocacoes"], removidos["documentos"],
        )
    return removidos


def run_year(
    client: PortalClient, engine, year: int, uf: str, skip_documentos: bool,
    multiplo: set[tuple[str, str, str]], *, refresh: bool = False,
) -> None:
    uf_nome = UF_NOMES[uf]
    raw_rows = fetch_emendas(client, year, refresh=refresh)
    uf_rows = [
        r for r in raw_rows
        if is_localidade_uf(r.get("localidadeDoGasto"), uf, uf_nome) or is_multiplo_na_uf(r, multiplo)
    ]
    logger.info(
        "Year %d: %d linhas MÚLTIPLO aplicadas so na %s (arquivo aberto)",
        year, sum(r.get("localidadeDoGasto") == "MÚLTIPLO" for r in uf_rows), uf,
    )

    uf_rows = revalidate_valores(client, year, uf_rows, refresh=refresh)

    emendas, alocacoes, ignoradas = transformar_linhas(uf_rows, year)
    if ignoradas:
        logger.warning("Year %d: %d de %d linhas malformadas ignoradas", year, ignoradas, len(uf_rows))
    upsert_rows(engine, Emenda, list(emendas.values()), ["codigo_emenda"])
    upsert_rows(
        engine, EmendaAlocacao, alocacoes,
        ["codigo_emenda", "localidade_gasto", "funcao", "subfuncao"],
    )
    # a carga e um upsert: sem isto, uma emenda que sai da fonte (ou perde
    # uma funcao/localidade) continua no banco para sempre
    graos = {
        (a["codigo_emenda"], a["localidade_gasto"], a["funcao"], a["subfuncao"])
        for a in alocacoes
    }
    remover_obsoletos(engine, year, set(emendas), graos)
    # a carga acabou de sobrescrever valor_empenhado com o que veio da API, o
    # que desfaz o que ja foi confirmado pela soma dos empenhos
    restauradas = aplicar_correcoes(engine)
    if restauradas:
        logger.info("Year %d: %d correcoes reaplicadas apos a carga", year, restauradas)

    # totais lidos do banco, e nao das linhas em memoria, para refletirem as
    # correcoes reaplicadas acima
    with engine.connect() as conn:
        total_empenhado, total_pago = conn.execute(TOTAIS_SQL, {"ano": year}).one()
    localidades = {a["localidade_gasto"] for a in alocacoes}
    logger.info(
        "Year %d (%s): %d emendas, %d alocacoes, %d localidades | empenhado R$ %s | pago R$ %s",
        year, uf, len(emendas), len(alocacoes), len(localidades),
        f"{total_empenhado:,.2f}", f"{total_pago:,.2f}",
    )

    if skip_documentos:
        return

    # a API repete documentos com "id" interno distinto e demais campos
    # identicos, por isso a deduplicacao pela chave de negocio
    docs_by_key: dict[tuple[str, str], dict] = {}
    raw_doc_count = 0
    docs_sem_codigo = 0
    all_codigos = sorted(emendas)
    # "S/I" (Sem Informacao) aparece como codigoEmenda em algumas linhas e
    # nao pode ser consultado no endpoint de documentos
    codigos = [c for c in all_codigos if c.isdigit()]
    invalid = [c for c in all_codigos if not c.isdigit()]
    if invalid:
        logger.warning("Year %d: %d emendas without valid codigo skipped: %s", year, len(invalid), invalid)
    for i, codigo in enumerate(codigos, start=1):
        raw_docs = fetch_documentos(client, codigo, refresh=refresh)
        raw_doc_count += len(raw_docs)
        for d in raw_docs:
            row = transform_documento(d, codigo)
            if not row["codigo_documento"]:
                # sem codigo nao ha como inserir (e chave primaria): o
                # documento e descartado em vez de derrubar o lote inteiro
                docs_sem_codigo += 1
                logger.warning(
                    "Year %d: documento sem codigo ignorado (emenda %s): %r",
                    year, codigo, d,
                )
                continue
            docs_by_key[(row["codigo_documento"], row["codigo_emenda"])] = row
        if i % 20 == 0:
            logger.info("Year %d: documentos fetched for %d/%d emendas", year, i, len(codigos))

    doc_rows = list(docs_by_key.values())
    if docs_sem_codigo:
        logger.warning("Year %d: %d documentos sem codigo ignorados", year, docs_sem_codigo)
    if raw_doc_count != len(doc_rows):
        logger.info("Year %d: %d duplicated documentos collapsed", year, raw_doc_count - len(doc_rows))
    upsert_rows(engine, DocumentoDespesa, doc_rows, ["codigo_documento", "codigo_emenda"])
    fases = Counter(d["estagio"] for d in doc_rows)
    logger.info("Year %d: %d documentos | fases: %s", year, len(doc_rows), dict(fases))


def main() -> None:
    parser = argparse.ArgumentParser(
        description="ETL de emendas parlamentares da Paraiba (Portal da Transparencia)"
    )
    parser.add_argument("--years", default="2020-2025", help="ex.: 2024 | 2020-2025 | 2022,2024")
    parser.add_argument("--uf", default="PB", choices=sorted(UF_NOMES))
    parser.add_argument("--skip-documentos", action="store_true")
    parser.add_argument("--refresh", action="store_true", help="consulta novamente a fonte, ignorando o cache de emendas e documentos")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    client = PortalClient()
    engine = get_engine()
    init_db(engine)

    # a API devolve "MÚLTIPLO" sem UF; o arquivo aberto diz quais dessas linhas
    # sao aplicadas inteiras na UF (ver etl.federal.abrangencia)
    multiplo = multiplo_na_uf(read_emendas(download_emendas_zip(refresh=args.refresh)), UF_NOMES[args.uf])
    for year in parse_years(args.years):
        run_year(client, engine, year, args.uf, args.skip_documentos, multiplo, refresh=args.refresh)


if __name__ == "__main__":
    main()
