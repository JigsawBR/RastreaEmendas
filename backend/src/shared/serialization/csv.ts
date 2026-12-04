function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (
    /^[=+@\t\r]/.test(text) ||
    (text.startsWith("-") && typeof value !== "number")
  )
    text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export function serializeCsv(
  headers: readonly string[],
  rows: readonly (readonly unknown[])[],
): string {
  return (
    "\uFEFF" +
    [headers.join(";"), ...rows.map((row) => row.map(cell).join(";"))].join(
      "\n",
    )
  );
}

// Para exportações grandes: escreve o CSV linha a linha, sem montar o arquivo
// inteiro em memória. csvHeader inclui o BOM; cada csvRow termina com \n.
export function csvHeader(headers: readonly string[]): string {
  return "\uFEFF" + headers.join(";") + "\n";
}

export function csvRow(values: readonly unknown[]): string {
  return values.map(cell).join(";") + "\n";
}
