import os  # noqa: E402
from pathlib import Path

# Manual python app.py and the PowerShell launcher share the same config source.
# Explicit process environment (e.g. isolated tests) always takes precedence.
from dotenv import load_dotenv
load_dotenv(Path(__file__).resolve().with_name('.env'), override=False)

# Giảm xung đột BLAS đa luồng với eventlet/gunicorn (tránh crash im lặng → 500 HTML, mất CORS)
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")
os.environ.setdefault("NUMEXPR_NUM_THREADS", "1")

# Flask-SocketIO uses its threading transport on Windows. Importing/patching
# eventlet there is unnecessary and can prevent startup when a platform wheel
# is unavailable. Linux deployment keeps the eventlet worker used by Render.
if os.name != "nt":
    import eventlet  # noqa: E402

    eventlet.monkey_patch()  # Must run before importing Flask/SocketIO.

from data.api.api import app, socketio, start_telegram_update_receiver  # noqa: E402

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    start_telegram_update_receiver()
    socketio.run(app, host=os.environ.get('DMS_BIND_HOST', '0.0.0.0'), port=port, debug=False, allow_unsafe_werkzeug=True)
