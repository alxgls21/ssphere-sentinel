from django.test import TransactionTestCase

from apps.agents.services import create_agent
from apps.infrastructure.models import Server


class DockerRaceTestCase(TransactionTestCase):
    def setUp(self):
        self.server = Server.objects.create(name="race-host", hostname="race.local")
        create_agent(server=self.server, name="race-agent")
