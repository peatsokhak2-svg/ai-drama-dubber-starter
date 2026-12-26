#!/usr/bin/env python3
"""Developer Ed25519 Asymmetric License Key Generator (NEVER ship private key in .exe!).

How Anti-Keygen Protection Works:
  1. Run `python3 scripts/license_keygen.py generate-keys` ONCE on your private dev machine.
     - Saves PRIVATE key in `.secrets/license_private.key` (gitignored — keep strictly secret!).
     - Prints `LICENSE_PUBLIC_KEY_HEX` (safe to embed in Rust .exe at build time).
  2. When a customer buys the app, they open it and send you their Hardware Machine ID
     (e.g. `A1B2C3-D4E5F6-7890AB-CDEF12`).
  3. Run:
     python3 scripts/license_keygen.py issue --machine-id A1B2C3-D4E5F6-7890AB-CDEF12 --customer "Dara" --plan pro --days 365
  4. The Rust binary verifies the Ed25519 signature using ONLY the embedded public key.
     Without your private key, forging a valid key or creating a keygen is mathematically impossible.
"""

from __future__ import annotations

import argparse
import base64
import json
import sys
import time
from pathlib import Path
from typing import Tuple

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SECRETS_DIR = PROJECT_ROOT / ".secrets"
PRIVATE_KEY_PATH = SECRETS_DIR / "license_private.hex"
PUBLIC_KEY_PATH = SECRETS_DIR / "license_public.hex"


def _b64u_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64u_decode(text: str) -> bytes:
    pad = "=" * ((4 - len(text) % 4) % 4)
    return base64.urlsafe_b64decode(text + pad)


def _require_ed25519():
    try:
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
        from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat, PublicFormat

        return Ed25519PrivateKey, Ed25519PublicKey, Encoding, PrivateFormat, PublicFormat, NoEncryption
    except ImportError as exc:
        raise RuntimeError("Install cryptography first: pip install cryptography") from exc


def generate_keypair(priv_path: Path = PRIVATE_KEY_PATH, pub_path: Path = PUBLIC_KEY_PATH) -> Tuple[str, str]:
    Ed25519PrivateKey, _, Encoding, PrivateFormat, PublicFormat, NoEncryption = _require_ed25519()
    priv = Ed25519PrivateKey.generate()
    pub = priv.public_key()
    priv_hex = priv.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption()).hex()
    pub_hex = pub.public_bytes(Encoding.Raw, PublicFormat.Raw).hex()

    priv_path.parent.mkdir(parents=True, exist_ok=True)
    priv_path.write_text(priv_hex + "\n", encoding="utf-8")
    pub_path.write_text(pub_hex + "\n", encoding="utf-8")
    return priv_hex, pub_hex


def issue_license_token(
    priv_hex: str,
    machine_id: str,
    customer: str = "Customer",
    plan: str = "pro",
    days: int = 365,
) -> str:
    Ed25519PrivateKey, _, _, _, _, _ = _require_ed25519()
    priv = Ed25519PrivateKey.from_private_bytes(bytes.fromhex(priv_hex.strip()))
    now = int(time.time())
    expires_at = 0 if days <= 0 else now + days * 86400
    payload = {
        "machine_id": machine_id.strip().upper() if machine_id.strip() != "*" else "*",
        "customer": customer.strip(),
        "plan": plan.strip().lower(),
        "issued_at": now,
        "expires_at": expires_at,
    }
    payload_bytes = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    sig = priv.sign(payload_bytes)
    return f"AIDRAMA-{_b64u_encode(payload_bytes)}.{_b64u_encode(sig)}"


def verify_license_token_py(pub_hex: str, token: str, expected_machine_id: str) -> dict:
    _, Ed25519PublicKey, _, _, _, _ = _require_ed25519()
    pub = Ed25519PublicKey.from_public_bytes(bytes.fromhex(pub_hex.strip()))
    trimmed = token.strip()
    if trimmed.startswith("AIDRAMA-"):
        trimmed = trimmed[len("AIDRAMA-") :]
    payload_b64, sig_b64 = trimmed.split(".", 1)
    payload_bytes = _b64u_decode(payload_b64)
    sig_bytes = _b64u_decode(sig_b64)
    pub.verify(sig_bytes, payload_bytes)
    payload = json.loads(payload_bytes.decode("utf-8"))
    if payload["machine_id"] != "*" and payload["machine_id"] != expected_machine_id:
        raise ValueError(f"Machine ID mismatch: expected {expected_machine_id}, got {payload['machine_id']}")
    if payload["expires_at"] > 0 and time.time() > payload["expires_at"]:
        raise ValueError("License expired")
    return payload


def main() -> int:
    parser = argparse.ArgumentParser(description="Ed25519 Asymmetric License Keygen for AI Drama Pro")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("generate-keys", help="Generate a new Ed25519 keypair in .secrets/")

    p_issue = sub.add_parser("issue", help="Sign a hardware-locked license key for a customer")
    p_issue.add_argument("--machine-id", required=True, help="Customer Hardware Machine ID (or * for floating)")
    p_issue.add_argument("--customer", default="Pro User", help="Customer name or email")
    p_issue.add_argument("--plan", default="pro", choices=["trial", "pro", "enterprise"])
    p_issue.add_argument("--days", type=int, default=365, help="Validity days (0 = lifetime)")
    p_issue.add_argument("--private-key", default=str(PRIVATE_KEY_PATH))

    p_verify = sub.add_parser("verify", help="Verify a signed license key")
    p_verify.add_argument("--token", required=True)
    p_verify.add_argument("--machine-id", required=True)
    p_verify.add_argument("--public-key", default=str(PUBLIC_KEY_PATH))

    args = parser.parse_args()
    if args.cmd == "generate-keys":
        _, pub_hex = generate_keypair()
        print("✓ Generated Ed25519 keypair:")
        print(f"  PRIVATE (KEEP SECRET!): {PRIVATE_KEY_PATH}")
        print(f"  PUBLIC  (Embed in EXE): {pub_hex}")
        print(f"\nSet GitHub Secret LICENSE_PUBLIC_KEY_HEX={pub_hex}")
        return 0

    if args.cmd == "issue":
        priv_hex = Path(args.private_key).read_text(encoding="utf-8").strip()
        token = issue_license_token(priv_hex, args.machine_id, args.customer, args.plan, args.days)
        print(token)
        return 0

    if args.cmd == "verify":
        pub_hex = Path(args.public_key).read_text(encoding="utf-8").strip()
        payload = verify_license_token_py(pub_hex, args.token, args.machine_id)
        print(json.dumps({"valid": True, **payload}, ensure_ascii=False, indent=2))
        return 0

    return 1


if __name__ == "__main__":
    sys.exit(main())
