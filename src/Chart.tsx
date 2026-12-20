import { useEffect, useRef } from "react";
import { init, use } from "echarts/core";
import { LineChart, ScatterChart } from "echarts/charts";
import { CanvasRenderer } from "echarts/renderers";
import {
  GridComponent,
  TooltipComponent,
  MarkAreaComponent,
  DataZoomComponent,
} from "echarts/components";
use([
  LineChart,
  ScatterChart,
  CanvasRenderer,
  GridComponent,
  TooltipComponent,
  MarkAreaComponent,
  DataZoomComponent,
]);
export type Series = {
  name: string;
  color: string;
  points: [number, number, string][];
  style?: string;
};
export default function Chart({ series }: { series: Series[] }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chart = init(el.current!);
    const cuts = [
      0, 1200, 1400, 1600, 1900, 2100, 2300, 2400, 2600, 3000, 5000,
    ];
    const colors = [
      "#f5f6fa",
      "#e3f7e9",
      "#d6f6f5",
      "#e5edff",
      "#f5e5ff",
      "#fff1ce",
      "#ffe4b9",
      "#ffdddd",
      "#ffd0d0",
      "#ffcaca",
    ];
    chart.setOption({
      animation: false,
      useUTC: true,
      grid: { top: 12, left: 48, right: 22, bottom: 66 },
      xAxis: {
        type: "time",
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { hideOverlap: true, color: "#606982" },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: ({ max }: { max: number }) =>
          Math.max(400, Math.ceil((max + 60) / 200) * 200),
        axisLabel: { color: "#606982" },
        splitLine: { lineStyle: { color: "#e5e7f1" } },
      },
      tooltip: {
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
      dataZoom: [
        {
          type: "slider",
          height: 17,
          bottom: 10,
          brushSelect: false,
          borderColor: "#e0e4f2",
          showDetail: false,
        },
      ],
      series: series.map(({ name, color, points, style }, i) => ({
        name,
        type: style === "dots" ? "scatter" : "line",
        encode: { x: 0, y: 1 },
        data: points,
        itemStyle: { color },
        showSymbol: points.length < 60,
        symbol: "circle",
        symbolSize: style === "dots" ? 9 : 5,
        lineStyle: {
          width: i === 0 ? 3 : 2,
          type: style === "dash" ? "dashed" : "solid",
        },
        markArea: i
          ? undefined
          : {
              silent: true,
              data: colors.map((color, k) => [
                { yAxis: cuts[k], itemStyle: { color } },
                { yAxis: cuts[k + 1] },
              ]),
            },
      })),
    });
    const resize = new ResizeObserver(() => chart.resize());
    resize.observe(el.current!);
    return () => {
      resize.disconnect();
      chart.dispose();
    };
  }, [series]);
  return (
    <div
      className="chart"
      ref={el}
      role="img"
      aria-label={series.map((s) => s.name).join(" / ")}
    />
  );
}
