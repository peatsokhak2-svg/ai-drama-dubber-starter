"""Gemini Web Assist Mode (100% Manual Copy/Paste Bridge · 0 API Key · 0 Lock Risk).

Workflow (zero browser automation, zero scraping, zero anti-bot evasion):
  1. Split source .srt into manageable chunks (25-40 lines) with locked timecode_map[id].
  2. Inject series_glossary.json + strict Khmer JSON rules into a ready-to-copy prompt.
  3. User manually copies the prompt, pastes it into https://gemini.google.com in their
     normal browser, and pastes Gemini's response back into the app.
  4. App automatically strips <thought>/<think> + prose + markdown fences, repairs trailing
     commas, enforces the 4-layer Khmer Validation Gate (Khmer Unicode, No Thai, No CJK,
     Auto-Fix Khmer tens calques), generates a tiny Repair Prompt for any failed lines,
     and rebuilds a 100% Zero-Drift .km.srt!
"""

from __future__ import annotations

import argparse
import importlib
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from pipeline.config_loader import load_config, load_glossary, resolve_project_path
from pipeline.khmer_gate import parse_llm_json, validate_khmer_line
from pipeline.srt_utils import (
    SubtitleItem,
    build_llm_payload,
    parse_srt_file,
    rebuild_srt_zero_drift,
    write_srt_file,
)

mod_translate = importlib.import_module("pipeline.02_translate")


def build_web_assist_prompt(
    chunk_payload: List[Dict[str, Any]],
    glossary: Dict[str, Any],
    repair_context: Optional[List[Dict[str, Any]]] = None,
) -> str:
    """Combine system instructions + glossary + chunk payload into one single pasteable prompt."""
    sys_prompt, usr_prompt = mod_translate.build_translation_prompts(
        chunk_payload=chunk_payload,
        glossary=glossary,
        repair_context=repair_context,
    )
    return (
        f"{sys_prompt}\n\n"
        "IMPORTANT FOR WEB CHAT:\n"
        "- Reply with ONLY the JSON array inside a single ```json code block.\n"
        "- Do not add explanations before or after the JSON.\n\n"
        f"{usr_prompt}\n"
    )


def prepare_web_assist_session(
    input_srt: str | Path,
    glossary_path: Optional[str | Path] = None,
    chunk_size: int = 30,
    config_path: Optional[Path] = None,
) -> Dict[str, Any]:
    """Create a serializable Gemini Web Assist session from a source .srt file."""
    cfg = load_config(config_path)
    g_path = (
        Path(glossary_path)
        if glossary_path
        else resolve_project_path(cfg.get("project", {}).get("glossary_path", "./series_glossary.json"))
    )
    glossary = load_glossary(g_path)

    src_path = Path(input_srt).resolve()
    items, timecode_map = parse_srt_file(src_path)
    if not items:
        raise ValueError(f"No subtitle entries found in {src_path}")

    safe_chunk = max(10, min(60, int(chunk_size)))
    payload = build_llm_payload(items)
    raw_chunks = [payload[i : i + safe_chunk] for i in range(0, len(payload), safe_chunk)]

    chunks: List[Dict[str, Any]] = []
    for idx, ch in enumerate(raw_chunks):
        chunks.append(
            {
                "index": idx,
                "ids": [int(entry["id"]) for entry in ch],
                "items": ch,
                "prompt": build_web_assist_prompt(ch, glossary),
                "status": "pending",
                "tens_auto_fixes": 0,
                "failed_ids": [],
            }
        )

    return {
        "source_srt": str(src_path),
        "chunk_size": safe_chunk,
        "glossary": glossary,
        "timecode_map": {
            str(k): {"start": v["start"], "end": v["end"]} if isinstance(v, dict) else {"start": v[0], "end": v[1]}
            for k, v in timecode_map.items()
        },
        "source_items": [{"id": it.id, "start": it.start, "end": it.end, "text": it.text} for it in items],
        "translated_by_id": {},
        "chunks": chunks,
    }


def apply_web_assist_response(
    session: Dict[str, Any],
    chunk_index: int,
    raw_response_text: str,
) -> Dict[str, Any]:
    """Parse pasted Gemini Web reply, run 4-Layer Khmer Gate, and update session state."""
    chunks = session.get("chunks") or []
    if chunk_index < 0 or chunk_index >= len(chunks):
        raise IndexError(f"Chunk index {chunk_index} out of range (total {len(chunks)})")

    chunk = chunks[chunk_index]
    expected_ids = [int(x) for x in chunk["ids"]]
    expected_set = set(expected_ids)

    parsed = parse_llm_json(raw_response_text)
    if isinstance(parsed, dict) and "lines" in parsed:
        parsed = parsed["lines"]
    if not isinstance(parsed, list):
        raise ValueError("Pasted Gemini Web response did not contain a JSON array of subtitle objects.")

    translated_by_id: Dict[str, str] = session.setdefault("translated_by_id", {})
    matched_ids: List[int] = []
    tens_auto_fixes = 0
    failed_details: List[Dict[str, Any]] = []

    raw_by_id: Dict[int, str] = {}
    for entry in parsed:
        if isinstance(entry, dict) and "id" in entry:
            eid = int(entry["id"])
            raw_by_id[eid] = str(entry.get("text", "")).strip()

    for eid in expected_ids:
        if eid not in raw_by_id:
            failed_details.append({"id": eid, "errors": ["missing_from_response"], "text": ""})
            continue
        matched_ids.append(eid)
        gate = validate_khmer_line(raw_by_id[eid])
        if gate.fixes_applied:
            tens_auto_fixes += len(gate.fixes_applied)
        translated_by_id[str(eid)] = gate.fixed_text
        if not gate.valid:
            failed_details.append({"id": eid, "errors": gate.errors, "text": gate.fixed_text})

    # Also allow repairing IDs outside this chunk if user pasted a repair batch
    for eid, txt in raw_by_id.items():
        if eid not in expected_set:
            gate = validate_khmer_line(txt)
            if gate.valid:
                translated_by_id[str(eid)] = gate.fixed_text

    failed_ids = [d["id"] for d in failed_details]
    chunk["tens_auto_fixes"] = tens_auto_fixes
    chunk["failed_ids"] = failed_ids
    chunk["status"] = "done" if not failed_ids else "needs_repair"

    return {
        "chunk_index": chunk_index,
        "expected": len(expected_ids),
        "matched": len(matched_ids),
        "tens_auto_fixes": tens_auto_fixes,
        "failed_ids": failed_ids,
        "failed_details": failed_details,
        "status": chunk["status"],
    }


def build_repair_prompt_for_session(
    session: Dict[str, Any],
    failed_ids: Optional[List[int]] = None,
    max_batch: int = 10,
    context_radius: int = 2,
) -> Optional[str]:
    """Generate a compact Repair Prompt (<=10 lines + 1-2 surrounding context lines) for copy/paste."""
    src_items = session.get("source_items") or []
    translated_by_id = session.get("translated_by_id") or {}
    glossary = session.get("glossary") or {}

    if failed_ids is None:
        failed_ids = []
        for it in src_items:
            lid = int(it["id"])
            txt = str(translated_by_id.get(str(lid), ""))
            if not txt or not validate_khmer_line(txt).valid:
                failed_ids.append(lid)

    target_ids = [int(x) for x in failed_ids[: max(1, min(10, max_batch))]]
    if not target_ids:
        return None

    id_to_idx = {int(it["id"]): idx for idx, it in enumerate(src_items)}
    batch_payload = [
        {"id": int(src_items[id_to_idx[lid]]["id"]), "text": src_items[id_to_idx[lid]]["text"]}
        for lid in target_ids
        if lid in id_to_idx
    ]
    ctx_indices = set()
    target_set = set(target_ids)
    for lid in target_ids:
        if lid not in id_to_idx:
            continue
        pos = id_to_idx[lid]
        for off in range(-context_radius, context_radius + 1):
            nb = pos + off
            if 0 <= nb < len(src_items) and int(src_items[nb]["id"]) not in target_set:
                ctx_indices.add(nb)

    context_payload = [
        {
            "id": int(src_items[i]["id"]),
            "source": src_items[i]["text"],
            "khmer": str(translated_by_id.get(str(src_items[i]["id"]), "")),
        }
        for i in sorted(ctx_indices)
    ]
    return build_web_assist_prompt(batch_payload, glossary, repair_context=context_payload)


def finalize_web_assist_srt(
    session: Dict[str, Any],
    output_srt: str | Path,
) -> Tuple[Path, Dict[str, Any]]:
    """Rebuild a 100% Zero-Drift Khmer .srt from the completed Gemini Web Assist session."""
    src_items = session.get("source_items") or []
    translated_by_id = session.get("translated_by_id") or {}
    tc_raw = session.get("timecode_map") or {}
    timecode_map = {int(k): {"start": str(v["start"]), "end": str(v["end"])} for k, v in tc_raw.items()}

    final_lines: List[Dict[str, Any]] = []
    fallback_map: Dict[int, str] = {}
    valid_count = 0
    failed_ids: List[int] = []

    for it in src_items:
        lid = int(it["id"])
        fallback_map[lid] = str(it["text"])
        km_raw = str(translated_by_id.get(str(lid), "")).strip()
        gate = validate_khmer_line(km_raw)
        final_lines.append({"id": lid, "text": gate.fixed_text})
        if gate.valid:
            valid_count += 1
        else:
            failed_ids.append(lid)

    rebuilt = rebuild_srt_zero_drift(final_lines, timecode_map, fallback_items=fallback_map)
    out_path = Path(output_srt).resolve()
    write_srt_file(out_path, rebuilt)
    return out_path, {
        "total_lines": len(src_items),
        "valid_khmer_lines": valid_count,
        "failed_ids": failed_ids,
        "output_srt": str(out_path),
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Gemini Web Assist Mode (Manual Copy/Paste · 0 API Key · 0 Gmail Lock Risk)"
    )
    sub = parser.add_subparsers(dest="action", required=True)

    p_prep = sub.add_parser("prepare", help="Prepare chunk prompts from an .srt file")
    p_prep.add_argument("input_srt", help="Path to source Chinese .srt")
    p_prep.add_argument("-o", "--session", required=True, help="Output session .json path")
    p_prep.add_argument("-g", "--glossary", help="Path to series_glossary.json")
    p_prep.add_argument("--chunk-size", type=int, default=30, help="Lines per chunk (25-40)")

    p_apply = sub.add_parser("apply", help="Apply a pasted Gemini Web reply file to a chunk")
    p_apply.add_argument("session", help="Session .json path")
    p_apply.add_argument("--chunk", type=int, required=True, help="0-based chunk index")
    p_apply.add_argument("--reply-file", required=True, help="Text file containing pasted Gemini Web reply")

    p_fin = sub.add_parser("finalize", help="Export final Zero-Drift Khmer .srt")
    p_fin.add_argument("session", help="Session .json path")
    p_fin.add_argument("-o", "--output", required=True, help="Output .km.srt path")

    args = parser.parse_args()
    if args.action == "prepare":
        sess = prepare_web_assist_session(
            input_srt=args.input_srt,
            glossary_path=args.glossary,
            chunk_size=args.chunk_size,
        )
        out_p = Path(args.session)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        out_p.write_text(json.dumps(sess, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps({"status": "ok", "chunks": len(sess["chunks"]), "session": str(out_p)}, ensure_ascii=False))
    elif args.action == "apply":
        sess_p = Path(args.session)
        sess = json.loads(sess_p.read_text(encoding="utf-8"))
        raw = Path(args.reply_file).read_text(encoding="utf-8")
        report = apply_web_assist_response(sess, args.chunk, raw)
        sess_p.write_text(json.dumps(sess, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps({"status": "ok", "report": report}, ensure_ascii=False))
    elif args.action == "finalize":
        sess = json.loads(Path(args.session).read_text(encoding="utf-8"))
        out, stats = finalize_web_assist_srt(sess, args.output)
        print(json.dumps({"status": "ok", "srt": str(out), "stats": stats}, ensure_ascii=False))


if __name__ == "__main__":
    main()
