"""Safe Multi-Key / Multi-Profile Gemini API Pool with Anti-Ban & Rate-Limit Guard.

Design & Safety Rationale:
  - Uses official Google AI Studio Gemini API keys (one or more projects/accounts).
  - Does NOT automate consumer Gmail browser sessions or bypass anti-bot/CAPTCHA checks.
  - Protects every account/key from quota lockouts or suspension via:
      1. Per-key sliding-window RPM cap (default 10 RPM)
      2. Per-key daily RPD budget (default 1200 RPD, auto-reset per UTC day)
      3. Minimum inter-request spacing + jitter (prevents burst spikes)
      4. Exponential backoff cooldown on HTTP 429 / 503
      5. Immediate Circuit Breaker (auto-pause) on HTTP 401 / 403 so flagged/invalid keys
         are never spammed
      6. Least-used healthy key balancing across the pool
      7. Persistent health state JSON (stores ONLY masked key IDs — never writes raw keys)
"""

from __future__ import annotations

import hashlib
import json
import os
import random
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from pipeline.config_loader import resolve_project_path


def _utc_day_str(now_ts: Optional[float] = None) -> str:
    dt = datetime.fromtimestamp(now_ts if now_ts is not None else time.time(), tz=timezone.utc)
    return dt.strftime("%Y-%m-%d")


def mask_api_key(api_key: str) -> str:
    """Return a safe non-reversible masked display string for an API key."""
    clean = (api_key or "").strip()
    if len(clean) <= 8:
        return "****"
    return f"{clean[:4]}...{clean[-4:]}"


def _key_fingerprint(api_key: str) -> str:
    return hashlib.sha256(api_key.encode("utf-8")).hexdigest()[:12]


@dataclass
class GeminiKeyProfile:
    """Single Gemini API key/project slot with independent safety counters."""

    profile_id: str
    label: str
    api_key: str
    rpm_limit: int = 10
    rpd_limit: int = 1200
    min_delay_sec: float = 2.0

    # Runtime safety state
    recent_timestamps: List[float] = field(default_factory=list)
    last_used_at: float = 0.0
    daily_day: str = field(default_factory=_utc_day_str)
    daily_count: int = 0
    consecutive_429: int = 0
    cooldown_until: float = 0.0
    paused: bool = False
    pause_reason: str = ""
    total_success: int = 0
    total_errors: int = 0

    def _refresh_day(self, now: float) -> None:
        today = _utc_day_str(now)
        if self.daily_day != today:
            self.daily_day = today
            self.daily_count = 0

    def _prune_window(self, now: float) -> None:
        cutoff = now - 60.0
        self.recent_timestamps = [t for t in self.recent_timestamps if t > cutoff]

    def current_rpm(self, now: Optional[float] = None) -> int:
        ts = now if now is not None else time.time()
        self._prune_window(ts)
        return len(self.recent_timestamps)

    def next_available_in(self, now: Optional[float] = None) -> float:
        """Seconds until this profile can safely send another request (float('inf') if paused/exhausted)."""
        ts = now if now is not None else time.time()
        self._refresh_day(ts)
        self._prune_window(ts)

        if self.paused:
            return float("inf")
        if self.daily_count >= self.rpd_limit:
            return float("inf")

        wait_sec = 0.0
        if self.cooldown_until > ts:
            wait_sec = max(wait_sec, self.cooldown_until - ts)

        if self.last_used_at > 0.0:
            gap = (self.last_used_at + self.min_delay_sec) - ts
            if gap > 0.0:
                wait_sec = max(wait_sec, gap)

        if len(self.recent_timestamps) >= self.rpm_limit:
            oldest = min(self.recent_timestamps)
            rpm_wait = (oldest + 60.5) - ts
            if rpm_wait > 0.0:
                wait_sec = max(wait_sec, rpm_wait)

        return wait_sec

    def health_status(self, now: Optional[float] = None) -> str:
        ts = now if now is not None else time.time()
        self._refresh_day(ts)
        self._prune_window(ts)
        if self.paused:
            return "paused"
        if self.daily_count >= self.rpd_limit:
            return "daily_limit"
        if self.cooldown_until > ts:
            return "cooldown"
        if len(self.recent_timestamps) >= self.rpm_limit:
            return "throttled"
        return "healthy"

    def to_safe_dict(self, now: Optional[float] = None) -> Dict[str, Any]:
        ts = now if now is not None else time.time()
        return {
            "profile_id": self.profile_id,
            "label": self.label,
            "key_masked": mask_api_key(self.api_key),
            "status": self.health_status(ts),
            "rpm_used": self.current_rpm(ts),
            "rpm_limit": self.rpm_limit,
            "daily_used": self.daily_count,
            "rpd_limit": self.rpd_limit,
            "cooldown_remaining_sec": round(max(0.0, self.cooldown_until - ts), 1),
            "paused": self.paused,
            "pause_reason": self.pause_reason,
            "total_success": self.total_success,
            "total_errors": self.total_errors,
            "daily_day": self.daily_day,
        }


class GeminiKeyPool:
    """Thread-safe multi-key Gemini API pool with anti-ban rate protection & circuit breaker."""

    def __init__(
        self,
        profiles: List[GeminiKeyProfile],
        state_path: Optional[Path] = None,
        cooldown_base_sec: float = 65.0,
        enable_jitter: bool = True,
    ) -> None:
        self._lock = threading.Lock()
        self.profiles: List[GeminiKeyProfile] = profiles
        self.state_path = state_path
        self.cooldown_base_sec = max(5.0, float(cooldown_base_sec))
        self.enable_jitter = enable_jitter
        self._load_state()

    @classmethod
    def from_config_and_env(cls, cfg: Optional[Dict[str, Any]] = None) -> "GeminiKeyPool":
        """Build a GeminiKeyPool from GEMINI_API_KEYS, GEMINI_API_KEY, and config.json."""
        pool_cfg = (cfg or {}).get("gemini_pool", {}) if isinstance(cfg, dict) else {}
        default_rpm = int(pool_cfg.get("default_rpm_limit", 10))
        default_rpd = int(pool_cfg.get("default_rpd_limit", 1200))
        min_delay = float(pool_cfg.get("min_delay_sec", 2.0))
        cooldown_base = float(pool_cfg.get("cooldown_base_sec", 65.0))

        state_raw = pool_cfg.get("state_path", "./build/gemini_pool_state.json")
        state_path = resolve_project_path(state_raw) if state_raw else None

        profiles: List[GeminiKeyProfile] = []
        seen_keys: set[str] = set()

        def _add_key(raw_key: str, label: str, rpm: int = default_rpm, rpd: int = default_rpd) -> None:
            k = (raw_key or "").strip()
            if not k or k in seen_keys:
                return
            seen_keys.add(k)
            profiles.append(
                GeminiKeyProfile(
                    profile_id=_key_fingerprint(k),
                    label=label,
                    api_key=k,
                    rpm_limit=max(1, rpm),
                    rpd_limit=max(1, rpd),
                    min_delay_sec=max(0.0, min_delay),
                )
            )

        # 1. Explicit config profiles (may reference env_var or direct key)
        for idx, item in enumerate(pool_cfg.get("profiles") or [], start=1):
            if not isinstance(item, dict):
                continue
            env_var = str(item.get("env_var", "")).strip()
            raw_key = os.environ.get(env_var, "").strip() if env_var else str(item.get("api_key", "")).strip()
            label = str(item.get("label") or f"Gemini Account #{idx}")
            rpm = int(item.get("rpm_limit", default_rpm))
            rpd = int(item.get("rpd_limit", default_rpd))
            _add_key(raw_key, label, rpm=rpm, rpd=rpd)

        # 2. GEMINI_API_KEYS (comma or newline separated)
        multi_raw = os.environ.get("GEMINI_API_KEYS", "")
        if multi_raw.strip():
            parts = [p.strip() for p in multi_raw.replace("\n", ",").split(",") if p.strip()]
            for idx, part in enumerate(parts, start=1):
                if ":" in part and not part.startswith("AIza"):
                    lbl, key_val = part.split(":", 1)
                    _add_key(key_val.strip(), lbl.strip() or f"Pool Key #{idx}")
                else:
                    _add_key(part, f"Gemini Key #{len(profiles) + 1}")

        # 3. Single GEMINI_API_KEY fallback
        single_key = os.environ.get("GEMINI_API_KEY", "").strip()
        if single_key:
            _add_key(single_key, "Primary Gemini Key")

        return cls(profiles=profiles, state_path=state_path, cooldown_base_sec=cooldown_base)

    def _load_state(self) -> None:
        if not self.state_path or not self.state_path.exists():
            return
        try:
            saved = json.loads(self.state_path.read_text(encoding="utf-8"))
        except Exception:
            return
        by_id = saved.get("profiles", {}) if isinstance(saved, dict) else {}
        now = time.time()
        for prof in self.profiles:
            rec = by_id.get(prof.profile_id)
            if not isinstance(rec, dict):
                continue
            prof.daily_day = str(rec.get("daily_day", _utc_day_str(now)))
            prof.daily_count = int(rec.get("daily_used", 0))
            prof.paused = bool(rec.get("paused", False))
            prof.pause_reason = str(rec.get("pause_reason", ""))
            prof.total_success = int(rec.get("total_success", 0))
            prof.total_errors = int(rec.get("total_errors", 0))
            prof._refresh_day(now)

    def _save_state_unlocked(self) -> None:
        if not self.state_path:
            return
        try:
            self.state_path.parent.mkdir(parents=True, exist_ok=True)
            payload = {
                "updated_at": datetime.now(timezone.utc).isoformat(),
                "profiles": {p.profile_id: p.to_safe_dict() for p in self.profiles},
            }
            tmp = self.state_path.with_suffix(".json.tmp")
            tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
            tmp.replace(self.state_path)
        except Exception:
            pass

    def acquire(
        self,
        exclude_ids: Optional[set[str]] = None,
        max_wait_sec: float = 90.0,
    ) -> GeminiKeyProfile:
        """Select the healthiest least-used Gemini profile, sleeping only if RPM spacing requires it."""
        if not self.profiles:
            raise RuntimeError(
                "No Gemini API keys configured. Set GEMINI_API_KEYS (comma-separated) or GEMINI_API_KEY in .env."
            )

        excluded = exclude_ids or set()
        deadline = time.time() + max(0.0, max_wait_sec)

        while True:
            sleep_for = 0.0
            with self._lock:
                now = time.time()
                candidates = [p for p in self.profiles if p.profile_id not in excluded]
                if not candidates:
                    raise RuntimeError("All Gemini API keys in pool were excluded or exhausted.")

                best_prof: Optional[GeminiKeyProfile] = None
                best_wait = float("inf")
                best_score = (float("inf"), float("inf"))

                for prof in candidates:
                    w = prof.next_available_in(now)
                    score = (w, prof.daily_count + prof.current_rpm(now) * 5)
                    if w < best_wait or (abs(w - best_wait) < 1e-6 and score < best_score):
                        best_wait = w
                        best_score = score
                        best_prof = prof

                if best_prof is None or best_wait == float("inf"):
                    reasons = "; ".join(
                        f"{p.label}={p.health_status(now)}({p.pause_reason or 'limit'})"
                        for p in candidates
                    )
                    raise RuntimeError(
                        f"All Gemini pool keys are paused or at daily safety limit: {reasons}"
                    )

                if best_wait <= 0.0:
                    # Reserve slot immediately under lock
                    best_prof.recent_timestamps.append(now)
                    best_prof.last_used_at = now
                    best_prof.daily_count += 1
                    self._save_state_unlocked()
                    return best_prof

                remaining = deadline - now
                if remaining <= 0.0:
                    raise RuntimeError(
                        f"Timed out waiting for Gemini pool rate-limit slot (next ready in {best_wait:.1f}s)."
                    )
                sleep_for = min(best_wait, remaining, 5.0)
                if self.enable_jitter:
                    sleep_for += random.uniform(0.12, 0.45)

            time.sleep(max(0.01, sleep_for))

    def report_success(self, profile_id: str) -> None:
        with self._lock:
            for p in self.profiles:
                if p.profile_id == profile_id:
                    p.consecutive_429 = 0
                    p.total_success += 1
                    self._save_state_unlocked()
                    return

    def report_http_error(self, profile_id: str, status_code: int, detail: str = "") -> str:
        """Apply anti-ban circuit breaker / cooldown rules based on HTTP status code.

        Returns action taken: "paused" | "cooldown" | "transient".
        """
        with self._lock:
            now = time.time()
            for p in self.profiles:
                if p.profile_id != profile_id:
                    continue
                p.total_errors += 1
                if status_code in (401, 403):
                    # Immediate Circuit Breaker: never spam a rejected/suspended/invalid key
                    p.paused = True
                    p.pause_reason = f"HTTP {status_code}: {detail[:120] or 'Auth/Permission rejected'}"
                    self._save_state_unlocked()
                    return "paused"
                if status_code in (429, 503):
                    p.consecutive_429 += 1
                    backoff = min(600.0, self.cooldown_base_sec * (2 ** (p.consecutive_429 - 1)))
                    if self.enable_jitter:
                        backoff += random.uniform(2.0, 8.0)
                    p.cooldown_until = now + backoff
                    self._save_state_unlocked()
                    return "cooldown"
                # 500/other transient error: brief cool-off
                p.cooldown_until = now + 8.0
                self._save_state_unlocked()
                return "transient"
        return "transient"

    def resume_profile(self, profile_id: str) -> bool:
        """Manually un-pause a previously circuit-broken profile after fixing its API key/quota."""
        with self._lock:
            for p in self.profiles:
                if p.profile_id == profile_id:
                    p.paused = False
                    p.pause_reason = ""
                    p.consecutive_429 = 0
                    p.cooldown_until = 0.0
                    self._save_state_unlocked()
                    return True
        return False

    def get_pool_health(self) -> Dict[str, Any]:
        """Return safe UI/CLI summary of all Gemini pool slots."""
        with self._lock:
            now = time.time()
            items = [p.to_safe_dict(now) for p in self.profiles]
            healthy = sum(1 for i in items if i["status"] == "healthy")
            cooldown = sum(1 for i in items if i["status"] in ("cooldown", "throttled"))
            paused = sum(1 for i in items if i["status"] in ("paused", "daily_limit"))
            return {
                "total_keys": len(items),
                "healthy_keys": healthy,
                "cooldown_keys": cooldown,
                "paused_keys": paused,
                "profiles": items,
            }


_SHARED_POOL: Optional[GeminiKeyPool] = None
_SHARED_POOL_LOCK = threading.Lock()


def get_shared_gemini_pool(cfg: Optional[Dict[str, Any]] = None, reload_pool: bool = False) -> GeminiKeyPool:
    """Return process-wide GeminiKeyPool instance shared across ThreadPoolExecutor workers."""
    global _SHARED_POOL
    with _SHARED_POOL_LOCK:
        if _SHARED_POOL is None or reload_pool:
            _SHARED_POOL = GeminiKeyPool.from_config_and_env(cfg)
        return _SHARED_POOL
