"""Read Word chart parts (DrawingML charts) and re-draw them as accessible images.

The chart's data is kept, so every export also gets a data table and a generated
text summary that can be used as a starting point for alt text.
"""
from __future__ import annotations

import io

from lxml import etree

from .model import Chart, Series
from .ooxml import q

TYPE_MAP = {
    "barChart": "bar", "bar3DChart": "bar", "lineChart": "line", "line3DChart": "line",
    "pieChart": "pie", "pie3DChart": "pie", "doughnutChart": "doughnut", "ofPieChart": "pie",
    "areaChart": "area", "area3DChart": "area", "scatterChart": "scatter", "radarChart": "radar",
    "bubbleChart": "scatter", "stockChart": "line", "surfaceChart": "other",
}


def _rich_text(el):
    if el is None:
        return ""
    return "".join(t.text or "" for t in el.iter(q("a:t"))).strip()


def _cache_values(ref_parent):
    """Values from c:strRef/c:numRef/c:strLit/c:numLit/c:multiLvlStrRef caches, in point order."""
    if ref_parent is None:
        return []
    pts = {}
    for cache_tag in ("c:strCache", "c:numCache", "c:strLit", "c:numLit", "c:multiLvlStrCache"):
        for cache in ref_parent.iter(q(cache_tag)):
            count_el = cache.find(q("c:ptCount"))
            n = int(count_el.get("val")) if count_el is not None and count_el.get("val") else 0
            lvl = cache.find(q("c:lvl"))
            src = lvl if lvl is not None else cache
            for pt in src.findall(q("c:pt")):
                v = pt.find(q("c:v"))
                pts[int(pt.get("idx", "0"))] = v.text if v is not None else ""
            if pts:
                return [pts.get(i, "") for i in range(max(n, max(pts) + 1))]
    return []


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def parse_chart_xml(chart: Chart, blob: bytes):
    root = etree.fromstring(blob)
    plot = root.find(".//" + q("c:plotArea"))
    title_el = root.find(".//" + q("c:chart") + "/" + q("c:title"))
    chart.chart_title = _rich_text(title_el)
    if plot is None:
        chart.chart_type = "other"
        return chart
    for child in plot:
        if not isinstance(child.tag, str):
            continue
        name = child.tag.rsplit("}", 1)[-1]
        if name not in TYPE_MAP:
            continue
        ctype = TYPE_MAP[name]
        if ctype == "bar":
            bd = child.find(q("c:barDir"))
            ctype = "bar" if bd is not None and bd.get("val") == "bar" else "column"
            grouping = child.find(q("c:grouping"))
            chart.stacked = grouping is not None and grouping.get("val") in ("stacked", "percentStacked")
        if chart.series:
            chart.chart_type = chart.chart_type if chart.chart_type == ctype else "combo"
        else:
            chart.chart_type = ctype
        for ser in child.findall(q("c:ser")):
            tx = ser.find(q("c:tx"))
            name_vals = _cache_values(tx)
            sname = (name_vals[0] if name_vals else "") or (tx.findtext(q("c:v")) if tx is not None else "") or f"Series {len(chart.series) + 1}"
            cat = ser.find(q("c:cat")) if ser.find(q("c:cat")) is not None else ser.find(q("c:xVal"))
            val = ser.find(q("c:val")) if ser.find(q("c:val")) is not None else ser.find(q("c:yVal"))
            cats = _cache_values(cat)
            vals = [_num(v) for v in _cache_values(val)]
            if cats and not chart.categories:
                chart.categories = cats
            chart.series.append(Series(name=sname, values=vals))
    if not chart.categories and chart.series:
        chart.categories = [str(i + 1) for i in range(max(len(s.values) for s in chart.series))]
    axes = [a for a in plot if isinstance(a.tag, str) and a.tag.rsplit("}", 1)[-1] in ("catAx", "valAx", "dateAx")]
    for ax in axes:
        t = _rich_text(ax.find(q("c:title")))
        if not t:
            continue
        kind = ax.tag.rsplit("}", 1)[-1]
        if kind in ("catAx", "dateAx") and not chart.x_title:
            chart.x_title = t
        elif kind == "valAx" and not chart.y_title:
            chart.y_title = t
    return chart


def _fmt(v):
    if v is None:
        return ""
    return f"{v:,.0f}" if float(v).is_integer() else f"{v:,.2f}".rstrip("0").rstrip(".")


TYPE_WORDS = {"bar": "Bar chart", "column": "Column chart", "line": "Line chart", "pie": "Pie chart",
              "doughnut": "Doughnut chart", "area": "Area chart", "scatter": "Scatter chart",
              "radar": "Radar chart", "combo": "Combination chart", "other": "Chart"}


def summarise(chart: Chart) -> str:
    """Plain English summary, suitable as alt text starting point."""
    kind = TYPE_WORDS.get(chart.chart_type, "Chart")
    title = chart.chart_title or chart.caption
    parts = [f"{kind}{': ' + title if title else ''}."]
    if not chart.series:
        return parts[0]
    if len(chart.series) == 1:
        s = chart.series[0]
        pairs = [(c, v) for c, v in zip(chart.categories, s.values) if v is not None]
        if pairs:
            hi = max(pairs, key=lambda p: p[1])
            lo = min(pairs, key=lambda p: p[1])
            if chart.chart_type in ("pie", "doughnut"):
                total = sum(v for _, v in pairs) or 1
                parts.append(f"Largest share is {hi[0]} ({hi[1] / total:.0%}); smallest is {lo[0]} ({lo[1] / total:.0%}).")
            elif chart.chart_type in ("line", "area") and len(pairs) > 1:
                trend = "rises" if pairs[-1][1] > pairs[0][1] else "falls" if pairs[-1][1] < pairs[0][1] else "is level"
                parts.append(f"{s.name} {trend} from {_fmt(pairs[0][1])} in {pairs[0][0]} to {_fmt(pairs[-1][1])} in {pairs[-1][0]}; "
                             f"peak {_fmt(hi[1])} in {hi[0]}.")
            else:
                parts.append(f"Highest is {hi[0]} ({_fmt(hi[1])}); lowest is {lo[0]} ({_fmt(lo[1])}).")
    else:
        names = ", ".join(s.name for s in chart.series)
        parts.append(f"Compares {names} across {len(chart.categories)} categories ({chart.categories[0]} to {chart.categories[-1]}).")
        totals = [(s.name, sum(v for v in s.values if v is not None)) for s in chart.series]
        top = max(totals, key=lambda t: t[1])
        parts.append(f"{top[0]} has the highest total.")
    parts.append("Full data is in the table that follows.")
    return " ".join(parts)


# Okabe-Ito colour-blind safe palette
PALETTE = ["#0072B2", "#E69F00", "#009E73", "#CC79A7", "#56B4E9", "#D55E00", "#F0E442", "#000000"]
HATCHES = ["", "//", "..", "xx", "\\\\", "--", "++", "oo"]


def render_png(chart: Chart, dpi=150) -> bytes:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 11})
    fig, ax = plt.subplots(figsize=(8, 4.8), dpi=dpi)
    cats = [str(c) for c in chart.categories]
    series = chart.series or [Series("No data", [])]
    ctype = chart.chart_type
    try:
        if ctype in ("pie", "doughnut") and series[0].values:
            vals = [v or 0 for v in series[0].values]
            wedges, _texts, _auto = ax.pie(
                vals, labels=cats[: len(vals)], colors=PALETTE * 3, autopct="%1.0f%%",
                startangle=90, counterclock=False,
                wedgeprops={"width": 0.45 if ctype == "doughnut" else 1, "edgecolor": "white"})
            ax.axis("equal")
        elif ctype in ("bar", "column", "combo", "other", "radar") or not ctype:
            import numpy as np

            n = len(series)
            x = np.arange(len(cats))
            width = 0.8 / (1 if getattr(chart, "stacked", False) else n)
            bottom = np.zeros(len(cats))
            for i, s in enumerate(series):
                vals = np.array([(v or 0) for v in s.values] + [0] * (len(cats) - len(s.values)))[: len(cats)]
                kw = dict(label=s.name, color=PALETTE[i % 8], hatch=HATCHES[i % 8], edgecolor="white")
                if getattr(chart, "stacked", False):
                    pos = x
                    if ctype == "bar":
                        ax.barh(pos, vals, width, left=bottom, **kw)
                    else:
                        ax.bar(pos, vals, width, bottom=bottom, **kw)
                    bottom += vals
                else:
                    pos = x - 0.4 + width * (i + 0.5)
                    if ctype == "bar":
                        ax.barh(pos, vals, width, **kw)
                    else:
                        ax.bar(pos, vals, width, **kw)
            if ctype == "bar":
                ax.set_yticks(x, cats)
                ax.invert_yaxis()
            else:
                ax.set_xticks(x, cats, rotation=30 if max((len(c) for c in cats), default=0) > 8 else 0, ha="right" if max((len(c) for c in cats), default=0) > 8 else "center")
        else:  # line / area / scatter
            markers = ["o", "s", "^", "D", "v", "P", "X", "*"]
            for i, s in enumerate(series):
                xs = list(range(len(s.values)))
                ys = [v if v is not None else float("nan") for v in s.values]
                if ctype == "scatter":
                    ax.scatter(xs, ys, label=s.name, color=PALETTE[i % 8], marker=markers[i % 8])
                else:
                    ax.plot(xs, ys, label=s.name, color=PALETTE[i % 8], marker=markers[i % 8], linewidth=2)
                    if ctype == "area":
                        ax.fill_between(xs, ys, alpha=0.25, color=PALETTE[i % 8])
            ax.set_xticks(range(len(cats)), cats)
        if ctype not in ("pie", "doughnut"):
            ax.spines[["top", "right"]].set_visible(False)
            ax.grid(axis="x" if ctype == "bar" else "y", color="#dddddd")
            ax.set_axisbelow(True)
            if chart.x_title:
                (ax.set_ylabel if ctype == "bar" else ax.set_xlabel)(chart.x_title)
            if chart.y_title:
                (ax.set_xlabel if ctype == "bar" else ax.set_ylabel)(chart.y_title)
            if len(series) > 1:
                ax.legend(frameon=False, loc="upper left", bbox_to_anchor=(1.0, 1.0), title="Series")
        if chart.chart_title:
            ax.set_title(chart.chart_title, loc="left", fontweight="bold")
        fig.tight_layout()
        buf = io.BytesIO()
        fig.savefig(buf, format="png", facecolor="white")
        return buf.getvalue()
    finally:
        plt.close(fig)


def ensure_rendered(chart: Chart):
    if not chart.data:
        chart.data = render_png(chart)
        chart.mime, chart.ext = "image/png", "png"
    return chart.data


def data_rows(chart: Chart):
    """Header + rows for a data table: first column is the category."""
    header = [chart.x_title or "Category"] + [s.name for s in chart.series]
    rows = []
    for i, c in enumerate(chart.categories):
        rows.append([str(c)] + [_fmt(s.values[i]) if i < len(s.values) else "" for s in chart.series])
    return header, rows
