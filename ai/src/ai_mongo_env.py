"""MongoDB credentials for the AI layer (read-only user retailsmart_ai).

The module db_readers spawn a small Node script inside backend/ that reuses the
backend connection helper. That script would otherwise load backend/.env and
connect as the read-write backend user. Here we inject MONGODB_URI from
RETAILSMART_AI_MONGODB_URI (process env or ai/.env) so the AI always reads with
the read-only account. dotenv in the Node child never overrides an existing
variable, so the injected value wins.

Secrets are never printed.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Dict, Optional

AI_DIR = Path(__file__).resolve().parent.parent
AI_ENV_FILE = AI_DIR / ".env"
VAR = "RETAILSMART_AI_MONGODB_URI"


def _read_env_file(path: Path) -> Dict[str, str]:
    values: Dict[str, str] = {}
    if not path.exists():
        return values
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        values[key.strip()] = val.strip().strip('"').strip("'")
    return values


def get_ai_mongodb_uri() -> Optional[str]:
    return os.environ.get(VAR) or _read_env_file(AI_ENV_FILE).get(VAR)


def build_node_env() -> Optional[Dict[str, str]]:
    """Environment for the Node reader child, or None if the read-only URI is not configured."""
    uri = get_ai_mongodb_uri()
    if not uri:
        print(
            f"[AI] {VAR} chưa cấu hình (ai/.env) — không đọc MongoDB, dùng snapshot cache nếu có.",
            file=sys.stderr,
        )
        return None
    env = dict(os.environ)
    env["MONGODB_URI"] = uri
    return env
