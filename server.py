"""
Local Finance app API + static files. Data in SQLite (finance.db next to this file).

Run:  python -m pip install -r requirements.txt
      python server.py

Then open http://127.0.0.1:5000
"""

from __future__ import annotations

import html
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from flask import Flask, Response, jsonify, request, send_from_directory

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "finance.db"
PREVIEW_HTML_PATH = BASE_DIR / "database-preview.html"

app = Flask(__name__)


def _esc(x: object) -> str:
    return html.escape(str(x), quote=True)


def _account_name(accounts: list, account_id: str) -> str:
    for a in accounts:
        if a.get("id") == account_id:
            return str(a.get("name", account_id))
    return account_id


def build_tables_html(data: dict, subtitle: str) -> str:
    """Self-contained HTML for accounts + transactions (safe escaped)."""
    accounts = data.get("accounts") or []
    transactions = data.get("transactions") or []

    acc_rows: list[str] = []
    for a in accounts:
        acc_rows.append(
            "<tr><td>{}</td><td>{}</td><td>{}</td><td>{}</td></tr>".format(
                _esc(a.get("id", "")),
                _esc(a.get("name", "")),
                _esc(a.get("openingBalance", 0)),
                _esc(a.get("createdAt", "")),
            )
        )

    tx_rows: list[str] = []
    for t in transactions:
        typ = t.get("type", "")
        amt = t.get("amount", "")
        if typ == "transfer":
            fa = _account_name(accounts, str(t.get("fromAccountId", "")))
            ta = _account_name(accounts, str(t.get("toAccountId", "")))
            acct_col = f"{_esc(fa)} → {_esc(ta)}"
            cat_cell = "—"
        else:
            acct_col = _esc(_account_name(accounts, str(t.get("accountId", ""))))
            cat_cell = _esc(t.get("category", ""))

        tx_rows.append(
            "<tr><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td></tr>".format(
                _esc(t.get("id", "")),
                _esc(t.get("date", "")),
                _esc(typ),
                _esc(amt),
                acct_col,
                cat_cell,
                _esc(t.get("note", "")),
                _esc(t.get("createdAt", "")),
            )
        )

    acc_body = "\n".join(acc_rows) if acc_rows else "<tr><td colspan='4'>No accounts</td></tr>"
    tx_body = "\n".join(tx_rows) if tx_rows else "<tr><td colspan='8'>No transactions</td></tr>"

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Finance — database tables</title>
  <style>
    body {{ font-family: system-ui, sans-serif; background: #0f1419; color: #e8eef4; margin: 0; padding: 1.5rem; }}
    h1 {{ font-size: 1.35rem; margin: 0 0 0.5rem; }}
    .sub {{ color: #8b9aab; font-size: 0.9rem; margin-bottom: 1.5rem; }}
    h2 {{ font-size: 1.05rem; margin: 1.5rem 0 0.75rem; color: #5b9fd4; }}
    table {{ border-collapse: collapse; width: 100%; font-size: 0.85rem; margin-bottom: 1rem; }}
    th, td {{ border: 1px solid #2d3a47; padding: 0.45rem 0.55rem; text-align: left; }}
    th {{ background: #1a222c; color: #8b9aab; font-weight: 600; }}
    tr:nth-child(even) td {{ background: #151b22; }}
    .hint {{ margin-top: 2rem; padding: 1rem; background: #1a222c; border-radius: 8px; font-size: 0.85rem; color: #8b9aab; }}
    code {{ background: #232d3a; padding: 0.1rem 0.35rem; border-radius: 4px; }}
  </style>
</head>
<body>
  <h1>SQLite data (same as finance.db)</h1>
  <p class="sub">{_esc(subtitle)}</p>

  <h2>Table: accounts</h2>
  <table>
    <thead><tr><th>id</th><th>name</th><th>opening_balance</th><th>created_at</th></tr></thead>
    <tbody>{acc_body}</tbody>
  </table>

  <h2>Table: transactions</h2>
  <table>
    <thead><tr><th>id</th><th>date</th><th>type</th><th>amount</th><th>account / transfer</th><th>category</th><th>note</th><th>created_at</th></tr></thead>
    <tbody>{tx_body}</tbody>
  </table>

  <div class="hint">
    <strong>Double-click preview:</strong> This file is <code>database-preview.html</code> in your project folder.
    It is updated whenever you save data in the app (while using <code>http://127.0.0.1:5000</code>).<br /><br />
    <strong>Raw SQLite:</strong> Open <code>finance.db</code> with your SQLite extension to browse tables directly.<br /><br />
    <strong>Live view (server running):</strong> http://127.0.0.1:5000/live-tables
  </div>
</body>
</html>
"""


def write_preview_file() -> None:
    """Refresh database-preview.html from the current database."""
    data = read_state()
    ts = datetime.now(timezone.utc).astimezone().strftime("%Y-%m-%d %H:%M:%S %Z")
    subtitle = f"Generated {ts} — source: finance.db (SQLite)"
    PREVIEW_HTML_PATH.write_text(build_tables_html(data, subtitle), encoding="utf-8")


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            PRAGMA foreign_keys = ON;
            CREATE TABLE IF NOT EXISTS accounts (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                opening_balance REAL NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS transactions (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                type TEXT NOT NULL,
                amount REAL NOT NULL,
                account_id TEXT,
                from_account_id TEXT,
                to_account_id TEXT,
                category TEXT,
                note TEXT,
                created_at INTEGER NOT NULL
            );
            """
        )


def read_state() -> dict:
    init_db()
    with get_conn() as conn:
        accounts = [
            {
                "id": row["id"],
                "name": row["name"],
                "openingBalance": row["opening_balance"],
                "createdAt": row["created_at"],
            }
            for row in conn.execute(
                "SELECT id, name, opening_balance, created_at FROM accounts ORDER BY created_at, id"
            )
        ]
        transactions = []
        for row in conn.execute(
            """
            SELECT id, date, type, amount, account_id, from_account_id, to_account_id,
                   category, note, created_at
            FROM transactions ORDER BY date DESC, created_at DESC
            """
        ):
            t: dict = {
                "id": row["id"],
                "date": row["date"],
                "type": row["type"],
                "amount": row["amount"],
                "note": row["note"] or "",
                "createdAt": row["created_at"],
            }
            if row["type"] == "transfer":
                t["fromAccountId"] = row["from_account_id"]
                t["toAccountId"] = row["to_account_id"]
            else:
                t["accountId"] = row["account_id"]
                t["category"] = row["category"] or ""
            transactions.append(t)
    return {"version": 2, "accounts": accounts, "transactions": transactions}


def write_state(payload: dict) -> None:
    accounts = payload.get("accounts") or []
    transactions = payload.get("transactions") or []
    init_db()
    with get_conn() as conn:
        conn.execute("DELETE FROM transactions")
        conn.execute("DELETE FROM accounts")
        for a in accounts:
            conn.execute(
                """
                INSERT INTO accounts (id, name, opening_balance, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (
                    a["id"],
                    a.get("name", "Account"),
                    float(a.get("openingBalance", a.get("opening_balance", 0)) or 0),
                    int(a.get("createdAt", a.get("created_at", 0)) or 0),
                ),
            )
        for t in transactions:
            typ = t.get("type", "expense")
            if typ == "transfer":
                conn.execute(
                    """
                    INSERT INTO transactions (
                        id, date, type, amount, account_id, from_account_id, to_account_id,
                        category, note, created_at
                    ) VALUES (?, ?, ?, ?, NULL, ?, ?, NULL, ?, ?)
                    """,
                    (
                        t["id"],
                        t["date"],
                        typ,
                        float(t["amount"]),
                        t.get("fromAccountId") or t.get("from_account_id"),
                        t.get("toAccountId") or t.get("to_account_id"),
                        t.get("note") or "",
                        int(t.get("createdAt", t.get("created_at", 0)) or 0),
                    ),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO transactions (
                        id, date, type, amount, account_id, from_account_id, to_account_id,
                        category, note, created_at
                    ) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)
                    """,
                    (
                        t["id"],
                        t["date"],
                        typ,
                        float(t["amount"]),
                        t.get("accountId") or t.get("account_id"),
                        t.get("category") or "",
                        t.get("note") or "",
                        int(t.get("createdAt", t.get("created_at", 0)) or 0),
                    ),
                )
    write_preview_file()


@app.route("/api/state", methods=["GET"])
def api_get_state():
    return jsonify(read_state())


@app.route("/api/state", methods=["PUT"])
def api_put_state():
    try:
        body = request.get_json(force=True, silent=False)
    except Exception:
        return jsonify({"error": "Invalid JSON"}), 400
    if not isinstance(body, dict):
        return jsonify({"error": "Expected object"}), 400
    accounts = body.get("accounts")
    transactions = body.get("transactions")
    if not isinstance(accounts, list) or not isinstance(transactions, list):
        return jsonify({"error": "accounts and transactions must be arrays"}), 400
    try:
        write_state(body)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    return jsonify({"ok": True})


@app.route("/")
def serve_index():
    return send_from_directory(BASE_DIR, "index.html")


@app.route("/app.js")
def serve_js():
    return send_from_directory(BASE_DIR, "app.js", mimetype="application/javascript")


@app.route("/styles.css")
def serve_css():
    return send_from_directory(BASE_DIR, "styles.css", mimetype="text/css")


@app.route("/live-tables")
def live_tables():
    """Always reads current SQLite data (requires server running)."""
    init_db()
    data = read_state()
    ts = datetime.now(timezone.utc).astimezone().strftime("%Y-%m-%d %H:%M:%S %Z")
    subtitle = f"Live from SQLite — {ts} — refresh this page to update"
    return Response(build_tables_html(data, subtitle), mimetype="text/html; charset=utf-8")


if __name__ == "__main__":
    init_db()
    abs_db = DB_PATH.resolve()
    print()
    print("=" * 60)
    print("SQLite database file (same folder as server.py):")
    print(f"  {abs_db}")
    print(f"  Exists on disk: {abs_db.is_file()}")
    print("=" * 60)
    print("Open in browser: http://127.0.0.1:5000")
    print("(If you open index.html as a file instead, data stays in the")
    print(" browser — no finance.db is used until you use the URL above.)")
    print()
    write_preview_file()
    print(f"Table preview (double-click in Explorer): {PREVIEW_HTML_PATH.resolve()}")
    print("Live tables URL: http://127.0.0.1:5000/live-tables")
    print()
    app.run(host="127.0.0.1", port=5000, debug=False)
