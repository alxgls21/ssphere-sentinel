import type { SelectOption } from './Select'

/** One option per value, labelled from the table the rest of the screen reads. */
export const selectOptions = <T extends string>(
  values: readonly T[],
  labels: Record<T, string>,
): readonly SelectOption<T>[] => values.map((value) => ({ value, label: labels[value] }))
