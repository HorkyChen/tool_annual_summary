"""2026 年度小结 —— 书库全量年度统计（只读）。"""
import collections
import datetime
import logging
import threading
import time

from sqlalchemy import func

from webserver import loader, site_time
from webserver.handlers.base import BaseHandler, js, auth
from webserver.models import BookShare, Item, Reader, Reading
from webserver.toolbox.base_tool import BaseTool

YEAR = 2026
CACHE_TTL = 60
PHYSICAL_BOOK = 1
AVATAR_POOL_SIZE = 12
COVER_POOL_SIZE = 12
VISIT_CANDIDATES = 50
COVER_FILL_LIMIT = 80
JUNK_PAT = ("雅书", "yabook", "分享", "索搜", "搜索", "free", "微信", "公众号")
LEVELS = (
    {"index": 0, "name": "起步阶段", "min": 0, "max": 1000},
    {"index": 1, "name": "学富五车", "min": 1001, "max": 10000},
    {"index": 2, "name": "汗牛充栋", "min": 10001, "max": 30000},
    {"index": 3, "name": "浩如烟海", "min": 30001, "max": 50000},
    {"index": 4, "name": "海纳百川", "min": 50001, "max": None},
)

_cache = {"at": 0.0, "data": None}
_cache_lock = threading.Lock()


def _avatar_url(avatar):
    value = (avatar or "").strip()
    if not value:
        return "/avatar/reader.svg"
    if value.startswith("//"):
        return "https:" + value
    if value.startswith("http://") or value.startswith("https://"):
        value = value.replace("http://", "https://")
        gravatar = "https://www.gravatar.com"
        if value.startswith(gravatar):
            service = (loader.get_settings().get("avatar_service") or "https://cravatar.cn").strip()
            if service:
                value = service.rstrip("/") + value[len(gravatar):]
        return value
    if value.startswith("/"):
        return value
    return "/avatar/" + value


def _cover_url(book_id):
    return "/get/thumb_120_200/%d.jpg?size=120x200" % int(book_id)


def _display_name(reader):
    if reader is None:
        return ""
    return (reader.name or "").strip() or (reader.username or "").strip() or ("用户 %s" % reader.id)


def _is_junk_tag(tag):
    low = (tag or "").lower()
    return any(k.lower() in low for k in JUNK_PAT)


def _level_for(total):
    for level in LEVELS:
        if level["max"] is None or total <= level["max"]:
            return dict(level)
    return dict(LEVELS[-1])


def _peak_index(values):
    best = 0
    for v in values:
        if v > best:
            best = v
    if best <= 0:
        return None, 0
    for i, v in enumerate(values):
        if v == best:
            return i + 1, best
    return None, 0


def _year_bounds(year):
    first_day = datetime.date(year, 1, 1)
    next_first = datetime.date(year + 1, 1, 1)
    return (
        first_day,
        next_first - datetime.timedelta(days=1),
        site_time.site_day_start_server_local(first_day),
        site_time.site_day_start_server_local(next_first),
    )


def _rank_reader(session, reader_id, value_key, value):
    reader = session.get(Reader, reader_id) if reader_id else None
    if reader is None:
        return None
    return {
        "id": reader.id,
        "name": _display_name(reader),
        "avatar": _avatar_url(reader.avatar),
        value_key: int(value or 0),
    }


def collect_app_stats(session, year):
    day_start, day_end, year_start, year_end = _year_bounds(year)
    result = {
        "monthly_added": [0] * 12,
        "added_this_year": 0,
        "items_with_time_ids": set(),
        "physical_titles": 0,
        "physical_copies": 0,
        "physical_added_copies": 0,
        "total_seconds": 0,
        "year_seconds": 0,
        "monthly_seconds": [0] * 12,
        "peak_day": None,
        "peak_day_seconds": 0,
        "year_downloads": 0,
        "year_shares": 0,
        "reader_total": 0,
        "top_reader": None,
        "top_downloader": None,
        "avatar_pool": [],
        "book_year_seconds": {},
        "top_book_id": None,
        "top_book_visits": 0,
        "visited_candidates": [],
        "cover_ids": [],
    }

    try:
        month_expr = func.strftime("%Y-%m", Item.create_time)
        rows = (
            session.query(month_expr, Item.book_type, func.count(Item.book_id), func.coalesce(func.sum(Item.book_count), 0))
            .filter(Item.create_time >= year_start, Item.create_time < year_end)
            .group_by(month_expr, Item.book_type)
            .all()
        )
        for month_key, book_type, cnt, copies in rows:
            if not month_key:
                continue
            try:
                month_idx = int(str(month_key)[5:7]) - 1
            except (TypeError, ValueError):
                continue
            if 0 <= month_idx < 12:
                result["monthly_added"][month_idx] += int(cnt or 0)
            if int(book_type or 0) == PHYSICAL_BOOK:
                result["physical_added_copies"] += int(copies or 0)
        result["added_this_year"] = sum(result["monthly_added"])
        with_time = session.query(Item.book_id).filter(Item.create_time.isnot(None)).all()
        result["items_with_time_ids"] = set(int(r[0]) for r in with_time)
        logging.debug("[annual_summary] items monthly rows=%d added=%d", len(rows), result["added_this_year"])
    except Exception:
        logging.exception("[annual_summary] items 入库统计失败")

    try:
        phys_titles, phys_copies = (
            session.query(func.count(Item.book_id), func.coalesce(func.sum(Item.book_count), 0))
            .filter(Item.book_type == PHYSICAL_BOOK)
            .first()
        )
        result["physical_titles"] = int(phys_titles or 0)
        result["physical_copies"] = int(phys_copies or 0)
        logging.debug("[annual_summary] physical titles=%d copies=%d", result["physical_titles"], result["physical_copies"])
    except Exception:
        logging.exception("[annual_summary] 实体书统计失败")

    try:
        result["total_seconds"] = int(
            session.query(func.coalesce(func.sum(Reading.duration), 0))
            .filter(Reading.action == Reading.ACTION_READ)
            .scalar()
            or 0
        )
        day_rows = (
            session.query(Reading.date, func.coalesce(func.sum(Reading.duration), 0))
            .filter(Reading.action == Reading.ACTION_READ, Reading.date >= day_start, Reading.date <= day_end)
            .group_by(Reading.date)
            .all()
        )
        for day, seconds in day_rows:
            seconds = int(seconds or 0)
            result["year_seconds"] += seconds
            if day and 1 <= day.month <= 12:
                result["monthly_seconds"][day.month - 1] += seconds
            if seconds > result["peak_day_seconds"]:
                result["peak_day_seconds"] = seconds
                result["peak_day"] = day.isoformat() if hasattr(day, "isoformat") else str(day)
        book_rows = (
            session.query(Reading.book_id, func.coalesce(func.sum(Reading.duration), 0))
            .filter(Reading.action == Reading.ACTION_READ, Reading.date >= day_start, Reading.date <= day_end)
            .group_by(Reading.book_id)
            .all()
        )
        result["book_year_seconds"] = {int(bid): int(sec or 0) for bid, sec in book_rows if int(sec or 0) > 0}
        logging.debug(
            "[annual_summary] reading total=%d year=%d days=%d books=%d peak_day=%s",
            result["total_seconds"], result["year_seconds"], len(day_rows), len(result["book_year_seconds"]), result["peak_day"],
        )
    except Exception:
        logging.exception("[annual_summary] 阅读时长统计失败")

    try:
        result["year_downloads"] = int(
            session.query(func.count(Reading.id))
            .filter(
                Reading.action.in_((Reading.ACTION_DOWNLOAD, Reading.ACTION_PUSH)),
                Reading.date >= day_start,
                Reading.date <= day_end,
            )
            .scalar()
            or 0
        )
        result["year_shares"] = int(
            session.query(func.count(BookShare.id))
            .filter(BookShare.create_time >= year_start, BookShare.create_time < year_end)
            .scalar()
            or 0
        )
        logging.debug("[annual_summary] downloads=%d shares=%d", result["year_downloads"], result["year_shares"])
    except Exception:
        logging.exception("[annual_summary] 分享统计失败")

    try:
        result["reader_total"] = int(session.query(func.count(Reader.id)).scalar() or 0)
        read_rows = (
            session.query(Reading.reader_id, func.coalesce(func.sum(Reading.duration), 0))
            .filter(Reading.action == Reading.ACTION_READ, Reading.date >= day_start, Reading.date <= day_end)
            .group_by(Reading.reader_id)
            .order_by(func.coalesce(func.sum(Reading.duration), 0).desc(), Reading.reader_id.asc())
            .limit(8)
            .all()
        )
        download_rows = (
            session.query(Reading.reader_id, func.count(Reading.id))
            .filter(
                Reading.action.in_((Reading.ACTION_DOWNLOAD, Reading.ACTION_PUSH)),
                Reading.date >= day_start,
                Reading.date <= day_end,
            )
            .group_by(Reading.reader_id)
            .order_by(func.count(Reading.id).desc(), Reading.reader_id.asc())
            .limit(8)
            .all()
        )
        if read_rows and int(read_rows[0][1] or 0) > 0:
            result["top_reader"] = _rank_reader(session, int(read_rows[0][0]), "seconds", read_rows[0][1])
        if download_rows and int(download_rows[0][1] or 0) > 0:
            result["top_downloader"] = _rank_reader(session, int(download_rows[0][0]), "downloads", download_rows[0][1])

        pool_ids = []
        for rid, _ in list(read_rows) + list(download_rows):
            rid = int(rid)
            if rid not in pool_ids:
                pool_ids.append(rid)
        if len(pool_ids) < AVATAR_POOL_SIZE:
            extra = (
                session.query(Reader.id)
                .order_by(Reader.id.asc())
                .limit(AVATAR_POOL_SIZE + len(pool_ids))
                .all()
            )
            for (rid,) in extra:
                rid = int(rid)
                if rid not in pool_ids:
                    pool_ids.append(rid)
                if len(pool_ids) >= AVATAR_POOL_SIZE:
                    break
        pool_ids = pool_ids[:AVATAR_POOL_SIZE]
        readers = session.query(Reader).filter(Reader.id.in_(pool_ids)).all() if pool_ids else []
        reader_map = {r.id: r for r in readers}
        result["avatar_pool"] = [_avatar_url(reader_map[rid].avatar) for rid in pool_ids if rid in reader_map]
        logging.debug(
            "[annual_summary] users total=%d top_reader=%s top_downloader=%s pool=%d",
            result["reader_total"],
            result["top_reader"]["id"] if result["top_reader"] else None,
            result["top_downloader"]["id"] if result["top_downloader"] else None,
            len(result["avatar_pool"]),
        )
    except Exception:
        logging.exception("[annual_summary] 用户统计失败")

    try:
        visit_rows = (
            session.query(Item.book_id, Item.count_visit)
            .filter(Item.count_visit > 0)
            .order_by(Item.count_visit.desc(), Item.book_id.asc())
            .limit(VISIT_CANDIDATES)
            .all()
        )
        result["visited_candidates"] = [(int(bid), int(visits or 0)) for bid, visits in visit_rows]
        if result["visited_candidates"]:
            result["top_book_id"], result["top_book_visits"] = result["visited_candidates"][0]
        cover_ids = []
        for bid, _ in sorted(result["book_year_seconds"].items(), key=lambda kv: (-kv[1], kv[0])):
            if bid not in cover_ids:
                cover_ids.append(bid)
            if len(cover_ids) >= COVER_POOL_SIZE:
                break
        if result["top_book_id"] and result["top_book_id"] not in cover_ids:
            cover_ids.append(result["top_book_id"])
        fill = (
            session.query(Item.book_id)
            .order_by(Item.count_visit.desc(), Item.book_id.desc())
            .limit(COVER_FILL_LIMIT)
            .all()
        )
        for (bid,) in fill:
            bid = int(bid)
            if bid not in cover_ids:
                cover_ids.append(bid)
        result["cover_ids"] = cover_ids
        logging.debug(
            "[annual_summary] top_book=%s visits=%d cover_candidates=%d",
            result["top_book_id"], result["top_book_visits"], len(result["cover_ids"]),
        )
    except Exception:
        logging.exception("[annual_summary] 喜好书籍候选失败")

    return result


def _field_map(cal, field, ids):
    if not ids:
        return {}
    try:
        return cal.get_field_map(field, ids) or {}
    except KeyError:
        logging.info("[annual_summary] calibre 字段不存在: %s", field)
        return {}
    except Exception:
        logging.exception("[annual_summary] 读取 calibre 字段失败: %s", field)
        return {}


def _split_values(value):
    if value is None:
        return []
    if isinstance(value, (list, tuple, set)):
        return [str(v).strip() for v in value if str(v).strip()]
    text = str(value).strip()
    return [text] if text else []


class AnnualSummary2026(BaseTool):
    service_item_name = "2026年度小结"

    @staticmethod
    def info():
        return {
            "tool_id": "annual_summary_2026",
            "name": "2026年度小结",
            "description": "回顾2026年书库有哪些变化",
            "revision": "0.1.0",
            "author": "Horky",
            "publish_date": "2026-12-26",
            "repo_url": "https://github.com/PoxenStudio/skills_annual_summary",
        }

    def calibre_stats(self, visited_candidates, cover_ids, items_with_time_ids, book_year_seconds):
        cal = self.api.calibre
        ids = cal.all_book_ids()
        id_set = set(ids)
        missing_ids = [bid for bid in ids if bid not in items_with_time_ids]
        out = {
            "total": len(ids),
            "monthly_extra": [0] * 12,
            "top_category": None,
            "top_tag": None,
            "top_book": None,
            "cover_pool": [],
        }
        if not ids:
            logging.info("[annual_summary] calibre 书库为空")
            return out

        tags_map = _field_map(cal, "tags", ids)
        category_map = _field_map(cal, "#category", ids)

        tag_seconds = collections.Counter()
        category_seconds = collections.Counter()
        for bid, seconds in book_year_seconds.items():
            if seconds <= 0 or bid not in id_set:
                continue
            for tag in _split_values(tags_map.get(bid)):
                if not _is_junk_tag(tag):
                    tag_seconds[tag] += seconds
            for cat in _split_values(category_map.get(bid)):
                category_seconds[cat] += seconds

        if tag_seconds:
            name, seconds = sorted(tag_seconds.items(), key=lambda kv: (-kv[1], kv[0]))[0]
            out["top_tag"] = {"name": name, "seconds": int(seconds)}
        if category_seconds:
            name, seconds = sorted(category_seconds.items(), key=lambda kv: (-kv[1], kv[0]))[0]
            out["top_category"] = {"name": name, "seconds": int(seconds)}

        valid_cover_ids = [int(bid) for bid in cover_ids if int(bid) in id_set][:COVER_POOL_SIZE]
        if valid_cover_ids:
            title_map = _field_map(cal, "title", valid_cover_ids)
            out["cover_pool"] = [
                {
                    "book_id": bid,
                    "title": str(title_map.get(bid) or ("书籍 %d" % bid)),
                    "cover_url": _cover_url(bid),
                }
                for bid in valid_cover_ids
            ]

        top_book_id, top_visits = None, 0
        for cand_id, visits in visited_candidates or ():
            cand_id = int(cand_id)
            if cand_id in id_set:
                top_book_id, top_visits = cand_id, int(visits or 0)
                break
        if top_book_id:
            bid = top_book_id
            title_map = _field_map(cal, "title", [bid])
            author_map = _field_map(cal, "authors", [bid])
            authors = [str(a) for a in (author_map.get(bid) or ()) if str(a).strip()]
            out["top_book"] = {
                "book_id": bid,
                "title": str(title_map.get(bid) or ("书籍 %d" % bid)),
                "authors": authors,
                "visits": top_visits,
                "cover_url": _cover_url(bid),
            }

        fallback_ids = [int(bid) for bid in missing_ids if int(bid) in id_set]
        if fallback_ids:
            ts_map = _field_map(cal, "timestamp", fallback_ids)
            for bid in fallback_ids:
                ts = ts_map.get(bid)
                if not ts:
                    continue
                if hasattr(ts, "year") and ts.year == YEAR and 1 <= ts.month <= 12:
                    out["monthly_extra"][ts.month - 1] += 1
        logging.debug(
            "[annual_summary] calibre total=%d tags=%d categories=%d cover_pool=%d top_book=%s top_visits=%d fallback=%d extra_added=%d",
            out["total"], len(tag_seconds), len(category_seconds), len(out["cover_pool"]),
            out["top_book"]["book_id"] if out["top_book"] else None, top_visits,
            len(fallback_ids), sum(out["monthly_extra"]),
        )
        return out


def merge_stats(app, cal):
    monthly_added = [int(app["monthly_added"][i]) + int(cal["monthly_extra"][i]) for i in range(12)]
    added_this_year = sum(monthly_added)
    peak_month, peak_month_count = _peak_index(monthly_added)

    total_books = int(cal["total"])
    level = _level_for(total_books)

    physical = None
    if app["physical_copies"] > 0 or app["physical_titles"] > 0:
        physical = {
            "titles": int(app["physical_titles"]),
            "total_copies": int(app["physical_copies"]),
            "added_copies_this_year": int(app["physical_added_copies"]),
        }

    monthly_seconds = [int(v) for v in app["monthly_seconds"]]
    peak_reading_month, peak_month_seconds = _peak_index(monthly_seconds)
    peak_day = app["peak_day"]
    peak_day_seconds = int(app["peak_day_seconds"]) if peak_day else 0

    top_book = dict(cal["top_book"]) if cal["top_book"] is not None else None

    return {
        "year": YEAR,
        "generated_at": site_time.site_now().strftime("%Y-%m-%d %H:%M:%S"),
        "books": {
            "total": total_books,
            "added_this_year": added_this_year,
            "monthly_added": monthly_added,
            "peak_month": peak_month,
            "peak_month_count": peak_month_count,
            "level": level,
            "physical": physical,
        },
        "reading": {
            "total_seconds": int(app["total_seconds"]),
            "year_seconds": int(app["year_seconds"]),
            "monthly_seconds": monthly_seconds,
            "peak_month": peak_reading_month,
            "peak_month_seconds": peak_month_seconds,
            "peak_day": peak_day,
            "peak_day_seconds": peak_day_seconds,
        },
        "sharing": {
            "year_downloads": int(app["year_downloads"]),
            "year_shares": int(app["year_shares"]),
        },
        "users": {
            "total": int(app["reader_total"]),
            "top_reader": app["top_reader"],
            "top_downloader": app["top_downloader"],
            "avatar_pool": app["avatar_pool"],
        },
        "favorites": {
            "top_category": cal["top_category"],
            "top_tag": cal["top_tag"],
            "top_book": top_book,
            "cover_pool": cal["cover_pool"],
        },
    }


class RunHandler(BaseHandler):
    @js
    @auth
    async def get(self):
        started = time.monotonic()
        now = time.monotonic()
        with _cache_lock:
            if _cache["data"] is not None and now - _cache["at"] < CACHE_TTL:
                logging.info("[annual_summary] cache hit age=%.1fs", now - _cache["at"])
                return {"err": "ok", "data": _cache["data"]}
        try:
            tool = AnnualSummary2026()
            tool.db = self.calibre_db
            t0 = time.monotonic()
            app = await self.run_sqlite_async(collect_app_stats, YEAR)
            t1 = time.monotonic()
            cal = await self.run_calibre_read_async(
                tool.calibre_stats,
                app["visited_candidates"],
                app["cover_ids"],
                app["items_with_time_ids"],
                app["book_year_seconds"],
            )
            t2 = time.monotonic()
            data = merge_stats(app, cal)
            elapsed = time.monotonic() - started
            logging.info(
                "[annual_summary] stats built app=%.0fms calibre=%.0fms total=%.0fms books=%d year_books=%d year_seconds=%d users=%d covers=%d avatars=%d",
                (t1 - t0) * 1000, (t2 - t1) * 1000, elapsed * 1000,
                data["books"]["total"], data["books"]["added_this_year"], data["reading"]["year_seconds"],
                data["users"]["total"], len(data["favorites"]["cover_pool"]), len(data["users"]["avatar_pool"]),
            )
        except Exception as err:
            logging.exception("[annual_summary] 统计失败")
            return {"err": "stats.failed", "msg": str(err)}
        with _cache_lock:
            _cache["data"] = data
            _cache["at"] = time.monotonic()
        return {"err": "ok", "data": data}
