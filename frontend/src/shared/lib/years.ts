/**
 * Exercises loaded by the ETL, newest first. The default is the newest one.
 * The backend exposes no endpoint listing the loaded exercises, so an
 * exercise loaded by the ETL still needs this single constant updated — but
 * only here: every screen reads it from this module.
 */
export const YEARS = [2026, 2025, 2024, 2023] as const;
/** Same exercises, oldest first, for coverage tables and period options. */
export const YEARS_ASC: readonly number[] = [...YEARS].reverse();
export const DEFAULT_YEAR: number = YEARS[0];

export function readYear(value: string | null): number {
  const year = Number(value);
  return (YEARS as readonly number[]).includes(year) ? year : DEFAULT_YEAR;
}

/** The current exercise is still being executed: its totals are partial. */
export const isOngoing = (year: number | null | undefined) =>
  year === new Date().getFullYear();
