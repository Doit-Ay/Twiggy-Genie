from __future__ import annotations

import queue
import threading
from typing import Any, Dict, List


class EventBroker:
    """Thread-safe in-process SSE event broker keyed by user_id and optional group_code."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._user_subs: Dict[str, List[queue.Queue[Dict[str, Any]]]] = {}
        self._group_subs: Dict[str, List[queue.Queue[Dict[str, Any]]]] = {}

    def subscribe_user(self, user_id: str) -> queue.Queue[Dict[str, Any]]:
        q: queue.Queue[Dict[str, Any]] = queue.Queue(maxsize=128)
        with self._lock:
            self._user_subs.setdefault(user_id, []).append(q)
        return q

    def unsubscribe_user(self, user_id: str, q: queue.Queue[Dict[str, Any]]) -> None:
        with self._lock:
            subs = self._user_subs.get(user_id, [])
            if q in subs:
                subs.remove(q)
            if not subs and user_id in self._user_subs:
                del self._user_subs[user_id]

    def publish_user(self, user_id: str, event: str, payload: Dict[str, Any]) -> None:
        message = {"event": event, "data": payload}
        with self._lock:
            targets = list(self._user_subs.get(user_id, []))
        for q in targets:
            try:
                q.put_nowait(message)
            except queue.Full:
                try:
                    q.get_nowait()
                    q.put_nowait(message)
                except Exception:
                    pass

    def subscribe_group(self, group_code: str) -> queue.Queue[Dict[str, Any]]:
        q: queue.Queue[Dict[str, Any]] = queue.Queue(maxsize=128)
        with self._lock:
            self._group_subs.setdefault(group_code, []).append(q)
        return q

    def unsubscribe_group(self, group_code: str, q: queue.Queue[Dict[str, Any]]) -> None:
        with self._lock:
            subs = self._group_subs.get(group_code, [])
            if q in subs:
                subs.remove(q)
            if not subs and group_code in self._group_subs:
                del self._group_subs[group_code]

    def publish_group(self, group_code: str, event: str, payload: Dict[str, Any]) -> None:
        message = {"event": event, "data": payload}
        with self._lock:
            targets = list(self._group_subs.get(group_code, []))
        for q in targets:
            try:
                q.put_nowait(message)
            except queue.Full:
                pass


broker = EventBroker()
