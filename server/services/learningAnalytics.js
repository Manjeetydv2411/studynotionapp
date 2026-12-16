const mongoose = require("mongoose")
const User = require("../models/User")
const Profile = require("../models/Profile")
const Course = require("../models/Course")
const CourseProgress = require("../models/CourseProgress")
const UserActivity = require("../models/UserActivity")
const { utcDayStart } = require("../utils/activityDate")
const { addDays, dateRange, zeroFill, streakStats, clampPercentage, normalizeDuration } = require("../utils/learningAnalytics")

function graph(course) {
  const lectures = []
  for (const section of course.courseContent || []) for (const sub of section.subSection || []) if (sub?._id) lectures.push({ ...sub.toObject?.() || sub, sectionId: section._id, sectionName: section.sectionName })
  return lectures
}
async function context(userId) {
  const user = await User.findById(userId).select("courses additionalDetails")
  if (!user) return null
  const courses = await Course.find({ _id: { $in: user.courses || [] } }).select("courseName thumbnail courseContent").populate({ path: "courseContent", select: "sectionName subSection", populate: { path: "subSection", select: "title tiltle timeDuration" } }).lean()
  const ids = courses.map((course) => course._id)
  const progress = await CourseProgress.find({ userId, courseId: { $in: ids } }).select("courseId completedVideos totalTimeSpent lastAccessedLecture lastAccessedAt lastPlaybackPositionSeconds").lean()
  return { user, courses, progress: new Map(progress.map((item) => [String(item.courseId), item])) }
}
function metrics(course, progress) {
  const lectures = graph(course), valid = new Set(lectures.map((item) => String(item._id))), completed = new Set((progress?.completedVideos || []).map(String))
  const completedCount = lectures.filter((item) => completed.has(String(item._id))).length
  const last = lectures.find((item) => String(item._id) === String(progress?.lastAccessedLecture))
  const next = lectures.find((item) => !completed.has(String(item._id)))
  return { lectures, completedCount, totalLectures: lectures.length, remainingLectures: Math.max(lectures.length - completedCount, 0), percentage: lectures.length ? (completedCount / lectures.length) * 100 : 0, last, next, invalidCompleted: [...completed].filter((id) => !valid.has(id)) }
}
async function activity(userId, rangeDays, referenceDate = new Date()) { const { start, endExclusive } = dateRange(referenceDate, rangeDays); const rows = await UserActivity.find({ userId, activityDate: { $gte: start, $lt: endExclusive } }).sort({ activityDate: 1 }).lean(); return { start, endExclusive, rows, daily: zeroFill(rows, start, rangeDays) } }
exports.overview = async (userId) => { const ctx = await context(userId); if (!ctx) return null; let available = 0, completed = 0, completedCourses = 0, notStarted = 0; for (const course of ctx.courses) { const progress = ctx.progress.get(String(course._id)); const m = metrics(course, progress); available += m.totalLectures; completed += m.completedCount; if (!progress || (!progress.lastAccessedAt && !m.completedCount)) notStarted++; if (m.totalLectures > 0 && m.completedCount === m.totalLectures) completedCourses++ } return { totalLearningSeconds: (await UserActivity.aggregate([{ $match: { userId: new mongoose.Types.ObjectId(userId) } }, { $group: { _id: null, seconds: { $sum: "$totalLearningSeconds" } } }]))[0]?.seconds || 0, totalEnrolledCourses: ctx.courses.length, completedCourses, coursesInProgress: ctx.courses.length - completedCourses - notStarted, coursesNotStarted: notStarted, totalAvailableLectures: available, completedLectures: completed, remainingLectures: available - completed, overallCompletionPercentage: available ? (completed / available) * 100 : 0 } }
exports.activity = async (userId, rangeDays, referenceDate = new Date()) => {
  const selected = await activity(userId, rangeDays, referenceDate)
  const today = utcDayStart(referenceDate)
  const weekStart = addDays(today, -((today.getUTCDay() + 6) % 7))
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))
  const tomorrow = addDays(today, 1)
  const boundedStart = monthStart < weekStart ? monthStart : weekStart
  const boundedRows = await UserActivity.find({
    userId,
    activityDate: { $gte: boundedStart, $lt: tomorrow }
  }).lean()
  const sum = (from) => boundedRows
    .filter((row) => row.activityDate >= from && row.activityDate < tomorrow)
    .reduce((n, row) => n + row.totalLearningSeconds, 0)
  return {
    rangeDays,
    totalLearningSeconds: selected.daily.reduce((n, row) => n + row.learningSeconds, 0),
    daily: selected.daily,
    todayLearningSeconds: sum(today),
    weekLearningSeconds: sum(weekStart),
    monthLearningSeconds: sum(monthStart)
  }
}
exports.streaks = async (userId, referenceDate = new Date()) => {
  const rows = await UserActivity.find({ userId })
    .sort({ activityDate: 1 }).lean()
  return streakStats(rows, referenceDate)
}
exports.goals = async (userId, referenceDate = new Date()) => {
  const user = await User.findById(userId)
    .select("additionalDetails").lean()
  const profile = user
    ? await Profile.findById(user.additionalDetails)
        .select("learningGoals").lean()
    : null
  const stats = await exports.activity(userId, 7, referenceDate)
  const make = (goalMinutes, actualSeconds) => {
    const minutes = goalMinutes || 0
    const target = minutes * 60
    return {
      goalMinutes: minutes,
      actualSeconds,
      completionPercentage: clampPercentage(actualSeconds, target),
      remainingSeconds: Math.max(target - actualSeconds, 0),
      achieved: minutes > 0 && actualSeconds >= target
    }
  }
  return {
    daily: make(
      profile?.learningGoals?.dailyGoalMinutes,
      stats.todayLearningSeconds
    ),
    weekly: make(
      profile?.learningGoals?.weeklyGoalMinutes,
      stats.weekLearningSeconds
    )
  }
}
exports.courses = async (userId) => { const ctx = await context(userId); if (!ctx) return null; return ctx.courses.map((course) => { const p = ctx.progress.get(String(course._id)); const m = metrics(course, p); return { courseId: course._id, courseName: course.courseName, thumbnail: course.thumbnail, totalDurationSeconds: m.lectures.reduce((n, l) => n + normalizeDuration(l.timeDuration), 0), totalLectures: m.totalLectures, completedLectures: m.completedCount, remainingLectures: m.remainingLectures, completionPercentage: m.percentage, totalLearningSeconds: p?.totalTimeSpent || 0, lastAccessedLecture: m.last ? { lectureId: m.last._id, sectionId: m.last.sectionId, sectionName: m.last.sectionName, title: m.last.title || m.last.tiltle, timeDurationSeconds: normalizeDuration(m.last.timeDuration), completed: m.completedCount > 0 && (p?.completedVideos || []).some((id) => String(id) === String(m.last._id)) } : null, lastAccessedAt: p?.lastAccessedAt || null, courseCompleted: m.totalLectures > 0 && m.completedCount === m.totalLectures, savedPlaybackPositionSeconds: m.last ? p?.lastPlaybackPositionSeconds || 0 : 0, nextIncompleteLecture: m.next ? { lectureId: m.next._id, sectionId: m.next.sectionId, sectionName: m.next.sectionName, title: m.next.title || m.next.tiltle, timeDurationSeconds: normalizeDuration(m.next.timeDuration) } : null } }) }
exports.continueLearning = async (userId, limit) => {
  const courses = await exports.courses(userId)
  return (courses || [])
    .filter(course =>
      !course.courseCompleted &&
      course.lastAccessedAt &&
      course.totalLectures > 0 &&
      course.nextIncompleteLecture
    )
    .sort((a, b) =>
      new Date(b.lastAccessedAt) - new Date(a.lastAccessedAt)
    )
    .slice(0, limit)
    .map(course => {
      const canResume = course.lastAccessedLecture &&
        !course.lastAccessedLecture.completed
      const resumeLecture = canResume
        ? course.lastAccessedLecture
        : course.nextIncompleteLecture
      return {
        ...course,
        lastAccessedLecture: resumeLecture,
        savedPlaybackPositionSeconds: canResume
          ? course.savedPlaybackPositionSeconds
          : 0
      }
    })
}
exports.recent = async (userId, limit) => { const courses = await exports.courses(userId); if (!courses) return null; return { recentCourses: courses.filter((course) => course.lastAccessedAt).sort((a, b) => new Date(b.lastAccessedAt) - new Date(a.lastAccessedAt)).slice(0, limit), dailyActivity: (await UserActivity.find({ userId }).sort({ activityDate: -1 }).limit(limit).lean()).map((row) => ({ date: row.activityDate, learningSeconds: row.totalLearningSeconds, completedLectureCount: row.completedLectureCount })) } }
