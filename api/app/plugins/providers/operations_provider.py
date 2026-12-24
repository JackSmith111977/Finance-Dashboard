"""主营构成（em_f10）、个股分红（cninfo -> em_f10）与 ETF 分红（sina）多源适配器。"""

from __future__ import annotations

import importlib
import logging
import math
import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any, Literal

from app.core.logging import log_event
from app.core.resilience import BreakerRegistry, UpstreamError, breaker_registry
from app.modules.financials.canonical import parse_report_date

logger = logging.getLogger("app.providers.operations")

RevenueCategoryType = Literal["PRODUCT", "INDUSTRY", "REGION"]
DividendEventType = Literal["CASH", "BONUS", "MIXED", "ETF_CASH"]

_CATEGORY_MAP: dict[str, RevenueCategoryType] = {
    "按产品分类": "PRODUCT",
    "按行业分类": "INDUSTRY",
    "按地区分类": "REGION",
}

_ZERO = Decimal("0")
_TEN = Decimal("10")
_FOUR_DP = Decimal("0.0001")
_SIX_DP = Decimal("0.000001")


@dataclass(slots=True)
class RevenueBreakdownRecord:
    """单期单个主营构成条目的标准化 DTO。"""

    report_date: date
    category_type: RevenueCategoryType
    item_name: str
    revenue: Decimal | None = None
    cost: Decimal | None = None
    revenue_ratio: Decimal | None = None
    gross_margin: Decimal | None = None
    currency: str = "CNY"


@dataclass(slots=True)
class DividendRecord:
    """单次个股分红送配或 ETF 现金分红事件的标准化 DTO。"""

    event_type: DividendEventType
    provider: str
    report_date: date | None = None
    announce_date: date | None = None
    record_date: date | None = None
    ex_dividend_date: date | None = None
    pay_date: date | None = None
    cash_dividend_per_share: Decimal | None = None
    bonus_share_per_10: Decimal | None = None
    transfer_share_per_10: Decimal | None = None
    plan_desc: str | None = None
    currency: str = "CNY"


def _to_decimal(val: Any, *, quant: Decimal | None = None) -> Decimal | None:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, float) and (math.isnan(val) or math.isinf(val)):
        return None
    text = str(val).strip().replace(",", "")
    if not text or text.lower() in {"nan", "none", "nat", "-", "--", "null"}:
        return None
    try:
        dec = Decimal(text)
    except InvalidOperation:
        return None
    if quant is not None:
        return dec.quantize(quant, rounding=ROUND_HALF_UP)
    return dec


def _to_em_code(symbol: str, exchange: str | None) -> str:
    code = symbol.strip().zfill(6) if symbol.strip().isdigit() else symbol.strip()
    ex = (exchange or "").upper()
    if ex in {"SSE", "SH"} or code.startswith(("6", "9", "5")):
        return f"SH{code}"
    if ex in {"BSE", "BJ"} or code.startswith(("4", "8", "92")):
        return f"BJ{code}"
    return f"SZ{code}"


def _to_sina_code(symbol: str, exchange: str | None) -> str:
    code = symbol.strip().zfill(6) if symbol.strip().isdigit() else symbol.strip()
    ex = (exchange or "").upper()
    if ex in {"SSE", "SH"} or code.startswith(("6", "9", "5")):
        return f"sh{code}"
    if ex in {"BSE", "BJ"} or code.startswith(("4", "8", "92")):
        return f"bj{code}"
    return f"sz{code}"


def _clean_text(val: Any, *, max_len: int = 255) -> str | None:
    if val is None or (isinstance(val, float) and math.isnan(val)):
        return None
    s = str(val).strip()
    if not s or s.lower() in {"nan", "none", "nat", "-", "--"}:
        return None
    return s[:max_len]


def parse_cninfo_report_period(raw: Any) -> date | None:
    """将巨潮报告时间文本（如 '2024年报'/'2024三季报'/'2024中报'/'2024一季报'）转为日期。"""
    if raw is None or type(raw).__name__ == "NaTType":
        return None
    parsed = parse_report_date(raw)
    if parsed is not None:
        return parsed
    text = str(raw).strip()
    if not text or text.lower() in {"nan", "none", "nat"}:
        return None

    m = re.search(r"(\d{4})", text)
    if not m:
        return None
    year = int(m.group(1))
    if any(k in text for k in ("一季", "1季", "Q1", "q1")):
        return date(year, 3, 31)
    if any(k in text for k in ("中报", "半年", "二季", "H1", "Q2")):
        return date(year, 6, 30)
    if any(k in text for k in ("三季", "3季", "Q3", "q3")):
        return date(year, 9, 30)
    if any(k in text for k in ("年报", "年度", "全年", "FY")):
        return date(year, 12, 31)
    return None


def _classify_stock_event(
    cash_per_share: Decimal | None,
    bonus_per_10: Decimal | None,
    transfer_per_10: Decimal | None,
) -> DividendEventType | None:
    has_cash = cash_per_share is not None and cash_per_share > _ZERO
    has_share = (bonus_per_10 is not None and bonus_per_10 > _ZERO) or (
        transfer_per_10 is not None and transfer_per_10 > _ZERO
    )
    if has_cash and has_share:
        return "MIXED"
    if has_cash:
        return "CASH"
    if has_share:
        return "BONUS"
    return None


def _df_to_records(df: Any) -> list[dict[str, Any]]:
    if df is None:
        return []
    if hasattr(df, "empty") and bool(df.empty):
        return []
    if hasattr(df, "to_dict"):
        raw = df.to_dict(orient="records")
        if isinstance(raw, list):
            return [{str(k): v for k, v in r.items()} for r in raw if isinstance(r, Mapping)]
    if isinstance(df, list):
        return [{str(k): v for k, v in r.items()} for r in df if isinstance(r, Mapping)]
    return []


def normalize_revenue_breakdown_rows(rows: list[dict[str, Any]]) -> list[RevenueBreakdownRecord]:
    """将东财 stock_zygc_em 原始记录归一化为 RevenueBreakdownRecord 列表。"""
    dedup: dict[tuple[date, RevenueCategoryType, str], RevenueBreakdownRecord] = {}
    for row in rows:
        rdate = parse_report_date(row.get("报告日期") or row.get("REPORT_DATE"))
        cat_raw = _clean_text(row.get("分类类型"), max_len=32)
        category_type = _CATEGORY_MAP.get(cat_raw or "")
        item_name = _clean_text(row.get("主营构成"), max_len=128)
        if rdate is None or category_type is None or item_name is None:
            continue
        revenue = _to_decimal(row.get("主营收入"), quant=_FOUR_DP)
        cost = _to_decimal(row.get("主营成本"), quant=_FOUR_DP)
        revenue_ratio = _to_decimal(row.get("收入比例"), quant=_SIX_DP)
        gross_margin = _to_decimal(row.get("毛利率"), quant=_SIX_DP)
        # NOTE: 东财 PageAjax 比例字段正常返回 0~1 小数；若异常出现 >1.5 百分数则兜底折算
        if revenue_ratio is not None and abs(revenue_ratio) > Decimal("1.5"):
            revenue_ratio = (revenue_ratio / Decimal("100")).quantize(_SIX_DP, ROUND_HALF_UP)
        dedup[(rdate, category_type, item_name)] = RevenueBreakdownRecord(
            report_date=rdate,
            category_type=category_type,
            item_name=item_name,
            revenue=revenue,
            cost=cost,
            revenue_ratio=revenue_ratio,
            gross_margin=gross_margin,
        )
    return list(dedup.values())


def normalize_cninfo_dividend_rows(rows: list[dict[str, Any]]) -> list[DividendRecord]:
    """将巨潮 stock_dividend_cninfo 原始记录归一化为 DividendRecord 列表。"""
    records: list[DividendRecord] = []
    for row in rows:
        cash_per_10 = _to_decimal(row.get("派息比例"))
        cash_per_share = (
            (cash_per_10 / _TEN).quantize(_SIX_DP, ROUND_HALF_UP)
            if cash_per_10 is not None and cash_per_10 > _ZERO
            else None
        )
        bonus_per_10 = _to_decimal(row.get("送股比例"), quant=_FOUR_DP)
        transfer_per_10 = _to_decimal(row.get("转增比例"), quant=_FOUR_DP)
        event_type = _classify_stock_event(cash_per_share, bonus_per_10, transfer_per_10)
        if event_type is None:
            continue
        records.append(
            DividendRecord(
                event_type=event_type,
                provider="cninfo",
                report_date=parse_cninfo_report_period(row.get("报告时间")),
                announce_date=parse_report_date(row.get("实施方案公告日期")),
                record_date=parse_report_date(row.get("股权登记日")),
                ex_dividend_date=parse_report_date(row.get("除权日")),
                pay_date=parse_report_date(row.get("派息日")),
                cash_dividend_per_share=cash_per_share,
                bonus_share_per_10=bonus_per_10 if bonus_per_10 and bonus_per_10 > _ZERO else None,
                transfer_share_per_10=(
                    transfer_per_10 if transfer_per_10 and transfer_per_10 > _ZERO else None
                ),
                plan_desc=_clean_text(row.get("实施方案分红说明"), max_len=255),
            )
        )
    return records


def normalize_em_dividend_rows(rows: list[dict[str, Any]]) -> list[DividendRecord]:
    """将东财 stock_fhps_detail_em 原始记录归一化为 DividendRecord 列表。"""
    records: list[DividendRecord] = []
    for row in rows:
        progress = _clean_text(row.get("方案进度"), max_len=64) or ""
        if "不分配" in progress or "不转增" in progress:
            continue
        cash_per_10 = _to_decimal(row.get("现金分红-现金分红比例"))
        cash_per_share = (
            (cash_per_10 / _TEN).quantize(_SIX_DP, ROUND_HALF_UP)
            if cash_per_10 is not None and cash_per_10 > _ZERO
            else None
        )
        bonus_per_10 = _to_decimal(row.get("送转股份-送股比例"), quant=_FOUR_DP)
        transfer_per_10 = _to_decimal(row.get("送转股份-转股比例"), quant=_FOUR_DP)
        event_type = _classify_stock_event(cash_per_share, bonus_per_10, transfer_per_10)
        if event_type is None:
            continue
        records.append(
            DividendRecord(
                event_type=event_type,
                provider="em_f10",
                report_date=parse_report_date(row.get("报告期")),
                announce_date=parse_report_date(row.get("最新公告日期") or row.get("预案公告日")),
                record_date=parse_report_date(row.get("股权登记日")),
                ex_dividend_date=parse_report_date(row.get("除权除息日")),
                pay_date=None,
                cash_dividend_per_share=cash_per_share,
                bonus_share_per_10=bonus_per_10 if bonus_per_10 and bonus_per_10 > _ZERO else None,
                transfer_share_per_10=(
                    transfer_per_10 if transfer_per_10 and transfer_per_10 > _ZERO else None
                ),
                plan_desc=_clean_text(row.get("现金分红-现金分红比例描述"), max_len=255),
            )
        )
    return records


def normalize_etf_dividend_rows(rows: list[dict[str, Any]]) -> list[DividendRecord]:
    """将新浪 fund_etf_dividend_sina 累计分红序列差分为单次 ETF 现金分红事件。"""
    points: list[tuple[date, Decimal]] = []
    for row in rows:
        dt = parse_report_date(row.get("日期") or row.get("date"))
        cum = _to_decimal(row.get("累计分红") if "累计分红" in row else row.get("u"))
        if dt is None or cum is None:
            continue
        points.append((dt, cum))

    if not points:
        return []

    # 按日期升序去重（同日保留最新累计值）
    by_date: dict[date, Decimal] = {}
    for dt, cum in points:
        by_date[dt] = cum

    records: list[DividendRecord] = []
    prev_cum = _ZERO
    for dt in sorted(by_date):
        curr_cum = by_date[dt]
        diff = (curr_cum - prev_cum).quantize(_SIX_DP, ROUND_HALF_UP)
        if diff > _ZERO:
            records.append(
                DividendRecord(
                    event_type="ETF_CASH",
                    provider="sina",
                    report_date=None,
                    announce_date=None,
                    record_date=None,
                    ex_dividend_date=dt,
                    pay_date=None,
                    cash_dividend_per_share=diff,
                    bonus_share_per_10=None,
                    transfer_share_per_10=None,
                    plan_desc=f"每份派现{diff.normalize():f}元（累计{curr_cum.normalize():f}元）",
                )
            )
        prev_cum = curr_cum
    return records


class OperationsProvider:
    """主营构成与分红送配多源适配门面，复用全域域名级熔断器。"""

    def __init__(self, breakers: BreakerRegistry = breaker_registry) -> None:
        self._breakers = breakers

    @staticmethod
    def _get_ak() -> Any:
        return importlib.import_module("akshare")

    def fetch_revenue_breakdown(
        self,
        *,
        asset_id: str,
        symbol: str,
        exchange: str | None,
    ) -> list[RevenueBreakdownRecord]:
        """抓取个股主营构成（em_f10: stock_zygc_em）。"""
        em_code = _to_em_code(symbol, exchange)
        ak = self._get_ak()
        df = self._breakers.execute(
            "em_f10",
            lambda: ak.stock_zygc_em(symbol=em_code),
            provider="akshare",
            data_type="REVENUE_BREAKDOWN",
            asset_id=asset_id,
        )
        return normalize_revenue_breakdown_rows(_df_to_records(df))

    def fetch_stock_dividends(
        self,
        *,
        asset_id: str,
        symbol: str,
    ) -> list[DividendRecord]:
        """抓取个股历史分红送配（cninfo 主源 -> em_f10 备源自动降级）。"""
        code = symbol.strip().zfill(6) if symbol.strip().isdigit() else symbol.strip()
        ak = self._get_ak()
        try:
            df = self._breakers.execute(
                "cninfo",
                lambda: ak.stock_dividend_cninfo(symbol=code),
                provider="akshare",
                data_type="DIVIDEND",
                asset_id=asset_id,
            )
            records = normalize_cninfo_dividend_rows(_df_to_records(df))
            if records:
                return records
        except UpstreamError as exc:
            log_event(
                logger,
                logging.WARNING,
                "provider.fallback",
                f"巨潮分红抓取失败，切换东财 F10 备源 {asset_id}: {exc.message}",
                domain="cninfo",
                fallback="em_f10",
                asset_id=asset_id,
            )
        except Exception as exc:  # noqa: BLE001
            log_event(
                logger,
                logging.WARNING,
                "provider.fallback",
                f"巨潮分红异常，切换东财 F10 备源 {asset_id}: {exc}",
                domain="cninfo",
                fallback="em_f10",
                asset_id=asset_id,
            )

        df_em = self._breakers.execute(
            "em_f10",
            lambda: ak.stock_fhps_detail_em(symbol=code),
            provider="akshare",
            data_type="DIVIDEND",
            asset_id=asset_id,
        )
        return normalize_em_dividend_rows(_df_to_records(df_em))

    def fetch_etf_dividends(
        self,
        *,
        asset_id: str,
        symbol: str,
        exchange: str | None,
    ) -> list[DividendRecord]:
        """抓取场内 ETF 历史现金分红（sina: fund_etf_dividend_sina 累计差分）。"""
        sina_code = _to_sina_code(symbol, exchange)
        ak = self._get_ak()
        df = self._breakers.execute(
            "sina",
            lambda: ak.fund_etf_dividend_sina(symbol=sina_code),
            provider="akshare",
            data_type="DIVIDEND",
            asset_id=asset_id,
        )
        return normalize_etf_dividend_rows(_df_to_records(df))


operations_provider = OperationsProvider()
