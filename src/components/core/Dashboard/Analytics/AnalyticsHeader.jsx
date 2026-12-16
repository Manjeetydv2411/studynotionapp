import React from "react"
import { formatDuration } from "../../../../utils/formatDuration"
import { MdAccessTime, MdSchool, MdCheckCircle, MdPlayCircle, MdVideoLibrary, MdTrendingUp } from "react-icons/md"

const StatCard = ({ icon: Icon, label, value, sub, iconColor = "text-yellow-50", borderColor = "border-richblack-700" }) => (
  <div className={`rounded-xl bg-richblack-800 border ${borderColor} p-5 flex flex-col gap-2 hover:border-richblack-500 transition-colors`}>
    <div className="flex items-center gap-2">
      <Icon className={`text-xl ${iconColor}`} />
      <span className="text-xs font-medium text-richblack-300 uppercase tracking-wide">{label}</span>
    </div>
    <p className="text-2xl font-bold text-richblack-5">{value}</p>
    {sub && <p className="text-xs text-richblack-400">{sub}</p>}
  </div>
)

export default function AnalyticsHeader({ overview }) {
  if (!overview) return null

  const {
    totalLearningSeconds = 0,
    totalEnrolledCourses = 0,
    completedCourses = 0,
    coursesInProgress = 0,
    completedLectures = 0,
    totalAvailableLectures = 0,
    overallCompletionPercentage = 0,
  } = overview

  const remainingLectures = Math.max(totalAvailableLectures - completedLectures, 0)

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <StatCard
          icon={MdAccessTime}
          label="Total Learning"
          value={formatDuration(totalLearningSeconds)}
          iconColor="text-blue-400"
        />
        <StatCard
          icon={MdSchool}
          label="Enrolled"
          value={totalEnrolledCourses}
          sub="courses"
          iconColor="text-[#A78BFA]"
        />
        <StatCard
          icon={MdCheckCircle}
          label="Completed"
          value={completedCourses}
          sub="courses • Completed"
          iconColor="text-caribbeangreen-300"
        />
        <StatCard
          icon={MdPlayCircle}
          label="In Progress"
          value={coursesInProgress}
          sub="courses"
          iconColor="text-yellow-50"
        />
        <StatCard
          icon={MdVideoLibrary}
          label="Lectures Done"
          value={completedLectures}
          sub={remainingLectures > 0 ? `${remainingLectures} remaining` : "all done"}
          iconColor="text-pink-300"
        />
        <StatCard
          icon={MdTrendingUp}
          label="Overall"
          value={`${Math.round(overallCompletionPercentage)}%`}
          sub="completion"
          iconColor="text-[#38BDF8]"
        />
      </div>

      {/* Overall progress bar */}
      <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-4">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-richblack-200">Overall Completion Progress</span>
          <span className="text-sm font-bold text-yellow-50">{Math.round(overallCompletionPercentage)}%</span>
        </div>
        <div className="h-3 w-full rounded-full bg-richblack-600 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-yellow-800 to-yellow-50 transition-all duration-700"
            style={{ width: `${Math.min(100, overallCompletionPercentage)}%` }}
          />
        </div>
        <div className="flex justify-between mt-1">
          <span className="text-xs text-richblack-400">{completedLectures} of {totalAvailableLectures} lectures</span>
          <span className="text-xs text-richblack-400">{completedCourses} of {totalEnrolledCourses} courses</span>
        </div>
      </div>
    </div>
  )
}
