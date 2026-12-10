"""自选分组、成员排序、观测元信息与选股查询 API 路由。"""

from __future__ import annotations

from fastapi import APIRouter, Response, status

from app.core.database import DbSession
from app.modules.market.helpers import UserAssetMetaDTO
from app.modules.watchlist.schemas import (
    UserAssetMetaUpdateRequest,
    WatchlistCreateRequest,
    WatchlistGroupDTO,
    WatchlistItemsAddRequest,
    WatchlistItemsAddResponse,
    WatchlistItemsReorderRequest,
    WatchlistListResponse,
    WatchlistQueryRequest,
    WatchlistQueryResponse,
    WatchlistReorderRequest,
    WatchlistUpdateRequest,
)
from app.modules.watchlist.service import (
    add_watchlist_items,
    create_watchlist,
    delete_watchlist,
    list_watchlists,
    query_watchlist,
    remove_watchlist_item,
    reorder_watchlist_items,
    reorder_watchlists,
    update_watchlist,
    upsert_user_asset_meta,
)

router = APIRouter(tags=["watchlist"])


@router.get(
    "/watchlists",
    response_model=WatchlistListResponse,
    summary="获取当前用户全部自选分组列表（按 sort_order 升序）",
)
async def api_list_watchlists(db: DbSession) -> WatchlistListResponse:
    """返回自选分组清单及组内标的数。"""
    return list_watchlists(db)


@router.post(
    "/watchlists",
    response_model=WatchlistGroupDTO,
    status_code=status.HTTP_201_CREATED,
    summary="新建自选分组（同用户下禁止重名）",
)
async def api_create_watchlist(
    payload: WatchlistCreateRequest,
    db: DbSession,
) -> WatchlistGroupDTO:
    """新建用户自选分组。"""
    return create_watchlist(db, payload)


@router.put(
    "/watchlists/reorder",
    status_code=status.HTTP_200_OK,
    summary="批量重排自选分组顺序",
)
async def api_reorder_watchlists(
    payload: WatchlistReorderRequest,
    db: DbSession,
) -> dict[str, bool]:
    """按提交分组 ID 列表重写 sort_order。"""
    reorder_watchlists(db, payload.ordered_ids)
    return {"ok": True}


@router.patch(
    "/watchlists/{watchlist_id}",
    response_model=WatchlistGroupDTO,
    summary="局部更新自选分组名称、备注或切换默认分组",
)
async def api_update_watchlist(
    watchlist_id: int,
    payload: WatchlistUpdateRequest,
    db: DbSession,
) -> WatchlistGroupDTO:
    """局部更新自选分组并在切换默认分组时保障单默认约束。"""
    return update_watchlist(db, watchlist_id, payload)


@router.delete(
    "/watchlists/{watchlist_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="删除指定非默认自选分组（保留用户观测元信息）",
)
async def api_delete_watchlist(
    watchlist_id: int,
    db: DbSession,
) -> Response:
    """删除非默认分组及其组内关联。"""
    delete_watchlist(db, watchlist_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/watchlists/{watchlist_id}/items",
    response_model=WatchlistItemsAddResponse,
    summary="幂等批量向自选分组添加标的",
)
async def api_add_watchlist_items(
    watchlist_id: int,
    payload: WatchlistItemsAddRequest,
    db: DbSession,
) -> WatchlistItemsAddResponse:
    """向分组追加尚未加入的标的，自动跳过已存在项。"""
    return add_watchlist_items(db, watchlist_id, payload.asset_ids)


@router.put(
    "/watchlists/{watchlist_id}/items/reorder",
    status_code=status.HTTP_200_OK,
    summary="组内标的顺序重排",
)
async def api_reorder_watchlist_items(
    watchlist_id: int,
    payload: WatchlistItemsReorderRequest,
    db: DbSession,
) -> dict[str, bool]:
    """按提交标的列表重写组内 sort_order。"""
    reorder_watchlist_items(db, watchlist_id, payload.ordered_asset_ids)
    return {"ok": True}


@router.delete(
    "/watchlists/{watchlist_id}/items/{asset_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="从自选分组移出标的（保留标签、备注与买卖记录）",
)
async def api_remove_watchlist_item(
    watchlist_id: int,
    asset_id: str,
    db: DbSession,
) -> Response:
    """仅移除分组-标的关联。"""
    remove_watchlist_item(db, watchlist_id, asset_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch(
    "/assets/{asset_id}/meta",
    response_model=UserAssetMetaDTO,
    summary="局部 UPSERT 标的标签、备忘、目标价及预警规则",
)
async def api_upsert_user_asset_meta(
    asset_id: str,
    payload: UserAssetMetaUpdateRequest,
    db: DbSession,
) -> UserAssetMetaDTO:
    """局部修改观测元信息，显式传 null 可清空目标价或备忘。"""
    return upsert_user_asset_meta(db, asset_id, payload)


@router.post(
    "/watchlist/query",
    response_model=WatchlistQueryResponse,
    summary="统一自选分组列表、标签筛选、指标计算、选股过滤与排序",
)
async def api_query_watchlist(
    payload: WatchlistQueryRequest,
    db: DbSession,
) -> WatchlistQueryResponse:
    """执行统一自选聚合查询并返回带新鲜度与命中预警的数据行。"""
    return query_watchlist(db, payload)
