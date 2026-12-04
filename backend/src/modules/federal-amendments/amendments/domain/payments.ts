// The CGU "valor pago" of an allocation counts only what was paid in the
// amendment's own year; what is paid in later years comes as "restos a pagar
// pagos". Paid to date is the sum of both, so an amendment of 2023 shows what
// reached its recipients up to now, not just in 2023.
//
// The balance still to pay is derived, not read: "restos inscritos" means
// different things by year. For 2023 and 2025 amendments it equals the
// current balance; for 2024 ones it adds the balance left at the end of 2024
// to the current one, counting it twice (an unpaid R$ 2,5 mi allocation shows
// R$ 5,0 mi inscribed).

export type PaymentAllocation = {
  valor_empenhado: unknown;
  valor_pago: unknown;
  valor_resto_pago: unknown;
  valor_resto_cancelado: unknown;
};

const amount = (value: unknown) => Number(value ?? 0);

export const paidToDate = (allocation: { valor_pago: unknown; valor_resto_pago?: unknown }) =>
  amount(allocation.valor_pago) + amount(allocation.valor_resto_pago);

export function summarizePayments(allocations: PaymentAllocation[]) {
  let empenhado = 0, pagoExercicio = 0, restoPago = 0, cancelado = 0;
  for (const allocation of allocations) {
    empenhado += amount(allocation.valor_empenhado);
    pagoExercicio += amount(allocation.valor_pago);
    restoPago += amount(allocation.valor_resto_pago);
    cancelado += amount(allocation.valor_resto_cancelado);
  }
  return {
    valorPago: pagoExercicio + restoPago,
    valorPagoExercicio: pagoExercicio,
    valorRestoPago: restoPago,
    valorCancelado: cancelado,
    valorAPagar: Math.max(0, empenhado - pagoExercicio - restoPago - cancelado),
  };
}
