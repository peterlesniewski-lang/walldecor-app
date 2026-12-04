"""Eksport dwóch zakładek przez Google Sheets API. Instrukcja w docs/runbooks/library-import.md."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

DEFAULT_ID = "1lwOCQLBxHXrLMqxm5Yn1WggnsytHmEJ1puHmk3D90AM"
# Końcowa spacja w nazwie pierwszej zakładki jest istotna.
SHEETS = {"Tapety ": ("tapety", 2, "AD"), "Wzorniki do dodania": ("tasks", 1, "O")}
FIELDS = (
    "sheets(properties(title),data(startRow,startColumn,rowData(values("
    "formattedValue,userEnteredValue(formulaValue),userEnteredFormat(backgroundColor),"
    "hyperlink,note,textFormatRuns(format(link(uri)))))))"
)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch(file_id, token):
    params = [("ranges", f"'{title}'!A{start}:{end}") for title, (_, start, end) in SHEETS.items()]
    params.append(("fields", FIELDS))
    url = f"https://sheets.googleapis.com/v4/spreadsheets/{file_id}?{urlencode(params)}"
    request = Request(url, headers={"Authorization": "Bearer " + token})
    with build_opener(NoRedirect()).open(request, timeout=90) as response:
        return json.load(response)


def extract(document):
    result = {"tapety": [], "tasks": [], "metadata": {}}
    sheets = {sheet["properties"]["title"]: sheet for sheet in document["sheets"]}
    for title, (key, start, _) in SHEETS.items():
        grid, = sheets[title]["data"]
        if grid.get("startRow", 0) != start - 1 or grid.get("startColumn", 0):
            raise ValueError("Unexpected range")
        rows = result[key]
        used = 0
        for number, row in enumerate(grid["rowData"], start):
            values = []
            metadata = {}
            for column, cell in enumerate(row.get("values", [])):
                value = cell.get("formattedValue")
                # Order matches the pilot source hashes, which include sparse metadata.
                extra = {}
                if "formulaValue" in cell.get("userEnteredValue", {}):
                    extra["userEnteredValue"] = cell["userEnteredValue"]
                if "backgroundColor" in cell.get("userEnteredFormat", {}):
                    color = cell["userEnteredFormat"]["backgroundColor"]
                    extra["userEnteredFormat"] = {
                        "backgroundColor": {k: color[k] for k in ("red", "green", "blue", "alpha") if k in color}
                    }
                for field in ("hyperlink", "note", "textFormatRuns"):
                    if cell.get(field):
                        extra[field] = cell[field]
                if extra:
                    metadata[str(column)] = extra
                if value or extra:
                    values.extend([None] * (column - len(values)))
                    values.append(value)
                text = (value or "").strip()
                template = key == "tapety" and column == 10 and text.casefold() in ("tak", "nie")
                has_link = any(
                    run.get("format", {}).get("link", {}).get("uri")
                    for run in extra.get("textFormatRuns", [])
                )
                if ((text and not template) or extra.get("note", "").strip() or extra.get("hyperlink")
                        or "userEnteredValue" in extra or has_link):
                    used = len(rows) + 1
            if metadata:
                result["metadata"][f"{key}:{number}"] = metadata
            rows.append(values)
        # Trim only the suffix. Interior blanks and K-only template rows keep their addresses.
        for number in range(start + used, start + len(rows)):
            result["metadata"].pop(f"{key}:{number}", None)
        del rows[used:]
        if not rows:
            raise ValueError("Empty sheet")
    return result


def export(file_id, token, destination):
    snapshot = extract(fetch(file_id, token))
    if snapshot != extract(fetch(file_id, token)):
        raise RuntimeError("Arkusz zmienił się między odczytami. Wstrzymaj edycję i powtórz eksport.")
    payload = json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    destination.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    # Exclusive creation prevents replacing a previous batch, even via a symlink.
    with open(destination, "xb", opener=lambda path, flags: os.open(path, flags, 0o600)) as out:
        out.write(payload)
    print(json.dumps({"fileId": file_id, "sha256": hashlib.sha256(payload).hexdigest(),
                      "tapety": len(snapshot["tapety"]) - 1, "tasks": len(snapshot["tasks"]) - 1}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--file-id", default=DEFAULT_ID)
    args = parser.parse_args()
    token = os.environ.get("GOOGLE_SHEETS_ACCESS_TOKEN", "").strip()
    if not token or not re.fullmatch(r"[A-Za-z0-9_-]+", args.file_id):
        parser.error("Wymagane są GOOGLE_SHEETS_ACCESS_TOKEN i poprawny identyfikator arkusza.")
    try:
        export(args.file_id, token, args.output)
    except HTTPError as error:
        sys.exit(f"Google Sheets zwrócił HTTP {error.code}. Sprawdź dostęp do obu zakładek.")
    except FileExistsError:
        sys.exit("Plik już istnieje. Wybierz nową nazwę kopii.")
    except RuntimeError:
        sys.exit("Odczyty arkusza różnią się. Wstrzymaj edycję i powtórz eksport.")
    except Exception:
        # Never print HTTP headers, response bodies or private cell values.
        sys.exit("Eksport nie powiódł się. Sprawdź połączenie, układ zakładek i katalog wyjściowy.")


if __name__ == "__main__":
    main()
