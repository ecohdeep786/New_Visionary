import datetime
import importlib.util
import io
import pathlib
import subprocess
import sys
import time
import unittest
import zipfile
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[1] / "upload-inspection"


def module(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / (name + ".py"))
    item = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(item)
    return item


inspection = module("inspection")


def version(number):
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%a %b %d %H:%M:%S %Y")
    return f"ClamAV 1.5.5/{number}/{stamp}"


class Inspection(unittest.TestCase):
    def test_parser_receives_only_the_document_and_isolated_environment(self):
        parent = {"ACCOUNT_FIXTURE": "account", "PAYMENT_FIXTURE": "payment"}
        allowed = {"PATH": "/usr/local/bin:/usr/bin:/bin", "TZ": "UTC", "LANG": "C", "HOME": "/nonexistent"}
        for kind in ("application/pdf", "application/zip"):
            with self.subTest(kind=kind), patch.object(inspection.os, "environ", parent), patch.object(subprocess, "Popen") as launch:
                child = launch.return_value.__enter__.return_value
                child.returncode = 0
                child.communicate.return_value = (b'["clean", 1, 5]', None)
                self.assertEqual(inspection.expansion(b"notes", kind, time.monotonic() + 25), ("clean", 1, 5))
                launch.assert_called_once_with(
                    [sys.executable, "-I", "/opt/inspection/parse.py", kind],
                    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                    start_new_session=True, env=allowed,
                )
                self.assertEqual(child.communicate.call_args.args, (b"notes",))
                self.assertGreater(child.communicate.call_args.kwargs["timeout"], 0)
                self.assertLessEqual(child.communicate.call_args.kwargs["timeout"], 9)

    def test_old_definitions_and_incomplete_scan_are_unavailable(self):
        with self.assertRaises(RuntimeError):
            inspection.signatures("ClamAV 1.5.5/1/Mon Jan 01 00:00:00 2024")
        with patch.object(inspection, "command", side_effect=[version(1), "stream: ERROR"]):
            with self.assertRaises(RuntimeError):
                inspection.inspect(b"fixture", "text/plain")

    def test_changed_database_cannot_attest_to_bytes(self):
        with patch.object(inspection, "command", side_effect=[version(1), "stream: OK", version(2)]):
            with self.assertRaises(RuntimeError):
                inspection.inspect(b"fixture", "text/plain")

    def test_engine_limit_produces_a_refusal(self):
        v = version(1)
        with patch.object(inspection, "command", side_effect=[v, "stream: Heuristics.Limits.Exceeded.MaxScanSize FOUND", v]):
            report = inspection.inspect(b"fixture", "text/plain")
            self.assertEqual(report["verdict"], "uninspectable")

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux worker")
    def test_nested_archive_counts_bytes_and_entries_under_one_budget(self):
        parse = module("parse")

        def archive(name, data):
            out = io.BytesIO()
            with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
                z.writestr(name, data)
            return out.getvalue()

        inner = archive("note.txt", b"fixture")
        data = archive("ordinary.zip", inner)
        result = parse.Output()
        result.archive(data)
        self.assertEqual((result.entries, result.size), (2, len(inner) + 7))
        with patch.object(parse, "MAX_OUTPUT", len(inner)):
            with self.assertRaisesRegex(parse.Rejected, "parser_output_bound"):
                parse.Output().archive(data)
        with patch.object(parse, "MAX_ENTRIES", 1):
            with self.assertRaisesRegex(parse.Rejected, "archive_entry_bound"):
                parse.Output().archive(data)
