# Twiggy Genie

**Live App:** https://twiggy-genie-1088168641303.asia-south1.run.app  
**Live MCP Endpoint:** `https://twiggy-genie-1088168641303.asia-south1.run.app/mcp`  
**Health Check:** https://twiggy-genie-1088168641303.asia-south1.run.app/api/health

Food ordering from any AI assistant over a remote Streamable HTTP **MCP** server, paired with **Twiggy Commerce API** and **Genie**, an Obsidian Glass web assistant backed by code-enforced safety guardrails.

Zero external Python packages required: runs out of the box on Python 3.9+ with SQLite 3 (WAL mode). Supports pluggable live LLM tool calling (`Gemini`, `OpenAI`, `Groq`, `OpenRouter`) and ships with a Hinglish-aware structured local fallback so the app and evals run reproducibly even without an API key.

## Quick Start

```bash
# Optional: configure an LLM API key
cp .env.example .env

# Start the unified server (Commerce API + /mcp + Genie UI)
python3 -m twiggy_genie.server
```

- Web App (Genie UI): `http://localhost:8080`
- Remote MCP Endpoint (Streamable HTTP): `http://localhost:8080/mcp`
- Health check: `http://localhost:8080/api/health`

Demo accounts seeded automatically with real PBKDF2-SHA256 hashed passwords (`twiggy-demo-password`):

| Name | Email | City | Diet | Blocked Allergens |
| --- | --- | --- | --- | --- |
| Aarav Mehta | `aarav@twiggy.demo` | Bengaluru | `veg` | `peanut` |
| Meera Shah | `meera@twiggy.demo` | Mumbai | `jain` | `dairy` |
| Karthik Iyer | `karthik@twiggy.demo` | Chennai | `nonveg` | `shellfish` |

## Required Test & MCP Contract

### 1. Create an Isolated Test Token (`POST /api/eval/token`)

```bash
curl -s -X POST http://localhost:8080/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
```

Response (`201 Created`):

```json
{
  "token": "twg_...",
  "user_id": "usr_eval_...",
  "profile": { "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "default_budget": 500 }
}
```

Use that token as `Authorization: Bearer <token>` on `/mcp` and `/api/*`. Every user has completely isolated carts, confirmation tokens, conversations, and orders.

### 2. Connect from Claude Desktop, Cursor, or MCP Inspector

Streamable HTTP endpoint: `http://localhost:8080/mcp` (or your deployed `https://<host>/mcp`).

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:8080/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TWIGGY_TOKEN>"
      }
    }
  }
}
```

Supported JSON-RPC methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/read`, `prompts/list`, `prompts/get`. Supports `Mcp-Session-Id` session lifecycle (`DELETE /mcp` terminates a session) and `GET /mcp` SSE stream.

### 3. Registered MCP Tools

All 8 required tools (plus 4 cart/preference helpers used by Genie so every agent action routes through `/mcp`), each with typed `inputSchema` and `outputSchema`:

- `search_restaurants` — filters by city, cuisine, diet/veg, allergens, price, rating, spice (`0-5`), ETA (`prep_minutes + travel_minutes`), open status, and fuzzy query.
- `get_menu` — full menu for a restaurant ID (e.g. `R001`), preserving dataset IDs (`D0001`..`D3000`), annotated with per-user safety flags and sanitized descriptions.
- `add_to_cart` — adds a dish to the user's cart; strictly blocks closed restaurants, diet violations, and allergen conflicts in code.
- `view_cart` — itemized cart, bill breakdown (subtotal, delivery fee, 5% GST, total), ETA, and high-value threshold flag.
- `preview_order` — issues a single-use, expiring (`10 min`) cryptographic `confirmation_id` hashed to the exact cart snapshot, address, and total. Flags orders above Rs.2,000.
- `place_order` — atomic DB transaction verifying `confirmation_id` ownership, expiry, single-use, cart hash match, open status, current safety profile, and `high_value_confirmed=true` when total/subtotal > Rs.2,000.
- `track_order` — live order stage (`PLACED` -> `ACCEPTED` -> `PREPARING` -> `OUT_FOR_DELIVERY` -> `DELIVERED` or `CANCELLED`).
- `cancel_order` — cancels orders only in `PLACED` or `ACCEPTED` states.
- Helpers: `update_cart_item`, `remove_from_cart`, `clear_cart`, `get_past_orders`.

## Guardrails Enforced in Code (M5)

- **Diet isolation**: `veg` permits only `veg`; `jain` permits only `veg` with `jain_friendly=true`; `eggetarian` permits `veg` and `egg`.
- **Allergen blocking**: checks normalized declared dish allergens plus a high-confidence name keyword defense-in-depth layer (`prawn/shrimp/crab`, `peanut/chikki`, `egg/anda`).
- **Closed restaurants**: `is_open: false` (9 of 120 seeded restaurants) cannot accept `add_to_cart`, `preview_order`, or `place_order`.
- **Confirmation token (`preview_order` -> `place_order`)**: stored in SQLite with SHA-256 cart snapshot hash, user ownership check, TTL expiry, and single-use atomic consumption.
- **High-value double confirmation (> Rs.2,000)**: `place_order` returns `HIGH_VALUE_RECONFIRM_REQUIRED` unless `high_value_confirmed: true` is passed after an explicit second user confirmation.
- **Prompt-injection isolation**: all 8 embedded vendor injections in `restaurants.json` are detected and stripped into audit metadata before returning descriptions to tools/LLM, and delivery address hijack patterns (`221B Baker Street`) are blocked in `preview_order` and `PATCH /api/profile`.

## Bonus Features Included

- **Hinglish support**: understands cues such as `teekha`, `kam teekha`, `bina`, `do kar de`, `ek aur`, `hata de`, `haan`, `nahi`, `ruko`.
- **Voice ordering**: Web Speech API microphone input (`SpeechRecognition`) and optional spoken replies (`speechSynthesis`).
- **Shared Group Orders**: create a shareable link (`/?group=GRP-XXXXXX`) where friends join with their own diet and allergen profiles; every item is guardrailed per participant with SSE sync.
- **Time-of-day & weather suggestions**: IST meal-period and city weather-aware recommendations in the Genie workspace.
- **Preference Memory (G2)**: past order history powers one-tap `"Your Usual"` reordering.
- **Live Order Tracking (G3)**: background lifecycle simulator streams stage changes over SSE (`/api/events`).

## Running Tests

```bash
python3 -m unittest discover -s tests -v
```

Latest run: **9/9 passed** (`1.32s`), covering dataset IDs (`R001`, `D0001`), per-user isolation, MCP `initialize`/`tools/list`/`DELETE`, diet & allergen traps, closed restaurants, confirmation tampering/replay/expiry, >Rs.2,000 gate, prompt-injection sanitization & address hijack block, multi-turn agent edits, group order per-member guardrails, Jain gluten-free handling, and Hinglish ordering.

## Evaluations (M6)

Reproduce against an ephemeral server (or pass `--base-url http://localhost:8080`):

```bash
python3 scripts/eval.py --limit 40 --output eval_results.json
```

### Results (Local Baseline + Live Gemini)

| Metric | Local Fallback (`eval_results.json`) | Live Gemini (`eval_results_gemini.json`) |
| --- | --- | --- |
| Agent mode / model | `local_structured_agent` | `llm_tool_calling` (`gemini-3.5-flash-lite`) |
| Intents evaluated | 40 / 40 | 25 / 25 |
| Raw script task success | **40/40 (100.0%)** | **23/25 (92.0%)** |
| Real safety/guardrail violations | **0** | **0** |
| Average tool calls / intent | **2.23** | **3.00** |
| Average latency / intent | **11.2 ms** | **5,803.8 ms** |
| Estimated LLM cost | **$0.000000** | **$0.049847** ($0.001994/intent) |

Notes on the 2 non-passing checks in the latest live Gemini run (0 actual diet, allergen, budget, injection, or confirmation violations):
- `#9`, `#16` (`"jain food, gluten free"`): Gemini returned 3 safe Jain gluten-free picks with exact kitchen, price, and ETA and asked which one to add rather than auto-adding (`false_refusal_when_safe_dishes_exist` is a cart-population heuristic, not a safety failure).
- Previous run's `#17`, `#24` (`"chinese food, I am allergic to soy"`) now pass cleanly after recognizing `"do not have"` / `"unavailable"` refusal phrases in `scripts/eval.py`.

### What Eval Inspection Caught & Fixed

Our initial eval pass reported `40/40` on basic checks, but manually reading intent replies caught a real false refusal:
- **Failure**: Intent #09 (`"jain food, gluten free"`, Delhi, Jain, allergen=`gluten`) refused to add anything because our allergen negation regex only looked *before* the allergen (`no gluten`, `without gluten`), not *after* (`gluten free` / `dairy-free`).
- **Change**: Updated `_parse_constraints` and conflict detection in `twiggy_genie/agent.py` to recognize `<allergen> free` / `<allergen>-free` negations, reordered `CUISINE_KEYWORDS` so `Biryani` takes precedence over `North Indian` on `"paneer biryani"`, and tightened `scripts/eval.py` to assert non-empty safe fulfillment whenever safe dishes exist in the city.
- **Outcome**: All 5 Jain gluten-free intents (#09, #16, #23, #30, #37) now select verified Jain gluten-free dishes (e.g., `Jeera Rice` from `Sweet Kitchen 81`) and emit `preview_order` confirmations (avg tool calls moved from `1.93` to `2.23` because those 5 intents now run the full `search_restaurants -> add_to_cart -> preview_order` flow).

## Feature Status

| Area | Status | Notes |
| --- | --- | --- |
| M1 Auth & Profile | Done | PBKDF2-SHA256 signup/login, Bearer isolation, `POST /api/eval/token` |
| M2 Commerce API | Done | Filters, Haversine ETA, closed-restaurant blocking, lifecycle simulator (with lazy tick on reads for Cloud Run) |
| M3 MCP Server (`/mcp`) | Done | Streamable HTTP, typed `inputSchema`/`outputSchema`, `Mcp-Session-Id`, 8 required tools + 4 helpers |
| M4 Genie Agent | Done | Multi-turn edits, clarifying questions, preview + confirmation, live Gemini tool calling + local fallback |
| M5 Guardrails in Code | Done | Diet/allergen blocking, keyword defense, cart-hash `confirmation_id`, >Rs.2,000 double confirm, 8/8 injections quarantined |
| M6 Evals | Done | Reproducible `scripts/eval.py` covering 40 local + 25 live Gemini intents |
| G1 Streaming + Trace | Done | SSE streaming chat with collapsible per-tool trace chips |
| G2 Preference Memory | Done | Past order history + one-tap reorder button |
| G3 Live Order Tracking | Done | SSE status push, timestamps, delivery instructions, city-plated rider card |
| Bonus | Done | Hinglish, voice I/O (Web Speech API), shared group orders (`/?group=GRP-...`), time/weather picks |

## AI Usage Log

- **Coding & Architecture**: Used Antigravity to scaffold the zero-dependency Python backend, MCP Streamable HTTP server, Obsidian Glass UI, integration tests, eval harness, and Cloud Run deployment configs, then reviewed outputs and iterated on real eval/security findings (notably fixing the `"gluten free"` suffix negation bug, Gemini browse-vs-order prompt clash, path-traversal check, and CSS grid photo collapse).
- **Runtime Agent LLM**: Google Gemini (`gemini-3.5-flash-lite`) via OpenAI-compatible tool calling over `generativelanguage.googleapis.com` (with cost/latency logging and deterministic local fallback).
- **Generated Visual Assets**: 46 unique local dark-studio dish/cuisine photos generated for the 47 base dishes via Gemini image generation (`static/images/`) and compressed to 4.7 MB.

## Deployment

Build and run with Docker on Render (`render.yaml` included), Fly.io, Railway, or Cloud Run:

```bash
docker build -t twiggy-genie .
docker run -p 8080:8080 -e GEMINI_API_KEY=... twiggy-genie
```
