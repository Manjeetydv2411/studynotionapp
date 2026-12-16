import { formatDuration } from "../../../../utils/formatDuration"
import { MdEdit, MdFlag, MdCheckCircle } from "react-icons/md"

const GoalBar = ({ label, achievedSeconds, targetSeconds }) => {
  const pct = targetSeconds > 0 ? Math.min(100, (achievedSeconds / targetSeconds) * 100) : 0
  const achieved = pct >= 100

  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-sm">
        <span className="text-richblack-200">{label}</span>
        <span className={`font-semibold ${achieved ? "text-caribbeangreen-300" : "text-richblack-5"}`}>
          {formatDuration(achievedSeconds)} / {formatDuration(targetSeconds)}
        </span>
      </div>
      <div className="h-2 w-full rounded-full bg-richblack-600 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-700 ${
            achieved ? "bg-caribbeangreen-300" : "bg-gradient-to-r from-yellow-800 to-yellow-50"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="flex justify-between text-xs text-richblack-400">
        <span>{Math.round(pct)}% achieved</span>
        {achieved ? (
          <span className="flex items-center gap-1 text-caribbeangreen-300">
            <MdCheckCircle /> Goal reached!
          </span>
        ) : (
          <span>{formatDuration(Math.max(0, targetSeconds - achievedSeconds))} remaining</span>
        )}
      </div>
    </div>
  )
}

export default function GoalsCard({ goals, onEdit }) {
  if (!goals) return null

  const {
    daily = {},
    weekly = {},
  } = goals || {}

  const dailyGoalMinutes = daily.goalMinutes || 0
  const weeklyGoalMinutes = weekly.goalMinutes || 0
  const todayLearningTimeSeconds = daily.actualSeconds || 0
  const weekLearningTimeSeconds = weekly.actualSeconds || 0

  const hasGoals = dailyGoalMinutes > 0 || weeklyGoalMinutes > 0

  return (
    <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-5 h-full">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-richblack-5">Learning Goals</h2>
        <button
          onClick={onEdit}
          className="flex items-center gap-1 rounded-lg bg-richblack-700 px-3 py-1.5 text-sm text-richblack-200 hover:bg-richblack-600 hover:text-richblack-5 transition-colors"
          aria-label="Edit learning goals"
        >
          <MdEdit className="text-base" />
          Edit
        </button>
      </div>

      {!hasGoals ? (
        <div className="flex flex-col items-center justify-center gap-3 py-6 text-center">
          <MdFlag className="text-4xl text-richblack-400" />
          <p className="text-sm text-richblack-300">No learning goals configured yet.</p>
          <button
            onClick={onEdit}
            className="rounded-lg bg-yellow-50 px-4 py-2 text-sm font-semibold text-richblack-900 hover:bg-yellow-25 transition-colors"
          >
            Set Goals
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {dailyGoalMinutes > 0 && (
            <GoalBar
              label="Daily Goal"
              achievedSeconds={todayLearningTimeSeconds}
              targetSeconds={dailyGoalMinutes * 60}
            />
          )}
          {weeklyGoalMinutes > 0 && (
            <GoalBar
              label="Weekly Goal"
              achievedSeconds={weekLearningTimeSeconds}
              targetSeconds={weeklyGoalMinutes * 60}
            />
          )}
          {dailyGoalMinutes === 0 && weeklyGoalMinutes > 0 && (
            <p className="text-xs text-richblack-400">Daily goal not set.</p>
          )}
          {weeklyGoalMinutes === 0 && dailyGoalMinutes > 0 && (
            <p className="text-xs text-richblack-400">Weekly goal not set.</p>
          )}
        </div>
      )}
    </div>
  )
}
