import { useMemo } from "react"
import { Chart, registerables } from "chart.js"
import { Bar } from "react-chartjs-2"
import { formatDuration } from "../../../../utils/formatDuration"
import { MdAccessTime, MdVideoLibrary, MdToday } from "react-icons/md"

Chart.register(...registerables)

const RANGE_OPTIONS = [
  { label: "7 days", value: 7 },
  { label: "30 days", value: 30 },
  { label: "90 days", value: 90 },
]

const StatPill = ({ icon: Icon, label, value }) => (
  <div className="flex items-center gap-2 rounded-lg bg-richblack-700 px-4 py-3">
    <Icon className="text-yellow-50 text-lg flex-shrink-0" />
    <div>
      <p className="text-xs text-richblack-300">{label}</p>
      <p className="text-sm font-bold text-richblack-5">{value}</p>
    </div>
  </div>
)

export default function ActivityChart({ activity, range, onRangeChange }) {
  const {
    daily = [],
    todayLearningSeconds = 0,
    weekLearningSeconds = 0,
    monthLearningSeconds = 0,
    totalLearningSeconds = 0,
  } = activity || {}
  const dailyActivity = daily

  const chartData = useMemo(() => {
    if (!dailyActivity.length) return null
    return {
      labels: dailyActivity.map((d) => {
        const date = new Date(d.date + "T00:00:00Z")
        return date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
      }),
      datasets: [
        {
          label: "Learning Time",
          data: dailyActivity.map((d) => d.learningSeconds || 0),
          backgroundColor: "rgba(255, 214, 10, 0.75)",
          borderColor: "rgba(255, 214, 10, 1)",
          borderWidth: 1,
          borderRadius: 4,
          yAxisID: "y",
        },
        {
          label: "Lectures",
          data: dailyActivity.map((d) => d.completedLectureCount || 0),
          backgroundColor: "rgba(99, 179, 237, 0.65)",
          borderColor: "rgba(99, 179, 237, 1)",
          borderWidth: 1,
          borderRadius: 4,
          yAxisID: "y1",
        },
      ],
    }
  }, [dailyActivity])

  const chartOptions = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: {
        labels: {
          color: "#AFB2BF",
          font: { size: 12 },
          boxWidth: 12,
          padding: 16,
        },
      },
      tooltip: {
        backgroundColor: "#2C333F",
        titleColor: "#F1F2FF",
        bodyColor: "#AFB2BF",
        borderColor: "#424854",
        borderWidth: 1,
        callbacks: {
          label: (ctx) => {
            if (ctx.dataset.yAxisID === "y") {
              return ` Learning: ${formatDuration(ctx.parsed.y)}`
            }
            return ` Lectures: ${ctx.parsed.y}`
          },
        },
      },
    },
    scales: {
      x: {
        ticks: {
          color: "#6E727F",
          maxRotation: range === 90 ? 45 : 0,
          autoSkip: true,
          maxTicksLimit: range === 7 ? 7 : range === 30 ? 10 : 12,
          font: { size: 11 },
        },
        grid: { color: "rgba(255,255,255,0.05)" },
      },
      y: {
        position: "left",
        title: { display: true, text: "Learning Time", color: "#AFB2BF", font: { size: 11 } },
        ticks: {
          color: "#6E727F",
          font: { size: 11 },
          callback: (v) => formatDuration(v),
        },
        grid: { color: "rgba(255,255,255,0.05)" },
      },
      y1: {
        position: "right",
        title: { display: true, text: "Lectures", color: "#AFB2BF", font: { size: 11 } },
        ticks: {
          color: "#6E727F",
          font: { size: 11 },
          stepSize: 1,
        },
        grid: { drawOnChartArea: false },
      },
    },
  }), [range])

  return (
    <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-lg font-semibold text-richblack-5">Learning Activity</h2>
        <div className="flex gap-2">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => onRangeChange(opt.value)}
              className={`rounded-lg px-3 py-1 text-sm font-medium transition-colors ${
                range === opt.value
                  ? "bg-yellow-50 text-richblack-900"
                  : "bg-richblack-700 text-richblack-200 hover:bg-richblack-600"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Summary pills */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <StatPill
          icon={MdToday}
          label="Today"
          value={formatDuration(todayLearningSeconds)}
        />
        <StatPill
          icon={MdAccessTime}
          label="This Week"
          value={formatDuration(weekLearningSeconds)}
        />
        <StatPill
          icon={MdAccessTime}
          label="This Month"
          value={formatDuration(monthLearningSeconds)}
        />
        <StatPill
          icon={MdVideoLibrary}
          label={`Last ${range} Days`}
          value={formatDuration(totalLearningSeconds)}
        />
      </div>

      {/* Chart */}
      {chartData ? (
        <div
          className="relative w-full overflow-hidden"
          style={{ height: "240px" }}
          role="img"
          aria-label={`Learning activity bar chart for the last ${range} days`}
        >
          <Bar data={chartData} options={chartOptions} />
        </div>
      ) : (
        <div className="flex h-48 items-center justify-center rounded-lg bg-richblack-700">
          <p className="text-sm text-richblack-300">No activity recorded in this period.</p>
        </div>
      )}
    </div>
  )
}
