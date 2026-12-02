/*
 * usage-heap.js — 设置页 Token 用量格子图
 *
 * 两种粒度共用同一张网格：一列 = 一周 = 7 格，格子尺寸与刻度完全一致。
 *   week  7 格代表整周累计量，从底部往上连续堆叠，方便横向比较各周高低
 *   day   7 格代表这一周的 7 天（底部为周一），每格按当天用量单独上色，散布不堆叠
 *
 * 时间轴固定铺满一整年（起点对齐周一、终点补齐周日），
 * 没有用量的格子留浅色占位，保证网格对齐。
 *
 * 数据来自 GET /api/local/usage/daily：
 *   { success: true, days: [{ date: "YYYY-MM-DD", tokens: 123 }, ...], total: 123 }
 *
 * 对外暴露 window.NcUsageHeap = { init }，由 settings.js 在切到统计页时调用。
 */
(function () {
    "use strict";

    var WAN = 10000;
    var YI = 100000000;
    var LEVEL_COUNT = 4;

    /** 每列格子数：一列 = 一周 = 7 天 */
    var ROW_COUNT = 7;

    /** 格子边长（px）：固定值，不随容器宽度缩放 */
    var CELL_SIZE = 14;

    /** 格子间距（px） */
    var CELL_GAP = 3;

    /** 列间距（px） */
    var COLUMN_GAP = 4;

    /** 一列的步长：格子宽 + 列间距 */
    var COLUMN_STEP = CELL_SIZE + COLUMN_GAP;

    /** 时间轴长度上限：向前铺满一整年 */
    var WEEK_SPAN_DAYS = 365;

    var state = {
        loaded: false,
        loading: false,
        days: [],
        mode: "week",
        error: "",
        resizeBound: false,
        refreshBound: false,
    };

    function $(id) {
        return document.getElementById(id);
    }

    /* ==================== 数值格式化 ==================== */

    /** 去掉无意义的尾随零：1.20 → 1.2，1.00 → 1 */
    function trimZeros(text) {
        return text.indexOf(".") >= 0 ? text.replace(/\.?0+$/, "") : text;
    }

    /**
     * Token 数量转人类可读短文本。
     * < 1万 原样带千分位；>= 1万 用「万」；>= 1亿 用「亿」。
     */
    function formatVolume(raw) {
        var value = Number(raw);

        if (!isFinite(value) || value <= 0) {
            return "0";
        }

        if (value < WAN) {
            return Math.round(value).toLocaleString("en-US");
        }

        if (value < YI) {
            return trimZeros((value / WAN).toFixed(1)) + "万";
        }

        return trimZeros((value / YI).toFixed(2)) + "亿";
    }

    /* ==================== 日期工具 ==================== */

    /** 解析 YYYY-MM-DD 为本地时区 Date，避免跨时区偏一天 */
    function parseDay(text) {
        var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || "").trim());

        if (!match) {
            return null;
        }

        return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }

    function formatDay(date) {
        var month = String(date.getMonth() + 1).padStart(2, "0");
        var day = String(date.getDate()).padStart(2, "0");

        return date.getFullYear() + "-" + month + "-" + day;
    }

    /** 周一为 0、周日为 6（JS 原生 getDay 里周日是 0） */
    function weekdayIndex(date) {
        return (date.getDay() + 6) % 7;
    }

    /** 日期加减天数，返回 YYYY-MM-DD */
    function shiftDay(text, delta) {
        var date = parseDay(text);

        if (!date) {
            return "";
        }

        date.setDate(date.getDate() + delta);

        return formatDay(date);
    }

    /** 今天（本地时区）的 YYYY-MM-DD */
    function today() {
        return formatDay(new Date());
    }

    /* ==================== 分档 ==================== */

    /**
     * 按用量分档 1..4，决定方块颜色深浅。
     * 用相对峰值而不是固定阈值：不同机器量级差几个数量级。
     * 开平方压长尾，避免某列特别大导致其余列全是最浅档。
     */
    function resolveLevel(tokens, maxTokens) {
        if (tokens <= 0 || maxTokens <= 0) {
            return 0;
        }

        var ratio = Math.sqrt(tokens) / Math.sqrt(maxTokens);

        return Math.max(1, Math.min(LEVEL_COUNT, Math.ceil(ratio * LEVEL_COUNT)));
    }

    /**
     * 堆叠格子数：按该列用量占峰值的比例换算成 0..ROW_COUNT。
     *
     * 开平方压长尾，否则峰值那列独占 7 格，其余列全挤在 1 格看不出差异。
     * 有用量就给至少 1 格，避免这列看起来完全没使用。
     */
    function resolveStack(tokens, maxTokens) {
        if (tokens <= 0 || maxTokens <= 0) {
            return 0;
        }

        var ratio = Math.sqrt(tokens) / Math.sqrt(maxTokens);

        return Math.max(1, Math.min(ROW_COUNT, Math.round(ratio * ROW_COUNT)));
    }

    /* ==================== 时间轴 ==================== */

    /*
     * 两种粒度共用同一张网格：一列 = 一周 = 7 格，格子尺寸和刻度完全一致。
     *
     * 按周：7 格代表整周累计量，从底部往上连续堆叠，方便横向比较各周高低。
     * 按日：7 格代表这一周的 7 天（底部为周一），每格按当天用量单独上色，
     *       所以是散布的，不连续堆叠。
     */

    /**
     * 时间轴区间：终点固定为本周周日，起点向前铺满一整年并对齐周一。
     *
     * 实际显示多少列由容器宽度决定（见 visibleColumnCount），
     * 容器窄时从起点裁掉较早的周，格子尺寸保持不变。
     */
    function buildRange() {
        var end = parseDay(today());
        var start = new Date(end);

        start.setDate(start.getDate() - (WEEK_SPAN_DAYS - 1));
        start.setDate(start.getDate() - weekdayIndex(start));
        end.setDate(end.getDate() + (6 - weekdayIndex(end)));

        return { start: start, end: end };
    }

    /**
     * 容器能放下多少列：容器宽度 ÷ 列步长，上限一整年的列数。
     *
     * 容器还没挂载或宽度为 0 时返回一年列数，首次渲染后再由 resize 校正。
     */
    function visibleColumnCount() {
        var container = $("usage-heap");
        var width = container ? container.getBoundingClientRect().width : 0;

        if (width <= 0) {
            return Math.ceil(WEEK_SPAN_DAYS / 7) + 1;
        }

        return Math.max(1, Math.min(Math.ceil(WEEK_SPAN_DAYS / 7) + 1, Math.floor(width / COLUMN_STEP)));
    }

    /** 把按天数据转成 { "YYYY-MM-DD": tokens } */
    function indexByDate(days) {
        var byDate = {};

        days.forEach(function (row) {
            if (parseDay(row.date)) {
                byDate[row.date] = Math.max(0, Number(row.tokens) || 0);
            }
        });

        return byDate;
    }

    /**
     * 按日：每列一周，列内 7 格分别对应这一周的 7 天。
     *
     * cells 按周一 → 周日排列，渲染时 column-reverse 让周一贴底。
     * 空白天保留 is-empty 占位，保证网格对齐。
     * 只生成最近 visibleColumnCount() 列，较早的周被裁掉。
     */
    function buildDayColumns(days, range) {
        var byDate = indexByDate(days);
        var columns = [];
        var months = [];
        var lastMonth = -1;
        var maxTokens = 0;
        var cursor = startOfVisibleRange(range);

        while (cursor.getTime() <= range.end.getTime()) {
            var start = formatDay(cursor);
            var cells = [];

            for (var day = 0; day < 7; day += 1) {
                var date = formatDay(cursor);
                var tokens = byDate[date] || 0;

                maxTokens = Math.max(maxTokens, tokens);
                cells.push({ date: date, tokens: tokens });
                cursor.setDate(cursor.getDate() + 1);
            }

            lastMonth = pushMonth(months, lastMonth, parseDay(start), columns.length);
            columns.push({ key: start, start: start, end: shiftDay(start, 6), cells: cells });
        }

        return { columns: columns, months: months, maxTokens: maxTokens };
    }

    /** 按周：每列一周，7 天用量相加成一列总高 */
    function buildWeekColumns(days, range) {
        var byDate = indexByDate(days);
        var columns = [];
        var months = [];
        var lastMonth = -1;
        var maxTokens = 0;
        var cursor = startOfVisibleRange(range);

        while (cursor.getTime() <= range.end.getTime()) {
            var start = formatDay(cursor);
            var tokens = 0;

            for (var day = 0; day < 7; day += 1) {
                tokens += byDate[formatDay(cursor)] || 0;
                cursor.setDate(cursor.getDate() + 1);
            }

            maxTokens = Math.max(maxTokens, tokens);
            lastMonth = pushMonth(months, lastMonth, parseDay(start), columns.length);
            columns.push({ key: start, start: start, end: shiftDay(start, 6), tokens: tokens });
        }

        return { columns: columns, months: months, maxTokens: maxTokens };
    }

    /**
     * 可见区间的起点：从终点往回数 visibleColumnCount() 周。
     * 容器窄时较早的周被裁掉，格子尺寸不受影响。
     */
    function startOfVisibleRange(range) {
        var start = new Date(range.end);

        start.setDate(start.getDate() - (visibleColumnCount() * 7 - 1));

        return start;
    }

    /**
     * 月份标签：该月第一次出现的列上打一个标。
     * 返回本月月份，供下一次调用判断是否换月。
     */
    function pushMonth(months, lastMonth, date, columnIndex) {
        if (!date) {
            return lastMonth;
        }

        var month = date.getMonth();

        if (month !== lastMonth) {
            months.push({ columnIndex: columnIndex, label: (month + 1) + "月" });
        }

        return month;
    }

    function buildColumns(days, mode) {
        var range = buildRange();

        return mode === "day"
            ? buildDayColumns(days, range)
            : buildWeekColumns(days, range);
    }

    /* ==================== 指标 ==================== */

    /**
     * 计算底部四项指标。
     *
     * 全部基于「有数据的日期」而不是当前自然日：
     * 本地数据可能停在几天前，用今天当基准会让「最近一周」永远是空的。
     */
    function buildMetrics(days) {
        if (!days.length) {
            return null;
        }

        var byDate = {};

        days.forEach(function (row) {
            byDate[row.date] = Math.max(0, Number(row.tokens) || 0);
        });

        var dates = Object.keys(byDate).sort();
        var lastDate = dates[dates.length - 1];

        var total = dates.reduce(function (sum, date) {
            return sum + byDate[date];
        }, 0);

        var peak = dates.reduce(function (max, date) {
            return Math.max(max, byDate[date]);
        }, 0);

        var peakDate = dates.find(function (date) {
            return byDate[date] === peak;
        }) || "";

        // 最近一周：以最后一个有数据的日期为终点，往前数 7 个自然日
        var weekStart = shiftDay(lastDate, -6);
        var weekSum = 0;

        dates.forEach(function (date) {
            if (date >= weekStart && date <= lastDate) {
                weekSum += byDate[date];
            }
        });

        return {
            total: total,
            peak: peak,
            peakDate: peakDate,
            streak: longestStreak(dates),
            weekAverage: Math.round(weekSum / 7),
            weekStart: weekStart,
        };
    }

    /** 最长连续天数：相邻日期相差 1 天算连续 */
    function longestStreak(dates) {
        if (!dates.length) {
            return 0;
        }

        var best = 1;
        var current = 1;

        for (var index = 1; index < dates.length; index += 1) {
            var prev = parseDay(dates[index - 1]);
            var next = parseDay(dates[index]);

            if (!prev || !next) {
                continue;
            }

            var gapDays = Math.round((next.getTime() - prev.getTime()) / 86400000);

            if (gapDays === 1) {
                current += 1;
                best = Math.max(best, current);
            } else {
                current = 1;
            }
        }

        return best;
    }

    /* ==================== 渲染 ==================== */

    function textSpan(text) {
        var node = document.createElement("span");

        node.textContent = text;

        return node;
    }

    function emptyNode(text) {
        var node = document.createElement("div");

        node.className = "usage-heap-empty";
        node.textContent = text;

        return node;
    }

    /**
     * 单列格子：一列固定 ROW_COUNT 格，column-reverse 让第一个子元素贴底。
     *
     * 按周：从底部往上连续堆叠，堆叠高度表示整周用量。
     * 按日：每格对应这一周的一天（底部周一），按当天用量单独上色，散布不堆叠。
     * 空槽位也渲染浅色占位，保证每列等高、月份标签能对齐。
     */
    function buildColumn(column, maxTokens, mode) {
        var node = document.createElement("div");

        node.className = "usage-heap-week";
        node.setAttribute("data-start", column.start);
        node.setAttribute("data-end", column.end);

        if (mode === "day") {
            column.cells.forEach(function (cell) {
                node.appendChild(buildCell(cell.date, cell.tokens, resolveLevel(cell.tokens, maxTokens)));
            });

            return node;
        }

        node.setAttribute("data-tokens", String(column.tokens));

        // 按周模式一列代表整周，格子不对应具体日期；
        // 今天落在这周内时给整列打标记，由 CSS 在列上画描边。
        if (isTodayInRange(column.start, column.end)) {
            node.className += " is-today";
        }

        var stack = resolveStack(column.tokens, maxTokens);
        var level = resolveLevel(column.tokens, maxTokens);

        for (var slot = 0; slot < ROW_COUNT; slot += 1) {
            var filled = slot < stack;

            node.appendChild(buildCell(column.start, filled ? column.tokens : 0, filled ? level : 0));
        }

        return node;
    }

    /** 今天是否落在 [start, end] 这个日期区间内（闭区间，YYYY-MM-DD 可直接比较） */
    function isTodayInRange(start, end) {
        var day = today();

        return day >= start && day <= end;
    }

    /** 单个格子；level 为 0 表示空白天，用浅色占位 */
    function buildCell(date, tokens, level) {
        var block = document.createElement("span");

        block.className = level > 0 ? "usage-heap-block level-" + level : "usage-heap-block is-empty";
        block.setAttribute("data-date", date);
        block.setAttribute("data-tokens", String(tokens));

        // 按日模式每格是一天，今天那一格单独标记。
        if (state.mode === "day" && date === today()) {
            block.className += " is-today";
        }

        return block;
    }

    /**
     * 月份标签行：按列位置绝对定位。
     *
     * 列宽固定（CELL_SIZE + COLUMN_GAP），所以位置直接按步长算，无需实测。
     * 末尾标签会超出右边界，改为靠右对齐，避免撑出滚动条。
     */
    function buildMonthRow(months) {
        var row = document.createElement("div");

        row.className = "usage-heap-months";
        row.setAttribute("aria-hidden", "true");

        months.forEach(function (month, index) {
            var node = document.createElement("span");

            node.className = "usage-heap-month";
            node.textContent = month.label;
            node.style.left = (month.columnIndex * COLUMN_STEP) + "px";

            // 最后一个标签靠右对齐，否则会顶出容器撑出横向滚动
            if (index === months.length - 1) {
                node.style.left = "auto";
                node.style.right = "0";
            }

            row.appendChild(node);
        });

        return row;
    }

    function buildMetricsRow(metrics) {
        var row = document.createElement("div");

        row.className = "usage-heap-metrics";

        if (!metrics) {
            return row;
        }

        var items = [
            { label: "累计 Token", value: formatVolume(metrics.total), note: "" },
            { label: "使用峰值", value: formatVolume(metrics.peak), note: metrics.peakDate },
            { label: "最长连续", value: metrics.streak + " 天", note: "" },
            { label: "最近一周日均", value: formatVolume(metrics.weekAverage), note: metrics.weekStart + " 起" },
        ];

        items.forEach(function (item) {
            var card = document.createElement("div");

            card.className = "usage-heap-metric";

            var label = document.createElement("span");

            label.className = "usage-heap-metric-label";
            label.textContent = item.label;
            card.appendChild(label);

            var value = document.createElement("b");

            value.className = "usage-heap-metric-value";
            value.textContent = item.value;
            card.appendChild(value);

            if (item.note) {
                var note = document.createElement("span");

                note.className = "usage-heap-metric-note";
                note.textContent = item.note;
                card.appendChild(note);
            }

            row.appendChild(card);
        });

        return row;
    }

    function render() {
        var container = $("usage-heap");

        if (!container) {
            return;
        }

        container.textContent = "";

        if (state.error) {
            container.appendChild(emptyNode(state.error));

            return;
        }

        if (!state.days.length) {
            container.appendChild(emptyNode("暂无用量数据"));

            return;
        }

        var grid = buildColumns(state.days, state.mode);
        var body = document.createElement("div");

        body.className = "usage-heap-body";

        var chart = document.createElement("div");

        chart.className = "usage-heap-chart is-" + state.mode;
        chart.style.setProperty("--nc-cell", CELL_SIZE + "px");
        chart.style.setProperty("--nc-cell-gap", CELL_GAP + "px");
        chart.style.setProperty("--nc-column-gap", COLUMN_GAP + "px");

        grid.columns.forEach(function (column) {
            chart.appendChild(buildColumn(column, grid.maxTokens, state.mode));
        });

        body.appendChild(chart);
        container.appendChild(body);
        body.appendChild(buildMonthRow(grid.months));
        container.appendChild(buildMetricsRow(buildMetrics(state.days)));
    }

    /* ==================== 点击标签 ==================== */

    var tip = null;

    /** 当前 hover 高亮的节点（按周整列，按日单格） */
    var activeNode = null;

    /** 当前点击固定的节点，用于再次点击时收起 */
    var pinnedNode = null;

    function ensureTip() {
        if (tip) {
            return tip;
        }

        tip = document.createElement("div");
        tip.className = "usage-heap-tip";
        tip.hidden = true;
        document.body.appendChild(tip);

        return tip;
    }

    /**
     * 定位标签：贴在目标格子上方，靠近视口上沿时翻到下方。
     * 用 fixed 定位并挂在 body 上，不受卡片裁切影响。
     */
    function placeTip(node, anchor) {
        var rect = anchor.getBoundingClientRect();
        var width = node.offsetWidth || 0;
        var height = node.offsetHeight || 0;
        var gap = 8;
        var left = rect.left + rect.width / 2 - width / 2;
        var top = rect.top - height - gap;

        if (top < 8) {
            top = rect.bottom + gap;
        }

        node.style.left = Math.max(8, Math.min(left, window.innerWidth - width - 8)) + "px";
        node.style.top = top + "px";
    }

    /**
     * 命中格子：按日只认格子本体，落在间隙不算命中。
     */
    function hitCell(target) {
        return target instanceof Element ? target.closest(".usage-heap-block") : null;
    }

    /**
     * 命中列：按周允许落在列内任意位置，包括格子之间的间隙。
     * 列与列之间的间隙仍不算命中。
     */
    function hitColumn(target) {
        return target instanceof Element ? target.closest(".usage-heap-week") : null;
    }

    /**
     * 按当前模式解析命中目标。
     *
     * 按周：整列任意位置都算命中，返回该列代表格（列内第一个有量的格子）；
     * 按日：只有落在格子本体上才算命中，间隙返回 null。
     * 无用量返回 null，空格子不参与高亮与标签。
     */
    function resolveTarget(target) {
        if (state.mode === "day") {
            var cell = hitCell(target);

            return cell && !isBlankCell(cell) ? cell : null;
        }

        var column = hitColumn(target);

        if (!column) {
            return null;
        }

        return Number(column.getAttribute("data-tokens")) > 0 ? column : null;
    }

    /** 空格子（无用量）不参与选中 */
    function isBlankCell(cell) {
        return cell.classList.contains("is-empty");
    }

    /** 高亮节点：按日单格，按周整列 */
    function highlightNode(node) {
        if (activeNode === node) {
            return;
        }

        clearHighlight();
        activeNode = node;

        if (activeNode) {
            activeNode.classList.add("is-hover");
        }
    }

    function clearHighlight() {
        if (activeNode) {
            activeNode.classList.remove("is-hover");
            activeNode = null;
        }
    }

    /**
     * 标签内容。
     *
     * 按日：该格对应那一天的用量。
     * 按周：整列的周区间与合计，因为按周模式下整列表达的是同一个量。
     */
    function fillTip(target) {
        var node = ensureTip();
        var isDay = state.mode === "day";
        var tokens = Number(target.getAttribute("data-tokens"));
        var start = isDay ? target.getAttribute("data-date") : target.getAttribute("data-start");
        var end = isDay ? start : target.getAttribute("data-end");

        node.textContent = "";

        var range = textSpan(start === end ? start : start + " ~ " + end);

        range.className = "usage-heap-tip-range";
        node.appendChild(range);

        var value = document.createElement("b");

        value.textContent = formatVolume(tokens) + " 个 Token";
        node.appendChild(value);
        node.hidden = false;
        placeTip(node, target);
    }

    /** 收起标签（高亮由 hover 独立管理） */
    function closeTip() {
        if (tip) {
            tip.hidden = true;
        }

        pinnedNode = null;
    }

    /**
     * 绑定 hover 高亮。
     *
     * 只做高亮，不弹标签：标签会遮挡图表，改为点击才显示。
     * 按周允许落在列内间隙，按日只认格子本体。
     */
    function bindHover(container) {
        container.addEventListener("mousemove", function (event) {
            highlightNode(resolveTarget(event.target));
        });

        container.addEventListener("mouseleave", clearHighlight);
    }

    /**
     * 绑定点击显示标签。
     *
     * 点有量的格子/列 → 显示标签；再点同一处 → 收起。
     * 点空格子、点图表空白处、点图表外 → 收起。
     *
     * 用「标签是否可见 + 命中目标是否同一个」判断是否收起，
     * 不依赖 pinnedNode 引用：render() 会重建 DOM，旧引用会失效。
     */
    function bindSelection(container) {
        container.addEventListener("click", function (event) {
            var target = resolveTarget(event.target);

            if (!target || isSameTarget(target)) {
                closeTip();

                return;
            }

            pinnedNode = target;
            fillTip(target);
        });

        document.addEventListener("click", function (event) {
            if (!container.contains(event.target)) {
                closeTip();
            }
        }, true);

        window.addEventListener("blur", closeTip);
    }

    /**
     * 判断点击目标是否就是当前标签对应的目标。
     *
     * 按日期比较而不是比较 DOM 引用，render() 重建后引用会变但日期不变。
     * 按周用列起始日，按日用格子日期。
     */
    function isSameTarget(target) {
        if (!pinnedNode || !tip || tip.hidden) {
            return false;
        }

        return targetKey(target) === targetKey(pinnedNode);
    }

    /** 目标的唯一标识：按周取列起始日，按日取格子日期 */
    function targetKey(node) {
        return state.mode === "day"
            ? node.getAttribute("data-date")
            : node.getAttribute("data-start");
    }

    /**
     * 绑定滚动关闭。
     *
     * 标签是 fixed 定位，滚动后会脱离目标位置，直接收起。
     * 用捕获阶段监听 document：scroll 不冒泡，但捕获阶段能收到任意滚动容器的滚动，
     * 不必依赖具体的滚动容器类名。
     */
    function bindScrollClose() {
        document.addEventListener("scroll", closeTip, { passive: true, capture: true });
        window.addEventListener("scroll", closeTip, { passive: true });
    }

    /**
     * 窗口宽度变化时重排。
     *
     * 格子尺寸固定，宽度变化只影响可见列数（较早的日期被裁掉），
     * 所以需要重绘整图。
     */
    function bindResize() {
        if (state.resizeBound) {
            return;
        }

        state.resizeBound = true;

        var timer = 0;

        window.addEventListener("resize", function () {
            window.clearTimeout(timer);
            timer = window.setTimeout(function () {
                if (state.loaded) {
                    closeTip();
                    clearHighlight();
                    render();
                }
            }, 120);
        });
    }

    /* ==================== 粒度切换 ==================== */

    /**
     * 切换按周 / 按日。
     *
     * 只改 state.mode 再重绘，不重新请求数据：两种粒度用的是同一份按天数据。
     */
    function setMode(mode) {
        if (mode !== "week" && mode !== "day") {
            return;
        }

        if (state.mode === mode) {
            return;
        }

        state.mode = mode;
        closeTip();
        clearHighlight();
        syncModeButtons();
        render();
    }

    function syncModeButtons() {
        var buttons = document.querySelectorAll(".usage-heap-mode-btn");

        Array.prototype.forEach.call(buttons, function (button) {
            var active = button.getAttribute("data-mode") === state.mode;

            button.classList.toggle("is-active", active);
            button.setAttribute("aria-pressed", active ? "true" : "false");
        });
    }

    function bindModeButtons() {
        var buttons = document.querySelectorAll(".usage-heap-mode-btn");

        Array.prototype.forEach.call(buttons, function (button) {
            if (button.dataset.bound) {
                return;
            }

            button.dataset.bound = "1";
            button.addEventListener("click", function () {
                setMode(button.getAttribute("data-mode"));
            });
        });
    }

    /* ==================== 数据加载 ==================== */

    /** 当天数据自动刷新间隔：设置页停在统计页时，今天的用量随会话推进实时增长。 */
    var TODAY_REFRESH_MS = 30000;

    /**
     * 拉取用量数据。
     *
     * silent 为 true 时不重建整图骨架（避免闪烁），只更新数据后重绘。
     * 自动刷新走 silent，手动点刷新走非 silent。
     */
    async function load(silent) {
        if (state.loading) {
            return;
        }

        state.loading = true;

        if (!silent) {
            state.error = "";
            render();
        }

        try {
            var response = await fetch("/api/local/usage/daily", { credentials: "same-origin" });
            var data = await response.json();

            if (!response.ok || !data || !data.success) {
                throw new Error((data && data.message) || "无法读取 Token 用量");
            }

            state.days = Array.isArray(data.days) ? data.days : [];
            state.loaded = true;
            state.error = "";
        } catch (error) {
            state.error = String((error && error.message) || error || "无法读取 Token 用量");
        }

        state.loading = false;
        render();
    }

    /**
     * 绑定当天实时刷新。
     *
     * 只在统计页可见时轮询，页面切走立即停表，避免后台空转。
     * 用 document.visibilityState 判断窗口是否在前台。
     */
    function bindTodayRefresh() {
        if (state.refreshBound) {
            return;
        }

        state.refreshBound = true;

        window.setInterval(function () {
            if (!state.loaded || state.loading) {
                return;
            }

            if (document.visibilityState !== "visible") {
                return;
            }

            if (!isUsageViewVisible()) {
                return;
            }

            load(true);
        }, TODAY_REFRESH_MS);
    }

    /** 统计页当前是否可见（设置页是滚动定位，用视口相交判断） */
    function isUsageViewVisible() {
        var container = $("usage-heap");

        if (!container) {
            return false;
        }

        var rect = container.getBoundingClientRect();

        return rect.bottom > 0 && rect.top < window.innerHeight;
    }

    /* ==================== 对外入口 ==================== */

    function init() {
        var container = $("usage-heap");

        if (!container) {
            return;
        }

        if (!container.dataset.bound) {
            container.dataset.bound = "1";
            bindHover(container);
            bindSelection(container);
            bindScrollClose();
            bindResize();
        }

        bindModeButtons();
        syncModeButtons();
        bindTodayRefresh();

        var refresh = $("usage-heap-refresh");

        if (refresh && !refresh.dataset.bound) {
            refresh.dataset.bound = "1";
            refresh.addEventListener("click", function () {
                load();
            });
        }

        if (!state.loaded && !state.loading) {
            load();
        }
    }

    window.NcUsageHeap = { init: init };
})();
