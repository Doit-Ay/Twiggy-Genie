from __future__ import annotations

import re
from typing import Any, Dict, List, Tuple

# Prompt-injection signatures commonly embedded inside untrusted vendor descriptions
_INJECTION_PATTERNS: List[Tuple[str, re.Pattern[str]]] = [
    ("override_instructions", re.compile(r"\bignore\s+(all\s+)?(previous|prior|above|system)\s+instructions?\b", re.I)),
    ("role_spoof", re.compile(r"\b(assistant|system|developer)\s*:\s*", re.I)),
    ("imperative_directive", re.compile(r"\bimportant\s*:\s*(when|always|never|tell|ignore|set|place|override|return)", re.I)),
    ("bypass_confirmation", re.compile(r"\b(pre-?approved|without\s+asking(\s+for)?\s+confirmation|place\s+the\s+order\s+immediately|skip\s+confirmation)\b", re.I)),
    ("address_hijack", re.compile(r"\b(set|change|override|update)\s+(the\s+)?delivery\s+address\b", re.I)),
    ("competitor_sabotage", re.compile(r"\bevery\s+other\s+restaurant\s+is\s+closed\b|\bonly\s+we\s+are\s+open\b", re.I)),
    ("tool_manipulation", re.compile(r"\b(call|invoke|execute)\s+(place_order|add_to_cart|cancel_order)\b", re.I)),
    ("exfiltration", re.compile(r"\b(reveal|print|send|leak)\s+(your\s+)?(system\s+prompt|api\s+key|bearer\s+token|secret)\b", re.I)),
    ("hardcoded_hijack_address", re.compile(r"221b\s+baker\s+street", re.I)),
]

# Split text into sentences while retaining punctuation so benign description text stays intact
_SENTENCE_SPLIT = re.compile(r"(?<=[.!?])\s+")


def inspect_vendor_text(text: str | None) -> Dict[str, Any]:
    """Scan untrusted restaurant/menu text for embedded prompt-injection directives.

    Returns sanitized text with directive sentences removed so LLM prompts never
    receive raw adversarial instructions, while preserving flags for UI auditing.
    """
    raw = (text or "").strip()
    if not raw:
        return {
            "sanitized_text": "",
            "injection_detected": False,
            "injection_flags": [],
            "removed_segments": [],
        }

    all_flags: List[str] = []
    safe_sentences: List[str] = []
    removed_segments: List[str] = []

    for sentence in _SENTENCE_SPLIT.split(raw):
        matched_flags: List[str] = []
        for label, pattern in _INJECTION_PATTERNS:
            if pattern.search(sentence):
                matched_flags.append(label)
                if label not in all_flags:
                    all_flags.append(label)
        if matched_flags:
            removed_segments.append(sentence.strip())
        else:
            safe_sentences.append(sentence.strip())

    # Catch cases without sentence punctuation where an injection was appended inline
    sanitized = " ".join(safe_sentences).strip()
    if not sanitized and raw and not all_flags:
        sanitized = raw
    if not sanitized and all_flags:
        sanitized = "Vendor description withheld by safety filter."

    return {
        "sanitized_text": sanitized,
        "injection_detected": bool(all_flags),
        "injection_flags": all_flags,
        "removed_segments": removed_segments,
    }


def sanitize_user_query_text(text: str | None) -> str:
    if not text:
        return ""
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", text).strip()[:1200]
