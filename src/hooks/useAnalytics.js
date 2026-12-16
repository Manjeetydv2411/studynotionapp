import { useState, useEffect, useCallback, useRef } from "react"
import { useSelector } from "react-redux"
import {
  getLearningAnalyticsOverview,
  getLearningAnalyticsActivity,
  getLearningAnalyticsStreaks,
  getLearningGoals,
  getLearningAnalyticsCourses,
  getLearningAnalyticsContinue,
  getLearningAnalyticsRecent,
} from "../services/operations/analyticsAPI"

/**
 * Custom hook that fetches all analytics data.
 * Independent sections fail independently.
 * Activity is re-fetched when range changes without touching other sections.
 */
export const useAnalytics = () => {
  const { token } = useSelector((state) => state.auth)

  const [activityRange, setActivityRange] = useState(7)

  const [overview, setOverview] = useState({ data: null, loading: true, error: null })
  const [activity, setActivity] = useState({ data: null, loading: true, error: null })
  const [streaks, setStreaks] = useState({ data: null, loading: true, error: null })
  const [goals, setGoals] = useState({ data: null, loading: true, error: null })
  const [courses, setCourses] = useState({ data: null, loading: true, error: null })
  const [continueLearning, setContinueLearning] = useState({ data: null, loading: true, error: null })
  const [recent, setRecent] = useState({ data: null, loading: true, error: null })

  // Track the current activity request to discard stale responses
  const activityRequestId = useRef(0)

  const fetchSection = useCallback(async (setter, fetcher, ...args) => {
    setter((prev) => ({ ...prev, loading: true, error: null }))
    try {
      const data = await fetcher(token, ...args)
      setter({ data, loading: false, error: null })
    } catch (err) {
      setter({ data: null, loading: false, error: err?.response?.data?.message || err?.message || "Failed to load" })
    }
  }, [token])

  // Initial load: all sections in parallel
  const fetchAll = useCallback(() => {
    if (!token) return
    fetchSection(setOverview, getLearningAnalyticsOverview)
    fetchSection(setStreaks, getLearningAnalyticsStreaks)
    fetchSection(setGoals, getLearningGoals)
    fetchSection(setCourses, getLearningAnalyticsCourses)
    fetchSection(setContinueLearning, getLearningAnalyticsContinue, 10)
    fetchSection(setRecent, getLearningAnalyticsRecent, 10)
  }, [token, fetchSection])

  // Activity only — called when range changes or on refresh
  const fetchActivity = useCallback(async (range) => {
    if (!token) return
    const requestId = ++activityRequestId.current
    setActivity((prev) => ({ ...prev, loading: true, error: null }))
    try {
      const data = await getLearningAnalyticsActivity(token, range)
      if (requestId !== activityRequestId.current) return // stale
      setActivity({ data, loading: false, error: null })
    } catch (err) {
      if (requestId !== activityRequestId.current) return
      setActivity({ data: null, loading: false, error: err?.response?.data?.message || err?.message || "Failed to load" })
    }
  }, [token])

  useEffect(() => {
    fetchAll()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  useEffect(() => {
    fetchActivity(activityRange)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, activityRange])

  const refreshAll = useCallback(() => {
    fetchAll()
    fetchActivity(activityRange)
  }, [fetchAll, fetchActivity, activityRange])

  const refreshGoals = useCallback(() => {
    fetchSection(setGoals, getLearningGoals)
    fetchSection(setOverview, getLearningAnalyticsOverview)
  }, [fetchSection])

  return {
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
  }
}
