"""
Create finance.db in the same folder as server.py and print the full path.

Run (from this folder):  python create_finance_db.py

Use this if finance.db never appears — it does not start the web server.
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def main() -> int:
    sys.path.insert(0, str(ROOT))
    import server

    target = server.DB_PATH.resolve()
    print()
    print("Folder this script lives in:")
    print(f"  {ROOT}")
    print()
    print("SQLite file will be:")
    print(f"  {target}")
    print()

    server.init_db()
    server.write_preview_file()

    if not target.is_file():
        print("ERROR: The file was not created.")
        print("Check: antivirus blocking .db files, or folder write permissions.")
        return 1

    print("OK — file exists.")
    print(f"Size: {target.stat().st_size} bytes")
    print()
    print("Open it with your SQLite extension, or start the app with start-server.bat")
    print("and use http://127.0.0.1:5000 (not index.html as a file).")
    print()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
