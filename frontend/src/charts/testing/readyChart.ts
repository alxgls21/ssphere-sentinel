import { waitFor } from '@testing-library/react'
import { expect } from 'vitest'
import { fakeCharts } from './fakeEcharts'

export async function readyChart() {
  await waitFor(() => expect(fakeCharts[0]?.setOption).toHaveBeenCalled())
  return fakeCharts[0]!
}
