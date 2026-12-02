import { useLocation, useNavigate } from 'react-router'

export function RoutePath() {
  const { pathname, search } = useLocation()
  return <span data-testid="where">{pathname + search}</span>
}

export function RoutePathAndState() {
  const { pathname, search, state } = useLocation()
  return (
    <>
      <span data-testid="where">{pathname + search}</span>
      <span data-testid="state">{JSON.stringify(state ?? null)}</span>
    </>
  )
}

export function LocationOutput() {
  const location = useLocation()
  return <output aria-label="location">{location.pathname + location.search}</output>
}

export function LocationSpan() {
  const location = useLocation()
  return <span data-testid="location">{location.pathname + location.search}</span>
}

export function BackButton() {
  const navigate = useNavigate()
  return (
    <button type="button" data-testid="back" onClick={() => void navigate(-1)}>
      back
    </button>
  )
}
