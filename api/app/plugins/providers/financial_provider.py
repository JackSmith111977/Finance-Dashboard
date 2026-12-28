"""财报三表多通道（em_f10 -> sina -> ths）自适应抓取与 Canonical 适配器。"""

from __future__ import annotations

import importlib
import json
import logging
from collections.abc import Callable, Mapping, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Literal
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from app.core.logging import log_event
from app.core.resilience import BreakerRegistry, UpstreamError, breaker_registry
from app.modules.financials.canonical import (
    EM_BS_MAP,
    EM_CF_MAP,
    EM_IS_MAP,
    SINA_BS_MAP,
    SINA_CF_MAP,
    SINA_IS_MAP,
    THS_BS_MAP,
    THS_CF_MAP,
    THS_IS_MAP,
    ReportTemplateType,
    enrich_derived_debt_items,
    infer_report_type,
    map_org_type_to_template,
    map_row_to_canonical,
    parse_report_date,
)

logger = logging.getLogger("app.providers.financial")

StatementPart = Literal["bs", "is", "cf"]
DEFAULT_INCREMENTAL_PERIODS = 20
_EM_PAGE_SIZE = 5
_EM_BASE_URL = "https://emweb.securities.eastmoney.com/PC_HSF10/NewFinanceAnalysis"

_EM_ENDPOINT_CFG: dict[StatementPart, tuple[str, str, dict[str, tuple[str, ...]]]] = {
    "bs": ("zcfzbDateAjaxNew", "zcfzbAjaxNew", EM_BS_MAP),
    "is": ("lrbDateAjaxNew", "lrbAjaxNew", EM_IS_MAP),
    "cf": ("xjllbDateAjaxNew", "xjllbAjaxNew", EM_CF_MAP),
}
_SINA_INDICATOR_CFG: dict[StatementPart, tuple[str, dict[str, tuple[str, ...]]]] = {
    "bs": ("资产负债表", SINA_BS_MAP),
    "is": ("利润表", SINA_IS_MAP),
    "cf": ("现金流量表", SINA_CF_MAP),
}
_THS_FUNC_CFG: dict[StatementPart, tuple[str, dict[str, tuple[str, ...]]]] = {
    "bs": ("stock_balance_sheet_ths", THS_BS_MAP),
    "is": ("stock_profit_sheet_ths", THS_IS_MAP),
    "cf": ("stock_cash_flow_sheet_ths", THS_CF_MAP),
}


@dataclass(slots=True)
class StatementPartRecord:
    """单张子表某个报告期的标准化提取结果。"""

    report_date: date
    announce_date: date | None
    report_template: ReportTemplateType
    currency: str
    items: dict[str, str]
    source_domain: str


@dataclass(slots=True)
class FinancialStatementPayload:
    """单标的单个报告期的合并三表 Canonical DTO。"""

    report_date: date
    report_type: str
    announce_date: date | None = None
    report_template: ReportTemplateType = "GENERAL"
    currency: str = "CNY"
    is_audited: bool | None = None
    bs_items: dict[str, str] | None = None
    is_items: dict[str, str] | None = None
    cf_items: dict[str, str] | None = None
    source_meta: dict[str, Any] = field(default_factory=dict)


def _to_em_code(symbol: str, exchange: str | None) -> str:
    code = symbol.strip().zfill(6) if symbol.strip().isdigit() else symbol.strip()
    ex = (exchange or "").upper()
    if ex in {"SSE", "SH"} or code.startswith(("6", "9")):
        return f"SH{code}"
    if ex in {"BSE", "BJ"} or code.startswith(("4", "8", "92")):
        return f"BJ{code}"
    return f"SZ{code}"


def _to_sina_code(symbol: str, exchange: str | None) -> str:
    code = symbol.strip().zfill(6) if symbol.strip().isdigit() else symbol.strip()
    ex = (exchange or "").upper()
    if ex in {"SSE", "SH"} or code.startswith(("6", "9")):
        return f"sh{code}"
    if ex in {"BSE", "BJ"} or code.startswith(("4", "8", "92")):
        return f"bj{code}"
    return f"sz{code}"


def _default_http_get_json(url: str, params: Mapping[str, Any]) -> dict[str, Any]:
    query = urlencode({k: str(v) for k, v in params.items()})
    full_url = f"{url}?{query}"
    req = Request(
        full_url,
        headers={
            "Referer": "https://emweb.securities.eastmoney.com/",
            "User-Agent": "Mozilla/5.0",
            "Accept": "application/json, text/plain, */*",
        },
    )
    with urlopen(req, timeout=7) as resp:  # noqa: S310
        raw = resp.read().decode("utf-8", errors="replace")
    parsed = json.loads(raw)
    if not isinstance(parsed, dict):
        raise ValueError("东财财报接口响应非 JSON 对象")
    return parsed


def _df_to_records(data: Any) -> list[dict[str, Any]]:
    if data is None:
        return []
    if hasattr(data, "to_dict"):
        return [dict(r) for r in data.to_dict(orient="records")]
    if isinstance(data, Sequence) and not isinstance(data, (str, bytes)):
        return [dict(r) for r in data if isinstance(r, Mapping)]
    return []


def _normalize_currency(raw: Any) -> str:
    text = str(raw or "").upper().strip()
    if text in {"CNY", "HKD", "USD"}:
        return text
    if "港" in text:
        return "HKD"
    if "美" in text:
        return "USD"
    return "CNY"


class FinancialProvider:
    """负责从东财 F10、新浪、同花顺三级降级拉取财报三表并归一化输出。"""

    def __init__(
        self,
        *,
        breakers: BreakerRegistry = breaker_registry,
        akshare_module: Any | None = None,
        http_get_json: Callable[[str, Mapping[str, Any]], dict[str, Any]] | None = None,
    ) -> None:
        self._breakers = breakers
        self._ak = akshare_module
        self._http_get_json = http_get_json or _default_http_get_json

    def _get_ak(self) -> Any:
        if self._ak is None:
            self._ak = importlib.import_module("akshare")
        return self._ak

    def _detect_em_company_type(self, asset_id: str, em_code: str) -> int:
        def _call() -> int:
            payload = self._http_get_json(
                f"{_EM_BASE_URL}/CompanyTypeAjaxNew",
                {"code": em_code},
            )
            data = payload.get("data")
            if isinstance(data, Mapping) and data.get("companyType") is not None:
                return int(str(data["companyType"]))
            if isinstance(data, list) and data and isinstance(data[0], Mapping):
                val = data[0].get("companyType")
                if val is not None:
                    return int(str(val))
            return 4

        try:
            return self._breakers.execute(
                "em_f10",
                _call,
                provider="akshare",
                data_type="FINANCIAL_STATEMENT",
                asset_id=asset_id,
            )
        except Exception:  # noqa: BLE001
            return 4

    def _fetch_em_part(
        self,
        *,
        asset_id: str,
        em_code: str,
        company_type: int,
        part: StatementPart,
        max_periods: int | None,
    ) -> list[StatementPartRecord]:
        date_ep, data_ep, field_map = _EM_ENDPOINT_CFG[part]
        breaker = self._breakers.get_breaker("em_f10")

        date_json = breaker.execute(
            lambda: self._http_get_json(
                f"{_EM_BASE_URL}/{date_ep}",
                {"companyType": company_type, "reportDateType": "0", "code": em_code},
            ),
            provider="akshare",
            data_type="FINANCIAL_STATEMENT",
            asset_id=asset_id,
        )
        raw_dates = date_json.get("data")
        if not isinstance(raw_dates, list) or not raw_dates:
            return []

        dates: list[str] = []
        for item in raw_dates:
            if isinstance(item, Mapping):
                parsed = parse_report_date(item.get("REPORT_DATE"))
                if parsed is not None:
                    dates.append(parsed.isoformat())
        if max_periods is not None and max_periods > 0:
            dates = dates[:max_periods]
        if not dates:
            return []

        records: list[StatementPartRecord] = []
        for idx in range(0, len(dates), _EM_PAGE_SIZE):
            batch_dates = ",".join(dates[idx : idx + _EM_PAGE_SIZE])
            page_json = breaker.execute(
                lambda bd=batch_dates: self._http_get_json(
                    f"{_EM_BASE_URL}/{data_ep}",
                    {
                        "companyType": company_type,
                        "reportDateType": "0",
                        "reportType": "1",
                        "dates": bd,
                        "code": em_code,
                    },
                ),
                provider="akshare",
                data_type="FINANCIAL_STATEMENT",
                asset_id=asset_id,
            )
            rows = page_json.get("data")
            if not isinstance(rows, list):
                continue
            for row in rows:
                if not isinstance(row, Mapping):
                    continue
                rdate = parse_report_date(row.get("REPORT_DATE"))
                if rdate is None:
                    continue
                canonical_items = map_row_to_canonical(row, field_map)
                if part == "bs":
                    canonical_items = enrich_derived_debt_items(canonical_items)
                if not canonical_items:
                    continue
                records.append(
                    StatementPartRecord(
                        report_date=rdate,
                        announce_date=parse_report_date(row.get("NOTICE_DATE")),
                        report_template=map_org_type_to_template(
                            row.get("ORG_TYPE") or company_type
                        ),
                        currency=_normalize_currency(row.get("CURRENCY")),
                        items=canonical_items,
                        source_domain="em_f10",
                    )
                )
        return records

    def _fetch_sina_part(
        self,
        *,
        asset_id: str,
        sina_code: str,
        part: StatementPart,
        default_template: ReportTemplateType,
        max_periods: int | None,
    ) -> list[StatementPartRecord]:
        indicator, field_map = _SINA_INDICATOR_CFG[part]
        ak = self._get_ak()
        df = self._breakers.execute(
            "sina",
            lambda: ak.stock_financial_report_sina(symbol=sina_code, indicator=indicator),
            provider="akshare",
            data_type="FINANCIAL_STATEMENT",
            asset_id=asset_id,
        )
        rows = _df_to_records(df)
        if max_periods is not None and max_periods > 0:
            rows = rows[:max_periods]

        records: list[StatementPartRecord] = []
        for row in rows:
            rdate = parse_report_date(row.get("报告日") or row.get("REPORT_DATE"))
            if rdate is None:
                continue
            canonical_items = map_row_to_canonical(row, field_map)
            if part == "bs":
                canonical_items = enrich_derived_debt_items(canonical_items)
            if not canonical_items:
                continue
            template = default_template
            if "loans_and_advances" in canonical_items or "net_interest_income" in canonical_items:
                template = "BANK"
            elif "earned_premiums" in canonical_items:
                template = "INSURANCE"
            records.append(
                StatementPartRecord(
                    report_date=rdate,
                    announce_date=None,
                    report_template=template,
                    currency=_normalize_currency(row.get("币种")),
                    items=canonical_items,
                    source_domain="sina",
                )
            )
        return records

    def _fetch_ths_part(
        self,
        *,
        asset_id: str,
        symbol: str,
        part: StatementPart,
        default_template: ReportTemplateType,
        max_periods: int | None,
    ) -> list[StatementPartRecord]:
        func_name, field_map = _THS_FUNC_CFG[part]
        ak = self._get_ak()
        fn = getattr(ak, func_name)
        df = self._breakers.execute(
            "ths",
            lambda: fn(symbol=symbol, indicator="按报告期"),
            provider="akshare",
            data_type="FINANCIAL_STATEMENT",
            asset_id=asset_id,
        )
        rows = _df_to_records(df)
        grouped: dict[date, dict[str, Any]] = {}
        for row in rows:
            rdate = parse_report_date(row.get("report_date"))
            metric_name = str(row.get("metric_name") or "").strip()
            if rdate is None or not metric_name:
                continue
            grouped.setdefault(rdate, {})[metric_name] = row.get("value")

        sorted_dates = sorted(grouped.keys(), reverse=True)
        if max_periods is not None and max_periods > 0:
            sorted_dates = sorted_dates[:max_periods]

        records: list[StatementPartRecord] = []
        for rdate in sorted_dates:
            canonical_items = map_row_to_canonical(grouped[rdate], field_map)
            if part == "bs":
                canonical_items = enrich_derived_debt_items(canonical_items)
            if not canonical_items:
                continue
            records.append(
                StatementPartRecord(
                    report_date=rdate,
                    announce_date=None,
                    report_template=default_template,
                    currency="CNY",
                    items=canonical_items,
                    source_domain="ths",
                )
            )
        return records

    def _fetch_part_with_fallback(
        self,
        *,
        asset_id: str,
        symbol: str,
        exchange: str | None,
        part: StatementPart,
        company_type: int,
        default_template: ReportTemplateType,
        max_periods: int | None,
    ) -> tuple[list[StatementPartRecord], UpstreamError | None]:
        em_code = _to_em_code(symbol, exchange)
        sina_code = _to_sina_code(symbol, exchange)
        clean_symbol = symbol.strip().zfill(6) if symbol.strip().isdigit() else symbol.strip()
        attempts: list[tuple[str, Callable[[], list[StatementPartRecord]]]] = [
            (
                "em_f10",
                lambda: self._fetch_em_part(
                    asset_id=asset_id,
                    em_code=em_code,
                    company_type=company_type,
                    part=part,
                    max_periods=max_periods,
                ),
            ),
            (
                "sina",
                lambda: self._fetch_sina_part(
                    asset_id=asset_id,
                    sina_code=sina_code,
                    part=part,
                    default_template=default_template,
                    max_periods=max_periods,
                ),
            ),
            (
                "ths",
                lambda: self._fetch_ths_part(
                    asset_id=asset_id,
                    symbol=clean_symbol,
                    part=part,
                    default_template=default_template,
                    max_periods=max_periods,
                ),
            ),
        ]

        last_err: UpstreamError | None = None
        for idx, (domain, runner) in enumerate(attempts):
            try:
                recs = runner()
                if recs:
                    return recs, None
            except Exception as exc:  # noqa: BLE001
                err = (
                    exc
                    if isinstance(exc, UpstreamError)
                    else UpstreamError("TRANSIENT", domain, str(exc))
                )
                last_err = err
                if idx + 1 < len(attempts):
                    next_domain = attempts[idx + 1][0]
                    log_event(
                        logger,
                        logging.WARNING,
                        "provider.fallback",
                        f"财报子表({part})通道降级 {domain} -> {next_domain}",
                        provider="akshare",
                        domain=domain,
                        data_type="FINANCIAL_STATEMENT",
                        asset_id=asset_id,
                        fallback_to=next_domain,
                        error_class=err.category,
                    )
        return [], last_err

    def fetch_financial_statements(
        self,
        *,
        asset_id: str,
        symbol: str,
        exchange: str | None = None,
        default_template: ReportTemplateType = "GENERAL",
        mode: Literal["incremental", "full_history"] = "incremental",
        max_periods: int = DEFAULT_INCREMENTAL_PERIODS,
    ) -> list[FinancialStatementPayload]:
        """按 bs/is/cf 各自走 em_f10 -> sina -> ths 降级链抓取并按报告期聚合。"""
        limit = None if mode == "full_history" else max_periods
        em_code = _to_em_code(symbol, exchange)
        company_type = self._detect_em_company_type(asset_id, em_code)

        merged: dict[date, FinancialStatementPayload] = {}
        last_error: UpstreamError | None = None

        parts_order: tuple[StatementPart, ...] = ("bs", "is", "cf")
        with ThreadPoolExecutor(max_workers=3, thread_name_prefix="fin-parts") as pool:
            futures = {
                part_key: pool.submit(
                    self._fetch_part_with_fallback,
                    asset_id=asset_id,
                    symbol=symbol,
                    exchange=exchange,
                    part=part_key,
                    company_type=company_type,
                    default_template=default_template,
                    max_periods=limit,
                )
                for part_key in parts_order
            }
            part_results = {part_key: futures[part_key].result() for part_key in parts_order}

        for part_key in parts_order:
            records, err = part_results[part_key]
            if err is not None:
                last_error = err

            for rec in records:
                payload = merged.get(rec.report_date)
                if payload is None:
                    payload = FinancialStatementPayload(
                        report_date=rec.report_date,
                        report_type=infer_report_type(rec.report_date),
                        announce_date=rec.announce_date,
                        report_template=rec.report_template,
                        currency=rec.currency,
                        is_audited=(infer_report_type(rec.report_date) == "FY"),
                    )
                    merged[rec.report_date] = payload
                else:
                    if payload.announce_date is None and rec.announce_date is not None:
                        payload.announce_date = rec.announce_date
                    if payload.report_template == "GENERAL" and rec.report_template != "GENERAL":
                        payload.report_template = rec.report_template

                if part_key == "bs":
                    payload.bs_items = rec.items
                elif part_key == "is":
                    payload.is_items = rec.items
                else:
                    payload.cf_items = rec.items
                payload.source_meta[part_key] = rec.source_domain
                payload.source_meta["announce_complete"] = payload.announce_date is not None
                payload.source_meta["full_history"] = mode == "full_history"

        if not merged and last_error is not None:
            raise last_error

        return [merged[d] for d in sorted(merged.keys())]


financial_provider = FinancialProvider()
