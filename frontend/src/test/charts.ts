import { CHART_COLOR_TOKENS, type ChartColors, type ChartTokens } from '@/charts/theme'

export const optionList = (value: unknown) => [value ?? []].flat() as Record<string, unknown>[]

export function chartColors(): ChartColors {
  return Object.fromEntries(
    Object.keys(CHART_COLOR_TOKENS).map((name) => [name, `token:${name}`]),
  ) as ChartColors
}

export const chartTokens = (colors: ChartColors): ChartTokens => ({
  colors,
  fontFamily: 'mono',
  scale: 1,
})
