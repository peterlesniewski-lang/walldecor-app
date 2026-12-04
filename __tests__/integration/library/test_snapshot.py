"""Offline tests for the Google Sheets snapshot exporter."""

import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

script = Path(__file__).resolve().parents[3] / "scripts/library-snapshot.py"
spec = importlib.util.spec_from_file_location("snapshot", script)
snapshot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(snapshot)


def document(name="Album"):
    color = {"userEnteredFormat": {"backgroundColor": {"red": 1}}}
    rows = [
        {"values": [{"formattedValue": "Nazwa"}]},
        {},
        {"values": [{"formattedValue": name}, {}, {
            "formattedValue": "12.2023",
            "userEnteredValue": {"formulaValue": "=A1"},
            "note": "uwaga",
            "textFormatRuns": [{"format": {"link": {"uri": "https://example.org"}}}],
            **color,
        }]},
        {"values": [color]},
    ]
    return {"sheets": [
        {"properties": {"title": "Tapety "}, "data": [{"startRow": 1, "rowData": rows}]},
        {"properties": {"title": "Wzorniki do dodania"}, "data": [{"rowData": rows[:1]}]},
    ]}


class SnapshotTests(unittest.TestCase):
    def test_copy_preserves_positions_and_metadata_without_trailing_formatting(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(snapshot, "fetch", return_value=document()), contextlib.redirect_stdout(io.StringIO()):
            path = Path(folder) / "copy.json"
            snapshot.export("file", "unused", path)
            data = json.loads(path.read_text())
            self.assertEqual(data["tapety"], [["Nazwa"], [], ["Album", None, "12.2023"]])
            self.assertEqual(data["metadata"]["tapety:4"]["2"]["note"], "uwaga")
            self.assertEqual(data["metadata"]["tapety:4"]["2"]["userEnteredValue"]["formulaValue"], "=A1")
            self.assertNotIn("tapety:5", data["metadata"])
            self.assertEqual(path.stat().st_mode & 0o077, 0)
            with self.assertRaises(FileExistsError):
                snapshot.export("file", "unused", path)

    def test_trims_only_trailing_wallpaper_templates_and_preserves_ad_metadata(self):
        data = document()
        rows = data["sheets"][0]["data"][0]["rowData"]
        template = {"values": [{}] * 10 + [{"formattedValue": " TAK "}]}
        negative = {"values": [{}] * 10 + [{"formattedValue": "nie"}]}
        rows.extend([template, {"values": [{}, {"formattedValue": "wycofany"}] + [{}] * 28},
                     {"values": [{"formattedValue": "Album"}] + [{}] * 28 +
                                [{"userEnteredFormat": {"backgroundColor": {"red": 1}}}]},
                     template, {}, negative])
        data["sheets"][1]["data"][0]["rowData"].append(template)
        result = snapshot.extract(data)
        self.assertEqual(len(result["tapety"]), 7)
        self.assertEqual(result["tapety"][4][10], " TAK ")
        self.assertEqual(result["tapety"][5], [None, "wycofany"])
        self.assertEqual(len(result["tapety"][6]), 30)
        self.assertIn("29", result["metadata"]["tapety:8"])
        self.assertEqual(len(result["tasks"]), 2)

    def test_annotations_keep_a_trailing_template(self):
        for extra in ({"note": "uwaga"}, {"hyperlink": "https://example.org"},
                      {"userEnteredValue": {"formulaValue": "=A1"}},
                      {"textFormatRuns": [{"format": {"link": {"uri": "https://example.org"}}}]}):
            with self.subTest(extra=extra):
                data = document()
                data["sheets"][0]["data"][0]["rowData"].append(
                    {"values": [extra] + [{}] * 9 + [{"formattedValue": "TAK"}]})
                self.assertEqual(len(snapshot.extract(data)["tapety"]), 5)

    def test_different_reads_abort_before_writing(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(snapshot, "fetch", side_effect=[document(), document("Changed")]):
            path = Path(folder) / "copy.json"
            with self.assertRaises(RuntimeError):
                snapshot.export("file", "unused", path)
            self.assertFalse(path.exists())


if __name__ == "__main__":
    unittest.main()
