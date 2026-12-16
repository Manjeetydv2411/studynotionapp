import React from "react"
import { useNavigate } from "react-router-dom"
import { formatDuration } from "../../../../utils/formatDuration"
import { MdPlayArrow, MdAccessTime, MdVideoLibrary } from "react-icons/md"

const ProgressBar = ({ pct }) => (
  <div className="h-1.5 w-full rounded-full bg-richblack-600 overflow-hidden">
    <div
      className="h-full rounded-full bg-gradient-to-r from-yellow-800 to-yellow-50 transition-all duration-700"
      style={{ width: `${Math.min(100, pct)}%` }}
    />
  </div>
)

const ContinueCourseCard = ({ item }) => {
  const navigate = useNavigate()

  const {
    courseId,
    courseName,
    thumbnail,
    completionPercentage = 0,
    completedLectures = 0,
    totalLectures = 0,
    lastAccessedLecture,
    savedPlaybackPositionSeconds = 0,
  } = item

  const resumeLecture = lastAccessedLecture || item.nextIncompleteLecture
  const resumeSectionId = resumeLecture?.sectionId?._id || resumeLecture?.sectionId
  const resumeSubsectionId = resumeLecture?.lectureId?._id || resumeLecture?.lectureId
  const resumeLectureName = resumeLecture?.title || resumeLecture?.tiltle
  const lastPlaybackPositionSeconds = savedPlaybackPositionSeconds


  const handleResume = () => {
    if (!courseId || !resumeSectionId || !resumeSubsectionId) return
    navigate(
      `/view-course/${courseId}/section/${resumeSectionId}/sub-section/${resumeSubsectionId}`
    )
  }

  const canResume = courseId && resumeSectionId && resumeSubsectionId

  return (
    <div className="flex gap-4 rounded-xl bg-richblack-700 p-4 hover:bg-richblack-600 transition-colors">
      {/* Thumbnail */}
      <div className="relative flex-shrink-0">
        <img
          src={thumbnail}
          alt={courseName}
          className="h-20 w-28 rounded-lg object-cover"
          onError={(e) => { e.target.style.display = "none" }}
        />
        {canResume && (
          <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-richblack-900/40 opacity-0 hover:opacity-100 transition-opacity">
            <MdPlayArrow className="text-3xl text-yellow-50" />
          </div>
        )}
      </div>

      {/* Info */}
      <div className="flex flex-1 flex-col justify-between gap-2 min-w-0">
        <div>
          <p className="font-semibold text-richblack-5 truncate">{courseName}</p>
          {resumeLectureName && (
            <p className="mt-0.5 text-xs text-richblack-300 truncate">
              Next: {resumeLectureName}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-richblack-300">
          {lastPlaybackPositionSeconds > 0 && (
            <span className="flex items-center gap-1">
              <MdAccessTime />
              Saved at {formatDuration(lastPlaybackPositionSeconds)}
            </span>
          )}
          <span className="flex items-center gap-1">
            <MdVideoLibrary />
            {completedLectures}/{totalLectures} lectures
          </span>
        </div>

        <div>
          <div className="flex justify-between text-xs text-richblack-300 mb-1">
            <span>{Math.round(completionPercentage)}% complete</span>
          </div>
          <ProgressBar pct={completionPercentage} />
        </div>
      </div>

      {/* Resume button */}
      {canResume && (
        <div className="flex flex-shrink-0 items-center">
          <button
            onClick={handleResume}
            className="flex items-center gap-1.5 rounded-lg bg-yellow-50 px-3 py-2 text-sm font-semibold text-richblack-900 hover:bg-yellow-25 transition-colors whitespace-nowrap"
          >
            <MdPlayArrow className="text-base" />
            Resume
          </button>
        </div>
      )}
    </div>
  )
}

export default function ContinueLearning({ continueLearning }) {
  const courses = Array.isArray(continueLearning)
    ? continueLearning
    : continueLearning?.courses || []

  if (!courses.length) {
    return (
      <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-5">
        <h2 className="mb-4 text-lg font-semibold text-richblack-5">Continue Learning</h2>
        <div className="flex h-28 items-center justify-center rounded-lg bg-richblack-700">
          <p className="text-sm text-richblack-300">No courses in progress.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-5">
      <h2 className="mb-4 text-lg font-semibold text-richblack-5">Continue Learning</h2>
      <div className="flex flex-col gap-3">
        {courses.map((item) => (
          <ContinueCourseCard key={item.courseId} item={item} />
        ))}
      </div>
    </div>
  )
}
