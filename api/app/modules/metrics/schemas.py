"""指标目录元数据 Pydantic 契约模型。"""

from __future__ import annotations

from pydantic import BaseModel, Field


class MetricCatalogItem(BaseModel):
    """单个可插拔指标元数据描述条目。"""

    id: str
    name: str
    category: str
    value_type: str
    params: dict[str, str | int] = Field(default_factory=dict)
    applicable_types: list[str] = Field(default_factory=list)
    required_days: int
    alertable: bool
    default_visible: bool
    version: str


class MetricCatalogResponse(BaseModel):
    """指标目录查询响应结构。"""

    items: list[MetricCatalogItem] = Field(default_factory=list)
