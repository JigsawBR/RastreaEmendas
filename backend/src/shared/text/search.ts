// Free-text filters ignore case and accents: the sources disagree on both
// ("Saúde" in the CGU functions, "MINISTERIO DA SAUDE" in the UG register), and
// PostgreSQL's case-insensitive match does not fold accents.
export const searchKey = (text: string) =>
  text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim().replace(/\s+/g, " ");

export const matchesSearch = (value: string | null | undefined, term: string) =>
  !!value && searchKey(value).includes(searchKey(term));

/** Stored spellings that match the term, to be used in an exact `in` filter. */
export const matchingValues = (values: (string | null | undefined)[], term: string) =>
  [...new Set(values.filter((value): value is string => matchesSearch(value, term)))];
