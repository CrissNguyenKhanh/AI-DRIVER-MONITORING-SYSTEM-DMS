"""Read-only startup probe. Emit sanitized JSON on stdout, never credentials/errors."""
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "DiQuaMuaHaa/backend"))
try:
    from data.api.api import get_mysql_conn, DB_BACKEND
    connection = get_mysql_conn()
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
    finally:
        connection.close()
    print(json.dumps({"available": True, "backend": DB_BACKEND}))
except Exception as error:
    code = error.args[0] if error.args and isinstance(error.args[0], int) else None
    print(json.dumps({"available": False, "error_class": type(error).__name__, "code": code}))
    sys.exit(1)
