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
                f"{chr(39)}listagem (detalhe corrompido){chr(39)} if detalhe_corrompido else {chr(39)}detalhe{chr(39)}"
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
