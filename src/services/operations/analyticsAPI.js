import { apiConnector } from "../apiconnector"
import { analyticsEndpoints } from "../apis"

export const getLearningAnalyticsOverview = async (token) => {
  try {
    const response = await apiConnector("GET", analyticsEndpoints.GET_OVERVIEW_API, null, {
      Authorization: `Bearer ${token}`,
    })
    return response?.data?.data
  } catch (error) {
    console.error("GET_OVERVIEW_API ERROR:", error)
    throw error
  }
}

export const getLearningAnalyticsActivity = async (token, range = 7) => {
  try {
    const response = await apiConnector("GET", `${analyticsEndpoints.GET_ACTIVITY_API}?range=${range}`, null, {
      Authorization: `Bearer ${token}`,
    })
    return response?.data?.data
  } catch (error) {
    console.error("GET_ACTIVITY_API ERROR:", error)
    throw error
  }
}

export const getLearningAnalyticsStreaks = async (token) => {
  try {
    const response = await apiConnector("GET", analyticsEndpoints.GET_STREAKS_API, null, {
      Authorization: `Bearer ${token}`,
    })
    return response?.data?.data
  } catch (error) {
    console.error("GET_STREAKS_API ERROR:", error)
    throw error
  }
}

export const getLearningGoals = async (token) => {
  try {
    const response = await apiConnector("GET", analyticsEndpoints.GET_GOALS_API, null, {
      Authorization: `Bearer ${token}`,
    })
    return response?.data?.data
  } catch (error) {
    console.error("GET_GOALS_API ERROR:", error)
    throw error
  }
}

export const updateLearningGoals = async (token, goals) => {
  try {
    const response = await apiConnector("PUT", analyticsEndpoints.UPDATE_GOALS_API, goals, {
      Authorization: `Bearer ${token}`,
    })
    return response?.data?.data
  } catch (error) {
    console.error("UPDATE_GOALS_API ERROR:", error)
    throw error
  }
}

export const getLearningAnalyticsCourses = async (token) => {
  try {
    const response = await apiConnector("GET", analyticsEndpoints.GET_COURSES_API, null, {
      Authorization: `Bearer ${token}`,
    })
    return response?.data?.data
  } catch (error) {
    console.error("GET_COURSES_API ERROR:", error)
    throw error
  }
}

export const getLearningAnalyticsContinue = async (token, limit = 10) => {
  try {
    const response = await apiConnector("GET", `${analyticsEndpoints.GET_CONTINUE_API}?limit=${limit}`, null, {
      Authorization: `Bearer ${token}`,
    })
    return response?.data?.data
  } catch (error) {
    console.error("GET_CONTINUE_API ERROR:", error)
    throw error
  }
}

export const getLearningAnalyticsRecent = async (token, limit = 10) => {
  try {
    const response = await apiConnector("GET", `${analyticsEndpoints.GET_RECENT_API}?limit=${limit}`, null, {
      Authorization: `Bearer ${token}`,
    })
    return response?.data?.data
  } catch (error) {
    console.error("GET_RECENT_API ERROR:", error)
    throw error
  }
}
