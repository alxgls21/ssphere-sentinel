"""What the tests of the agent API share: a heartbeat sent as an agent."""

import json

from django.urls import reverse


def post_heartbeat(client, token, body=None):
    """POST the heartbeat as the agent of ``token``: ``body`` as JSON, or no body at all (``None``)."""
    headers = {"HTTP_AUTHORIZATION": f"Bearer {token}"}
    if body is None:
        return client.post(reverse("agent-heartbeat"), **headers)
    return client.post(reverse("agent-heartbeat"), data=json.dumps(body), content_type="application/json", **headers)


def accepted_heartbeat(test, token, body) -> dict:
    """The answer to a heartbeat that the server must accept."""
    response = post_heartbeat(test.client, token, body)
    test.assertEqual(response.status_code, 200, response.content)
    return response.json()
