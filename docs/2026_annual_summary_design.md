# 2026 年度小结 设计文档

> 状态：待 Review（尚未开始实现）
> 工具 ID：`annual_summary_2026` · 落地页：`/toolbox/annual_summary_2026`
> 参考：MyBooks Toolbox 工具开发指南、宿主现有统计口径（书库概览、阅读看板、分享服务）

## 1. 目标与范围

在 MyBooks 工具箱里做一个「2026 年度小结」页面：打开后自动播放一段有层次感的动画，按章节展示整个书库 2026 年的数据，包括藏书、读书、分享、用户、喜好五块内容，最后停在结尾页并支持重播。

范围与约束：

- 数据以整个书库的全部用户为准，不是单用户视角；只读，不改任何书库或统计数据。
- 统计年份固定为 2026（工具本身就叫 2026 年度小结）；日期切分沿用站点时区（`readings.date` 写入时已按站点时区切好）。
- 运行在宿主的 iframe 里（`/get/tool/annual_summary_2026/index.html`），宿主会按内容高度自动撑开 iframe，工具页面按单屏舞台设计，不出现内部滚动条。
- 固定深色沉浸视觉，不跟随宿主明暗主题切换；字体使用 MyBooks 已内置的 Inter（英文/数字）和 MiSans（中文）。
- 贴画先用占位框代替，占位框里写明对贴画的要求，后续直接替换成图片即可。
- 仅中文文案（manifest 的 `locales` 保持 `["zh"]`）。

不在本次范围：

- 不做图片导出/分享海报、不做历史年份切换、不做单用户年度报告、不新增后端统计表。

## 2. 需求口径与已确认决策

已在会话中确认的决策：

| 项目 | 结论 |
|---|---|
| 章节推进 | 自动播放 + 可切换：进入后自动逐章推进，底部有章节进度点，可点按钮/方向键切换上一章下一章、可暂停、可重播 |
| 喜好口径 | 类别、标签按 2026 年全库阅读时长累计最高者；最多被访问的一本书按 `items.count_visit`（打开阅读次数，与宿主热度榜一致） |
| 下载口径 | 年度下载 = `readings` 中 `action` 为 `download` 与 `push` 的记录数之和（含推送） |
| 分享口径 | 年度分享 = 2026 年新建的分享链接数（`book_shares.create_time` 在 2026 年） |
| 视觉主题 | 固定深色沉浸视觉，不随宿主明暗切换 |
| 下载最多用户口径 | 2026 年 `readings` 中 `download` 与 `push` 记录数最高的用户，与年度下载口径一致 |
| 书库用户数 | `readers` 表全部注册用户数，与宿主系统信息里的用户数一致 |
| 用户章节位置 | 独立章节，放在分享之后、喜好之前（章节顺序：开场 → 藏书 → 读书 → 分享 → 用户 → 喜好 → 结尾，共 7 章） |
| 喜好封面入场 | 喜好章节开场用 2026 年阅读时长最高的多本书的真实封面做入场动画，再落到内容卡片 |
| 用户头像入场 | 用户章节开场用书库多个用户的真实头像做入场动画，再落到两位榜首用户 |

## 3. 数据设计

### 3.1 数据来源

全部通过宿主已有的数据读取，不直接写库，也不新增表：

| 数据 | 来源 | 读取方式 |
|---|---|---|
| 总藏书数、标签、类别、书名、作者 | Calibre 书库 | Core API `self.api.calibre`：`all_book_ids()`、`get_field_map()`，在 `run_calibre_read_async` 只读线程池执行 |
| 入库时间、实体书标记与册数 | 应用库 `items` 表 | `Item.create_time`、`Item.book_type`、`Item.book_count`（`Item.create_time` 已由宿主 `ItemSyncService` 用 Calibre `timestamp` 回填，和书库概览的「每月入库」口径一致） |
| 阅读时长（总/年/月/日/按书） | 应用库 `readings` 表 | `action='read'` 的 `duration` 按 `date` 聚合 |
| 年度下载 | 应用库 `readings` 表 | `action IN ('download','push')` 且 `date` 在 2026 年 |
| 年度分享 | 应用库 `book_shares` 表 | `create_time` 在 2026 年的记录数 |
| 最多被访问的书 | 应用库 `items` 表 | `count_visit` 最大的书目，书名/作者回查 Calibre |
| 书库用户数、昵称与头像 | 应用库 `readers` 表 | `count(Reader.id)`；头像按宿主规则拼 URL：`avatar` 以 `http` 开头直接用，否则用 `/avatar/{avatar}`，为空用 `/avatar/reader.svg` |
| 年度阅读 / 下载排行 | 应用库 `readings` 表 | `action='read'` 按 `reader_id` 汇总 `duration`；`action IN ('download','push')` 按 `reader_id` 计数 |
| 封面与头像素材 | 宿主图片接口与 `readers` 表 | 封面用 `/get/thumb_120_200/{book_id}.jpg?size=120x200`；头像用上一行的头像 URL |

### 3.2 指标口径

**藏书**

- 总藏书数量：`len(all_book_ids())`，每本书目计 1（实体书按「种」计 1，副本不重复计）。
- 今年入库总数：2026 年内入库的书目数，按 `items.create_time` 落在 2026 年统计；没有 `items` 记录的书回退用 Calibre `timestamp` 判断年份。电子书与实体书都按书目各计 1。
- 入库最多的月份：2026 年 12 个月中入库书目数最多的月份；并列时取较早的月份。同时返回 12 个月的分布给柱状图使用。
- 实体书（`items.book_type = 1`）：
  - 实体书总数 = `sum(book_count)`，单位「册」；同时返回品种数 `count` 备用。
  - 实体书年入库 = 2026 年创建的实体书记录的 `sum(book_count)`，单位「册」。
  - 同一本实体书后来加册时 `create_time` 不变，这部分加册不计入年入库，属于已知近似。
  - 实体书总数为 0 时接口返回 `physical: null`，页面不显示实体书卡片。
- 书库等级（按总藏书数量，区间上界含在低一档）：

| 等级 | 数量区间 | 名称 |
|---|---|---|
| 0 | ≤ 1000 | 起步阶段 |
| 1 | 1001 ~ 10000 | 学富五车 |
| 2 | 10001 ~ 30000 | 汗牛充栋 |
| 3 | 30001 ~ 50000 | 浩如烟海 |
| 4 | > 50000 | 海纳百川 |

**读书**

- 总阅读时长：`readings` 中 `action='read'` 的全部 `duration` 之和（秒）。
- 年阅读时长：2026 年 `date` 范围内的阅读时长之和。
- 阅读最多的一月 / 一天：只在 2026 年内比较；并列时取较早的月份/日期。
- 页面按「小时 / 天」友好格式化，接口一律返回秒数，避免前端重复换算出错。

**分享**

- 年度下载：2026 年 `readings` 中 `action IN ('download','push')` 的记录数（页面标注「含推送」）。
- 年度分享：`book_shares.create_time` 落在 2026 年的记录数。已取消（`status=0`）但记录还在的计入；被物理删除的不计入。

**用户**

- 书库用户数：`readers` 表全部注册用户数（含管理员和默认用户，与宿主系统信息一致）。
- 年度阅读时长最长的用户：2026 年 `readings` 中 `action='read'` 按 `reader_id` 汇总 `duration` 最高且大于 0 的用户；并列取 `reader_id` 较小者。返回 `id`、昵称（`name` 为空时回退 `username`）、头像 URL、2026 年阅读秒数。
- 下载最多的用户：2026 年 `readings` 中 `action IN ('download','push')` 按 `reader_id` 计数最高且大于 0 的用户；并列取 `reader_id` 较小者。返回 `id`、昵称、头像 URL、次数。
- 头像 URL：`readers.avatar` 以 `http` 开头直接使用；否则拼 `/avatar/{avatar}`；为空时用 `/avatar/reader.svg`。
- 头像池 `avatar_pool`：给用户章节入场动画用的多用户头像列表，最多 12 个。优先取 2026 年阅读时长 Top 8 与下载 Top 8 的去重用户，不足时用其他注册用户按 `id` 升序补齐，保证两位榜首用户一定在里面。
- 没有 2026 年阅读/下载记录时 `top_reader` / `top_downloader` 为 `null`，页面对应位置显示「今年还没有阅读数据 / 下载数据」，头像池照常显示注册用户头像。

**喜好**（只看 2026 年的阅读时长）

- 最被喜欢的类别：把 2026 年每本书的阅读时长按 Calibre 自定义列 `#category` 归类累加，取累计时长最高的类别。类别为空的书不参与；没有 `#category` 列或全部为空时返回 `null`。
- 最被爱看的标签：把 2026 年每本书的阅读时长累加到它的每个标签上（一本书多个标签都加分），取最高者。过滤掉水印/引流标签（沿用书库画像的过滤词：雅书、yabook、分享、搜索、free、微信、公众号等），避免结果被广告标签占住。
- 最多被访问的一本书：`items.count_visit` 最大且大于 0 的书；并列取 `book_id` 较小者。书名、作者从 Calibre 读取，同时返回封面 `cover_url`。没有访问数据时返回 `null`。
- 封面池 `cover_pool`：给喜好章节入场动画用的真实书籍封面列表，最多 12 本。优先取 2026 年阅读时长最高的书（去重，含最多被访问那本）；阅读数据不足时用最多访问的书补齐，再不足用最近入库的书补齐；书库为空时返回空数组。封面 URL 统一为 `/get/thumb_120_200/{book_id}.jpg?size=120x200`。

### 3.3 接口返回结构

`GET /api/toolbox/tool/annual_summary_2026/run`（`@js` + `@auth`，已登录用户可访问）

```json
{
  "err": "ok",
  "data": {
    "year": 2026,
    "generated_at": "2026-12-26 10:00:00",
    "books": {
      "total": 12345,
      "added_this_year": 320,
      "monthly_added": [12, 18, 30, 22, 41, 25, 19, 128, 16, 8, 1, 0],
      "peak_month": 8,
      "peak_month_count": 128,
      "level": { "index": 1, "name": "学富五车", "min": 1001, "max": 10000 },
      "physical": {
        "titles": 30,
        "total_copies": 42,
        "added_copies_this_year": 5
      }
    },
    "reading": {
      "total_seconds": 12345678,
      "year_seconds": 1234567,
      "monthly_seconds": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      "peak_month": 3,
      "peak_month_seconds": 123456,
      "peak_day": "2026-08-17",
      "peak_day_seconds": 19200
    },
    "sharing": {
      "year_downloads": 456,
      "year_shares": 12
    },
    "users": {
      "total": 128,
      "top_reader": {
        "id": 12,
        "name": "阿橙",
        "avatar": "/avatar/12.png",
        "seconds": 1234567
      },
      "top_downloader": {
        "id": 8,
        "name": "小满",
        "avatar": "https://q.qlogo.cn/...",
        "downloads": 96
      },
      "avatar_pool": ["/avatar/12.png", "/avatar/reader.svg"]
    },
    "favorites": {
      "top_category": { "name": "小说", "seconds": 234567 },
      "top_tag": { "name": "科幻", "seconds": 345678 },
      "top_book": {
        "book_id": 1024,
        "title": "三体",
        "authors": ["刘慈欣"],
        "visits": 86,
        "cover_url": "/get/thumb_120_200/1024.jpg?size=120x200"
      },
      "cover_pool": [
        { "book_id": 1024, "title": "三体", "cover_url": "/get/thumb_120_200/1024.jpg?size=120x200" }
      ]
    }
  }
}
```

说明：

- `physical`、`peak_month`、`peak_day`、`top_reader`、`top_downloader`、`top_category`、`top_tag`、`top_book` 在没有数据时为 `null`，前端显示对应的空状态文案。
- `avatar_pool`、`cover_pool` 在没有可用数据时为空数组 `[]`，前端跳过对应入场动画。
- `monthly_added` 固定 12 项（1~12 月），未到的月份为 0；`monthly_seconds` 同理。
- 失败时返回 `{"err": "stats.failed", "msg": "..."}`，与书库画像保持一致。

### 3.4 查询与性能

- 应用库查询全部是聚合 SQL，不把 `readings` 明细拉进内存：
  - 年度阅读：`SELECT date, SUM(duration) FROM readings WHERE action='read' AND date BETWEEN :start AND :end GROUP BY date`
  - 按书阅读时长：`SELECT book_id, SUM(duration) FROM readings WHERE action='read' AND date BETWEEN :start AND :end GROUP BY book_id`
  - 总阅读时长：`SELECT SUM(duration) FROM readings WHERE action='read'`
  - 入库分布：按 `strftime('%Y-%m', items.create_time)`、`book_type` 分组统计 `count(book_id)` 与 `sum(book_count)`，只取 2026 年范围
  - 年度下载：`SELECT COUNT(*) FROM readings WHERE action IN ('download','push') AND date BETWEEN :start AND :end`
  - 年度分享：`SELECT COUNT(*) FROM book_shares WHERE create_time >= :start AND create_time < :end`
  - 用户数：`SELECT COUNT(*) FROM readers`
  - 年度阅读排行：`SELECT reader_id, SUM(duration) FROM readings WHERE action='read' AND date BETWEEN :start AND :end GROUP BY reader_id ORDER BY 2 DESC LIMIT 8`
  - 年度下载排行：`SELECT reader_id, COUNT(*) FROM readings WHERE action IN ('download','push') AND date BETWEEN :start AND :end GROUP BY reader_id ORDER BY 2 DESC LIMIT 8`
  - 头像池：用上面两个排行里的 `reader_id` 加 `readers.id` 顺序补足，取 `name`、`username`、`avatar`，最多 12 个
  - 封面池：按书阅读时长降序取最多 12 个 `book_id`，不足时按 `items.count_visit` 降序、再按 `book_id` 降序补齐
- Calibre 侧只读字段：`tags`、`#category`、`timestamp`（仅用于无 `items` 记录的书），以及封面池和最多访问书的 `title`、`authors`；在 `run_calibre_read_async` 只读线程池执行，不阻塞 IOLoop。
- 封面 URL、头像 URL 都由后端拼好返回，前端只负责 `<img>` 加载和失败兜底。
- 结果在模块级内存缓存 60 秒（带锁），刷新页面不会重复扫表；日志记录缓存命中与各阶段耗时。

### 3.5 边界与回退

- 书库为空：总藏书 0，等级为「起步阶段」，其余指标为 0 或 `null`，页面照常播放并在藏书章节显示「书库还是空的」。
- 2026 年没有任何阅读：年阅读时长为 0，阅读最多月/日为 `null`，喜好三项为 `null`，页面显示「今年还没有阅读记录」。
- Calibre 没有 `#category` 列或 `get_field_map` 抛 `KeyError`：按无类别处理，不影响其他数据。
- 年度下载/分享为 0：照常显示 0，不隐藏章节。
- 单本最多访问的书在 Calibre 里查不到（数据不一致）：`top_book` 返回 `null`。
- 没有注册用户（`readers` 为空）：用户数为 0，两位榜首为 `null`，头像池为空数组。
- 头像或封面加载失败（外链头像 404/超时、书没有封面或无权限 404）：前端用渐变圆形 / 渐变书封占位，不出现破图。
- 封面池或头像池不足 3 个：跳过对应入场动画，直接显示章节内容。
- 接口异常：前端进入错误态，显示原因和「重试」按钮，背景动画继续。

### 3.6 数据访问原则（Core API 优先，必要时直连内部）

这个工具以前端体验为重点：页面需要什么数据就尽量拿全，不因为 Core API 没封装就砍功能。访问顺序和边界：

1. **书库元数据优先走 Core API**：书目总数、标签、类别、书名、作者用 `self.api.calibre.all_book_ids()` / `get_field_map()`，在 `run_calibre_read_async` 只读线程池执行，不碰 Calibre 内部对象。
2. **Core API 没封装的应用库数据直接访问内部模型**：`readings`（阅读/下载/推送）、`items`（入库时间、实体书、访问次数）、`book_shares`（分享）、`readers`（用户数、昵称、头像）在 Core API 里没有对应方法，允许工具后端 `from webserver.models import Item, Reading, BookShare, Reader`，用 `self.session` / handler 的 `self.sqlite_session` 做只读聚合查询；站点时区和日期边界用 `webserver.site_time`，字段常量用 `webserver.constants`。
3. **资源 URL 沿用宿主规则**：封面 `/get/thumb_120_200/{book_id}.jpg?size=120x200`，头像 `/avatar/{avatar}` 或 `/avatar/reader.svg`，不自己生成或转存图片；权限沿用宿主当前用户，封面 404 由前端兜底占位。
4. **依赖集中、可降级**：内部依赖的 import 和查询函数集中在 `backend/tool.py` 上半部分，写清依赖的表名和字段；每块内部查询各自 try/except，失败只影响对应指标（返回 0 / `null` / 空数组）并打日志，不阻断整页。
5. **只读**：所有内部访问只读，不写库、不改宿主状态、不注册后台任务。
6. 后续宿主 Core API 如果补上对应能力，只替换 `backend/tool.py` 里的查询函数，前端不用动。

## 4. 页面结构与章节脚本

整页是一个固定一屏的舞台（100vh），中间一张玻璃内容卡片，背景是流动的彩色模糊层，卡片周围分布贴画占位。共 7 个章节，自动推进：

| 章节 | 时长 | 主题色 | 内容 |
|---|---|---|---|
| 0 开场 | 3.6s | 橙 + 数字金 | 大号「2026」+「年度小结」+ 副标题「这一年的书库，和读过的每一页」+ 提示「自动播放中，可随时暂停或切换」 |
| 1 藏书 | 8s | 焦橙 + 橙 | 总藏书数（数字滚动）、今年入库数、入库最多的月份（含 12 个月柱状图）、书库等级（5 档刻度 + 当前档高亮）、实体书卡片（有实体书才显示） |
| 2 读书 | 8s | 橙 + 数字金 | 今年阅读时长（主数字）、累计阅读时长、阅读最多的一月、阅读最多的一天（含 12 个月阅读时长柱状图） |
| 3 分享 | 6.5s | 焦橙 + 橙 | 年度下载（含推送）、年度分享（2026 年新建链接），两个大数字并排 |
| 4 用户 | 7s | 橙 + 数字金 | 书库用户数（数字滚动）、年度阅读时长最长的用户（头像 + 昵称 + 阅读时长）、下载最多的用户（头像 + 昵称 + 下载次数）；入场为多用户头像动画 |
| 5 喜好 | 8.5s | 焦橙 + 橙 | 入场为多本书封面动画；最被喜欢的类别、最被爱看的标签（各带 2026 年阅读时长）、最多被访问的一本书（小封面 + 书名 + 作者 + 打开次数） |
| 6 结尾 | 停留 | 橙 + 数字金 | 一句话汇总（藏书/新增/阅读/下载/分享/用户数）+ 弧形排列的书籍封面（同喜好页入场封面，保持弧度）+「再看一遍」按钮 |

各章节内容细则：

- **开场**：`2026` 用 Inter 700 超大字号，渐变文字；上方小标签「MyBooks · 年度小结」；下方三行文案依次入场。
- **藏书**：
  - 章节标签「01 · 藏书」，主标题「书库的家底」。
  - 主数字：总藏书数量 + 单位「本」；副文案「今年入库 N 本」。
  - 两个并排小指标：入库最多的月份（「8 月 · 128 本」）、今年入库总数（与主数字重复时不单独放，改为等级说明）。
  - 12 个月柱状图：12 根细柱，最高月高亮并标数值，其余为低透明度渐变柱；柱子依次长高。
  - 等级条：5 个刻度（起步阶段 / 学富五车 / 汗牛充栋 / 浩如烟海 / 海纳百川），当前档位加粗高亮并带光晕，其余半透明。
  - 实体书卡片（`physical != null`）：「实体书 42 册 · 今年新增 5 册」。
- **读书**：
  - 章节标签「02 · 读书」，主标题「翻过的页数」。
  - 主数字：2026 年阅读时长（如「128 小时 30 分」），下面小字「累计阅读 1,240 小时」。
  - 两个并排小指标：阅读最多的一月（「3 月 · 42 小时」）、阅读最多的一天（「8 月 17 日 · 5 小时 20 分」）。
  - 12 个月阅读时长柱状图，样式同藏书。
  - 今年阅读时长为 0：主数字显示「0 分钟」，下方显示「今年还没有阅读记录」，柱状图区域替换为一句提示。
- **分享**：
  - 章节标签「03 · 分享」，主标题「传出去的书」。
  - 两张并排大数字卡片：年度下载（数字 +「次」，注「含推送」）、年度分享（数字 +「个」，注「2026 年新建分享链接」）。
  - 数字背后有一个缓慢旋转的细线圆环做动态装饰。
- **用户**：
  - 章节标签「04 · 用户」，主标题「一起读书的人」。
  - 主数字：书库用户数 + 单位「位」；副文案「2026 年，大家一起读了 N 小时」。
  - 两张并排的榜首卡片：左边「今年读得最久」——圆形头像 + 昵称 + 2026 年阅读时长；右边「今年下载最多」,, 圆形头像 + 昵称 + 2026 年下载次数（含推送）。头像带主色描边和轻微呼吸光晕。
  - 入场：多用户头像从四周飞入并在卡片中央围成一圈，随后落到两位榜首卡片上（细则见 6.2）。
  - 某项为 `null` 时对应卡片显示「今年还没有阅读数据 / 下载数据」。
- **喜好**：
  - 章节标签「05 · 喜好」，主标题「大家都爱读什么」。
  - 入场：多本真实书籍封面依次飞入排成扇形，再收拢淡出（细则见 6.2）。
  - 三行列表（每行一张小玻璃条）：最被喜欢的类别、最被爱看的标签、最多被访问的一本书；前两项右侧显示 2026 年累计阅读时长，第三项左侧带 48×64 的小封面，右侧显示作者与「被打开 N 次」。
  - 某项为 `null` 时显示「暂无数据」。
- **结尾**：
  - 大标题「2026，读到这里」，一句话汇总今年的书库数据（藏书、新增、阅读时长、下载、分享、用户数），落款「数据范围：全库所有用户 · 统计截至 {generated_at}」。
  - 中间展示弧形排列的书籍封面：取喜好页 `cover_pool` 最多 12 本，沿用入场动画的弧形公式（水平偏移 40px/本、纵向弧度 8px/本、倾斜 5°/本），进入结尾页时依次从下方飞入并停在弧线上；卡片高度随封面排列自动撑开，窄屏和低高度下按比例缩小。
  - 「再看一遍」主按钮（回到开场重新自动播放）；不自动跳转。

## 5. 视觉设计

### 5.1 设计风格选型（design-style）

用 design-style skill 的 prompts 对候选风格做了对比，最终选定 **Web3（暗黑橙金）**：

| 候选风格 | 主色调 | 结论 |
|---|---|---|
| Web3（暗黑橙金） | 纯黑 `#030304` / 表面 `#0F1115` + 橙 `#F7931A` + 焦橙 `#EA580C` + 数字金 `#FFD600` + 灰蓝 `#94A3B8` | 选定：暗底 + 同色系橙金，暖调统一、色数少 |
| Maximalism / Dopamine | 深色底 + 5 个高饱和强调色（品红/青/黄/橙/紫） | 放弃：5 色轮换加多彩光斑，页面太杂 |
| ModernDark（Linear） | 近黑 + 单一靛蓝 `#5E6AD2` | 备选：质感好但偏冷色，与暖橙诉求不一致 |
| MinimalDrak | 深石板黑 + 单一琥珀 `#F59E0B` | 备选：最克制，但暖色层次少 |
| BoldTypography | 黑白 + 朱橙 `#FF3D00` | 备选：装饰最少，动感偏弱 |
| Kinetic / Vaporwave / PlayfulGeometric | — | 不采用：硬边海报、CRT 霓虹、浅色纸感，和深色沉浸舞台及书籍主题不搭 |

落地原则：

- 整页只用一组暖橙金：橙 `#F7931A` 做主强调，焦橙 `#EA580C` 做深色端，数字金 `#FFD600` 做高光端；青色、品红、紫色等其它色相全部去掉。
- 背景只保留 3 个同色系低透明度大光斑和少量白色/橙色细线几何元素，不再用 5 色光斑和彩色孟菲斯图形。
- 第一眼是「暗底 + 暖光」：纯黑到深灰的舞台，橙金光斑缓慢流动；第二眼是「数据」：中间卡片只放当前章节，每章一个主数字，主数字字号是正文的 4–6 倍。
- 背景一直在动，主体按章节节拍入场，不让所有元素同时乱动。
- 文案口吻：短句、口语化，数据说明写清口径（如「含推送」「2026 年新建分享链接」）。

### 5.2 设计系统定义（token）

颜色（基于 Web3 暗黑橙金，固定深色，不随宿主切换）：

| 变量 | 值 | 用途 |
|---|---|---|
| `--bg-0` | `#030304` | 页面底色（纯黑） |
| `--bg-1` | `#0F1115` | 底色渐变中段（深灰黑） |
| `--ink` | `#FFFFFF` | 主文字 |
| `--ink-2` | `#CBD5E1` | 次级文字 |
| `--ink-3` | `#94A3B8` | 说明文字、占位文字 |
| `--glass` | `rgba(15,17,21,0.72)` | 内容卡片底（深灰黑半透明） |
| `--glass-border` | `rgba(255,255,255,0.08)` | 卡片描边 |
| `--orange` | `#F7931A` | 主强调色（橙） |
| `--orange-deep` | `#EA580C` | 强调色深色端（焦橙） |
| `--gold` | `#FFD600` | 强调色高光端（数字金） |
| `--muted` | `#94A3B8` | 次要信息、辅助标签 |
| `--border` | `#1E293B` | 分隔线、控件描边 |
| `--ok` | `#F7931A` | 成功/等级高亮 |
| `--danger` | `#EA580C` | 错误提示 |

章节强调色（全部在同一组橙金里，舞台根节点挂 `data-chapter`，切换时 `--accent-a` / `--accent-b` 600ms 过渡）：

| 章节 | 主色 `--accent-a` | 辅色 `--accent-b` |
|---|---|---|
| 0 开场 | 橙 `#F7931A` | 数字金 `#FFD600` |
| 1 藏书 | 焦橙 `#EA580C` | 橙 `#F7931A` |
| 2 读书 | 橙 `#F7931A` | 数字金 `#FFD600` |
| 3 分享 | 焦橙 `#EA580C` | 橙 `#F7931A` |
| 4 用户 | 橙 `#F7931A` | 数字金 `#FFD600` |
| 5 喜好 | 焦橙 `#EA580C` | 橙 `#F7931A` |
| 6 结尾 | 橙 `#F7931A` | 数字金 `#FFD600` |

字体（不引入外部字体，沿用 MyBooks 内置）：

- 英文与数字：Inter（`/static/fonts/inter/Inter-var-latin.woff2`、`Inter-var-latin-ext.woff2`，可变字重 100–900）。
- 中文：MiSans（`/static/fonts/MiSans-Regular.woff2`、`MiSans-Medium.woff2`、`MiSans-Bold.woff2`，对应 400/500/700）。
- `font-family: 'Inter', 'MiSans', -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif`；数字 `font-variant-numeric: tabular-nums`，避免滚动抖动。
- 字重：主数字 800、章节标题 700、正文 400/500；字距：主数字 -0.04em、章节标签 0.14em。
- 字号：章节标签 12px/600；章节标题 28–34px/700；主数字 `clamp(52px, 8vw, 96px)`/800；小指标数字 24–28px/700；正文 15–16px；注释 12–13px。
- 渐变文字只用在开场「2026」、主数字和结尾标题（`background-clip: text`，从 `--accent-a` 到 `--accent-b`），不用多重 `text-shadow`。
- 字体文件加载失败时自动回退到系统字体，布局不塌。

形状、边框、阴影：

- 圆角：内容卡片 28px、小卡片/玻璃条 18px、封面 8px、按钮和章节点用 pill（9999px）。
- 边框：卡片 1px `rgba(255,255,255,0.08)`；贴画占位、次按钮、榜首徽章用 2px 虚线强调色；不用 4px/8px 粗边框。
- 阴影：卡片用多层柔和阴影 + 顶部 1px 内高光（`inset 0 1px 0 rgba(255,255,255,0.08)`、`0 24px 80px rgba(0,0,0,0.6)`、`0 0 60px rgba(247,147,26,0.05)`）；主按钮、峰值柱、榜首头像用双色柔光 `0 0 24px accent-a(0.35), 0 0 48px accent-b(0.2)`；不用硬边偏移阴影。

图案纹理（只铺在背景层，不进卡片）：

- 点阵：`radial-gradient(circle, currentColor 1px, transparent 1px)`，间距 24px，透明度 0.06，颜色跟随 `--accent-a`。
- 斜纹：`repeating-linear-gradient(45deg, transparent 0 12px, rgba(255,255,255,0.03) 12px 24px)`。
- 贴画占位内部：45° 斜纹 + 2px 虚线强调色边框。

组件规范：

- 主按钮（结尾「再看一遍」）：三色渐变（`--accent-a → --accent-b → --accent-a`）胶囊，白色粗体文字，发光阴影；hover 上浮 2px、光晕加强。
- 次按钮 / 控制按钮：玻璃底 `rgba(255,255,255,0.06)` + 1px 描边；hover 底色到 0.12、描边变 `--accent-a`。
- 底部控制条：玻璃胶囊（`backdrop-filter: blur(20px)`），上一章 / 暂停 / 章节点 / 下一章；当前章节点拉长成 accent 渐变 pill。
- 背景音乐：`frontend/assets/music/background.mp3` 循环播放，音量 0.55，打开页面默认尝试播放；右上角章节计数旁放圆形音频按钮，播放中显示声波图标并高亮主色，暂停/静音显示带叉喇叭图标，点击切换播放/暂停；浏览器拦截自动播放时按钮先显示静音态，首次点击或按键后恢复播放，音频加载失败时隐藏按钮。
- 章节标签：12px、字距 0.14em、`--accent-a` 色，前面带一个小圆点。
- 数据小卡（小指标、榜首卡片、喜好三行）：玻璃底 + 1px 描边 + 18px 圆角；榜首卡片加 2px 虚线 accent 边框。
- 柱状图、等级条、圆环、封面/头像按 5.4 / 5.7 执行；贴画占位按 5.5 执行。

动效 token：

- 入场 520ms `cubic-bezier(0.16, 1, 0.3, 1)`，元素错峰 70ms；退场 320ms。
- 背景光斑 26–46s `ease-in-out infinite alternate`；贴画浮动 6–9s；章节强调色切换 600ms。
- 数字滚动 900–1200ms easeOutCubic；柱状图生长 400ms easeOut。
- 所有动效只改 `transform` / `opacity` / CSS 变量颜色，不触发布局重排。

反模式（不要做）：

- 不在卡片内叠点阵、斜纹或多重文字阴影，数据必须清晰。
- 不用 4px 以上粗边框和硬边偏移阴影包数据卡。
- 不用 CRT 扫描线、终端字体、透视网格。
- 不引入外部字体、图标库或图片素材（贴画先占位）。
- 不让背景动画影响文字对比度和阅读。

### 5.3 背景与层次

从下到上分 5 层（全部纯 CSS 实现，不引入图片和第三方库）：

1. **底色层**：纯黑到深灰黑渐变（`#030304` → `#0F1115` → `#030304`）+ 两处大范围径向渐变（顶部橙 `rgba(247,147,26,0.14)`、底部焦橙 `rgba(234,88,12,0.1)`）；上面叠点阵和斜纹两层极低透明度纹理。
2. **模糊光斑层（远景，重模糊）**：3 个同色系大圆形色块（橙 560px 透明度 0.18、焦橙 480px 透明度 0.16、数字金 320px 透明度 0.07），`filter: blur(120px)`，`mix-blend-mode: screen`，30–42s 的缓慢漂移/缩放循环，起始位置错开。
3. **中景几何层（半模糊 + 清晰混合）**：
   - 2 个带 `backdrop-filter` 的玻璃球（轻微模糊，缓慢上下浮动）；
   - 2 个模糊光环（`filter: blur(7px)`，橙和数字金低透明度）；
   - 清晰的细线几何元素：1 个细线圆环、橙和数字金小圆点各 1 个、2 个白色十字星（透明度 0.2–0.4，不同速度浮动/自转）；不再用三角形、方块、波浪线等彩色图形；
   - 卡片背后一个超大半透明「2026」描边数字水印，增加纵深。
4. **内容层**：居中的玻璃卡片（见 5.4），锐利清晰。
5. **贴画层**：6 个贴画占位分布在卡片四周，部分压住卡片边角，缓慢浮动（见 5.5）。

指针视差：桌面端鼠标移动时，远景光斑层最多位移 8px、中景几何层最多位移 14px、卡片几乎不动（2px 以内），用 `requestAnimationFrame` 节流；触屏和 `prefers-reduced-motion` 下关闭。

### 5.4 内容卡片

- 位置：舞台正中，宽度 `min(620px, 92vw)`；内边距 `clamp(24px, 4vw, 40px)`；圆角 28px。
- 材质：`background: var(--glass)` + `backdrop-filter: blur(24px) saturate(140%)` + 1px `var(--glass-border)` 描边 + 多层柔和外阴影（`inset 0 1px 0 rgba(255,255,255,0.08)`、`0 24px 80px rgba(0,0,0,0.6)`、`0 0 60px rgba(247,147,26,0.05)`）；卡片内部不加点阵和斜纹。
- 结构统一为四段：顶部章节标签（如「01 · 藏书」）→ 标题 → 数据主体 → 底部说明/注释；不同章节只替换中间的数据主体。
- 卡片顶部装饰：所有章节卡片上沿居中放三本真实书封面（中间一本直立，左右两本向外倾斜 22° 展开并与中间一本相互搭接，底部对齐像插在一起）；三本封面按章节轮换，以 `cover_pool` 为池，第 N 章取第 N、N+1、N+2 本（循环取模）；封面加载失败退回首字渐变，无封面池时隐藏；整体悬在卡片上沿外侧，不占卡片内部排版高度。
- 卡片高度预算：在 1280×720 视口（iframe 高度约 656px）内完整显示不滚动；内容最多的藏书/读书章节控制在 520px 高度以内。
- 柱状图：12 根圆角细柱，从底部生长，非峰值柱为当前章节主色的 35% 透明度，峰值柱为不透明渐变并带数值标签；柱下方标注 1–12 月（只标 1、4、7、10 和峰值月，避免拥挤）。
- 等级条：5 段水平刻度，当前档位用主色填充并加文字标签，其余档位显示为半透明短条，下方一行小字说明当前档位的区间（如「1001–10000 本」）。

### 5.5 贴画占位规范

页面先在对应位置放虚线占位框，框里直接写出对贴画的要求；后续拿到图后把占位内容替换成 `<img>` 即可，容器尺寸和定位不变。

| 编号 | 位置 | 画布尺寸 | 主题 | 内容与风格要求 |
|---|---|---|---|---|
| S1 | 左上，压住卡片左上角 | 320×320 | 藏书堆叠 | 3–4 本横向叠放的书 + 小星星，最上面一本微微翻开；扁平插画 + 柔和渐变 |
| S2 | 右上，压住卡片右上角 | 300×300 | 摊开的书 | 摊开的书，书页向上飞出 2–3 张纸片或小符号 |
| S3 | 左侧中部 | 220×300 | 书签与胶带 | 一条垂下的书签 + 一段半透明胶带，可带「2026」字样 |
| S4 | 右侧中部 | 240×240 | 沙漏 / 小时钟 | 阅读时长意象，沙漏或圆钟，带流动的沙或指针 |
| S5 | 左下 | 260×260 | 纸飞机 / 分享气泡 | 纸飞机从打开的信封或对话气泡里飞出 |
| S6 | 右下 | 260×260 | 爱心奖章 / 书签 | 带爱心的奖章或书签，可含「TOP」字样 |

通用要求：

- 格式：透明背景 WebP（2x，保留 alpha 通道）优先，也可用 PNG 或 SVG，单张不超过 80KB；主体占画布约 80%，四周留 8%–10% 安全边距。
- 风格：扁平插画 + 柔和渐变 + 轻微颗粒感；颜色只用橙 `#F7931A`、焦橙 `#EA580C`、数字金 `#FFD600`，可加暖白/浅灰做书页和胶带点缀，明度要够，在深色底上能看清。
- 不要投影、不要外发光、不要白色描边（深色底上会脏）；不要写长文字。
- 占位框显示内容示例（未放图时）：「贴画 01 · 藏书堆叠 · 320×320 · 透明 WebP/PNG/SVG」；占位框为 2px 虚线强调色圆角框 + 45° 斜纹半透明底，不抢主体；放图后改为透明背景图片容器。
- 动效：每张贴画缓慢上下浮动并轻微摆动（±2°）；对应章节激活时放大到 1.05 并高亮虚线边框。
- 响应式：宽度 < 1100px 时缩到 0.75 倍并向四角收；< 768px 时只保留 S1、S6 缩小版或全部隐藏（不遮挡卡片内容）。

**存放路径与命名**

- 目录：`frontend/assets/stickers/`（随工具一起打包进 zip，页面用相对路径引用）。
- 文件名与导出尺寸（2x）：

| 编号 | 文件名 | 导出尺寸 | 生成画布建议 |
|---|---|---|---|
| S1 | `s1-books-stack.webp` | 640×640 | 1:1 |
| S2 | `s2-open-book.webp` | 600×600 | 1:1 |
| S3 | `s3-bookmark-tape.webp` | 440×712 | 3:5 |
| S4 | `s4-hourglass-clock.webp` | 480×480 | 1:1 |
| S5 | `s5-paper-plane.webp` | 520×520 | 1:1 |
| S6 | `s6-heart-medal.webp` | 520×520 | 1:1 |

- 矢量版可用同名 `.svg` 代替 `.webp`；单张不超过 80KB（WebP 用 `cwebp -q 80 -alpha_q 100` 压缩，PNG 用 TinyPNG，SVG 用 SVGO）。
- 当前 6 张透明 WebP 已放入 `frontend/assets/stickers/`（单张 31–47KB，总计约 212KB，原 PNG 已移除），HTML 里已用 `<img class="sticker-img" src="assets/stickers/..." alt="...">` 替换占位文字，`.sticker-slot` 已去掉虚线边框和斜纹底，改为 `drop-shadow` + 激活时主色光晕。
- 如后续替换图片，保持文件名和容器尺寸不变即可。

**通用 Prompt 前缀（每张都拼接在单张描述前）**

中文：

> 扁平插画贴纸，柔和渐变上色，轻微颗粒质感；深色背景用的明亮配色，只用橙 #F7931A、焦橙 #EA580C、数字金 #FFD600，可加暖白或浅灰点缀；主体居中，占画面约 80%，四周留 8%–10% 安全边距；透明背景；不要投影、不要外发光、不要白色描边、不要长文字、不要背景场景、不要边框。

English：

> Flat vector sticker illustration, soft gradients, subtle grain texture, bright palette for dark UI background, use only orange #F7931A, deep orange #EA580C and gold #FFD600, with optional warm white or light gray accents; centered subject occupying about 80% of canvas with 8-10% safe margin; transparent background; no drop shadow, no outer glow, no white outline, no long text, no background scene, no frame.

负向提示词（Negative Prompt）：

> drop shadow, outer glow, white outline, thick black outline, photorealistic, 3D render, background scene, frame, border, watermark, long text, blurry, low contrast, cut off edges

**单张 Prompt**

- **S1 藏书堆叠**（640×640）
  - 中文：三到四本横向叠放的书，书脊朝外、略微错开，最上面一本微微翻开露出书页；书堆旁点缀两颗小星星和一个小圆点；书身用橙、焦橙、数字金做主色，书页用暖白渐变；圆润可爱，适合深色年度总结页面。
  - English: A stack of 3-4 horizontal books slightly offset with spines facing front, the top book slightly open showing pages, two small sparkles and a dot beside the stack; books in orange, deep orange and gold, pages in warm white gradient; rounded and cute for a dark annual summary page.
- **S2 摊开的书**（600×600）
  - 中文：一本摊开的书，书页向上飞起两三张纸片和小符号（星星、小圆点、书签角）；书页用暖白渐变，封面用橙和数字金；轻盈、向上飘动的构图。
  - English: An open book with 2-3 pages and small symbols (stars, dots, bookmark corner) flying upward from it; pages in warm white gradient, cover in orange and gold; light, airy upward composition.
- **S3 书签与胶带**（440×600）
  - 中文：一条从上方垂下的长书签，顶端贴着一小段半透明胶带，书签下端剪成燕尾形，书签上写简洁的「2026」数字；主色橙和数字金，胶带用暖白半透明。
  - English: A long bookmark hanging from the top with a strip of translucent tape at the top, swallowtail cut at the bottom, minimal "2026" numerals on the bookmark; main colors orange and gold, tape in translucent warm white.
- **S4 沙漏 / 小时钟**（480×480）
  - 中文：一个圆润的小沙漏，玻璃部分半透明，里面的沙子用数字金，边框和底座用橙和焦橙；或者换成圆形小闹钟，指针指着阅读时间；整体简洁圆润。
  - English: A rounded small hourglass with translucent glass, gold sand inside, frame and base in orange and deep orange; or a round small alarm clock with hands; simple and rounded.
- **S5 纸飞机 / 分享气泡**（520×520）
  - 中文：一架纸飞机从打开的信封或对话气泡里飞出，后面带一条虚线飞行轨迹和小星星；纸飞机用暖白渐变，信封用焦橙和橙。
  - English: A paper plane flying out of an open envelope or chat bubble, with a dashed trail and small stars behind it; paper plane in warm white gradient, envelope in deep orange and orange.
- **S6 爱心奖章 / 书签**（520×520）
  - 中文：一枚带爱心图案的圆形奖章，下方垂着两条短丝带，奖章上可带小号「TOP」字样；主色橙、焦橙和数字金，高光柔和。
  - English: A round medal with a heart symbol and two short ribbons hanging below, small "TOP" lettering on the medal; main colors orange, deep orange and gold, soft highlights.

**出图检查**

- 导出前确认背景是真透明（WebP/PNG 带 alpha，边缘没有白边或深色底残留）。
- 如果用不支持透明底的生成工具：先生成纯色深底版本，再用抠图/去背工具处理；也可以直接用 SVG 手写或代码绘制。
- 主体在深色底上预览一次，确认轮廓清晰、不发光不糊边；单张体积压到 80KB 以内后放入 `frontend/assets/stickers/`。

### 5.6 响应式

- 桌面（≥ 1100px）：完整布局，卡片居中，6 张贴画环绕。
- 平板（768–1099px）：卡片宽 92vw，贴画缩小并靠近四角，中景几何元素减少。
- 手机（< 768px）：卡片占满宽度，主数字用 `clamp()` 缩小，两列指标改为单列或紧凑两列，贴画隐藏，控制条贴底；仍保持一屏不滚动。
- 低高度（< 620px）：减少卡片上下留白和柱状图高度，保证内容不被裁切。
- 所有尺寸下页面都不出现内部滚动条（宿主 iframe `scrolling="no"`）。

### 5.7 封面与头像素材

- 书籍封面卡：72×100px（小屏 56×78），圆角 8px，1px 半透明白描边，柔和阴影；图片 `object-fit: cover`；加载失败时用当前章节主色渐变底 + 书名首字占位。
- 用户头像：圆形 56px（榜首卡片 72px，带 2px 强调色描边和双色柔光呼吸）；`object-fit: cover`；加载失败时用渐变底 + 昵称首字占位。
- 封面/头像元素在入场动画期间 `pointer-events: none`、`aria-hidden="true"`，不参与读屏和点击。
- 素材只在对应章节可见时开始加载，避免一次请求几十张图；切换章节时清掉上一章的动画节点。

## 6. 动效与交互

### 6.1 章节状态机

- 状态：`loading` → `playing` / `paused` → `ended`（停在结尾页）。
- 每个章节有固定停留时长：开场 3.6s、藏书 8s、读书 8s、分享 6.5s、用户 7s、喜好 8.5s、结尾不自动推进。
- 计时用 `requestAnimationFrame` 记录剩余时间，顶部 2px 进度条随剩余时间缩短；切换章节时重置为该章完整时长；暂停后从剩余时间继续；窗口隐藏（`visibilitychange`）时自动暂停计时，回到前台继续。
- 手动点章节点/上一章/下一章会立刻切到目标章节并重置计时；到结尾页后计时停止，不再循环（点「再看一遍」回到开场重新播放）。
- 进入页面拿到数据后从开场开始自动播放；数据请求失败时不进入播放。

### 6.2 入场与数字动画

- 章节切换：旧章节 320ms 淡出并轻微上移缩小，新章节 520ms 淡入并从下方 18px 滑入；新章节内各元素按「标签 → 标题 → 主数字 → 小指标 → 图表 → 注释」顺序错峰 70ms 入场。
- 数字滚动：主数字和指标数字用 `requestAnimationFrame` 做 900–1200ms 的 easeOutCubic 滚动，进入章节时触发，切回该章会重新滚动；数字带千分位逗号。
- 柱状图：进入章节后柱子按 40ms 间隔从 0 长到目标高度（400ms easeOut），峰值柱最后弹出数值标签。
- 等级条：当前档位从 0 宽度填充到满格，并出现一次高亮光晕。
- 圆环：分享章节的装饰圆环匀速旋转；背景光斑、几何元素、贴画按 5.3 / 5.5 的描述持续循环。
- 封面入场（喜好）：进入章节后最多 12 张封面卡从卡片下方和两侧依次飞入（每张延迟 45ms，500ms easeOut），按扇形排开并轻微旋转，停留约 1s 后向中心收拢淡出（350ms），随后露出喜好三行内容；封面不足 3 张时跳过动画直接显示内容。
- 头像入场（用户）：进入章节后最多 12 个圆形头像从四周沿弧线飞入，在卡片中央围成一圈缓慢旋转（约 1.2s），随后向两侧分开缩小，落到两位榜首卡片头像的位置，同时用户数和榜首信息淡入；头像不足 3 个时跳过动画。
- 所有动画只改 `transform` / `opacity`（柱高用 `scaleY` 或高度过渡），避免触发布局重排。

### 6.3 控制方式

- 底部居中一条玻璃胶囊控制条：上一章按钮、暂停/播放按钮、章节圆点（7 个，当前点拉长高亮，可点击跳转）、下一章按钮。
- 键盘：`←` / `→` 切换章节，空格暂停/继续，`R` 重播（结尾页可用）。
- 章节切换按钮在第一/最后一章时禁用对应方向；结尾页不显示自动播放进度条。
- 点击卡片内文字不触发切换，避免误触。

### 6.4 降级与无障碍

- `prefers-reduced-motion: reduce`：关闭背景光斑漂移、视差、浮动和贴画摆动；数字直接显示最终值；章节切换改为 150ms 纯淡入淡出；自动播放保留，可用暂停。
- 按钮都是原生 `<button>` 并带 `aria-label`；章节点带 `aria-current="step"`；进度条带 `role="progressbar"`。
- 非当前章节使用 `hidden` 隐藏，读屏只读到当前章节；卡片容器带 `role="region"` 和当前章节标题。
- 焦点样式：2px 青色描边；文字与深色底对比度不低于 4.5:1。
- 页面不依赖鼠标悬停才能看到信息；所有数据同时以文字显示，柱状图只做辅助。

## 7. 技术实现

### 7.1 文件变更

| 文件 | 变更 |
|---|---|
| `backend/tool.py` | 重写：统计聚合、等级计算、缓存、`RunHandler` |
| `frontend/index.html` | 重写：舞台结构、7 个章节模板（含用户章节）、贴画占位、控制条 |
| `frontend/app.css` | 新增：颜色 token、字体、背景层、卡片、图表、封面/头像入场、贴画占位、响应式、动效与 reduced-motion |
| `frontend/app.js` | 新增：请求数据、章节状态机、数字滚动、柱状图、封面/头像入场动画、视差、键盘/按钮控制、图片失败兜底、错误重试 |
| `frontend/lib/theme.css`、`frontend/lib/i18n.js`、`frontend/locales/*` | 删除（固定深色单语言页面，不再使用脚手架默认样式和 i18n） |
| `manifest.json` | 不变（`api_routes` 继续用 `run`；实现完成后按需升 `revision`） |
| `docs/2026_annual_summary_design.md` | 本文档 |

### 7.2 后端结构

`backend/tool.py` 单文件，按 3.6 的原则访问数据：

- 顶部依赖区：`from webserver.models import Item, Reading, BookShare, Reader`（只读聚合用），`from webserver import site_time`，`from webserver.toolbox.core_api import CoreAPI`；书库元数据通过 `self.api.calibre` 读取。
- 常量：`YEAR = 2026`、等级表 `LEVELS`、水印标签过滤词 `JUNK_TAG_PAT`、`CACHE_TTL = 60`。
- 辅助函数：`avatar_url(avatar)` 按 3.2 规则拼头像地址；`cover_url(book_id)` 拼 `/get/thumb_120_200/{book_id}.jpg?size=120x200`。
- `AnnualSummary2026(BaseTool)`：
  - `app_stats()`：用应用库 session 执行 3.2 中的所有聚合 SQL，返回原始数字、按书阅读时长 `{book_id: seconds}`、最多访问书目 id、用户数、阅读/下载排行和头像池、封面池候选 id；每个指标块独立 try/except 降级。
  - `calibre_stats(top_book_id, cover_ids)`：用 `self.api.calibre` 读取总书目数、`tags`、`#category`、`timestamp`，把按书阅读时长映射到类别和标签，并取封面池和最多访问那本书的 `title` / `authors`。
  - `merge(app, cal, year)`：纯函数，拼装最终返回结构、计算等级与峰值、处理空值。
- `RunHandler(BaseHandler)`：`@js` + `@auth` 的 `async def get()`：
  1. 命中 60 秒缓存直接返回；
  2. `tool = AnnualSummary2026(); tool.db = self.calibre_db; tool.session = self.sqlite_session`；
  3. 先跑 `app_stats()`，再把 `top_book_id` 和封面池候选 id 传给 `await self.run_calibre_read_async(tool.calibre_stats, top_book_id, cover_ids)`；
  4. `merge` 后写缓存并返回 `{"err": "ok", "data": ...}`；异常记录日志并返回 `{"err": "stats.failed", "msg": ...}`。
- 不新增数据库表，不写入任何数据，不需要后台任务。

### 7.3 前端结构

- 纯原生 HTML/CSS/JS，无构建步骤、无第三方依赖；`index.html` 引入 `/static/toolbox-bridge.js`、`app.css`、`app.js`。
- `app.js` 内部按职责分几块：
  - `loadSummary()`：调用 `MyBooksToolBridge.fetch('run')`，处理 loading / 错误 / 重试。
  - `format` 工具：时长、数字千分位、月份、日期。
  - `render(data)`：把数据填进各章节的占位节点（全部用 `textContent`，不用 `innerHTML` 拼接接口数据）；封面和头像用 `<img>` 加载，失败时切到首字渐变占位。
  - `player`：章节状态机、自动播放计时、进度条、按钮/键盘/章节点绑定、暂停与重播。
  - `animate`：数字滚动、柱状图生长、等级条填充、封面入场、头像入场。
  - `parallax`：指针视差（桌面端、非 reduced-motion）。
- 本地预览：检测不到 `window.MyBooksToolBridge` 且 URL 带 `?demo=1` 时，用内置的一份示例数据渲染，方便不装进 MyBooks 也能看完整动画；正常安装运行时不会走这个分支。

### 7.4 日志与缓存

- 后端日志前缀 `[annual_summary]`：缓存命中/未命中、应用库聚合耗时、Calibre 读取耗时、总耗时、关键结果（总藏书、年阅读秒数、用户数、两位榜首用户、最多访问 book_id、封面/头像池数量）；异常用 `logging.exception`。
- 前端在控制台用 `console.debug` 输出加载结果和章节切换（不影响用户）。
- 缓存为进程内字典 + 锁，只缓存成功结果；异常不写缓存，用户点重试会重新计算。

## 8. 异常与空状态

| 场景 | 页面表现 |
|---|---|
| 加载中 | 背景照常动，中间卡片显示「正在翻开 2026…」和呼吸动画 |
| 接口失败/未登录 | 卡片显示「年度小结暂时没算出来」+ 原因 +「重试」按钮 |
| 书库为空 | 正常播放；藏书章节主数字 0，标题下显示「书库还是空的」，等级为起步阶段，实体书卡片不显示 |
| 今年无阅读 | 读书章节显示「0 分钟」和「今年还没有阅读记录」；喜好三项显示「暂无数据」 |
| 无实体书 | 不显示实体书卡片，卡片布局自动收紧 |
| 无类别/标签数据 | 对应项显示「暂无数据」，另一项照常显示 |
| 无下载/分享 | 正常显示 0 |
| 今年无阅读/下载用户 | 用户章节对应榜首卡片显示「今年还没有阅读数据 / 下载数据」，头像池照常显示注册用户头像 |
| 封面或头像加载失败 | 显示渐变底 + 首字占位，不出现破图 |
| 封面池/头像池不足 3 个 | 跳过对应入场动画，直接显示章节内容 |
| 宿主字体加载失败 | 回退系统字体，排版不破 |

## 9. 验收清单

- [ ] `mytool validate .` 通过，`mytool build` 打包成功。
- [ ] `GET /api/toolbox/tool/annual_summary_2026/run` 返回结构与 3.3 一致，未登录返回登录提示。
- [ ] 指标口径抽查：总藏书、今年入库、实体书册数、总/年阅读时长、最多阅读月/日、年度下载（含推送）、年度分享、用户数、阅读最长用户、下载最多用户、喜好三项与数据库手算一致。
- [ ] 打开页面自动从开场播放到结尾，每章内容、数字、图表正确；结尾停住并可「再看一遍」。
- [ ] 底部控制条可切换上一章/下一章/章节点、可暂停/继续；键盘 ← → 空格 R 生效；窗口切走再回来计时不跳章。
- [ ] 背景光斑、几何元素、贴画占位持续流畅动画，鼠标移动有轻微视差；卡片文字清晰可读。
- [ ] 用户章节：书库用户数、阅读时长最长用户（头像 + 昵称 + 时长）、下载最多用户（头像 + 昵称 + 次数）正确；多用户头像入场动画流畅，头像不足 3 个时跳过。
- [ ] 喜好章节：多本书封面入场动画使用真实封面，加载失败显示首字占位；最多访问书行的小封面正常；封面不足 3 本时跳过。
- [ ] 6 个贴画占位位置、尺寸、要求文案与 5.5 表格一致；替换成图片后布局不变。
- [ ] 1280×720、1024×768、768×1024、390×844 四种尺寸下不出现内部滚动条、不遮挡、不溢出。
- [ ] 空书库、无阅读、无实体书、无类别/标签、无用户数据、图片加载失败、接口失败、加载中状态显示正常。
- [ ] 开启系统「减少动态效果」后背景和数字动画降级，功能仍可用。

## 10. Review 待确认项

以下细节先按默认方案写入文档，Review 时如有不同意见直接改：

1. **等级区间边界**：当前按「≤1000 起步阶段，1001–10000 学富五车，10001–30000 汗牛充栋，30001–50000 浩如烟海，>50000 海纳百川」，即 1000、10000、30000、50000 归入低一档；如果希望 1000 归入学富五车，请说明。
2. **实体书「总数」按册还是按种**：当前总数和年入库都按册（`sum(book_count)`），页面显示「实体书 42 册 · 今年新增 5 册」；如果需要按「种」显示请说明。
3. **「今年入库总数」是否含实体书**：当前含（每本实体书按 1 本计），与总藏书口径一致；如果只想统计电子书请说明。
4. **水印标签过滤**：最被爱看的标签会过滤「雅书、yabook、分享、搜索、free、微信、公众号」等引流标签（沿用书库画像的过滤词）；如果希望完全不过滤请说明。
5. **分享数量是否含已取消链接**：当前统计 2026 年新建的全部分享链接记录（含已取消，不含已删除）；如果只算当前有效链接请说明。
6. **年份固定 2026**：当前写死 2026，不做年份切换；如后续要做多年度，再抽成配置。
7. **本地 `?demo=1` 预览分支**：计划保留一个仅在没有宿主桥接时生效的示例数据分支，方便本地看动画；如果不希望工具包里带示例数据，可以去掉。
8. **封面池选取规则**：喜好章节入场封面取 2026 年阅读时长最高的最多 12 本（含最多访问那本），不足时用最多访问、再不足用最近入库补齐；如果希望只用「最多访问/评分最高」的书请说明。
9. **头像池选取规则**：用户章节入场头像取 2026 年阅读 Top 8 + 下载 Top 8 去重，不足时用其他注册用户补齐，最多 12 个；如果希望只展示有 2026 年活动的用户请说明。
10. **外链头像直接加载**：`readers.avatar` 为 `http` 开头的外链（QQ/GitHub 等）直接作为 `<img>` 地址，不做代理转存；加载失败走首字占位。
