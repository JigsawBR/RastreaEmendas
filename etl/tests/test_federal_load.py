import unittest

from sqlalchemy import create_engine, select

from etl.federal.__main__ import remover_obsoletos, transformar_linhas
from etl.shared.models import Base, DocumentoDespesa, Emenda, EmendaAlocacao


def linha(codigo="123", ano="2024", localidade="JOÃO PESSOA - PB",
          funcao="Saúde", subfuncao="Atenção Básica", empenhado="100,00"):
    return {
        "codigoEmenda": codigo,
        "ano": ano,
        "tipoEmenda": "Individual",
        "autor": "1",
        "nomeAutor": "FULANO",
        "numeroEmenda": "1",
        "localidadeDoGasto": localidade,
        "funcao": funcao,
        "subfuncao": subfuncao,
        "valorEmpenhado": empenhado,
        "valorLiquidado": "0,00",
        "valorPago": "0,00",
        "valorRestoInscrito": None,
        "valorRestoCancelado": None,
        "valorRestoPago": None,
    }


class TransformarLinhasTests(unittest.TestCase):
    def test_linha_malformada_nao_derruba_a_carga(self):
        rows = [
            linha(),
            {**linha(codigo="124"), "ano": None},  # sem ano: int(None) falha
            {**linha(codigo="125"), "valorEmpenhado": "não é número"},
            {k: v for k, v in linha(codigo="126").items() if k != "codigoEmenda"},
        ]
        emendas, alocacoes, ignoradas = transformar_linhas(rows, 2024)
        self.assertEqual(ignoradas, 3)
        self.assertEqual(set(emendas), {"123"})
        self.assertEqual(len(alocacoes), 1)
        self.assertEqual(alocacoes[0]["codigo_emenda"], "123")

    def test_todas_validas_nada_ignorado(self):
        emendas, alocacoes, ignoradas = transformar_linhas(
            [linha(), linha(codigo="124", funcao="Educação")], 2024
        )
        self.assertEqual(ignoradas, 0)
        self.assertEqual(set(emendas), {"123", "124"})
        self.assertEqual(len(alocacoes), 2)


class RemoverObsoletosTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://")
        Base.metadata.create_all(self.engine)
        with self.engine.begin() as conn:
            conn.execute(Emenda.__table__.insert(), [
                {"codigo_emenda": "111", "ano": 2024},
                {"codigo_emenda": "222", "ano": 2024},
                {"codigo_emenda": "333", "ano": 2023},
            ])
            conn.execute(EmendaAlocacao.__table__.insert(), [
                {"codigo_emenda": "111", "localidade_gasto": "JOÃO PESSOA - PB",
                 "funcao": "Saúde", "subfuncao": "Atenção Básica"},
                {"codigo_emenda": "111", "localidade_gasto": "CAMPINA GRANDE - PB",
                 "funcao": "Saúde", "subfuncao": "Atenção Básica"},
                {"codigo_emenda": "222", "localidade_gasto": "JOÃO PESSOA - PB",
                 "funcao": "Saúde", "subfuncao": "Atenção Básica"},
                {"codigo_emenda": "333", "localidade_gasto": "JOÃO PESSOA - PB",
                 "funcao": "Saúde", "subfuncao": "Atenção Básica"},
            ])
            conn.execute(DocumentoDespesa.__table__.insert(), [
                {"codigo_documento": "D1", "codigo_emenda": "111"},
                {"codigo_documento": "D2", "codigo_emenda": "222"},
                {"codigo_documento": "D3", "codigo_emenda": "333"},
            ])

    def tearDown(self):
        self.engine.dispose()

    def _emendas(self, ano):
        with self.engine.connect() as conn:
            return {c for (c,) in conn.execute(
                select(Emenda.codigo_emenda).where(Emenda.ano == ano))}

    def test_remove_emenda_sumida_grao_perdido_e_documentos(self):
        removidos = remover_obsoletos(
            self.engine, 2024, {"111"},
            {("111", "JOÃO PESSOA - PB", "Saúde", "Atenção Básica")},
        )
        self.assertEqual(removidos, {"emendas": 1, "alocacoes": 2, "documentos": 1})
        self.assertEqual(self._emendas(2024), {"111"})
        # outro ano nao e tocado: dado estadual vive em tabela propria e a
        # emenda de 2023 continua aqui
        self.assertEqual(self._emendas(2023), {"333"})
        with self.engine.connect() as conn:
            alocacoes = {
                (r.codigo_emenda, r.localidade_gasto)
                for r in conn.execute(select(EmendaAlocacao))
            }
            documentos = {
                (r.codigo_documento, r.codigo_emenda)
                for r in conn.execute(select(DocumentoDespesa))
            }
        self.assertEqual(alocacoes, {
            ("111", "JOÃO PESSOA - PB"), ("333", "JOÃO PESSOA - PB"),
        })
        self.assertEqual(documentos, {("D1", "111"), ("D3", "333")})

    def test_fonte_vazia_nao_limpa_nada(self):
        removidos = remover_obsoletos(self.engine, 2024, set(), set())
        self.assertEqual(removidos, {"emendas": 0, "alocacoes": 0, "documentos": 0})
        self.assertEqual(self._emendas(2024), {"111", "222"})


if __name__ == "__main__":
    unittest.main()
