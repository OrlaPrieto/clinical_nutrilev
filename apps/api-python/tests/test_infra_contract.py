import json
import os
import unittest


REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))


class TestProductionInfraContract(unittest.TestCase):
    """
    Guards critical production deployment entrypoints so refactors or cleanups
    cannot accidentally break the Vercel Python Serverless AI backend or SPA routing.
    """

    def test_vercel_python_entrypoint_files_exist(self):
        index_path = os.path.join(REPO_ROOT, "api", "index.py")
        reqs_path = os.path.join(REPO_ROOT, "api", "requirements.txt")

        self.assertTrue(
            os.path.isfile(index_path),
            "CRITICAL: api/index.py is missing. Vercel Serverless requires it to serve apps/api-python.",
        )
        self.assertTrue(
            os.path.isfile(reqs_path),
            "CRITICAL: api/requirements.txt is missing. Vercel Serverless requires it to install Python deps.",
        )

        with open(index_path, "r", encoding="utf-8") as fh:
            source = fh.read()
        self.assertIn("api-python", source, "api/index.py must add apps/api-python to sys.path")
        self.assertIn("from app import app", source, "api/index.py must expose the Flask `app` object")

    def test_vercel_json_preserves_api_and_spa_rewrites(self):
        vercel_path = os.path.join(REPO_ROOT, "vercel.json")
        self.assertTrue(os.path.isfile(vercel_path), "CRITICAL: vercel.json is missing.")

        with open(vercel_path, "r", encoding="utf-8") as fh:
            config = json.load(fh)

        functions = config.get("functions", {})
        self.assertIn(
            "api/*.py",
            functions,
            "vercel.json must configure functions['api/*.py'] for Python serverless timeouts/memory.",
        )

        rewrites = config.get("rewrites", [])
        api_idx = next(
            (
                idx
                for idx, rule in enumerate(rewrites)
                if rule.get("source") == "/api/:path*" and rule.get("destination") == "/api/index.py"
            ),
            None,
        )
        spa_idx = next(
            (
                idx
                for idx, rule in enumerate(rewrites)
                if rule.get("source") == "/(.*)" and rule.get("destination") == "/index.html"
            ),
            None,
        )

        self.assertIsNotNone(
            api_idx,
            "CRITICAL: vercel.json is missing the /api/:path* -> /api/index.py rewrite (causes HTTP 405 in prod).",
        )
        self.assertIsNotNone(
            spa_idx,
            "CRITICAL: vercel.json is missing the /(.*) -> /index.html SPA rewrite.",
        )
        self.assertLess(
            api_idx,
            spa_idx,
            "CRITICAL: /api/:path* rewrite must appear BEFORE /(.*) in vercel.json so POST /api/* is not routed to index.html.",
        )


if __name__ == "__main__":
    unittest.main()
