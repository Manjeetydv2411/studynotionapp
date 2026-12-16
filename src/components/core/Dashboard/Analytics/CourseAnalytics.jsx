import React from "react"
import { formatDuration } from "../../../../utils/formatDuration"
import { MdCheckCircle, MdAccessTime, MdVideoLibrary, MdSchool } from "react-icons/md"

const ProgressBar = ({ pct }) => (
  <div className="h-1.5 w-full rounded-full bg-richblack-600 overflow-hidden">
    <div
      className="h-full rounded-full bg-gradient-to-r from-yellow-800 to-yellow-50 transition-all duration-700"
      style={{ width: `${Math.min(100, pct)}%` }}
    />
  </div>
)

const CourseRow = ({ course }) => {
  const {
    courseName,
    thumbnail,
    totalDurationSeconds = 0,
    totalLearningSeconds = 0,
    completedLectures = 0,
    totalLectures = 0,
    completionPercentage = 0,
    isCompleted = false,
  } = course

  const remainingLectures = totalLectures - completedLectures

  return (
    <div className="flex gap-4 rounded-xl bg-richblack-700 p-4 hover:bg-richblack-600 transition-colors">
      {/* Thumbnail */}
      <img
        src={thumbnail}
        alt={courseName}
        className="h-16 w-24 flex-shrink-0 rounded-lg object-cover"
        onError={(e) => { e.target.style.display = "none" }}
      />

      {/* Details */}
      <div className="flex flex-1 flex-col gap-2 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <p className="font-semibold text-richblack-5 leading-tight">{courseName}</p>
          <span className={`flex flex-shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
            isCompleted
              ? "bg-caribbeangreen-600/30 text-caribbeangreen-300"
              : completionPercentage > 0
                ? "bg-yellow-800/40 text-yellow-50"
                : "bg-richblack-600 text-richblack-200"
          }`}>
            {isCompleted ? <MdCheckCircle className="text-sm" /> : null}
            {isCompleted ? "Completed" : completionPercentage > 0 ? "In Progress" : "Not Started"}
          </span>
        </div>

        {/* Stats row */}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-richblack-300">
          <span className="flex items-center gap-1" title="Actual learning time">
            <MdAccessTime className="text-blue-400" />
            Learned: {formatDuration(totalLearningSeconds)}
          </span>
          <span className="flex items-center gap-1" title="Total course content duration">
            <MdSchool className="text-purple-400" />
            Content: {formatDuration(totalDurationSeconds)}
          </span>
          <span className="flex items-center gap-1">
            <MdVideoLibrary className="text-yellow-50" />
            {completedLectures}/{totalLectures} lectures
            {remainingLectures > 0 && ` (${remainingLectures} left)`}
          </span>
        </div>

        {/* Progress */}
        <div>
          <div className="flex justify-between text-xs text-richblack-300 mb-1">
            <span>{Math.round(completionPercentage)}% complete</span>
          </div>
          <ProgressBar pct={completionPercentage} />
        </div>
      </div>
    </div>
  )
}

export default function CourseAnalytics({ courses }) {
  const courseList = Array.isArray(courses) ? courses : courses?.courses || []

  if (!courseList.length) {
    return (
      <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-5">
        <h2 className="mb-4 text-lg font-semibold text-richblack-5">Course-wise Analytics</h2>
        <div className="flex h-28 items-center justify-center rounded-lg bg-richblack-700">
          <p className="text-sm text-richblack-300">No enrolled courses found.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-5">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-richblack-5">Course-wise Analytics</h2>
        <span className="text-xs text-richblack-300">{courseList.length} course{courseList.length !== 1 ? "s" : ""}</span>
      </div>
      <p className="mb-4 text-xs text-richblack-400">
        "Learned" = actual time spent watching. "Content" = total video duration.
      </p>
      <div className="flex flex-col gap-3">
        {courseList.map((course) => (
          <CourseRow key={course.courseId || course._id} course={course} />
        ))}
      </div>
    </div>
  )
}
