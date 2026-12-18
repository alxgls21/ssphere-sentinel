"""The PostgreSQL preflight script, against a fake ``docker`` that reports which
volumes exist. No Docker is needed: the script only lists and inspects, so its
whole decision table can be exercised and its calls checked for being read-only."""

from __future__ import annotations

import itertools
import os
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

from tests.deployment.helpers import write_executable

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "postgres-preflight.sh"

# What the script may ask Docker: nothing that creates or changes anything.
READ_ONLY_CALLS = (
    "compose config",
    "compose config --volumes",
    "volume ls --quiet",
    "volume inspect --format {{.CreatedAt}} ",
)

FAKE_DOCKER = """#!/bin/sh
echo "$*" >> "$FAKE_DOCKER_LOG"
case "$*" in
    "compose config")
        [ -z "$FAKE_CONFIG_FAILS" ] || { echo "invalid configuration" >&2; exit 1; }
        printf 'name: %s\\nservices: {}\\n' "$FAKE_PROJECT" ;;
    "compose config --volumes") echo "$FAKE_SELECTED_KEY" ;;
    "volume ls --quiet")
        [ -z "$FAKE_DAEMON_DOWN" ] || { echo "Cannot connect to the Docker daemon" >&2; exit 1; }
        for volume in $FAKE_VOLUMES; do echo "$volume"; done ;;
    "volume inspect --format {{.CreatedAt}} "*) echo "2026-01-01 00:00:00 +0000 UTC" ;;
    *) echo "unexpected docker call: $*" >&2; exit 99 ;;
esac
"""

KEYS = {"19": "postgres19_data"}
VOLUMES = {"none": [], "current": ["sentinel_postgres19_data"]}
for old in ("postgres_data", "postgres18_data"):
    VOLUMES[old] = ["sentinel_" + old]
    VOLUMES[old + "_both"] = VOLUMES[old] + VOLUMES["current"]


class PreflightTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.bin = Path(self.directory.name) / "bin"
        self.bin.mkdir()
        write_executable(self.bin / "docker", FAKE_DOCKER)
        self.log = Path(self.directory.name) / "docker.log"

    def run_script(self, state="none", selected="19", args=(), **extra):
        environment = {
            "PATH": f"{self.bin}{os.pathsep}{os.environ['PATH']}",
            "FAKE_DOCKER_LOG": str(self.log),
            "FAKE_PROJECT": "sentinel",
            "FAKE_SELECTED_KEY": KEYS[selected],
            "FAKE_VOLUMES": " ".join(VOLUMES[state]),
            "FAKE_CONFIG_FAILS": "",
            "FAKE_DAEMON_DOWN": "",
            **extra,
        }
        return subprocess.run(
            ["bash", str(SCRIPT), *args],
            env=environment,
            cwd=self.directory.name,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_the_decision_table(self):
        for state in VOLUMES:
            with self.subTest(state=state):
                result = self.run_script(state)
                if state == "none":
                    self.assertEqual(result.returncode, 0)
                    self.assertIn("new installation", result.stdout)
                    self.assertIn("SENTINEL_POSTGRES_INITIALIZE=true", result.stdout)
                elif state == "current":
                    self.assertEqual(result.returncode, 0)
                    self.assertIn("existing PostgreSQL 19 installation", result.stdout)
                else:
                    self.assertEqual(result.returncode, 1)
                    self.assertIn("REFUSED", result.stdout)
                    self.assertIn(VOLUMES[state][0], result.stdout)

    def test_old_volume_selections_and_overrides_are_refused(self):
        for key in ("postgres_data", "postgres18_data"):
            self.assertEqual(self.run_script(FAKE_SELECTED_KEY=key).returncode, 3)
        for args in (["--migrate"], ["--confirm", "19"]):
            self.assertEqual(self.run_script(args=args).returncode, 3)

    def test_volumes_of_other_projects_do_not_count(self):
        result = self.run_script("none", "19", FAKE_VOLUMES="other_postgres_data sentinel_postgres_data_old")
        self.assertEqual(result.returncode, 0)
        self.assertIn("new installation", result.stdout)

    def test_the_project_name_comes_from_compose(self):
        result = self.run_script("postgres_data", "19", FAKE_PROJECT="other", FAKE_VOLUMES="other_postgres_data")
        self.assertEqual(result.returncode, 1)
        self.assertIn("project 'other'", result.stdout)

    def test_an_undeterminable_state_is_never_a_go(self):
        cases = {
            "docker unreachable": dict(FAKE_DAEMON_DOWN="1"),
            "configuration does not resolve": dict(FAKE_CONFIG_FAILS="1"),
            "unsupported volume": dict(FAKE_SELECTED_KEY="postgres20_data"),
        }
        for name, extra in cases.items():
            with self.subTest(name):
                self.assertEqual(self.run_script("none", "19", **extra).returncode, 3)
        for args in (["--force"], ["--confirm"], ["--confirm", "17"]):
            with self.subTest(args=args):
                self.assertEqual(self.run_script("none", "19", args).returncode, 3)

    def test_it_only_lists_and_inspects(self):
        for state, selected in itertools.product(VOLUMES, KEYS):
            self.run_script(state, selected)
        calls = {line for line in self.log.read_text().splitlines()}
        self.assertTrue(calls)
        for call in calls:
            self.assertTrue(
                any(call.startswith(prefix) for prefix in READ_ONLY_CALLS), f"unexpected call: {call}"
            )
        # The commands the script contains, not just the ones this run reached.
        invoked = re.findall(r"\$\(docker ([^)]*)\)", SCRIPT.read_text())
        self.assertTrue(invoked)
        for command in invoked:
            self.assertTrue(
                command.startswith(("compose config", "volume ls", "volume inspect")), command
            )

    def test_the_supported_volumes_match_the_database_definitions(self):
        text = SCRIPT.read_text()
        for volume in KEYS.values():
            self.assertIn(volume, text)
        self.assertTrue(os.access(SCRIPT, os.X_OK), "the script must be executable")


if __name__ == "__main__":
    unittest.main()
