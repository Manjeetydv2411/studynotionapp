import { MdLocalFireDepartment, MdEmojiEvents, MdCalendarToday, MdAccessTime } from "react-icons/md"

const StreakStat = ({ icon: Icon, label, value, iconClass = "text-yellow-50" }) => (
  <div className="flex flex-col items-center gap-1 rounded-lg bg-richblack-700 p-4 text-center">
    <Icon className={`text-2xl ${iconClass}`} />
    <p className="text-xl font-bold text-richblack-5">{value}</p>
    <p className="text-xs text-richblack-300">{label}</p>
  </div>
)

export default function StreaksCard({ streaks }) {
  if (!streaks) return null

  const {
    currentStreakDays = 0,
    longestStreakDays = 0,
    totalActiveLearningDays = 0,
    lastActiveDate = null,
  } = streaks

  const currentStreak = currentStreakDays
  const longestStreak = longestStreakDays
  const activeDays = totalActiveLearningDays

  const lastActiveDateFormatted = lastActiveDate
    ? new Date(lastActiveDate).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      })
    : "—"

  return (
    <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-5 h-full">
      <h2 className="mb-4 text-lg font-semibold text-richblack-5">Learning Streaks</h2>

      <div className="grid grid-cols-2 gap-3 mb-4">
        <StreakStat
          icon={MdLocalFireDepartment}
          label="Current Streak"
          value={`${currentStreak} ${currentStreak === 1 ? "day" : "days"}`}
          iconClass={currentStreak > 0 ? "text-[#FB923C]" : "text-richblack-400"}
        />
        <StreakStat
          icon={MdEmojiEvents}
          label="Longest Streak"
          value={`${longestStreak} ${longestStreak === 1 ? "day" : "days"}`}
          iconClass="text-yellow-50"
        />
      </div>

      <div className="flex flex-col gap-2 rounded-lg bg-richblack-700 p-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-richblack-200">
            <MdCalendarToday className="text-sm" />
            <span className="text-sm">Total Active Days</span>
          </div>
          <span className="text-sm font-bold text-richblack-5">{activeDays}</span>
        </div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-richblack-200">
            <MdAccessTime className="text-sm" />
            <span className="text-sm">Last Active</span>
          </div>
          <span className="text-sm font-bold text-richblack-5">{lastActiveDateFormatted}</span>
        </div>
      </div>

      {currentStreak === 0 && (
        <p className="mt-3 text-xs text-richblack-400 text-center">
          Start learning today to build your streak!
        </p>
      )}
    </div>
  )
}
