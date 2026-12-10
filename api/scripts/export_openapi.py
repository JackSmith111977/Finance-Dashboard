"""离线导出 FastAPI OpenAPI 3.x 契约文件至 api/openapi.json。"""

from __future__ import annotations

import json
import sys
from pathlib import Path

API_ROOT = Path(__file__).resolve().parent.parent
if str(API_ROOT) not in sys.path:
    sys.path.insert(0, str(API_ROOT))

from app.main import create_app  # noqa: E402


def main() -> None:
    """生成标准化格式化的 openapi.json 并写入 api 根目录。"""
    app = create_app()
    schema = app.openapi()
    output_path = API_ROOT / "openapi.json"
    output_path.write_text(
        json.dumps(schema, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"已导出 {len(schema.get('paths', {}))} 个 API 路径至 {output_path}")


if __name__ == "__main__":
    main()
