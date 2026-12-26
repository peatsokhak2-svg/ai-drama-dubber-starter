"""Strict 4-Layer Khmer Validation Gate & LLM JSON Cleanup Utilities (Step 2B).

4 Validation Layers:
  1. មានអក្សរខ្មែរ Unicode (U+1780-17FF)  — Must contain Khmer Unicode characters
  2. ហាមអក្សរថៃដាច់ខាត (U+0E00-0E7F)    — Strictly forbid Thai Unicode characters
  3. គ្មានចិនសេសសល់ (U+4E00-9FFF)       — No leftover CJK / Chinese characters
  4. កែលេខចម្លងមាត់ (Auto-Fix)           — Auto-fix Khmer tens calques (e.g. បីសិបលាន -> សាមសិបលាន)

Also strips <thought>...</thought> / <think>...</think> reasoning tags and fixes
trailing commas before parsing LLM JSON responses.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any, List, Tuple

KHMER_RE = re.compile(r"[\u1780-\u17FF]")
THAI_RE = re.compile(r"[\u0E00-\u0E7F]")
CJK_RE = re.compile(r"[\u4E00-\u9FFF]")

THOUGHT_TAG_RE = re.compile(r"<(?:thought|think)>.*?</(?:thought|think)>", re.DOTALL | re.IGNORECASE)
CODE_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE | re.MULTILINE)
TRAILING_COMMA_RE = re.compile(r",\s*([}\]])")

# Ordered longest-first so compound tens (e.g. ប្រាំបីសិប) are replaced before បីសិប
KHMER_TENS_CALQUE_MAP: List[Tuple[str, str]] = [
    ("ប្រាំបួនសិប", "កៅសិប"),   # 90
    ("ប្រាំបីសិប", "ប៉ែតសិប"),  # 80
    ("ប្រាំពីរសិប", "ចិតសិប"),  # 70
    ("ប្រាំមួយសិប", "ហុកសិប"),  # 60
    ("ប្រាំសិប", "ហាសិប"),      # 50
    ("បួនសិប", "សែសិប"),       # 40
    ("បីសិប", "សាមសិប"),       # 30 (e.g. 三千万: បីសិបលាន -> សាមសិបលាន)
    ("ពីរសិប", "ម្ភៃ"),         # 20
    ("មួយសិប", "ដប់"),         # 10
]


@dataclass
class ValidationResult:
    valid: bool
    fixed_text: str
    errors: List[str] = field(default_factory=list)
    fixes_applied: List[str] = field(default_factory=list)


def auto_fix_khmer_tens(text: str) -> Tuple[str, List[str]]:
    """Layer 4: Fix Chinese-to-Khmer tens calques (e.g., បីសិបលាន -> សាមសិបលាន)."""
    fixed = text
    applied: List[str] = []
    for wrong, right in KHMER_TENS_CALQUE_MAP:
        if wrong in fixed:
            fixed = fixed.replace(wrong, right)
            applied.append(f"{wrong} -> {right}")
    return fixed, applied


def validate_khmer_line(text: str) -> ValidationResult:
    """Run all 4 layers of the Strict Khmer Validation Gate on a single subtitle line."""
    cleaned = (text or "").strip()
    fixed_text, fixes = auto_fix_khmer_tens(cleaned)
    errors: List[str] = []

    # Layer 1: Must contain Khmer Unicode (U+1780-17FF)
    if not KHMER_RE.search(fixed_text):
        errors.append("missing_khmer_unicode (U+1780-17FF)")

    # Layer 2: Strictly forbid Thai characters (U+0E00-0E7F)
    if THAI_RE.search(fixed_text):
        errors.append("forbidden_thai_script (U+0E00-0E7F)")

    # Layer 3: No leftover Chinese / CJK characters (U+4E00-9FFF)
    if CJK_RE.search(fixed_text):
        errors.append("leftover_cjk_characters (U+4E00-9FFF)")

    return ValidationResult(
        valid=len(errors) == 0,
        fixed_text=fixed_text,
        errors=errors,
        fixes_applied=fixes,
    )


def clean_llm_json_text(raw_text: str) -> str:
    """Strip <thought>/<think> blocks, markdown fences, and trailing commas."""
    text = THOUGHT_TAG_RE.sub("", raw_text or "").strip()
    text = CODE_FENCE_RE.sub("", text).strip()

    # Extract outer JSON array or object if surrounded by prose
    first_bracket = text.find("[")
    last_bracket = text.rfind("]")
    first_brace = text.find("{")
    last_brace = text.rfind("}")

    if first_bracket != -1 and last_bracket != -1 and (first_brace == -1 or first_bracket < first_brace):
        text = text[first_bracket : last_bracket + 1]
    elif first_brace != -1 and last_brace != -1:
        text = text[first_brace : last_brace + 1]

    # Remove trailing commas before } or ]
    text = TRAILING_COMMA_RE.sub(r"\1", text)
    return text.strip()


def parse_llm_json(raw_text: str) -> Any:
    """Parse potentially noisy LLM output containing <thought>/<think> or trailing commas."""
    cleaned = clean_llm_json_text(raw_text)
    return json.loads(cleaned)
