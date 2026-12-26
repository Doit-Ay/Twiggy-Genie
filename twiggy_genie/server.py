from __future__ import annotations

import json
import mimetypes
import queue
import re
import signal
import sys
import threading
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, Optional, Tuple
from urllib.parse import parse_qs, unquote, urlparse

from .agent import GenieAgent
from .commerce import CommerceError, CommerceService, OrderSimulator
from .config import HOST, PORT, PUBLIC_BASE_URL, STATIC_DIR
from .db import Database
from .events import broker
from .llm_client import LLMConfig
from .mcp_server import MCPServer, TOOL_DEFINITIONS

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")


class TwiggyApp:
    def __init__(self, db_path: Optional[Path] = None, start_simulator: bool = True) -> None:
        self.db = Database(db_path=db_path)
        self.commerce = CommerceService(self.db)
        self.mcp = MCPServer(self.commerce)
        self.agent = GenieAgent(self.commerce, self.mcp)
        self.simulator = OrderSimulator(self.commerce)
        if start_simulator:
            self.simulator.start()


def make_handler(app: TwiggyApp):
    class TwiggyHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args: Any) -> None:
            sys.stderr.write(f"[twiggy] {self.address_string()} - {format % args}\n")

        # --------------------------------------------------------------
        # Helpers
        # --------------------------------------------------------------
        def _cors_headers(self) -> None:
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header(
                "Access-Control-Allow-Headers",
                "Authorization, Content-Type, Accept, Mcp-Session-Id, Last-Event-ID",
            )
            self.send_header(
                "Access-Control-Allow-Methods",
                "GET, POST, PUT, PATCH, DELETE, OPTIONS",
            )
            self.send_header("Access-Control-Expose-Headers", "Mcp-Session-Id")

        def _send_json(self, status: int, payload: Any, extra_headers: Optional[Dict[str, str]] = None) -> None:
            raw = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self._cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            if extra_headers:
                for k, v in extra_headers.items():
                    self.send_header(k, v)
            self.end_headers()
            self.wfile.write(raw)

        def _send_empty(self, status: int, extra_headers: Optional[Dict[str, str]] = None) -> None:
            self.send_response(status)
            self._cors_headers()
            self.send_header("Content-Length", "0")
            if extra_headers:
                for k, v in extra_headers.items():
                    self.send_header(k, v)
            self.end_headers()

        def _read_json(self) -> Any:
            length_hdr = self.headers.get("Content-Length")
            if not length_hdr:
                return {}
            try:
                length = int(length_hdr)
            except ValueError:
                raise CommerceError("INVALID_REQUEST", "Invalid Content-Length.", status=400)
            if length > 2_000_000:
                raise CommerceError("PAYLOAD_TOO_LARGE", "Request body too large.", status=413)
            raw = self.rfile.read(length)
            if not raw:
                return {}
            try:
                return json.loads(raw.decode("utf-8"))
            except Exception:
                raise CommerceError("INVALID_JSON", "Malformed JSON body.", status=400)

        def _extract_bearer(self, query: Dict[str, Any]) -> Optional[str]:
            auth = self.headers.get("Authorization", "")
            if auth.lower().startswith("bearer "):
                token = auth[7:].strip()
                if token:
                    return token
            if "token" in query and query["token"]:
                return str(query["token"][0]).strip()
            return None

        def _require_user(self, query: Dict[str, Any]) -> Dict[str, Any]:
            token = self._extract_bearer(query)
            return app.commerce.authenticate_token(token)

        def _parse_url(self) -> Tuple[str, Dict[str, Any]]:
            parsed = urlparse(self.path)
            path = parsed.path.rstrip("/") or "/"
            return path, parse_qs(parsed.query)

        def _serve_static(self, req_path: str) -> None:
            if req_path == "/" or not re.search(r"\.[a-zA-Z0-9]+$", req_path):
                target = STATIC_DIR / "index.html"
            else:
                rel = unquote(req_path).lstrip("/")
                static_root = STATIC_DIR.resolve()
                target = (static_root / rel).resolve()
                if static_root not in target.parents and target != static_root:
                    self._send_json(403, {"error": True, "message": "Forbidden"})
                    return
            if not target.exists() or not target.is_file():
                target = STATIC_DIR / "index.html"
            if not target.exists():
                self._send_json(404, {"error": True, "message": "Static asset missing"})
                return
            content_type = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
            raw = target.read_bytes()
            self.send_response(200)
            self._cors_headers()
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(raw)

        def _start_sse(self) -> None:
            self.send_response(200)
            self._cors_headers()
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache, no-transform")
            self.send_header("Connection", "close")
            self.send_header("X-Accel-Buffering", "no")
            self.end_headers()

        def _write_sse(self, event: str, data: Any) -> bool:
            try:
                chunk = f"event: {event}\ndata: {json.dumps(data)}\n\n".encode("utf-8")
                self.wfile.write(chunk)
                self.wfile.flush()
                return True
            except Exception:
                return False

        # --------------------------------------------------------------
        # HTTP Methods
        # --------------------------------------------------------------
        def do_OPTIONS(self) -> None:
            self._send_empty(204)

        def do_GET(self) -> None:
            path, query = self._parse_url()
            try:
                # MCP Streamable HTTP SSE stream
                if path == "/mcp":
                    try:
                        self._require_user(query)
                    except CommerceError as exc:
                        self._send_json(401, exc.to_dict(), {"WWW-Authenticate": 'Bearer realm="twiggy-mcp"'})
                        return
                    self._start_sse()
                    self._write_sse("ready", {"server": "twiggy-genie-mcp", "status": "connected"})
                    # Send brief keepalives so clients don't hang forever on disconnect
                    for _ in range(10):
                        time.sleep(15)
                        if not self._write_sse("ping", {"ts": int(time.time())}):
                            break
                    return

                if path == "/api/health":
                    self._send_json(
                        200,
                        {
                            "status": "ok",
                            "service": "twiggy-genie",
                            "mcp_endpoint": f"{PUBLIC_BASE_URL}/mcp",
                            "llm": LLMConfig().info(),
                            "catalog": app.commerce.get_catalog_meta()["stats"],
                        },
                    )
                    return

                if path == "/api/meta":
                    meta = app.commerce.get_catalog_meta()
                    meta["llm"] = LLMConfig().info()
                    meta["mcp_endpoint"] = "/mcp"
                    meta["mcp_tools"] = [
                        {
                            "name": t["name"],
                            "title": t.get("title", t["name"]),
                            "description": t["description"],
                            "inputSchema": t["inputSchema"],
                            "outputSchema": t.get("outputSchema", {}),
                        }
                        for t in TOOL_DEFINITIONS
                    ]
                    self._send_json(200, meta)
                    return

                if path == "/api/security/audit":
                    self._send_json(200, app.commerce.list_security_audit())
                    return

                if path == "/api/auth/me":
                    user = self._require_user(query)
                    self._send_json(
                        200,
                        {
                            "user": user,
                            "preferences": app.commerce.get_user_preferences(user),
                            "cart": app.commerce.view_cart(user),
                        },
                    )
                    return

                if path == "/api/preferences":
                    user = self._require_user(query)
                    self._send_json(200, app.commerce.get_user_preferences(user))
                    return

                if path == "/api/chat/history":
                    user = self._require_user(query)
                    cid = query.get("conversation_id", [None])[0]
                    self._send_json(200, app.agent.get_history(user["id"], cid))
                    return

                if path == "/api/restaurants":
                    user = self._require_user(query)
                    def _arg(k: str) -> Optional[str]:
                        v = query.get(k)
                        return v[0] if v and v[0] != "" else None
                    excl = _arg("exclude_allergens")
                    data = app.commerce.search_restaurants(
                        user=user,
                        query=_arg("query"),
                        city=_arg("city"),
                        cuisine=_arg("cuisine"),
                        diet=_arg("diet"),
                        veg_only=(_arg("veg_only") or "").lower() == "true",
                        exclude_allergens=excl.split(",") if excl else None,
                        max_price=float(_arg("max_price")) if _arg("max_price") else None,
                        min_rating=float(_arg("min_rating")) if _arg("min_rating") else None,
                        max_eta_minutes=int(_arg("max_eta_minutes")) if _arg("max_eta_minutes") else None,
                        spice_min=int(_arg("spice_min")) if _arg("spice_min") else None,
                        spice_max=int(_arg("spice_max")) if _arg("spice_max") else None,
                        open_only=(_arg("open_only") or "").lower() == "true",
                        limit=int(_arg("limit")) if _arg("limit") else 20,
                    )
                    self._send_json(200, data)
                    return

                m_menu = re.fullmatch(r"/api/restaurants/([^/]+)/menu", path)
                if m_menu:
                    user = self._require_user(query)
                    safe_only = (query.get("safe_only", ["false"])[0]).lower() == "true"
                    include_audit = (query.get("audit", ["false"])[0]).lower() == "true"
                    data = app.commerce.get_menu(
                        user=user,
                        restaurant_id=m_menu.group(1),
                        safe_only=safe_only,
                        include_raw_audit=include_audit,
                    )
                    self._send_json(200, data)
                    return

                if path == "/api/cart":
                    user = self._require_user(query)
                    self._send_json(200, app.commerce.view_cart(user))
                    return

                if path == "/api/orders":
                    user = self._require_user(query)
                    self._send_json(200, {"orders": app.commerce.list_orders(user, limit=25)})
                    return

                m_ord = re.fullmatch(r"/api/orders/([^/]+)", path)
                if m_ord:
                    user = self._require_user(query)
                    self._send_json(200, app.commerce.track_order(user, m_ord.group(1)))
                    return

                # Group order public read (so friends can open shared link)
                m_grp = re.fullmatch(r"/api/groups/([^/]+)", path)
                if m_grp:
                    self._send_json(200, app.commerce.get_group_order(m_grp.group(1)))
                    return

                m_grp_sse = re.fullmatch(r"/api/groups/([^/]+)/events", path)
                if m_grp_sse:
                    code = m_grp_sse.group(1).upper()
                    grp = app.commerce.get_group_order(code)
                    q = broker.subscribe_group(code)
                    try:
                        self._start_sse()
                        self._write_sse("group_updated", grp)
                        while True:
                            try:
                                msg = q.get(timeout=15)
                                if not self._write_sse(msg["event"], msg["data"]):
                                    break
                            except queue.Empty:
                                if not self._write_sse("ping", {"ts": int(time.time())}):
                                    break
                    finally:
                        broker.unsubscribe_group(code, q)
                    return

                # Authenticated user SSE stream for live order tracking & cart sync
                if path == "/api/events":
                    user = self._require_user(query)
                    q = broker.subscribe_user(user["id"])
                    try:
                        self._start_sse()
                        self._write_sse(
                            "connected",
                            {
                                "user_id": user["id"],
                                "orders": app.commerce.list_orders(user, limit=5),
                            },
                        )
                        while True:
                            try:
                                msg = q.get(timeout=15)
                                if not self._write_sse(msg["event"], msg["data"]):
                                    break
                            except queue.Empty:
                                if not self._write_sse("ping", {"ts": int(time.time())}):
                                    break
                    finally:
                        broker.unsubscribe_user(user["id"], q)
                    return

                # Static SPA fallback
                self._serve_static(path)
            except CommerceError as exc:
                self._send_json(exc.status, exc.to_dict())
            except Exception as exc:
                self._send_json(500, {"error": True, "code": "INTERNAL_ERROR", "message": str(exc)})

        def do_POST(self) -> None:
            path, query = self._parse_url()
            try:
                body = self._read_json()

                # Remote MCP Streamable HTTP endpoint
                if path == "/mcp":
                    try:
                        user = self._require_user(query)
                    except CommerceError as exc:
                        self._send_json(
                            401,
                            {
                                "jsonrpc": "2.0",
                                "id": None,
                                "error": {"code": -32001, "message": exc.message},
                            },
                            {"WWW-Authenticate": 'Bearer realm="twiggy-mcp"'},
                        )
                        return
                    session_id = self.headers.get("Mcp-Session-Id")
                    status, resp_body, extra = app.mcp.handle_jsonrpc(user, body, session_id=session_id)
                    if status == 202 or resp_body is None:
                        self._send_empty(202, extra)
                        return
                    accept = self.headers.get("Accept", "")
                    if "text/event-stream" in accept and "application/json" not in accept:
                        sse_bytes = f"event: message\ndata: {json.dumps(resp_body)}\n\n".encode("utf-8")
                        self.send_response(status)
                        self._cors_headers()
                        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                        self.send_header("Content-Length", str(len(sse_bytes)))
                        for k, v in extra.items():
                            self.send_header(k, v)
                        self.end_headers()
                        self.wfile.write(sse_bytes)
                        return
                    self._send_json(status, resp_body, extra)
                    return

                # Required automated-test contract
                if path == "/api/eval/token":
                    profile = body if isinstance(body, dict) else {}
                    token_resp = app.commerce.create_eval_token(profile)
                    self._send_json(201, token_resp)
                    return

                # Auth routes
                if path == "/api/auth/signup":
                    resp = app.commerce.signup(
                        email=body.get("email", ""),
                        password=body.get("password", ""),
                        name=body.get("name", ""),
                        city=body.get("city", "Bengaluru"),
                        address=body.get("address", ""),
                        diet=body.get("diet", "veg"),
                        allergens=body.get("allergens", []),
                        default_budget=body.get("default_budget", body.get("budget", 500)),
                    )
                    self._send_json(201, resp)
                    return

                if path == "/api/auth/login":
                    resp = app.commerce.login(body.get("email", ""), body.get("password", ""))
                    self._send_json(200, resp)
                    return

                if path == "/api/auth/logout":
                    token = self._extract_bearer(query)
                    if token:
                        app.commerce.logout(token)
                    self._send_json(200, {"ok": True})
                    return

                # Cart routes
                if path == "/api/cart/items":
                    user = self._require_user(query)
                    res = app.commerce.add_to_cart(
                        user=user,
                        dish_id=body.get("dish_id", ""),
                        quantity=body.get("quantity", 1),
                        replace_cart=bool(body.get("replace_cart", False)),
                        set_quantity=bool(body.get("set_quantity", False)),
                    )
                    self._send_json(200, res)
                    return

                if path == "/api/cart/clear":
                    user = self._require_user(query)
                    self._send_json(200, app.commerce.clear_cart(user))
                    return

                # Order routes
                if path == "/api/orders/preview":
                    user = self._require_user(query)
                    res = app.commerce.preview_order(
                        user,
                        delivery_address=body.get("delivery_address"),
                        delivery_instructions=body.get("delivery_instructions"),
                    )
                    self._send_json(200, res)
                    return

                if path == "/api/orders":
                    user = self._require_user(query)
                    res = app.commerce.place_order(
                        user,
                        confirmation_id=body.get("confirmation_id", ""),
                        high_value_confirmed=bool(body.get("high_value_confirmed", False)),
                    )
                    self._send_json(201, res)
                    return

                m_cancel = re.fullmatch(r"/api/orders/([^/]+)/cancel", path)
                if m_cancel:
                    user = self._require_user(query)
                    res = app.commerce.cancel_order(user, m_cancel.group(1), reason=body.get("reason", ""))
                    self._send_json(200, res)
                    return

                m_adv = re.fullmatch(r"/api/orders/([^/]+)/advance", path)
                if m_adv:
                    user = self._require_user(query)
                    res = app.commerce.advance_order_status(user, m_adv.group(1))
                    self._send_json(200, res)
                    return

                # Chat routes (unary + streaming SSE with visible MCP tool calls)
                if path == "/api/chat":
                    user = self._require_user(query)
                    res = app.agent.handle_message(
                        user=user,
                        message=body.get("message", ""),
                        conversation_id=body.get("conversation_id"),
                    )
                    self._send_json(200, res)
                    return

                if path == "/api/chat/stream":
                    user = self._require_user(query)
                    self._start_sse()

                    def _emit(evt: str, data: Dict[str, Any]) -> None:
                        self._write_sse(evt, data)

                    app.agent.handle_message(
                        user=user,
                        message=body.get("message", ""),
                        conversation_id=body.get("conversation_id"),
                        emit=_emit,
                    )
                    return

                if path == "/api/chat/reset":
                    user = self._require_user(query)
                    cid = body.get("conversation_id", "")
                    if cid:
                        app.agent.reset_conversation(user["id"], cid)
                    self._send_json(200, {"ok": True})
                    return

                # Group order routes
                if path == "/api/groups":
                    user = self._require_user(query)
                    grp = app.commerce.create_group_order(user, title=body.get("title", ""))
                    self._send_json(201, grp)
                    return

                m_gjoin = re.fullmatch(r"/api/groups/([^/]+)/join", path)
                if m_gjoin:
                    res = app.commerce.join_group_order(
                        group_code=m_gjoin.group(1),
                        name=body.get("name", ""),
                        diet=body.get("diet", "veg"),
                        allergens=body.get("allergens", []),
                    )
                    self._send_json(200, res)
                    return

                m_gitem = re.fullmatch(r"/api/groups/([^/]+)/items", path)
                if m_gitem:
                    grp = app.commerce.add_group_item(
                        group_code=m_gitem.group(1),
                        member_id=body.get("member_id", ""),
                        dish_id=body.get("dish_id", ""),
                        quantity=body.get("quantity", 1),
                    )
                    self._send_json(200, grp)
                    return

                m_gcheckout = re.fullmatch(r"/api/groups/([^/]+)/checkout", path)
                if m_gcheckout:
                    user = self._require_user(query)
                    res = app.commerce.checkout_group_order(
                        host_user=user,
                        group_code=m_gcheckout.group(1),
                        high_value_confirmed=bool(body.get("high_value_confirmed", False)),
                    )
                    self._send_json(201, res)
                    return

                self._send_json(404, {"error": True, "code": "NOT_FOUND", "message": f"Unknown route: {path}"})
            except CommerceError as exc:
                self._send_json(exc.status, exc.to_dict())
            except Exception as exc:
                self._send_json(500, {"error": True, "code": "INTERNAL_ERROR", "message": str(exc)})

        def do_PATCH(self) -> None:
            path, query = self._parse_url()
            try:
                body = self._read_json()
                if path == "/api/profile":
                    user = self._require_user(query)
                    updated = app.commerce.update_profile(user["id"], body if isinstance(body, dict) else {})
                    self._send_json(200, {"user": updated, "cart": app.commerce.view_cart(updated)})
                    return
                m_cart_item = re.fullmatch(r"/api/cart/items/([^/]+)", path)
                if m_cart_item:
                    user = self._require_user(query)
                    res = app.commerce.update_cart_item(user, m_cart_item.group(1), int(body.get("quantity", 1)))
                    self._send_json(200, res)
                    return
                self._send_json(404, {"error": True, "code": "NOT_FOUND", "message": f"Unknown route: {path}"})
            except CommerceError as exc:
                self._send_json(exc.status, exc.to_dict())
            except Exception as exc:
                self._send_json(500, {"error": True, "code": "INTERNAL_ERROR", "message": str(exc)})

        def do_PUT(self) -> None:
            self.do_PATCH()

        def do_DELETE(self) -> None:
            path, query = self._parse_url()
            try:
                if path == "/mcp":
                    user = self._require_user(query)
                    sid = self.headers.get("Mcp-Session-Id")
                    if sid:
                        app.mcp.delete_session(sid, user["id"])
                    self._send_empty(204)
                    return

                m_cart_item = re.fullmatch(r"/api/cart/items/([^/]+)", path)
                if m_cart_item:
                    user = self._require_user(query)
                    self._send_json(200, app.commerce.remove_from_cart(user, m_cart_item.group(1)))
                    return

                self._send_json(404, {"error": True, "code": "NOT_FOUND", "message": f"Unknown route: {path}"})
            except CommerceError as exc:
                self._send_json(exc.status, exc.to_dict())

    return TwiggyHandler


def create_server(host: str = HOST, port: int = PORT, db_path: Optional[Path] = None, start_simulator: bool = True) -> Tuple[ThreadingHTTPServer, TwiggyApp]:
    app = TwiggyApp(db_path=db_path, start_simulator=start_simulator)
    server = ThreadingHTTPServer((host, port), make_handler(app))
    server.daemon_threads = True
    return server, app


def main() -> None:
    server, app = create_server(HOST, PORT, start_simulator=True)
    llm_info = LLMConfig().info()
    print(f"Twiggy Genie running at http://{HOST}:{PORT}")
    print(f"MCP Streamable HTTP endpoint: http://localhost:{PORT}/mcp")
    print(f"Agent mode: {llm_info['mode']} ({llm_info['provider']} / {llm_info['model']})")

    def _shutdown(signum: int, frame: Any) -> None:
        print("\nShutting down Twiggy Genie...")
        app.simulator.stop()
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGINT, _shutdown)
    signal.signal(signal.SIGTERM, _shutdown)
    server.serve_forever()


if __name__ == "__main__":
    main()
