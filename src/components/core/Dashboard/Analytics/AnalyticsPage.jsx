import React, { useState, useEffect, useCallback } from "react"
import { useSelector } from "react-redux"
import { useLocation } from "react-router-dom"
import { MdRefresh } from "react-icons/md"

import { useAnalytics } from "../../../../hooks/useAnalytics"
import { ACCOUNT_TYPE } from "../../../../utils/constants"

import AnalyticsSkeleton from "./AnalyticsSkeleton"
import AnalyticsError from "./AnalyticsError"
import AnalyticsHeader from "./AnalyticsHeader"
import ActivityChart from "./ActivityChart"
import StreaksCard from "./StreaksCard"
import GoalsCard from "./GoalsCard"
import EditGoalsModal from "./EditGoalsModal"
import ContinueLearning from "./ContinueLearning"
import CourseAnalytics from "./CourseAnalytics"
import RecentActivity from "./RecentActivity"

// Wraps a section: handles loading shimmer + per-section error
const Section = ({ loading, error, onRetry, children, skeletonHeight = "h-32" }) => {
  if (loading) {
    return (
      <div className={`animate-pulse rounded-xl bg-richblack-800 border border-richblack-700 ${skeletonHeight}`} />
    )
  }
  if (error) {
    return (
      <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-5 flex items-center justify-between gap-4">
        <p className="text-sm text-pink-300">{error}</p>
        {onRetry && (
          <button
            onClick={onRetry}
            className="flex-shrink-0 flex items-center gap-1.5 rounded-lg bg-richblack-700 px-3 py-1.5 text-xs font-medium text-richblack-200 hover:bg-richblack-600 transition-colors"
          >
            <MdRefresh /> Retry
          </button>
        )}
      </div>
    )
  }
  return children
}

export default function AnalyticsPage() {
  const { user } = useSelector((state) => state.profile)
  const location = useLocation()

  const {
    overview,
    activity,
    streaks,
    goals,
    courses,
    continueLearning,
    recent,
    activityRange,
    setActivityRange,
    refreshAll,
    refreshGoals,
  } = useAnalytics()

  const [goalsModalOpen, setGoalsModalOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [goalsRefreshKey, setGoalsRefreshKey] = useState(0)

  // Refresh when navigating back from the course player
  const prevPathRef = React.useRef(location.pathname)
  useEffect(() => {
    const wasInCoursePlayer = prevPathRef.current.startsWith("/view-course")
    const nowInAnalytics = location.pathname === "/dashboard/learning-analytics"
    if (wasInCoursePlayer && nowInAnalytics) {
      refreshAll()
    }
    prevPathRef.current = location.pathname
  }, [location.pathname, refreshAll])

  const handleGoalsSuccess = useCallback(() => {
    setGoalsRefreshKey((key) => key + 1)
    refreshGoals()
  }, [refreshGoals])

  const handleManualRefresh = useCallback(async () => {
    setRefreshing(true)
    refreshAll()
    // Brief visual feedback
    setTimeout(() => setRefreshing(false), 1000)
  }, [refreshAll])

  // Guard: only students can access this page
  if (user && user.accountType !== ACCOUNT_TYPE.STUDENT) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-20">
        <p className="text-lg font-semibold text-richblack-5">Access Denied</p>
        <p className="text-sm text-richblack-300">This page is only available for students.</p>
      </div>
    )
  }

  // Initial full-page skeleton: show when ALL primary sections are still loading
  const allLoading =
    overview.loading && activity.loading && streaks.loading && goals.loading

  if (allLoading) {
    return <AnalyticsSkeleton />
  }

  // All primary sections failed
  const allFailed =
    overview.error && activity.error && streaks.error && goals.error && courses.error

  if (allFailed) {
    return <AnalyticsError message="Unable to load analytics data." onRetry={refreshAll} />
  }

  return (
    <div className="flex flex-col gap-6 pb-10">
      {/* Page header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-richblack-5">Learning Analytics</h1>
          <p className="mt-0.5 text-sm text-richblack-300">
            Track your learning progress and habits
          </p>
        </div>
        <button
          onClick={handleManualRefresh}
          disabled={refreshing}
          className="flex items-center gap-2 rounded-lg bg-richblack-700 px-4 py-2 text-sm font-medium text-richblack-200 hover:bg-richblack-600 transition-colors disabled:opacity-50"
          aria-label="Refresh analytics"
        >
          <MdRefresh className={`text-lg ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Overview statistics */}
      <Section
        loading={overview.loading}
        error={overview.error}
        onRetry={() => refreshAll()}
        skeletonHeight="h-56"
      >
        <AnalyticsHeader overview={overview.data} />
      </Section>

      {/* Learning Activity chart */}
      <Section
        loading={activity.loading}
        error={activity.error}
        onRetry={() => setActivityRange(activityRange)}
        skeletonHeight="h-72"
      >
        <ActivityChart
          activity={activity.data}
          range={activityRange}
          onRangeChange={setActivityRange}
        />
      </Section>

      {/* Streaks + Goals row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Section
          loading={streaks.loading}
          error={streaks.error}
          onRetry={() => refreshAll()}
          skeletonHeight="h-48"
        >
          <StreaksCard streaks={streaks.data} />
        </Section>

        <Section
          loading={goals.loading}
          error={goals.error}
          onRetry={refreshGoals}
          skeletonHeight="h-48"
        >
          <GoalsCard
            key={goalsRefreshKey}
            goals={goals.data}
            onEdit={() => setGoalsModalOpen(true)}
          />
        </Section>
      </div>

      {/* Continue Learning */}
      <Section
        loading={continueLearning.loading}
        error={continueLearning.error}
        onRetry={() => refreshAll()}
        skeletonHeight="h-40"
      >
        <ContinueLearning continueLearning={continueLearning.data} />
      </Section>

      {/* Course-wise Analytics */}
      <Section
        loading={courses.loading}
        error={courses.error}
        onRetry={() => refreshAll()}
        skeletonHeight="h-56"
      >
        <CourseAnalytics courses={courses.data} />
      </Section>

      {/* Recent Activity */}
      <Section
        loading={recent.loading}
        error={recent.error}
        onRetry={() => refreshAll()}
        skeletonHeight="h-40"
      >
        <RecentActivity recent={recent.data} />
      </Section>

      {/* Edit Goals Modal */}
      {goalsModalOpen && (
        <EditGoalsModal
          goals={goals.data}
          onClose={() => setGoalsModalOpen(false)}
          onSuccess={handleGoalsSuccess}
        />
      )}
    </div>
  )
}
