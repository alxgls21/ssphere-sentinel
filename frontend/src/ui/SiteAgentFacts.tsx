import { Link } from 'react-router'
import { useViewTo } from '@/app/viewSearch'
import { EMPTY } from '@/lib/format'
import { agentServerPath } from '@/lib/paths'
import { Fact } from '@/ui/Fact'
import { PlaceName } from '@/ui/PlaceName'

interface SiteAgentFactsProps {
  customerName: string | null | undefined
  siteName: string | null | undefined
  /** The agent that measures it, where the user may see its server. */
  agent: { name: string; serverId: string; serverName: string } | null
  /** An agent is assigned, whether or not it is shown. */
  agentAssigned: boolean
}

/** Two facts of a summary: the site a monitored thing belongs to, and the agent that measures it. */
export function SiteAgentFacts({
  customerName,
  siteName,
  agent,
  agentAssigned,
}: SiteAgentFactsProps) {
  const viewTo = useViewTo()
  return (
    <>
      <Fact label="Site">
        {siteName && customerName ? (
          <PlaceName customer={customerName} site={siteName} className="type-body" />
        ) : (
          EMPTY
        )}
      </Fact>
      <Fact label="Agent">
        {agent ? (
          <Link
            to={viewTo(agentServerPath(agent.serverId))}
            className="rounded-sm underline underline-offset-2 hover:text-primary"
            title={`Open ${agent.serverName}`}
          >
            {agent.name}
          </Link>
        ) : agentAssigned ? (
          'assigned'
        ) : (
          'none assigned'
        )}
      </Fact>
    </>
  )
}
