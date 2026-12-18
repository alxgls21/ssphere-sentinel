import { screen, within } from '@testing-library/react'

export const summaryRegion = () => screen.findByRole('region', { name: 'Summary' })

export const rowNames = (t: HTMLElement) =>
  within(t)
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[1]?.querySelector('a')?.textContent ?? '')

export const rowWithLink = (t: HTMLElement, name: string) =>
  within(t).getByRole('link', { name }).closest('tr') as HTMLElement

export const routeState = (): unknown =>
  JSON.parse(screen.getByTestId('state').textContent ?? 'null')

export const networkTargetsTable = () => screen.findByRole('table', { name: 'Network targets' })

export const fleetStatusButton = () => screen.getByRole('button', { name: /^Fleet status:/ })

export const fleetSummary = () => screen.getByRole('region', { name: 'Fleet summary' })

export const shellState = () => JSON.parse(screen.getByLabelText('state').textContent ?? '{}')

export const announcer = () => screen.getByRole('status', { name: 'Announcements' })

export const fact = (panel: HTMLElement, label: string) =>
  within(panel).getByText(label, { selector: 'dt' }).nextElementSibling as HTMLElement

export const where = () => screen.getByTestId('where').textContent

export const cardIn = (cards: HTMLElement, name: string) =>
  within(cards).getByText(name).closest('li') as HTMLElement
