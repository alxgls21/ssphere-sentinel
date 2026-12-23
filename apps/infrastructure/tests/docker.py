from io import StringIO

from django.core.management import call_command
from django.test import TransactionTestCase

from apps.agents.services import create_agent
from apps.infrastructure.models import Server


def purge_absent_containers(**options) -> str:
    """Run the retention of absent containers; what the command printed."""
    out = StringIO()
    call_command("purge_absent_docker_containers", stdout=out, stderr=out, **options)
    return out.getvalue()


class DockerRaceTestCase(TransactionTestCase):
    def setUp(self):
        self.server = Server.objects.create(name="race-host", hostname="race.local")
        create_agent(server=self.server, name="race-agent")
