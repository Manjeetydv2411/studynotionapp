const mongoose = require("mongoose")
const User = require("../models/User")
const Course = require("../models/Course")
const CourseProgress = require("../models/CourseProgress")
const UserActivity = require("../models/UserActivity")
const LearningSession = require("../models/LearningSession")
const { splitIntervalByUtcDay } = require("../utils/activityDate")

const HEARTBEAT_SECONDS = 20
const MAX_HEARTBEAT_SECONDS = 45
const SESSION_TIMEOUT_SECONDS = 90

async function validateAccess(userId, courseId, subsectionId) {
  const user = await User.findById(userId).select("courses")
  if (!user || !(user.courses || []).some((id) => id.toString() === courseId)) {
    const error = new Error("You are not enrolled in this course")
    error.status = 403
    throw error
  }
  const course = await Course.findById(courseId).select("courseContent")
    .populate({ path: "courseContent", select: "subSection" })
  if (!course) { const e = new Error("Course not found"); e.status = 404; throw e }
  const belongs = course.courseContent.some((section) =>
    (section.subSection || []).some((id) => id.toString() === subsectionId)
  )
  if (!belongs) { const e = new Error("Lecture does not belong to this course"); e.status = 400; throw e }
}

function position(value) {
  const parsed = Number(value || 0)
  if (!Number.isFinite(parsed) || parsed < 0) throw Object.assign(new Error("Invalid playback position"), { status: 400 })
  return Math.floor(parsed)
}

async function expireActiveSession(userId, session) {
  if (session && session.status === "active" && session.expiresAt <= new Date()) {
    await LearningSession.updateOne({ _id: session._id, status: "active" }, { $set: { status: "expired", endedAt: new Date() } })
    return true
  }
  return false
}

exports.startSession = async (req, res) => {
  const { courseId, subsectionId, playbackPositionSeconds = 0 } = req.body
  try {
    await validateAccess(req.user.id, courseId, subsectionId)
    const now = new Date()
    const existing = await LearningSession.findOne({ userId: req.user.id, status: "active" })
    if (existing && existing.expiresAt > now) {
      return res.status(409).json({ success: false, message: "Another learning session is already active", data: { sessionId: existing._id } })
    }
    if (existing) await expireActiveSession(req.user.id, existing)
    const session = await LearningSession.create({
      userId: req.user.id, courseId, subsectionId, status: "active", startedAt: now,
      lastHeartbeatAt: now, expiresAt: new Date(now.getTime() + SESSION_TIMEOUT_SECONDS * 1000),
      lastPlaybackPositionSeconds: position(playbackPositionSeconds),
    })
    return res.status(200).json({ success: true, data: { sessionId: session._id, status: session.status, serverTime: now, expiresAt: session.expiresAt, lastPlaybackPositionSeconds: session.lastPlaybackPositionSeconds } })
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: "Another learning session is already active" })
    return res.status(error.status || 500).json({ success: false, message: error.message })
  }
}

exports.heartbeat = async (req, res) => {
  const { sessionId, clientSequence, playbackPositionSeconds = 0, isPlaying = true } = req.body
  if (!sessionId || !Number.isInteger(clientSequence) || clientSequence < 1) return res.status(400).json({ success: false, message: "sessionId and positive clientSequence are required" })
  const mongoSession = await mongoose.startSession()
  try {
    let result
    await mongoSession.withTransaction(async () => {
      const learningSession = await LearningSession.findOne({ _id: sessionId, userId: req.user.id }).session(mongoSession)
      if (!learningSession) throw Object.assign(new Error("Learning session not found"), { status: 404 })
      if (learningSession.status !== "active" || learningSession.expiresAt <= new Date()) throw Object.assign(new Error("Learning session is expired or inactive"), { status: 409 })
      if (clientSequence <= learningSession.lastClientSequence) {
        result = { acceptedSeconds: 0, duplicate: true, serverTime: new Date() }
        return
      }
      const now = new Date()
      const previousHeartbeatAt = new Date(learningSession.lastHeartbeatAt)
      const elapsed = Math.floor((now - previousHeartbeatAt) / 1000)
      const acceptedSeconds = isPlaying && elapsed > 0 && elapsed <= MAX_HEARTBEAT_SECONDS ? elapsed : 0
      const nextPosition = position(playbackPositionSeconds)
      learningSession.lastClientSequence = clientSequence
      learningSession.lastHeartbeatAt = now
      learningSession.expiresAt = new Date(now.getTime() + SESSION_TIMEOUT_SECONDS * 1000)
      learningSession.lastPlaybackPositionSeconds = nextPosition
      learningSession.totalSessionSeconds += acceptedSeconds
      await learningSession.save({ session: mongoSession })
      // Always persist the latest position to CourseProgress, regardless of whether
      // learning time was credited. This is the primary fix for position not being saved.
      const cpUpdate = { $set: { lastAccessedLecture: learningSession.subsectionId, lastAccessedAt: now, lastPlaybackPositionSeconds: learningSession.lastPlaybackPositionSeconds } }
      if (acceptedSeconds > 0) cpUpdate.$inc = { totalTimeSpent: acceptedSeconds }
      await CourseProgress.updateOne({ userId: req.user.id, courseId: learningSession.courseId }, cpUpdate, { session: mongoSession })
      if (acceptedSeconds > 0) {
        for (const part of splitIntervalByUtcDay(previousHeartbeatAt, now)) {
          await UserActivity.findOneAndUpdate({ userId: req.user.id, activityDate: part.activityDate }, { $setOnInsert: { userId: req.user.id, activityDate: part.activityDate }, $inc: { totalLearningSeconds: part.seconds } }, { upsert: true, returnDocument: "after", session: mongoSession })
        }
      }
      result = { acceptedSeconds, duplicate: false, totalSessionSeconds: learningSession.totalSessionSeconds, serverTime: now, expiresAt: learningSession.expiresAt }
    })
    return res.status(200).json({ success: true, data: result })
  } catch (error) { return res.status(error.status || 500).json({ success: false, message: error.message }) }
  finally { await mongoSession.endSession() }
}

async function changeState(req, res, status) {
  const { sessionId, clientSequence, playbackPositionSeconds } = req.body
  if (!sessionId || !Number.isInteger(clientSequence) || clientSequence < 1) return res.status(400).json({ success: false, message: "sessionId and positive clientSequence are required" })
  const mongoSession = await mongoose.startSession()
  try {
    let duplicate = false
    await mongoSession.withTransaction(async () => {
      const session = await LearningSession.findOne({ _id: sessionId, userId: req.user.id }).session(mongoSession)
      if (!session) throw Object.assign(new Error("Learning session not found"), { status: 404 })
      if (clientSequence <= session.lastClientSequence) { duplicate = true; return }
      const now = new Date()
      const hasPosition = playbackPositionSeconds !== undefined && playbackPositionSeconds !== null
      const nextPosition = hasPosition ? position(playbackPositionSeconds) : session.lastPlaybackPositionSeconds
      // Sequence validation above rejects stale requests; accepted requests may seek
      // backward intentionally, so persist a supplied position without defaulting
      // an unavailable player reference to zero.
      const persistedPosition = nextPosition
      const sessionUpdate = { $set: { status, lastHeartbeatAt: now, lastClientSequence: clientSequence, lastPlaybackPositionSeconds: persistedPosition } }
      if (status === "active") sessionUpdate.$set.expiresAt = new Date(now.getTime() + SESSION_TIMEOUT_SECONDS * 1000)
      if (status === "paused") sessionUpdate.$set.pausedAt = now
      if (status === "ended") sessionUpdate.$set.endedAt = now
      await LearningSession.updateOne({ _id: sessionId, userId: req.user.id, lastClientSequence: { $lt: clientSequence } }, sessionUpdate, { session: mongoSession })
      // Persist position to CourseProgress so getResume always returns the latest value.
      await CourseProgress.updateOne(
        { userId: req.user.id, courseId: session.courseId },
        { $set: { lastAccessedLecture: session.subsectionId, lastAccessedAt: now, lastPlaybackPositionSeconds: persistedPosition } },
        { session: mongoSession }
      )
    })
    return res.status(200).json({ success: true, data: duplicate ? { duplicate: true } : { status } })
  } catch (error) { return res.status(error.status || 500).json({ success: false, message: error.message }) }
  finally { await mongoSession.endSession() }
}
exports.pauseSession = (req, res) => changeState(req, res, "paused")
exports.resumeSession = (req, res) => changeState(req, res, "active")
exports.endSession = (req, res) => changeState(req, res, "ended")

exports.updatePosition = async (req, res) => {
  const { courseId, subsectionId, playbackPositionSeconds } = req.body
  try {
    await validateAccess(req.user.id, courseId, subsectionId)
    const progress = await CourseProgress.findOneAndUpdate({ userId: req.user.id, courseId }, { $set: { lastAccessedLecture: subsectionId, lastAccessedAt: new Date(), lastPlaybackPositionSeconds: position(playbackPositionSeconds) } }, { returnDocument: "after" })
    if (!progress) return res.status(404).json({ success: false, message: "Course progress not found" })
    return res.status(200).json({ success: true, data: { lastAccessedLecture: subsectionId, lastPlaybackPositionSeconds: progress.lastPlaybackPositionSeconds } })
  } catch (error) { return res.status(error.status || 500).json({ success: false, message: error.message }) }
}

exports.getResume = async (req, res) => {
  const { courseId } = req.params
  const progress = await CourseProgress.findOne({ userId: req.user.id, courseId }).select("lastAccessedLecture lastAccessedAt lastPlaybackPositionSeconds")
  return res.status(200).json({ success: true, data: progress || { lastAccessedLecture: null, lastAccessedAt: null, lastPlaybackPositionSeconds: 0 } })
}
