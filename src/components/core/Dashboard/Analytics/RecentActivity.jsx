import { formatDuration } from "../../../../utils/formatDuration"
import { MdAccessTime, MdVideoLibrary, MdCalendarToday } from "react-icons/md"

const RecentCourseItem = ({ item }) => {
  const {
    courseName,
    thumbnail,
    lastAccessedAt,
    learningSeconds = 0,
    completedLectureCount = 0,
  } = item

  const dateLabel = lastAccessedAt
    ? new Date(lastAccessedAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "UTC",
      })
    : "—"

  return (
    <div className="flex gap-4 items-center rounded-lg bg-richblack-700 px-4 py-3 hover:bg-richblack-600 transition-colors">
      {thumbnail && (
        <img
          src={thumbnail}
          alt={courseName}
          className="h-12 w-16 flex-shrink-0 rounded-md object-cover"
          onError={(e) => { e.target.style.display = "none" }}
        />
      )}
      <div className="flex flex-1 flex-col gap-0.5 min-w-0">
        <p className="font-medium text-richblack-5 truncate">{courseName}</p>
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-richblack-300">
          <span className="flex items-center gap-1">
            <MdCalendarToday className="text-richblack-400" />
            {dateLabel}
          </span>
          {learningSeconds > 0 && (
            <span className="flex items-center gap-1">
              <MdAccessTime className="text-blue-400" />
              {formatDuration(learningSeconds)}
            </span>
          )}
          {completedLectureCount > 0 && (
            <span className="flex items-center gap-1">
              <MdVideoLibrary className="text-yellow-50" />
              {completedLectureCount} lecture{completedLectureCount !== 1 ? "s" : ""}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

const DailySummaryItem = ({ item }) => {
  const { date, learningSeconds = 0, completedLectureCount = 0 } = item
  const parsedDate = typeof date === "string"
    ? (/^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : new Date(date))
    : new Date(date)
  const dateLabel = date && !Number.isNaN(parsedDate.getTime())
    ? parsedDate.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      })
    : "Date unavailable"

  return (
    <div className="flex items-center justify-between rounded-lg bg-richblack-700 px-4 py-3 hover:bg-richblack-600 transition-colors">
      <div className="flex items-center gap-2">
        <MdCalendarToday className="text-richblack-300" />
        <span className="text-sm text-richblack-5">{dateLabel}</span>
      </div>
      <div className="flex gap-4 text-xs text-richblack-300">
        {learningSeconds > 0 && (
          <span className="flex items-center gap-1">
            <MdAccessTime className="text-blue-400" />
            {formatDuration(learningSeconds)}
          </span>
        )}
        {completedLectureCount > 0 && (
          <span className="flex items-center gap-1">
            <MdVideoLibrary className="text-yellow-50" />
            {completedLectureCount} lecture{completedLectureCount !== 1 ? "s" : ""}
          </span>
        )}
      </div>
    </div>
  )
}

export default function RecentActivity({ recent }) {
  const recentCourses = recent?.recentCourses || []
  const dailySummaries = recent?.dailyActivity || recent?.dailySummaries || []

  const hasAnything = recentCourses.length > 0 || dailySummaries.length > 0

  return (
    <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-5">
      <h2 className="mb-4 text-lg font-semibold text-richblack-5">Recent Activity</h2>

      {!hasAnything ? (
        <div className="flex h-24 items-center justify-center rounded-lg bg-richblack-700">
          <p className="text-sm text-richblack-300">No recent activity recorded.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Recently accessed courses */}
          {recentCourses.length > 0 && (
            <div>
              <p className="mb-2 text-sm font-medium text-richblack-200">Recently Accessed</p>
              <div className="flex flex-col gap-2">
                {recentCourses.map((item, i) => (
                  <RecentCourseItem key={item.courseId || i} item={item} />
                ))}
              </div>
            </div>
          )}

          {/* Daily summaries */}
          {dailySummaries.length > 0 && (
            <div>
              <p className="mb-2 text-sm font-medium text-richblack-200">Daily Summaries</p>
              <div className="flex flex-col gap-2">
                {dailySummaries.map((item, i) => (
                  <DailySummaryItem key={item.date || i} item={item} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
