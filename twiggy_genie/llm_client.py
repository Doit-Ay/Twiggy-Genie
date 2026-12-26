from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from typing import Any, Dict, List, Optional, Tuple


# Estimated USD per 1M tokens (input, output) for transparent eval cost accounting
MODEL_PRICING_PER_M: Dict[str, Tuple[float, float]] = {
    "gemini-3.5-flash-lite": (0.10, 0.40),
    "gemini-3.5-flash": (0.15, 0.60),
    "gemini-3.8-flash": (0.30, 1.20),
    "gemini-flash-lite-latest": (0.10, 0.40),
    "gemini-2.0-flash": (0.10, 0.40),
    "gemini-2.5-flash": (0.15, 0.60),
    "gpt-4o-mini": (0.15, 0.60),
    "llama-3.3-70b-versatile": (0.59, 0.79),
    "local-structured": (0.0, 0.0),
}


class LLMConfig:
    def __init__(self) -> None:
        self.provider = self._detect_provider()
        self.model = self._detect_model(self.provider)
        self.api_key = self._detect_api_key(self.provider)
        self.base_url = self._detect_base_url(self.provider)

    def _detect_provider(self) -> str:
        explicit = os.environ.get("LLM_PROVIDER", "").strip().lower()
        if explicit in ("gemini", "openai", "groq", "openrouter", "local"):
            return explicit
        if os.environ.get("GEMINI_API_KEY"):
            return "gemini"
        if os.environ.get("GROQ_API_KEY"):
            return "groq"
        if os.environ.get("OPENROUTER_API_KEY"):
            return "openrouter"
        if os.environ.get("OPENAI_API_KEY"):
            return "openai"
        return "local"

    def _detect_model(self, provider: str) -> str:
        explicit = os.environ.get("LLM_MODEL", "").strip()
        if explicit:
            return explicit
        return {
            "gemini": "gemini-3.5-flash-lite",
            "openai": "gpt-4o-mini",
            "groq": "llama-3.3-70b-versatile",
            "openrouter": "google/gemini-3.5-flash-lite",
            "local": "local-structured",
        }.get(provider, "local-structured")

    def _detect_api_key(self, provider: str) -> str:
        return {
            "gemini": os.environ.get("GEMINI_API_KEY", ""),
            "openai": os.environ.get("OPENAI_API_KEY", ""),
            "groq": os.environ.get("GROQ_API_KEY", ""),
            "openrouter": os.environ.get("OPENROUTER_API_KEY", ""),
            "local": "",
        }.get(provider, "")

    def _detect_base_url(self, provider: str) -> str:
        return {
            "openai": os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1"),
            "groq": "https://api.groq.com/openai/v1",
            "openrouter": "https://openrouter.ai/api/v1",
            "gemini": "https://generativelanguage.googleapis.com/v1beta/openai",
            "local": "",
        }.get(provider, "")

    @property
    def is_live_llm(self) -> bool:
        return self.provider != "local" and bool(self.api_key)

    def info(self) -> Dict[str, Any]:
        return {
            "provider": self.provider if self.is_live_llm else "local",
            "model": self.model if self.is_live_llm else "local-structured",
            "mode": "llm_tool_calling" if self.is_live_llm else "local_structured_agent",
        }


def estimate_cost_usd(model: str, prompt_tokens: int, completion_tokens: int) -> float:
    rates = MODEL_PRICING_PER_M.get(model, (0.15, 0.60))
    return round((prompt_tokens * rates[0] + completion_tokens * rates[1]) / 1_000_000.0, 6)


def call_openai_compatible_chat(
    config: LLMConfig,
    messages: List[Dict[str, Any]],
    tools: List[Dict[str, Any]],
    timeout: int = 25,
) -> Dict[str, Any]:
    """Call Gemini/OpenAI/Groq/OpenRouter OpenAI-compatible chat completions endpoint via stdlib urllib."""
    url = f"{config.base_url.rstrip('/')}/chat/completions"
    body: Dict[str, Any] = {
        "model": config.model,
        "messages": messages,
        "temperature": 0.15,
    }
    if tools:
        body["tools"] = tools
        body["tool_choice"] = "auto"

    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {config.api_key}",
    }
    if config.provider == "openrouter":
        headers["HTTP-Referer"] = os.environ.get("PUBLIC_BASE_URL", "http://localhost:8080")
        headers["X-Title"] = "Twiggy Genie"

    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="ignore")[:400]
        raise RuntimeError(f"LLM HTTP {exc.code}: {detail}") from exc
    except Exception as exc:
        raise RuntimeError(f"LLM call failed: {exc}") from exc


def mcp_tools_to_openai_tools(mcp_tools: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    converted = []
    for t in mcp_tools:
        converted.append(
            {
                "type": "function",
                "function": {
                    "name": t["name"],
                    "description": t["description"],
                    "parameters": t["inputSchema"],
                },
            }
        )
    return converted
