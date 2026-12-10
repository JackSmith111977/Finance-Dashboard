"""零 Socket 纯内存 ASGI 测试驱动器。

用于在受限沙箱（禁用回环 socketpair 创建）下同步执行 FastAPI 中间件与异常处理链路测试。
"""

import json
from dataclasses import dataclass
from typing import Any

from starlette.datastructures import Headers
from starlette.types import ASGIApp, Message, Scope


@dataclass
class AsgiResponse:
    """纯内存 ASGI 调用捕获的 HTTP 响应对象。"""

    status_code: int
    headers: Headers
    content: bytes

    @property
    def text(self) -> str:
        """按 UTF-8 解码响应正文文本。"""
        return self.content.decode("utf-8", errors="replace")

    def json(self) -> Any:
        """将响应正文解析为 JSON 对象。"""
        return json.loads(self.content.decode("utf-8"))


def asgi_request(
    app: ASGIApp,
    method: str,
    path: str,
    *,
    headers: dict[str, str] | None = None,
    body: bytes = b"",
    raise_app_exceptions: bool = False,
) -> AsgiResponse:
    """同步步进纯内存 ASGI 协程（不创建任何事件循环或 Socket）。"""
    raw_headers: list[tuple[bytes, bytes]] = [
        (key.lower().encode("latin-1"), val.encode("latin-1"))
        for key, val in (headers or {}).items()
    ]
    scope: Scope = {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "method": method.upper(),
        "scheme": "http",
        "path": path,
        "raw_path": path.encode("ascii"),
        "query_string": b"",
        "headers": raw_headers,
        "client": ("127.0.0.1", 0),
        "server": ("testserver", 80),
    }

    body_sent = False
    status_code: int | None = None
    response_headers: list[tuple[bytes, bytes]] = []
    chunks: list[bytes] = []

    async def receive() -> Message:
        nonlocal body_sent
        if not body_sent:
            body_sent = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message: Message) -> None:
        nonlocal status_code, response_headers
        if message["type"] == "http.response.start":
            status_code = int(message["status"])
            response_headers = list(message.get("headers") or [])
        elif message["type"] == "http.response.body":
            chunks.append(bytes(message.get("body") or b""))

    async def _invoke() -> None:
        await app(scope, receive, send)

    coro = _invoke()
    try:
        while True:
            coro.send(None)
    except StopIteration:
        pass
    except Exception:
        if raise_app_exceptions or status_code is None:
            raise
    finally:
        coro.close()

    if status_code is None:
        raise AssertionError("ASGI 应用未发送 http.response.start 响应头")

    return AsgiResponse(
        status_code=status_code,
        headers=Headers(raw=response_headers),
        content=b"".join(chunks),
    )
