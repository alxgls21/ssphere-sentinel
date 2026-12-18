"""Production settings behaviour, imported in a subprocess with a clean
environment (settings are evaluated once per process)."""

import json
import subprocess
import sys
from pathlib import Path

from django.test import SimpleTestCase

BASE_DIR = Path(__file__).resolve().parents[3]
# The .env.example of the releases before SENTINEL_DB_ROLES existed (frozen).
LEGACY_ENV_EXAMPLE = BASE_DIR / "tests" / "deployment" / "legacy.env.example"
BASE_ENV = {
    "DJANGO_SECRET_KEY": "test-only-secret-key-not-used-anywhere-else-0123456789",
    "AGENT_TOKEN_PEPPER": "test-only-pepper",
    "POSTGRES_DB": "sentinel",
    "POSTGRES_USER": "sentinel",
    "POSTGRES_PASSWORD": "unused",
}
REPORT = """
import json
import sentinel.settings as s
print(json.dumps({
    "DEBUG": s.DEBUG,
    "SESSION_COOKIE_SECURE": s.SESSION_COOKIE_SECURE,
    "CSRF_COOKIE_SECURE": s.CSRF_COOKIE_SECURE,
    "SECURE_SSL_REDIRECT": s.SECURE_SSL_REDIRECT,
    "SECURE_HSTS_SECONDS": s.SECURE_HSTS_SECONDS,
    "SECURE_HSTS_INCLUDE_SUBDOMAINS": s.SECURE_HSTS_INCLUDE_SUBDOMAINS,
    "SECURE_HSTS_PRELOAD": s.SECURE_HSTS_PRELOAD,
    "SECURE_PROXY_SSL_HEADER": getattr(s, "SECURE_PROXY_SSL_HEADER", None),
    "USE_X_FORWARDED_HOST": getattr(s, "USE_X_FORWARDED_HOST", False),
    "ALLOWED_HOSTS": s.ALLOWED_HOSTS,
    "CSRF_TRUSTED_ORIGINS": s.CSRF_TRUSTED_ORIGINS,
    "MIDDLEWARE": s.MIDDLEWARE,
    "INSTALLED_APPS": s.INSTALLED_APPS,
    "LOG_LEVEL": s.LOG_LEVEL,
    "SNMP_RETENTION_DAYS": s.SENTINEL_SNMP_RETENTION_DAYS,
    "SNMP_MAX_AGE_DAYS": s.SENTINEL_SNMP_MAX_AGE_DAYS,
    "DATABASES": s.DATABASES,
    "SENTINEL_URL": s.SENTINEL_URL,
    "SENTINEL_CONSOLE_URL_IGNORED": s.SENTINEL_CONSOLE_URL_IGNORED,
    "SECRET_KEY": s.SECRET_KEY,
    "AGENT_TOKEN_PEPPER": s.AGENT_TOKEN_PEPPER,
}))
"""


def load_settings(**overrides):
    # None removes a variable.
    env = {name: value for name, value in {**BASE_ENV, **overrides}.items() if value is not None}
    return _run_report(REPORT, env)


def settings_report(report, **overrides):
    return _run_report(report, {**BASE_ENV, **overrides})


def _run_report(report, env):
    return subprocess.run(
        [sys.executable, "-c", report],
        cwd=BASE_DIR,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )


class SettingsTestCase(SimpleTestCase):
    def settings_for(self, **overrides):
        result = load_settings(**overrides)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)


class ProductionSettingsTests(SettingsTestCase):
    def assert_refused(self, message, **overrides):
        result = load_settings(**overrides)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(message, result.stderr)

    def test_production_defaults_are_secure(self):
        conf = self.settings_for()
        self.assertFalse(conf["DEBUG"])
        self.assertTrue(conf["SESSION_COOKIE_SECURE"])
        self.assertTrue(conf["CSRF_COOKIE_SECURE"])
        self.assertEqual(conf["ALLOWED_HOSTS"], ["localhost", "127.0.0.1"])
        self.assertEqual(conf["CSRF_TRUSTED_ORIGINS"], [])
        # Proxy headers are never trusted by Django itself (Gunicorn decides
        # per peer address via FORWARDED_ALLOW_IPS).
        self.assertIsNone(conf["SECURE_PROXY_SSL_HEADER"])
        self.assertFalse(conf["USE_X_FORWARDED_HOST"])
        self.assertEqual(conf["MIDDLEWARE"][0], "apps.core.middleware.HealthCheckMiddleware")
        # Django serves no page and no static file: no admin, no WhiteNoise, no messages.
        for name in ("whitenoise.middleware.WhiteNoiseMiddleware", "django.contrib.messages.middleware.MessageMiddleware"):
            self.assertNotIn(name, conf["MIDDLEWARE"])
        self.assertNotIn("django.contrib.admin", conf["INSTALLED_APPS"])

    def test_debug_relaxes_cookies(self):
        conf = self.settings_for(DJANGO_DEBUG="true")
        self.assertFalse(conf["SESSION_COOKIE_SECURE"])
        self.assertFalse(conf["CSRF_COOKIE_SECURE"])

    def test_https_settings_are_configurable(self):
        conf = self.settings_for(
            DJANGO_ALLOWED_HOSTS="sentinel.example.com, ",
            DJANGO_CSRF_TRUSTED_ORIGINS="https://sentinel.example.com,https://admin.example.com",
            DJANGO_SECURE_SSL_REDIRECT="true",
            DJANGO_SECURE_HSTS_SECONDS="31536000",
            DJANGO_SECURE_HSTS_INCLUDE_SUBDOMAINS="yes",
            DJANGO_SECURE_HSTS_PRELOAD="on",
            DJANGO_LOG_LEVEL="warning",
        )
        self.assertEqual(conf["ALLOWED_HOSTS"], ["sentinel.example.com"])
        self.assertEqual(
            conf["CSRF_TRUSTED_ORIGINS"],
            ["https://sentinel.example.com", "https://admin.example.com"],
        )
        self.assertTrue(conf["SECURE_SSL_REDIRECT"])
        self.assertEqual(conf["SECURE_HSTS_SECONDS"], 31536000)
        self.assertTrue(conf["SECURE_HSTS_INCLUDE_SUBDOMAINS"])
        self.assertTrue(conf["SECURE_HSTS_PRELOAD"])
        self.assertEqual(conf["LOG_LEVEL"], "WARNING")

    def test_placeholder_secret_key_is_refused_outside_debug(self):
        placeholder = "change-me-to-a-long-random-string"
        self.assert_refused("placeholder", DJANGO_SECRET_KEY=placeholder)
        # Local development may keep the example value.
        self.settings_for(DJANGO_SECRET_KEY=placeholder, DJANGO_DEBUG="true")

    def test_missing_or_empty_secrets_are_refused(self):
        self.assert_refused("DJANGO_SECRET_KEY is empty", DJANGO_SECRET_KEY=" ")
        self.assert_refused("AGENT_TOKEN_PEPPER is empty", AGENT_TOKEN_PEPPER="")

    def test_invalid_values_are_errors_not_silent_defaults(self):
        self.assert_refused("must be true or false", DJANGO_SESSION_COOKIE_SECURE="ture")
        self.assert_refused("must be true or false", DJANGO_DEBUG="maybe")
        self.assert_refused("DJANGO_SECURE_HSTS_SECONDS", DJANGO_SECURE_HSTS_SECONDS="-1")
        self.assert_refused("DJANGO_LOG_LEVEL", DJANGO_LOG_LEVEL="verbose")

    def test_snmp_retention_defaults_and_overrides(self):
        conf = self.settings_for()
        self.assertEqual((conf["SNMP_RETENTION_DAYS"], conf["SNMP_MAX_AGE_DAYS"]), (30, 8))
        conf = self.settings_for(SENTINEL_SNMP_RETENTION_DAYS="90", SENTINEL_SNMP_MAX_AGE_DAYS="14")
        self.assertEqual((conf["SNMP_RETENTION_DAYS"], conf["SNMP_MAX_AGE_DAYS"]), (90, 14))

    def test_invalid_snmp_retention_settings_are_refused(self):
        for name in ("SENTINEL_SNMP_RETENTION_DAYS", "SENTINEL_SNMP_MAX_AGE_DAYS"):
            for value in ("0", "-3"):
                with self.subTest(name=name, value=value):
                    self.assert_refused("must be a positive integer", **{name: value})
            with self.subTest(name=name, value="soon"):
                self.assert_refused("must be an integer", **{name: "soon"})

    def test_an_existing_installation_keeps_its_database_settings(self):
        # The engine is Django's PostgreSQL backend with the check of sentinel/postgresql.
        expected = {
            "ENGINE": "sentinel.postgresql",
            "NAME": "sentinel",
            "USER": "sentinel",
            "PASSWORD": "unused",
            "HOST": "localhost",
            "PORT": "5432",
            "OPTIONS": {"connect_timeout": 10},
        }
        self.assertEqual(self.settings_for()["DATABASES"], {"default": expected})
        # The same from an .env made with the example of those releases.
        legacy = {}
        for line in LEGACY_ENV_EXAMPLE.read_text().splitlines():
            if line.strip() and not line.lstrip().startswith("#"):
                name, _, value = line.partition("=")
                legacy[name.strip()] = value.strip()
        legacy.update(DJANGO_SECRET_KEY=BASE_ENV["DJANGO_SECRET_KEY"], AGENT_TOKEN_PEPPER="test-only-pepper")
        conf = self.settings_for(**legacy)["DATABASES"]["default"]
        self.assertEqual(
            {key: conf[key] for key in ("USER", "PASSWORD", "OPTIONS")},
            {"USER": "sentinel", "PASSWORD": "change-me-db-password", "OPTIONS": {"connect_timeout": 10}},
        )

    def test_separate_database_roles_select_the_login_of_each_service(self):
        # Without the bootstrap superuser's password, which neither service gets.
        separate = {"SENTINEL_DB_ROLES": "separate", "SENTINEL_DB_PASSWORD": "app-secret", "POSTGRES_PASSWORD": None}
        web = self.settings_for(**separate)["DATABASES"]["default"]
        self.assertEqual((web["USER"], web["PASSWORD"]), ("sentinel_app", "app-secret"))
        self.assertEqual(web["OPTIONS"], {"connect_timeout": 10})
        migrate = self.settings_for(
            SENTINEL_DB_ROLES="separate", SENTINEL_DB_ACCESS="migrate", SENTINEL_DB_MIGRATE_PASSWORD="migrate-secret",
            POSTGRES_PASSWORD=None,
        )["DATABASES"]["default"]
        self.assertEqual((migrate["USER"], migrate["PASSWORD"]), ("sentinel_migrate", "migrate-secret"))
        self.assertEqual(migrate["OPTIONS"], {"connect_timeout": 10, "assume_role": "sentinel_owner"})

    def test_invalid_database_role_settings_are_refused(self):
        self.assert_refused("SENTINEL_DB_ROLES must be one of", SENTINEL_DB_ROLES="yes")
        self.assert_refused("SENTINEL_DB_PASSWORD is not set", SENTINEL_DB_ROLES="separate", POSTGRES_PASSWORD=None)
        self.assert_refused(
            "SENTINEL_DB_MIGRATE_PASSWORD is empty",
            SENTINEL_DB_ROLES="separate",
            SENTINEL_DB_ACCESS="migrate",
            SENTINEL_DB_MIGRATE_PASSWORD="",
            POSTGRES_PASSWORD=None,
        )

    def test_a_password_that_is_not_the_process_own_stops_every_command(self):
        # sentinel/database.py check_passwords: the settings run it for Gunicorn and manage.py alike.
        self.assert_refused(
            "POSTGRES_PASSWORD is set, but with SENTINEL_DB_ROLES=separate",
            SENTINEL_DB_ROLES="separate", SENTINEL_DB_PASSWORD="app-secret",
        )
        self.assert_refused(
            "SENTINEL_DB_PASSWORD is set, but with SENTINEL_DB_ROLES=separate",
            SENTINEL_DB_ROLES="separate", SENTINEL_DB_ACCESS="migrate", SENTINEL_DB_MIGRATE_PASSWORD="migrate-secret",
            SENTINEL_DB_PASSWORD="app-secret", POSTGRES_PASSWORD=None,
        )
        self.assert_refused("but SENTINEL_DB_ROLES is legacy", SENTINEL_DB_MIGRATE_PASSWORD="migrate-secret")
        result = load_settings(SENTINEL_DB_ROLES="separate", SENTINEL_DB_PASSWORD="app-secret")
        self.assertNotIn("unused", result.stderr)  # the value of POSTGRES_PASSWORD
        self.assertNotIn("app-secret", result.stderr)


class SiteAddressTests(SettingsTestCase):
    """SENTINEL_URL: the one setting a new installation needs."""

    def test_an_https_address_gives_the_host_the_origin_the_emails_and_secure_cookies(self):
        conf = self.settings_for(SENTINEL_URL="https://Sentinel.Example.com/")
        self.assertEqual(conf["SENTINEL_URL"], "https://sentinel.example.com")
        self.assertEqual(conf["ALLOWED_HOSTS"], ["localhost", "127.0.0.1", "sentinel.example.com"])
        self.assertEqual(conf["CSRF_TRUSTED_ORIGINS"], ["https://sentinel.example.com"])
        self.assertTrue(conf["SESSION_COOKIE_SECURE"] and conf["CSRF_COOKIE_SECURE"])

    def test_a_port_is_part_of_the_origin_not_of_the_host(self):
        conf = self.settings_for(SENTINEL_URL="https://sentinel.example.com:8443")
        self.assertEqual(conf["ALLOWED_HOSTS"][-1], "sentinel.example.com")
        self.assertEqual(conf["CSRF_TRUSTED_ORIGINS"], ["https://sentinel.example.com:8443"])

    def test_a_plain_http_address_on_a_local_network_gets_cookies_a_browser_keeps(self):
        conf = self.settings_for(SENTINEL_URL="http://192.168.1.10:8000")
        self.assertEqual(conf["ALLOWED_HOSTS"][-1], "192.168.1.10")
        self.assertFalse(conf["SESSION_COOKIE_SECURE"] or conf["CSRF_COOKIE_SECURE"])

    def test_an_ipv6_address_is_allowed_the_way_a_host_header_spells_it(self):
        from django.http.request import split_domain_port, validate_host

        conf = self.settings_for(SENTINEL_URL="http://[FD00::10]:8000")
        self.assertEqual(conf["CSRF_TRUSTED_ORIGINS"], ["http://[fd00::10]:8000"])
        # Django compares the Host header of an IPv6 address with its brackets on.
        domain, _port = split_domain_port("[fd00::10]:8000")
        self.assertEqual(domain, "[fd00::10]")
        self.assertTrue(validate_host(domain, conf["ALLOWED_HOSTS"]), conf["ALLOWED_HOSTS"])

    def test_an_ipv6_address_is_allowed_in_the_one_form_a_browser_sends_whatever_its_spelling(self):
        # A browser serializes an IPv6 address compressed and in lower case (RFC 5952) in Host and Origin,
        # however the operator spelled it; Django compares both as text, so only that form matches.
        from django.http.request import split_domain_port, validate_host

        for address in (
            "http://[fd00:0:0:0:0:0:0:10]:8000",
            "http://[FD00::0010]:8000",
            "http://[fd00:0000::10]:8000",
        ):
            with self.subTest(address=address):
                conf = self.settings_for(SENTINEL_URL=address)
                self.assertEqual(conf["SENTINEL_URL"], "http://[fd00::10]:8000")
                self.assertEqual(conf["CSRF_TRUSTED_ORIGINS"], ["http://[fd00::10]:8000"])
                domain, _port = split_domain_port("[fd00::10]:8000")
                self.assertTrue(validate_host(domain, conf["ALLOWED_HOSTS"]), conf["ALLOWED_HOSTS"])

    def test_a_name_with_a_letter_outside_ascii_is_allowed_in_the_form_a_browser_sends(self):
        # A browser sends an internationalized name in its IDNA (ASCII) form in Host and Origin.
        from django.http.request import split_domain_port, validate_host

        conf = self.settings_for(SENTINEL_URL="https://sentinel.exämple.com")
        self.assertEqual(conf["SENTINEL_URL"], "https://sentinel.xn--exmple-cua.com")
        self.assertEqual(conf["CSRF_TRUSTED_ORIGINS"], ["https://sentinel.xn--exmple-cua.com"])
        domain, _port = split_domain_port("sentinel.xn--exmple-cua.com")
        self.assertTrue(validate_host(domain, conf["ALLOWED_HOSTS"]), conf["ALLOWED_HOSTS"])

    def test_the_default_port_is_left_out_of_the_origin_as_a_browser_leaves_it_out(self):
        # Django compares the Origin header with CSRF_TRUSTED_ORIGINS exactly; no browser sends ":443" for https.
        for address, origin in (
            ("https://sentinel.example.com:443", "https://sentinel.example.com"),
            ("http://sentinel.example.com:80/", "http://sentinel.example.com"),
            ("https://sentinel.example.com:80", "https://sentinel.example.com:80"),
        ):
            with self.subTest(address=address):
                conf = self.settings_for(SENTINEL_URL=address)
                self.assertEqual(conf["CSRF_TRUSTED_ORIGINS"], [origin])
                self.assertEqual(conf["SENTINEL_URL"], origin)
                self.assertEqual(conf["ALLOWED_HOSTS"][-1], "sentinel.example.com")

    def test_a_dot_after_the_name_is_dropped_as_django_drops_it_from_a_host_header(self):
        from django.http.request import split_domain_port, validate_host

        conf = self.settings_for(SENTINEL_URL="https://sentinel.example.com.")
        domain, _port = split_domain_port("sentinel.example.com.")
        self.assertEqual(domain, "sentinel.example.com")
        self.assertTrue(validate_host(domain, conf["ALLOWED_HOSTS"]), conf["ALLOWED_HOSTS"])
        self.assertEqual(conf["CSRF_TRUSTED_ORIGINS"], ["https://sentinel.example.com"])

    def test_the_detailed_settings_still_apply(self):
        conf = self.settings_for(
            SENTINEL_URL="https://sentinel.example.com",
            DJANGO_ALLOWED_HOSTS="sentinel.example.com,admin.example.com",
            DJANGO_CSRF_TRUSTED_ORIGINS="https://admin.example.com",
            DJANGO_SESSION_COOKIE_SECURE="false",
        )
        self.assertEqual(conf["ALLOWED_HOSTS"], ["sentinel.example.com", "admin.example.com"])
        self.assertEqual(conf["CSRF_TRUSTED_ORIGINS"], ["https://admin.example.com", "https://sentinel.example.com"])
        self.assertFalse(conf["SESSION_COOKIE_SECURE"])
        self.assertTrue(conf["CSRF_COOKIE_SECURE"])

    def test_the_old_address_setting_is_not_read_but_noticed(self):
        conf = self.settings_for(SENTINEL_CONSOLE_URL="https://console.example.com")
        self.assertTrue(conf["SENTINEL_CONSOLE_URL_IGNORED"])
        self.assertEqual(conf["SENTINEL_URL"], "")
        self.assertEqual(conf["CSRF_TRUSTED_ORIGINS"], [])
        self.assertFalse(self.settings_for()["SENTINEL_CONSOLE_URL_IGNORED"])

    def test_without_an_address_nothing_changes(self):
        conf = self.settings_for()
        self.assertEqual(conf["SENTINEL_URL"], "")
        self.assertEqual(conf["ALLOWED_HOSTS"], ["localhost", "127.0.0.1"])
        self.assertEqual(conf["CSRF_TRUSTED_ORIGINS"], [])

    def test_what_is_not_an_address_is_refused(self):
        for value in ("sentinel.example.com", "https://sentinel.example.com/console", "https://a.example.com?x=1",
                      "ftp://sentinel.example.com", "https://user@sentinel.example.com", "https://*.example.com",
                      "https://sentinel.example.com:port", "https://"):
            with self.subTest(value=value):
                result = load_settings(SENTINEL_URL=value)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("SENTINEL_URL must be the address of the console", result.stderr)


class SecretFileTests(SimpleTestCase):
    """The secrets .env leaves out come from ./secrets (sentinel/secrets.py)."""

    def setUp(self):
        import tempfile

        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.secrets = Path(directory.name)
        for name, value in (("django_secret_key", "file-secret-key-0123456789abcdef"),
                            ("agent_token_pepper", "file-pepper"), ("postgres_password", "file-password")):
            (self.secrets / name).write_text(value + "\n")

    def settings_for(self, **overrides):
        result = load_settings(SENTINEL_SECRETS_DIR=str(self.secrets), **overrides)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def test_an_installation_without_secrets_in_env_reads_its_files(self):
        conf = self.settings_for(DJANGO_SECRET_KEY=None, AGENT_TOKEN_PEPPER=None, POSTGRES_PASSWORD="")
        self.assertEqual(conf["SECRET_KEY"], "file-secret-key-0123456789abcdef")
        self.assertEqual(conf["AGENT_TOKEN_PEPPER"], "file-pepper")
        self.assertEqual(conf["DATABASES"]["default"]["PASSWORD"], "file-password")

    def test_env_always_wins(self):
        conf = self.settings_for()
        self.assertEqual(conf["SECRET_KEY"], BASE_ENV["DJANGO_SECRET_KEY"])
        self.assertEqual(conf["AGENT_TOKEN_PEPPER"], BASE_ENV["AGENT_TOKEN_PEPPER"])
        self.assertEqual(conf["DATABASES"]["default"]["PASSWORD"], BASE_ENV["POSTGRES_PASSWORD"])

    def test_with_separate_logins_no_process_may_even_hold_the_superusers_password_file(self):
        result = load_settings(SENTINEL_SECRETS_DIR=str(self.secrets), SENTINEL_DB_ROLES="separate",
                               SENTINEL_DB_PASSWORD="runtime-secret", POSTGRES_PASSWORD=None)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("holds the database superuser's password", result.stderr)
        self.assertNotIn("file-password", result.stderr)
        (self.secrets / "postgres_password").unlink()
        conf = self.settings_for(SENTINEL_DB_ROLES="separate", SENTINEL_DB_PASSWORD="runtime-secret",
                                 POSTGRES_PASSWORD=None, DJANGO_SECRET_KEY=None)
        self.assertEqual(conf["SECRET_KEY"], "file-secret-key-0123456789abcdef")
        self.assertEqual(conf["DATABASES"]["default"]["PASSWORD"], "runtime-secret")

