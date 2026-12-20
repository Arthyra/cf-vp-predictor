import { useEffect, useRef } from "react";
import { init, use } from "echarts/core";
import { LineChart, ScatterChart } from "echarts/charts";
import { CanvasRenderer } from "echarts/renderers";
import {
  GridComponent,
  TooltipComponent,
  DataZoomComponent,
} from "echarts/components";
use([
  LineChart,
  ScatterChart,
  CanvasRenderer,
  GridComponent,
  TooltipComponent,
  DataZoomComponent,
]);
export type Series = {
  name: string;
  color: "sim" | "official" | "vp";
  points: [number, number, string][];
  style?: string;
};
const ranks = [
  [0, "#ccc"],
  [1200, "#77ff77"],
  [1400, "#77ddbb"],
  [1600, "#aaaaff"],
  [1900, "#ff88ff"],
  [2100, "#ffcc88"],
  [2300, "#ffbb55"],
  [2400, "#ff7777"],
  [2600, "#ff3333"],
  [3000, "#aa0000"],
] as const;
export default function Chart({ series }: { series: Series[] }) {
  const el = useRef<HTMLDivElement>(null);
  const values = series.flatMap((s) => s.points.map((p) => p[1]));
  const empty = values.length === 0;
  const min = empty ? 800 : Math.floor(Math.min(0, ...values) / 200) * 200;
  const max = empty
    ? 3200
    : Math.max(400, Math.ceil((Math.max(...values) + 60) / 200) * 200);
  const bottom = empty ? 34 : 66;
  useEffect(() => {
    const node = el.current!;
    const chart = init(node);
    const theme = window.matchMedia("(prefers-color-scheme: dark)");
    const end = Date.now();
    function draw() {
      const css = getComputedStyle(node);
      const colorOf = (key: string) => css.getPropertyValue("--" + key).trim();
      const gridColor = colorOf("grid");
      const label = { hideOverlap: true, color: colorOf("tick"), fontSize: 11 };
      chart.setOption({
        animation: false,
        useUTC: true,
        grid: { top: 14, left: 46, right: 22, bottom, outerBoundsMode: "none" },
        xAxis: {
          type: "time",
          ...(empty ? { min: end - 365 * 86400000, max: end } : {}),
          splitNumber: node.clientWidth < 520 ? 4 : 9,
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: label,
          splitLine: {
            show: true,
            lineStyle: { color: gridColor, type: "dotted" },
          },
        },
        yAxis: {
          type: "value",
          min,
          max,
          interval: max - min > 2800 ? 400 : 200,
          axisLabel: { ...label, margin: 10, formatter: String },
          splitLine: { lineStyle: { color: gridColor } },
        },
        tooltip: {
          show: !empty,
          trigger: "axis",
          renderMode: "richText",
          confine: true,
          formatter: (
            rows: { value: [number, number, string]; seriesName: string }[],
          ) =>
            rows
              .map(
                ({ value: [ts, y, title], seriesName }) =>
                  new Date(ts).toISOString().slice(0, 10) +
                  "   " +
                  seriesName +
                  "   " +
                  y +
                  "\n" +
                  title,
              )
              .join("\n"),
        },
        dataZoom: empty
          ? []
          : [
              {
                type: "slider",
                height: 17,
                bottom: 10,
                brushSelect: false,
                borderColor: gridColor,
                fillerColor: "rgba(110,130,150,.10)",
                showDataShadow: false,
                showDetail: false,
              },
            ],
        series: series.map(({ name, color, points, style }) => ({
          name,
          type: style === "dots" ? "scatter" : "line",
          encode: { x: 0, y: 1 },
          data: points,
          itemStyle: {
            color: colorOf(color),
            opacity: 1,
            borderColor: colorOf("sim"),
            borderWidth: style === "dots" ? 1.5 : 0,
          },
          showSymbol: points.length === 1 || (!style && points.length < 60),
          symbol: "circle",
          symbolSize: style === "dots" ? 8 : 4,
          lineStyle: {
            width: style === "dash" ? 1.5 : 2,
            type: style === "dash" ? "dashed" : "solid",
          },
        })),
      });
    }
    draw();
    theme.addEventListener("change", draw);
    const resize = new ResizeObserver(() => {
      if (
        chart.getWidth() === node.clientWidth &&
        chart.getHeight() === node.clientHeight
      )
        return;
      chart.resize();
      draw();
    });
    resize.observe(node);
    return () => {
      theme.removeEventListener("change", draw);
      resize.disconnect();
      chart.dispose();
    };
  }, [series, empty, min, max, bottom]);
  return (
    <div
      className="chart"
      role="img"
      aria-label={series.map((s) => s.name).join(" / ") || "Rating"}
    >
      <div className="plot" ref={el} />
      <div className="ranks" style={{ bottom }}>
        {ranks.map(([low, color], i) => {
          const high = Math.min(max, ranks[i + 1]?.[0] ?? max);
          const start = Math.max(min, low);
          return (
            high > start && (
              <span
                key={low}
                style={{
                  background: color,
                  height: ((high - start) * 100) / (max - min) + "%",
                }}
              />
            )
          );
        })}
      </div>
    </div>
  );
}
