
import { useEffect, useState } from "react"
import { useDispatch, useSelector } from "react-redux"
import { Outlet, useParams } from "react-router-dom"

import CourseReviewModal from "../components/core/ViewCourse/CourseReviewModal"
import VideoDetailsSidebar from "../components/core/ViewCourse/VideoDetailsSidebar"
import { getFullDetailsOfCourse } from "../services/operations/courseDetailsAPI"

import {
  setCompletedLectures,
  setCourseSectionData,
  setEntireCourseData,
  setTotalNoOfLectures,
} from "../Slices/viewCourseSlice"

export default function ViewCourse() {
  const { courseId } = useParams()
  const { token } = useSelector((state) => state.auth)
  const dispatch = useDispatch()

  const [reviewModal, setReviewModal] = useState(false)
  const [loadedCourse, setLoadedCourse] = useState(null)
  const [failedCourse, setFailedCourse] = useState(null)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!courseId || !token) return

    let cancelled = false

    const fetchCourse = async () => {
      setLoadedCourse(null)
      setFailedCourse(null)

      try {
        const courseData = await getFullDetailsOfCourse(
          courseId,
          token
        )

        if (cancelled) return

        if (
          !courseData?.courseDetails ||
          !Array.isArray(courseData.courseDetails.courseContent)
        ) {
          setFailedCourse(courseId)
          return
        }

        const sections = courseData.courseDetails.courseContent

        dispatch(setCourseSectionData(sections))
        dispatch(setEntireCourseData(courseData.courseDetails))
        dispatch(setCompletedLectures(courseData.completedVideos || []))

        let lectures = 0

        sections.forEach((sec) => {
          lectures += sec.subSection?.length || 0
        })

        dispatch(setTotalNoOfLectures(lectures))
        setLoadedCourse(courseId)

      } catch (error) {
        if (!cancelled) {
          console.error("Failed to load course:", error.message)
          setFailedCourse(courseId)
        }
      }
    }

    fetchCourse()

    return () => {
      cancelled = true
    }
  }, [courseId, token, dispatch, retry])

  if (failedCourse === courseId) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-richblack-5">
        <p>Unable to load course details.</p>

        <button
          onClick={() => {
            setFailedCourse(null)
            setRetry((prev) => prev + 1)
          }}
          className="rounded-md bg-yellow-50 px-5 py-2 text-richblack-900"
        >
          Try Again
        </button>
      </div>
    )
  }

  if (!token || !courseId || loadedCourse !== courseId) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-richblack-5">
        Loading course...
      </div>
    )
  }

  return (
    <>
      <div className="relative flex min-h-[calc(100vh-3.5rem)]">
        <VideoDetailsSidebar setReviewModal={setReviewModal} />

        <div className="h-[calc(100vh-3.5rem)] flex-1 overflow-auto">
          <div className="mx-6">
            <Outlet />
          </div>
        </div>
      </div>

      {reviewModal && (
        <CourseReviewModal setReviewModal={setReviewModal} />
      )}
    </>
  )
}
