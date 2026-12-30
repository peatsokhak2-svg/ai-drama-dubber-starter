"""Step 2A & 2B: Translate + Glossary + Zero-Drift Timecode Map + Khmer Gate.

Step 2A — Timecode Map & Glossary:
  - Lock SRT timestamps in-memory via timecode_map[id] (Zero Drift!)
  - Send ONLY [{"id": 1, "text": "老板，这份合同三千万！"}] to AI
  - Inject series_glossary.json (characters, gender, role, pronoun rules, terms) on every episode

Step 2B — Chunking & Khmer Gate:
  - ThreadPoolExecutor(max_workers=4), chunk_size=25
  - Strip <thought>/<think> tags + trailing comma JSON repair
  - Strict 4-layer Khmer Validation Gate (Khmer Unicode, No Thai, No CJK, Auto-Fix tens calques)
  - Repair loop: <= 10 lines/req + 1-2 surrounding context lines
"""

from __future__ import annotations

import argparse
import json
import os
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from pipeline.config_loader import emit_progress, load_config, load_glossary, resolve_project_path
from pipeline.khmer_gate import parse_llm_json, validate_khmer_line
from pipeline.srt_utils import (
    SubtitleItem,
    build_llm_payload,
    parse_srt_file,
    rebuild_srt_zero_drift,
    write_srt_file,
)


def format_glossary_prompt(glossary: Dict[str, Any]) -> str:
    """Format series_glossary.json into an explicit instruction block injected every episode."""
    lines: List[str] = ["=== SERIES GLOSSARY (MANDATORY — FOLLOW EXACTLY) ==="]

    title = glossary.get("series_title")
    if isinstance(title, dict) and title.get("zh") and title.get("km"):
        lines.append(f"Series Title: {title['zh']} -> {title['km']}")

    characters = glossary.get("characters") or []
    if characters:
        lines.append("Characters:")
        for ch in characters:
            zh = ch.get("zh", "")
            km = ch.get("km", "")
            meta_parts = []
            if ch.get("gender"):
                meta_parts.append(f"gender={ch['gender']}")
            if ch.get("role"):
                meta_parts.append(f"role={ch['role']}")
            meta = f" ({', '.join(meta_parts)})" if meta_parts else ""
            lines.append(f"  - {zh} -> {km}{meta}")

    pronoun_rules = glossary.get("pronoun_rules") or []
    if pronoun_rules:
        lines.append("Pronoun & Register Rules:")
        for rule in pronoun_rules:
            lines.append(f"  - {rule}")

    terms = glossary.get("terms") or {}
    if terms:
        lines.append("Fixed Terms:")
        for src, dst in terms.items():
            lines.append(f"  - {src} -> {dst}")

    return "\n".join(lines)


def build_translation_prompts(
    chunk_payload: List[Dict[str, Any]],
    glossary: Dict[str, Any],
    repair_context: Optional[List[Dict[str, Any]]] = None,
) -> Tuple[str, str]:
    """Build system and user prompts for natural Khmer drama dubbing translation."""
    glossary_block = format_glossary_prompt(glossary)

    system_prompt = (
        "You are a professional Khmer TV/short-drama dubbing translator (M4U DUBBING Pro style).\n"
        "Translate Chinese drama dialogue into natural, spoken Khmer suitable for voice-over dubbing.\n\n"
        f"{glossary_block}\n\n"
        "STRICT OUTPUT RULES:\n"
        "1. Return ONLY a valid JSON array matching the input IDs: [{\"id\": 1, \"text\": \"...\"}].\n"
        "2. Every 'text' MUST be in Khmer Unicode (U+1780-U+17FF).\n"
        "3. NEVER include Thai characters (U+0E00-U+0E7F) or leftover Chinese characters (U+4E00-U+9FFF).\n"
        "4. Use natural Khmer numbers (e.g. 三千万 -> សាមសិបលាន, NEVER បីសិបលាន; 20 -> ម្ភៃ; 40 -> សែសិប).\n"
        "5. Keep translations concise so voice-over fits the original subtitle slot duration.\n"
        "6. Do NOT modify, omit, or add IDs. Do NOT output timecodes or commentary."
    )

    user_parts: List[str] = []
    if repair_context:
        user_parts.append(
            "CONTEXT LINES (DO NOT TRANSLATE — FOR REFERENCE ONLY):\n"
            + json.dumps(repair_context, ensure_ascii=False, indent=2)
        )
        user_parts.append(
            "REPAIR THESE LINES ONLY (fix any non-Khmer / Thai / Chinese / missing text):\n"
            + json.dumps(chunk_payload, ensure_ascii=False, indent=2)
        )
    else:
        user_parts.append(
            "TRANSLATE THIS JSON ARRAY TO NATURAL SPOKEN KHMER:\n"
            + json.dumps(chunk_payload, ensure_ascii=False, indent=2)
        )

    return system_prompt, "\n\n".join(user_parts)


def call_llm_api(
    system_prompt: str,
    user_prompt: str,
    translate_cfg: Dict[str, Any],
) -> str:
    """Call Gemini (with Safe Multi-Key Anti-Ban Pool), OpenAI, or Groq API using httpx."""
    try:
        import httpx  # type: ignore
    except ImportError as exc:
        raise RuntimeError("httpx is required for translation API calls. Run: pip install httpx") from exc

    provider = (os.environ.get("LLM_PROVIDER") or translate_cfg.get("provider", "gemini")).lower()
    model = translate_cfg.get("model", "gemini-2.5-flash")
    temperature = float(translate_cfg.get("temperature", 0.2))

    if provider == "gemini":
        from pipeline.gemini_account_pool import get_shared_gemini_pool

        pool_cfg = translate_cfg.get("_gemini_pool_cfg")
        pool = get_shared_gemini_pool({"gemini_pool": pool_cfg} if isinstance(pool_cfg, dict) else None)
        max_attempts = max(1, min(len(pool.profiles) + 1, int((pool_cfg or {}).get("max_retries_across_pool", 4))))
        tried_ids: set[str] = set()
        last_error: Optional[Exception] = None

        body = {
            "system_instruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {
                "temperature": temperature,
                "responseMimeType": "application/json",
            },
        }

        for _ in range(max_attempts):
            exclude = tried_ids if len(tried_ids) < len(pool.profiles) else set()
            profile = pool.acquire(exclude_ids=exclude, max_wait_sec=90.0)
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
                f"?key={profile.api_key}"
            )
            try:
                resp = httpx.post(url, json=body, timeout=120.0)
                if resp.status_code >= 400:
                    action = pool.report_http_error(profile.profile_id, resp.status_code, resp.text[:160])
                    tried_ids.add(profile.profile_id)
                    emit_progress(
                        "translate",
                        50.0,
                        f"Gemini key '{profile.label}' HTTP {resp.status_code} -> {action}; rotating safely",
                    )
                    resp.raise_for_status()
                data = resp.json()
                pool.report_success(profile.profile_id)
                candidates = data.get("candidates") or []
                parts = candidates[0]["content"]["parts"] if candidates else []
                return "".join(str(p.get("text", "")) for p in parts)
            except Exception as err:
                last_error = err
                tried_ids.add(profile.profile_id)

        raise RuntimeError(f"Gemini pool failed after {max_attempts} attempt(s): {last_error}")

    # OpenAI / Groq / OpenAI-compatible endpoint
    if provider == "groq":
        api_key = os.environ.get("GROQ_API_KEY", "").strip()
        base_url = "https://api.groq.com/openai/v1"
        if model.startswith("gemini"):
            model = "llama-3.3-70b-versatile"
    else:
        api_key = os.environ.get("OPENAI_API_KEY", "").strip()
        base_url = os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
        if model.startswith("gemini"):
            model = "gpt-4o-mini"

    if not api_key:
        raise RuntimeError(f"API key missing for LLM provider '{provider}'. Check .env.")

    resp = httpx.post(
        f"{base_url}/chat/completions",
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        json={
            "model": model,
            "temperature": temperature,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        },
        timeout=120.0,
    )
    resp.raise_for_status()
    data = resp.json()
    return str(data["choices"][0]["message"]["content"])


def chunk_list(items: List[Any], size: int) -> List[List[Any]]:
    """Split a list into fixed-size chunks."""
    step = max(1, size)
    return [items[i : i + step] for i in range(0, len(items), step)]


def translate_items_with_gate(
    items: List[SubtitleItem],
    glossary: Dict[str, Any],
    translate_cfg: Dict[str, Any],
    llm_callable: Optional[Callable[[str, str, Dict[str, Any]], str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Translate subtitle items in parallel chunks and enforce the 4-layer Khmer Gate + repair loop."""
    invoke_llm = llm_callable or call_llm_api
    chunk_size = int(translate_cfg.get("chunk_size", 25))
    max_workers = int(translate_cfg.get("max_workers", 4))
    repair_batch_size = min(10, int(translate_cfg.get("repair_batch_size", 10)))
    context_radius = int(translate_cfg.get("repair_context_lines", 2))
    max_repair_rounds = int(translate_cfg.get("max_repair_rounds", 3))

    payload = build_llm_payload(items)
    chunks = chunk_list(payload, chunk_size)
    translated_by_id: Dict[int, str] = {}
    stats: Dict[str, Any] = {
        "total_lines": len(items),
        "chunks": len(chunks),
        "tens_auto_fixes": 0,
        "repair_rounds_used": 0,
        "failed_after_repair": [],
    }

    def _translate_chunk(chunk_idx: int, chunk: List[Dict[str, Any]]) -> Tuple[int, List[Dict[str, Any]]]:
        sys_p, usr_p = build_translation_prompts(chunk, glossary)
        raw = invoke_llm(sys_p, usr_p, translate_cfg)
        parsed = parse_llm_json(raw)
        if isinstance(parsed, dict) and "lines" in parsed:
            parsed = parsed["lines"]
        if not isinstance(parsed, list):
            raise ValueError(f"Chunk {chunk_idx} returned non-list JSON")
        return chunk_idx, parsed

    emit_progress(
        "translate",
        10.0,
        f"Translating {len(items)} lines across {len(chunks)} chunks (max_workers={max_workers}, chunk_size={chunk_size})",
    )

    completed_chunks = 0
    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        futures = [pool.submit(_translate_chunk, idx, ch) for idx, ch in enumerate(chunks)]
        for fut in as_completed(futures):
            completed_chunks += 1
            try:
                _, parsed_entries = fut.result()
                for entry in parsed_entries:
                    if isinstance(entry, dict) and "id" in entry:
                        translated_by_id[int(entry["id"])] = str(entry.get("text", "")).strip()
            except Exception as err:
                emit_progress("translate", 10.0 + (completed_chunks / max(1, len(chunks))) * 60.0, f"Chunk error (will repair): {err}")
            else:
                emit_progress(
                    "translate",
                    10.0 + (completed_chunks / max(1, len(chunks))) * 60.0,
                    f"Completed translation chunk {completed_chunks}/{len(chunks)}",
                )

    # Validate every line through the 4-layer Khmer Validation Gate
    def _audit_all() -> List[int]:
        failed_ids: List[int] = []
        for it in items:
            raw_km = translated_by_id.get(it.id, "")
            res = validate_khmer_line(raw_km)
            if res.fixes_applied:
                stats["tens_auto_fixes"] += len(res.fixes_applied)
            translated_by_id[it.id] = res.fixed_text
            if not res.valid:
                failed_ids.append(it.id)
        return failed_ids

    failed_ids = _audit_all()

    # Repair loop: <= 10 lines/req + 1-2 surrounding context lines
    id_to_index = {it.id: idx for idx, it in enumerate(items)}
    for round_num in range(1, max_repair_rounds + 1):
        if not failed_ids:
            break
        stats["repair_rounds_used"] = round_num
        emit_progress(
            "translate",
            72.0 + (round_num / max_repair_rounds) * 23.0,
            f"Khmer Gate repair round {round_num}: repairing {len(failed_ids)} line(s) (<= {repair_batch_size}/req)",
        )

        for batch_ids in chunk_list(failed_ids, repair_batch_size):
            batch_payload = [{"id": items[id_to_index[lid]].id, "text": items[id_to_index[lid]].text} for lid in batch_ids]
            ctx_indices = set()
            for lid in batch_ids:
                pos = id_to_index[lid]
                for offset in range(-context_radius, context_radius + 1):
                    nb = pos + offset
                    if 0 <= nb < len(items) and items[nb].id not in batch_ids:
                        ctx_indices.add(nb)
            context_payload = [
                {
                    "id": items[i].id,
                    "source": items[i].text,
                    "khmer": translated_by_id.get(items[i].id, ""),
                }
                for i in sorted(ctx_indices)
            ]

            sys_p, usr_p = build_translation_prompts(batch_payload, glossary, repair_context=context_payload)
            try:
                raw = invoke_llm(sys_p, usr_p, translate_cfg)
                parsed = parse_llm_json(raw)
                if isinstance(parsed, dict) and "lines" in parsed:
                    parsed = parsed["lines"]
                if isinstance(parsed, list):
                    for entry in parsed:
                        if isinstance(entry, dict) and "id" in entry:
                            translated_by_id[int(entry["id"])] = str(entry.get("text", "")).strip()
            except Exception as err:
                emit_progress("translate", 85.0, f"Repair batch error: {err}")

        failed_ids = _audit_all()

    stats["failed_after_repair"] = failed_ids
    final_lines = [{"id": it.id, "text": translated_by_id.get(it.id, "")} for it in items]
    return final_lines, stats


def run_translate(
    input_srt: str | Path,
    output_srt: Optional[str | Path] = None,
    config_path: Optional[Path] = None,
    glossary_path: Optional[Path] = None,
) -> Tuple[Path, Dict[str, Any]]:
    """Translate an SRT file to Khmer with Zero-Drift timecode reconstruction."""
    cfg = load_config(config_path)
    translate_cfg = dict(cfg.get("translate", {}))
    if isinstance(cfg.get("gemini_pool"), dict):
        translate_cfg["_gemini_pool_cfg"] = cfg["gemini_pool"]
    g_path = glossary_path or resolve_project_path(
        cfg.get("project", {}).get("glossary_path", "./series_glossary.json")
    )
    glossary = load_glossary(g_path)

    src_path = Path(input_srt).resolve()
    items, timecode_map = parse_srt_file(src_path)
    if not items:
        raise ValueError(f"No subtitle entries found in {src_path}")

    out_path = Path(output_srt) if output_srt else src_path.with_name(f"{src_path.stem}.km.srt")
    translated_lines, stats = translate_items_with_gate(items, glossary, translate_cfg)

    fallback_map = {it.id: it.text for it in items}
    rebuilt_srt = rebuild_srt_zero_drift(translated_lines, timecode_map, fallback_items=fallback_map)
    write_srt_file(out_path, rebuilt_srt)
    emit_progress(
        "translate",
        100.0,
        f"Saved zero-drift Khmer SRT to {out_path.name} (auto-fixes={stats['tens_auto_fixes']})",
        output=str(out_path),
        stats=stats,
    )
    return out_path, stats


def main() -> None:
    parser = argparse.ArgumentParser(description="Step 2: Translate SRT to Khmer + Glossary + Khmer Gate")
    parser.add_argument("input_srt", help="Path to source .srt file")
    parser.add_argument("-o", "--output", help="Output Khmer .srt file path")
    parser.add_argument("-c", "--config", help="Path to config.json")
    parser.add_argument("-g", "--glossary", help="Path to series_glossary.json")
    args = parser.parse_args()

    out, stats = run_translate(
        input_srt=args.input_srt,
        output_srt=args.output,
        config_path=Path(args.config) if args.config else None,
        glossary_path=Path(args.glossary) if args.glossary else None,
    )
    print(json.dumps({"status": "ok", "srt": str(out), "stats": stats}, ensure_ascii=False))


if __name__ == "__main__":
    main()
