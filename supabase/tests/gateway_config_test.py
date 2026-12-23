import json
import pathlib
import re
import tomllib
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]


class GatewayConfigTest(unittest.TestCase):
    def test_every_function_has_an_explicit_gateway_policy(self):
        config = tomllib.loads((ROOT / "config.toml").read_text(encoding="utf-8"))
        self.assertEqual(config["project_id"], "cafe-la-loma-local")
        # (deployed, verify_jwt)
        expected = {
            "create-preference": (True, False),
            "payment-webhook": (False, False),
            "reconcile-expired-checkouts": (True, False),
            "reconcile-manual-checkout": (True, True),
            "send-notifications": (True, False),
            "stripe-webhook": (False, True),
            "whatsapp-agent": (True, False),
        }
        functions = config["functions"]
        disk_functions = {path.parent.name for path in (ROOT / "functions").glob("*/index.ts")}
        self.assertEqual(set(expected), disk_functions)
        self.assertEqual(set(expected), set(functions))
        for name, (enabled, verify_jwt) in expected.items():
            with self.subTest(function=name):
                self.assertEqual(functions[name], {"enabled": enabled, "verify_jwt": verify_jwt})

    def test_payment_dependencies_are_exact_and_frozen(self):
        names = (
            "create-preference",
            "payment-webhook",
            "reconcile-expired-checkouts",
            "reconcile-manual-checkout",
        )
        for name in names:
            with self.subTest(function=name):
                directory = ROOT / "functions" / name
                source = (directory / "index.ts").read_text(encoding="utf-8")
                match = re.search(r"npm:@supabase/supabase-js@(\d+\.\d+\.\d+)'", source)
                self.assertIsNotNone(match)
                config = json.loads((directory / "deno.json").read_text(encoding="utf-8"))
                self.assertTrue(config["lock"]["frozen"])
                lock = json.loads((directory / config["lock"]["path"]).read_text(encoding="utf-8"))
                specifier = f"npm:@supabase/supabase-js@{match.group(1)}"
                self.assertEqual(lock["specifiers"][specifier], match.group(1))


if __name__ == "__main__":
    unittest.main()
