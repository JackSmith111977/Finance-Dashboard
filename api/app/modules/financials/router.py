"""财报分析 REST API 路由定义（/api/v1/assets/{asset_id}/financials/*）。"""

from __future__ import annotations

from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Query, status

from app.core.database import DbSession
from app.modules.financials.operations_schemas import (
    DividendsResponse,
    FinancialPeersResponse,
    OperationsSyncRequest,
    OperationsSyncResponse,
    RevenueBreakdownResponse,
    RevenueCategoryLiteral,
)
from app.modules.financials.operations_service import (
    get_dividends,
    get_revenue_breakdown,
    trigger_operations_sync,
)
from app.modules.financials.peers_service import get_financial_peers
from app.modules.financials.schemas import (
    FinancialMetricsResponse,
    FinancialStatementsResponse,
    FinancialSummaryResponse,
    FinancialSyncRequest,
    FinancialSyncResponse,
    PeriodScopeLiteral,
    StatementTypeLiteral,
    StatementViewLiteral,
)
from app.modules.financials.service import (
    get_financial_metrics,
    get_financial_statements,
    get_financial_summary,
    trigger_financial_sync,
)

router = APIRouter(prefix="/assets", tags=["financials"])


@router.get(
    "/{asset_id}/financials/summary",
    response_model=FinancialSummaryResponse,
    summary="获取个股 30 秒财务体检、五维雷达、桑基图与双环构成摘要",
)
def read_financial_summary(
    asset_id: str,
    db: DbSession,
    period_scope: Annotated[
        Literal["TTM", "FY", "SINGLE_Q"],
        Query(description="摘要统计口径：TTM 滚动 12 月 / FY 年报 / SINGLE_Q 单季"),
    ] = "TTM",
) -> FinancialSummaryResponse:
    """获取详情页「财报分析」顶部体检与核心结构摘要。"""
    return get_financial_summary(db, asset_id, period_scope=period_scope)


@router.get(
    "/{asset_id}/financials/metrics",
    response_model=FinancialMetricsResponse,
    summary="获取多期衍生财务指标时序（支撑趋势图表与零请求年份联动）",
)
def read_financial_metrics(
    asset_id: str,
    db: DbSession,
    period_scope: Annotated[
        PeriodScopeLiteral,
        Query(description="指标观察口径：FY / SINGLE_Q / TTM / CUMULATIVE"),
    ] = "FY",
    limit: Annotated[
        int,
        Query(ge=1, le=60, description="最多返回的报告期数（按报告期升序输出最新 limit 期）"),
    ] = 20,
) -> FinancialMetricsResponse:
    """获取多期财务指标及各期附带的五维雷达、双环与桑基快照。"""
    return get_financial_metrics(db, asset_id, period_scope=period_scope, limit=limit)


@router.get(
    "/{asset_id}/financials/statements",
    response_model=FinancialStatementsResponse,
    summary="获取标准化有序的原始三表二维矩阵",
)
def read_financial_statements(
    asset_id: str,
    db: DbSession,
    statement_type: Annotated[
        StatementTypeLiteral,
        Query(description="报表类型：BALANCE_SHEET / INCOME_STATEMENT / CASH_FLOW"),
    ] = "INCOME_STATEMENT",
    view: Annotated[
        StatementViewLiteral,
        Query(description="视图口径：CUMULATIVE 原始累计 / SINGLE_Q 单季拆分（仅利润与现金流）"),
    ] = "CUMULATIVE",
    limit: Annotated[int, Query(ge=1, le=40, description="最多返回的报告期列数")] = 12,
) -> FinancialStatementsResponse:
    """获取按标准顺序分组且带同比变动的原始三表矩阵。"""
    return get_financial_statements(
        db,
        asset_id,
        statement_type=statement_type,
        view=view,
        limit=limit,
    )


@router.post(
    "/{asset_id}/financials/sync",
    response_model=FinancialSyncResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="手动触发个股财报增量同步、拉取全历史或仅本地重算",
)
def create_financial_sync_job(
    asset_id: str,
    db: DbSession,
    body: FinancialSyncRequest | None = None,
) -> FinancialSyncResponse:
    """异步触发财报同步并返回 202 Accepted。"""
    return trigger_financial_sync(db, asset_id, body or FinancialSyncRequest())


@router.get(
    "/{asset_id}/operations/revenue-breakdown",
    response_model=RevenueBreakdownResponse,
    summary="获取个股主营构成（按产品 / 行业 / 地区）及近 6 期演变序列",
)
def read_revenue_breakdown(
    asset_id: str,
    db: DbSession,
    category_type: Annotated[
        RevenueCategoryLiteral,
        Query(description="分类维度：PRODUCT / INDUSTRY / REGION"),
    ] = "PRODUCT",
    report_date: Annotated[
        date | None,
        Query(description="指定报告期（不传默认最新一期）"),
    ] = None,
) -> RevenueBreakdownResponse:
    """获取详情页「经营与分红」主营业务构成数据。"""
    return get_revenue_breakdown(
        db,
        asset_id,
        category_type=category_type,
        report_date=report_date,
    )


@router.get(
    "/{asset_id}/operations/dividends",
    response_model=DividendsResponse,
    summary="获取个股分红送配或 ETF 现金分红时间轴与最新 TTM 股息率",
)
def read_dividends(
    asset_id: str,
    db: DbSession,
    limit: Annotated[
        int,
        Query(ge=1, le=100, description="最多返回的分红事件条数"),
    ] = 30,
) -> DividendsResponse:
    """获取详情页「经营与分红」历史分红与股息率数据。"""
    return get_dividends(db, asset_id, limit=limit)


@router.post(
    "/{asset_id}/operations/sync",
    response_model=OperationsSyncResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="手动触发主营构成与/或分红送配后台同步",
)
def create_operations_sync_job(
    asset_id: str,
    db: DbSession,
    body: OperationsSyncRequest | None = None,
) -> OperationsSyncResponse:
    """异步触发经营与分红同步并返回 202 Accepted。"""
    return trigger_operations_sync(db, asset_id, body or OperationsSyncRequest())


@router.get(
    "/{asset_id}/financials/peers",
    response_model=FinancialPeersResponse,
    summary="获取同业财务横向对比（默认库内同行或手动指定最多 4 只对标股）",
)
def read_financial_peers(
    asset_id: str,
    db: DbSession,
    peer_asset_ids: Annotated[
        str | None,
        Query(description="逗号分隔的对标股 asset_id（最多 4 只）"),
    ] = None,
    period_scope: Annotated[
        Literal["TTM", "FY", "SINGLE_Q"],
        Query(description="对比财务口径：TTM / FY / SINGLE_Q"),
    ] = "TTM",
) -> FinancialPeersResponse:
    """获取详情页「同业横向对比」核心指标与就绪状态。"""
    return get_financial_peers(
        db,
        asset_id,
        peer_asset_ids=peer_asset_ids,
        period_scope=period_scope,
    )
