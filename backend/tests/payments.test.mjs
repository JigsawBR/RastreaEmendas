import assert from "node:assert/strict";
import { test } from "node:test";
import { paidToDate, summarizePayments } from "../dist/modules/federal-amendments/amendments/domain/payments.js";

const allocation = (empenhado, pago, restoPago, cancelado, inscrito = 0) => ({
  valor_empenhado: String(empenhado), valor_pago: String(pago), valor_resto_pago: String(restoPago),
  valor_resto_cancelado: String(cancelado), valor_resto_inscrito: String(inscrito),
});

test("pago até hoje soma o pago no exercício e os restos pagos em anos seguintes", () => {
  assert.equal(paidToDate(allocation(1000, 600, 300, 0)), 900);
  assert.equal(paidToDate({ valor_pago: null, valor_resto_pago: null }), 0);
});

test("a pagar sai do empenhado, não dos restos inscritos, que podem contar o saldo duas vezes", () => {
  // Exemplo real (202443170012, emenda de 2024): R$ 2,5 mi sem pagamento aparecem como R$ 5,0 mi inscritos.
  const sem_pagamento = summarizePayments([allocation(2499628, 0, 0, 0, 4999256)]);
  assert.equal(sem_pagamento.valorAPagar, 2499628);

  const resumo = summarizePayments([allocation(1000, 600, 300, 50), allocation(500, 500, 0, 0)]);
  assert.deepEqual(resumo, {
    valorPago: 1400, valorPagoExercicio: 1100, valorRestoPago: 300, valorCancelado: 50, valorAPagar: 50,
  });
});
