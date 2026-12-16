"use strict"

/* Run only against a disposable replica-set database named studynotion_test*. */
require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") })
const assert = require("assert")
const mongoose = require("mongoose")
// Prevent model auto-create/auto-index activity before the disposable database
// has been validated. Required indexes are initialized explicitly afterward.
mongoose.set("autoCreate", false)
mongoose.set("autoIndex", false)
const User = require("../models/User")
const Profile = require("../models/Profile")
const Course = require("../models/Course")
const Section = require("../models/section")
const SubSection = require("../models/Subsection")
const CourseProgress = require("../models/CourseProgress")
const UserActivity = require("../models/UserActivity")
const LearningSession = require("../models/LearningSession")
const { splitIntervalByUtcDay } = require("../utils/activityDate")
const { updateCourseProgress } = require("../controllers/courseProgress")
const { updateLearningGoals } = require("../controllers/learningGoals")
const sessionController = require("../controllers/learningSession")

const uri = process.env.TEST_MONGODB_URL
const productionUri = process.env.MONGODB_URL
const TEST_NAME = /^studynotion_test(?:_[a-z0-9-]+)?$/i
if (!uri) throw new Error("TEST_MONGODB_URL is required")
if (uri === productionUri) throw new Error("Refusing to use production MONGODB_URL")

let dbName
let fixtures
function id(value) { return value.toString() }
function response() { return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this }, json(body) { this.body = body; return this } } }
async function call(handler, userId, body = {}, params = {}) { const res = response(); await handler({ user: { id: id(userId), accountType: "student" }, body, params }, res); return res }
function expectStatus(res, status) { assert.equal(res.statusCode, status, JSON.stringify(res.body)); return res }

async function initializeIndexes() {
 await Promise.all([
    LearningSession.createIndexes(),
    CourseProgress.createIndexes(),
    UserActivity.createIndexes()
])
  const indexes = await mongoose.connection.db.collection("learningsessions").indexes()
  const active = indexes.find((index) => index.name === "one_active_session_per_user")
  assert(active && active.unique, "LearningSession active-session unique index is missing")
  const cpIndexes = await mongoose.connection.db.collection("courseprogresses").indexes()
  assert(cpIndexes.some((i) => i.unique && i.key.userId !== undefined && i.key.courseId !== undefined), "CourseProgress unique index is missing")
  const activityIndexes = await mongoose.connection.db.collection("useractivities").indexes()
  assert(activityIndexes.some((i) => i.unique && i.key.userId !== undefined && i.key.activityDate !== undefined), "UserActivity unique index is missing")
}

async function createFixtures() {
  const profiles = await Profile.create([{}, {}, {}])
  const [instructor, student, other] = await User.create([
    { firstName: "Test", lastName: "Instructor", email: `i-${Date.now()}@test.invalid`, password: "x", accountType: "instructor", additionalDetails: profiles[0]._id, image: "test", courses: [] },
    { firstName: "Test", lastName: "Student", email: `s-${Date.now()}@test.invalid`, password: "x", accountType: "student", additionalDetails: profiles[1]._id, image: "test", courses: [] },
    { firstName: "Other", lastName: "Student", email: `o-${Date.now()}@test.invalid`, password: "x", accountType: "student", additionalDetails: profiles[2]._id, image: "test", courses: [] },
  ])
  const [lectureA, lectureB] = await SubSection.create([
    { title: "A", timeDuration: "60", description: "A", videoUrl: "test" },
    { title: "B", timeDuration: "60", description: "B", videoUrl: "test" },
  ])
  const section = await Section.create({ sectionName: "Section", subSection: [lectureA._id, lectureB._id] })
  const course = await Course.create({ courseName: "Integration Course", courseDescription: "test", instructor: instructor._id, category: new mongoose.Types.ObjectId(), courseContent: [section._id], studentsEnrolled: [student._id] })
  await User.updateOne({ _id: student._id }, { $addToSet: { courses: course._id } })
  const progress = await CourseProgress.create({ userId: student._id, courseId: course._id, completedVideos: [] })
  fixtures = { profiles, instructor, student, other, course, lectureA, lectureB, section, progress }
}

async function testSessions() {
  const { student, other, course, lectureA } = fixtures
  // No active session exists initially: concurrent starts must yield exactly one winner.
  const initial = await Promise.all([1, 2, 3].map(() => call(sessionController.startSession, student._id, { courseId: id(course._id), subsectionId: id(lectureA._id) })))
  assert.equal(initial.filter((r) => r.statusCode === 200).length, 1, "exactly one simultaneous initial start must win")
  assert.equal(initial.filter((r) => r.statusCode === 409).length, 2, "simultaneous initial starts must conflict")
  const first = initial.find((r) => r.statusCode === 200)
  const sessionId = first.body.data.sessionId
  let session = await LearningSession.findById(sessionId); session.lastHeartbeatAt = new Date(Date.now() - 20_000); await session.save()
  const before = await CourseProgress.findById(fixtures.progress._id)
  const heartbeat = expectStatus(await call(sessionController.heartbeat, student._id, { sessionId, clientSequence: 1, playbackPositionSeconds: 10, isPlaying: true }), 200)
  assert(heartbeat.body.data.acceptedSeconds > 0)
  const after = await CourseProgress.findById(fixtures.progress._id); assert(after.totalTimeSpent > before.totalTimeSpent)
  const duplicate = expectStatus(await call(sessionController.heartbeat, student._id, { sessionId, clientSequence: 1, playbackPositionSeconds: 20, isPlaying: true }), 200); assert.equal(duplicate.body.data.acceptedSeconds, 0)
  // Establish a deterministic eligible server-side interval before the two
  // identical sequence requests race. Only one can atomically advance it.
  session = await LearningSession.findById(sessionId)
  session.lastHeartbeatAt = new Date(Date.now() - 20_000)
  await session.save()
  const concurrent = await Promise.all([2, 2].map((sequence) => call(sessionController.heartbeat, student._id, { sessionId, clientSequence: sequence, playbackPositionSeconds: 21, isPlaying: true })))
  assert.equal(concurrent.filter((r) => r.body?.data?.acceptedSeconds > 0).length, 1, "duplicate concurrent heartbeat credited twice")
  expectStatus(await call(sessionController.heartbeat, student._id, { sessionId, clientSequence: 1, isPlaying: true }), 200)
  session = await LearningSession.findById(sessionId); session.lastHeartbeatAt = new Date(Date.now() - 120_000); await session.save()
  const excessive = expectStatus(await call(sessionController.heartbeat, student._id, { sessionId, clientSequence: 3, isPlaying: true }), 200); assert.equal(excessive.body.data.acceptedSeconds, 0)
  expectStatus(await call(sessionController.pauseSession, student._id, { sessionId, clientSequence: 4, playbackPositionSeconds: 20 }), 200)
  session = await LearningSession.findById(sessionId); session.lastHeartbeatAt = new Date(Date.now() - 20_000); await session.save()
  const paused = expectStatus(await call(sessionController.heartbeat, student._id, { sessionId, clientSequence: 5, isPlaying: true }), 409)
  assert.equal(paused.statusCode, 409)
  expectStatus(await call(sessionController.resumeSession, student._id, { sessionId, clientSequence: 6, playbackPositionSeconds: 20 }), 200)
  expectStatus(await call(sessionController.endSession, student._id, { sessionId, clientSequence: 7, playbackPositionSeconds: 20 }), 200)
  assert.equal((await LearningSession.findById(sessionId)).status, "ended")
  const expired = await LearningSession.create({ userId: student._id, courseId: course._id, subsectionId: lectureA._id, status: "active", startedAt: new Date(Date.now() - 120000), lastHeartbeatAt: new Date(Date.now() - 120000), expiresAt: new Date(Date.now() - 1000) })
  expectStatus(await call(sessionController.heartbeat, student._id, { sessionId: expired._id, clientSequence: 1, isPlaying: true }), 409)
}

async function testAuthorizationAndPosition() {
  const { student, other, course, lectureA, lectureB } = fixtures
  expectStatus(await call(sessionController.startSession, other._id, { courseId: id(course._id), subsectionId: id(lectureA._id) }), 403)
  expectStatus(await call(sessionController.startSession, student._id, { courseId: new mongoose.Types.ObjectId(), subsectionId: id(lectureA._id) }), 403)
  expectStatus(await call(sessionController.startSession, student._id, { courseId: id(course._id), subsectionId: id(new mongoose.Types.ObjectId()) }), 400)
  expectStatus(await call(sessionController.updatePosition, student._id, { courseId: id(course._id), subsectionId: id(lectureB._id), playbackPositionSeconds: 25 }), 200)
  const resume = expectStatus(await call(sessionController.getResume, student._id, {}, { courseId: id(course._id) }), 200)
  assert.equal(id(resume.body.data.lastAccessedLecture), id(lectureB._id)); assert.equal(resume.body.data.lastPlaybackPositionSeconds, 25)
}

async function testCompletionGoals() {
  const { student, course, lectureA, lectureB } = fixtures
  expectStatus(await call(updateCourseProgress, student._id, { courseId: id(course._id), subsectionId: id(lectureA._id) }), 200)
  const firstActivity = await UserActivity.findOne({ userId: student._id })
  const duplicate = await Promise.all([1, 2].map(() => call(updateCourseProgress, student._id, { courseId: id(course._id), subsectionId: id(lectureA._id) })))
  assert(duplicate.every((r) => r.statusCode === 200)); const afterDuplicate = await UserActivity.findOne({ userId: student._id }); assert.equal(afterDuplicate.completedLectureCount, firstActivity.completedLectureCount)
  await Promise.all([1, 2].map(() => call(updateCourseProgress, student._id, { courseId: id(course._id), subsectionId: id(lectureB._id) })))
  const progress = await CourseProgress.findOne({ userId: student._id, courseId: course._id }); assert(progress.completedAt)
  const activity = await UserActivity.findOne({ userId: student._id }); assert.equal(activity.completedLectureCount, 2)
  expectStatus(await call(updateLearningGoals, student._id, { dailyGoalMinutes: -1, weeklyGoalMinutes: 1 }), 400)
  expectStatus(await call(updateLearningGoals, student._id, { dailyGoalMinutes: 1441, weeklyGoalMinutes: 1 }), 400)
  expectStatus(await call(updateLearningGoals, student._id, { dailyGoalMinutes: 60, weeklyGoalMinutes: 300 }), 200)
}

async function testPlaybackPositionPersistence() {
  const { student, course, lectureA, lectureB } = fixtures

  // Reset position state before this test suite.
  await CourseProgress.updateOne({ userId: student._id, courseId: course._id }, { $set: { lastPlaybackPositionSeconds: 0, lastAccessedLecture: null } })

  // ── Regression 1: heartbeat with isPlaying:false must still persist position ──
  // Start a session, then send a heartbeat where isPlaying is false (paused state).
  // Before the fix, acceptedSeconds would be 0 and the CourseProgress update was
  // skipped entirely, leaving lastPlaybackPositionSeconds at 0.
  const startRes = expectStatus(await call(sessionController.startSession, student._id, { courseId: id(course._id), subsectionId: id(lectureA._id), playbackPositionSeconds: 0 }), 200)
  const sessionId = startRes.body.data.sessionId
  let session = await LearningSession.findById(sessionId)
  session.lastHeartbeatAt = new Date(Date.now() - 25_000)
  await session.save()
  const beforePausedHB = {
    progress: await CourseProgress.findOne({ userId: student._id, courseId: course._id }),
    session: await LearningSession.findById(sessionId),
    activity: await UserActivity.findOne({ userId: student._id }),
  }
  const pausedHeartbeat = expectStatus(await call(sessionController.heartbeat, student._id, { sessionId, clientSequence: 1, playbackPositionSeconds: 19, isPlaying: false }), 200)
  assert.equal(pausedHeartbeat.body.data.acceptedSeconds, 0, "paused heartbeat must report zero accepted learning seconds")
  const afterPausedHB = await CourseProgress.findOne({ userId: student._id, courseId: course._id })
  const afterPausedSession = await LearningSession.findById(sessionId)
  const afterPausedActivity = await UserActivity.findOne({ userId: student._id })
  assert.equal(afterPausedHB.lastPlaybackPositionSeconds, 19, "heartbeat with isPlaying:false must persist position to CourseProgress")
  assert.equal(afterPausedHB.totalTimeSpent, beforePausedHB.progress.totalTimeSpent, "paused heartbeat must not increase CourseProgress learning time")
  assert.equal(afterPausedSession.totalSessionSeconds, beforePausedHB.session.totalSessionSeconds, "paused heartbeat must not increase session learning time")
  assert.equal(afterPausedActivity?.totalLearningSeconds || 0, beforePausedHB.activity?.totalLearningSeconds || 0, "paused heartbeat must not increase daily learning time")

  // ── Regression 2: heartbeat with isPlaying:true persists both time and position ──
  session = await LearningSession.findById(sessionId)
  session.lastHeartbeatAt = new Date(Date.now() - 25_000)
  await session.save()
  expectStatus(await call(sessionController.heartbeat, student._id, { sessionId, clientSequence: 2, playbackPositionSeconds: 38, isPlaying: true }), 200)
  const afterPlayingHB = await CourseProgress.findOne({ userId: student._id, courseId: course._id })
  assert.equal(afterPlayingHB.lastPlaybackPositionSeconds, 38, "playing heartbeat must persist updated position")
  assert(afterPlayingHB.totalTimeSpent > 0, "playing heartbeat must credit learning time")

  // ── Regression 3: position must not regress from a stale out-of-order heartbeat ──
  session = await LearningSession.findById(sessionId)
  session.lastHeartbeatAt = new Date(Date.now() - 25_000)
  await session.save()
  // sequence 1 is a replay of an older request; it must be rejected as duplicate
  expectStatus(await call(sessionController.heartbeat, student._id, { sessionId, clientSequence: 1, playbackPositionSeconds: 5, isPlaying: true }), 200)
  const afterStaleHB = await CourseProgress.findOne({ userId: student._id, courseId: course._id })
  assert.equal(afterStaleHB.lastPlaybackPositionSeconds, 38, "stale duplicate heartbeat must not regress saved position")

  // ── Regression 4: pause persists position to CourseProgress ──
  expectStatus(await call(sessionController.pauseSession, student._id, { sessionId, clientSequence: 3, playbackPositionSeconds: 42 }), 200)
  const afterPause = await CourseProgress.findOne({ userId: student._id, courseId: course._id })
  assert.equal(afterPause.lastPlaybackPositionSeconds, 42, "pauseSession must persist position to CourseProgress")

  // ── Regression 5: end persists final position to CourseProgress ──
  expectStatus(await call(sessionController.resumeSession, student._id, { sessionId, clientSequence: 4, playbackPositionSeconds: 42 }), 200)
  expectStatus(await call(sessionController.endSession, student._id, { sessionId, clientSequence: 5, playbackPositionSeconds: 55 }), 200)
  const afterEnd = await CourseProgress.findOne({ userId: student._id, courseId: course._id })
  assert.equal(afterEnd.lastPlaybackPositionSeconds, 55, "endSession must persist final position to CourseProgress")

  // ── Regression 6: getResume returns the correct saved position and lecture ──
  const resume = expectStatus(await call(sessionController.getResume, student._id, {}, { courseId: id(course._id) }), 200)
  assert.equal(resume.body.data.lastPlaybackPositionSeconds, 55, "getResume must return the last persisted position")
  assert.equal(id(resume.body.data.lastAccessedLecture), id(lectureA._id), "getResume must return the correct lecture id")

  // ── Regression 7: updatePosition writes directly and is reflected by getResume ──
  expectStatus(await call(sessionController.updatePosition, student._id, { courseId: id(course._id), subsectionId: id(lectureB._id), playbackPositionSeconds: 30 }), 200)
  const resumeAfterUpdate = expectStatus(await call(sessionController.getResume, student._id, {}, { courseId: id(course._id) }), 200)
  assert.equal(resumeAfterUpdate.body.data.lastPlaybackPositionSeconds, 30, "updatePosition must be reflected by getResume")
  assert.equal(id(resumeAfterUpdate.body.data.lastAccessedLecture), id(lectureB._id), "updatePosition must update lastAccessedLecture")

  // ── Regression 8: navigation cleanup without a player ref must preserve position ──
  const cleanupStart = expectStatus(await call(sessionController.startSession, student._id, { courseId: id(course._id), subsectionId: id(lectureB._id), playbackPositionSeconds: 27 }), 200)
  const cleanupSessionId = cleanupStart.body.data.sessionId
  // Simulate React unmount after the player ref is unavailable: end request omits
  // playbackPositionSeconds rather than sending an implicit zero.
  expectStatus(await call(sessionController.endSession, student._id, { sessionId: cleanupSessionId, clientSequence: 1 }), 200)
  const cleanupProgress = await CourseProgress.findOne({ userId: student._id, courseId: course._id })
  assert.equal(cleanupProgress.lastPlaybackPositionSeconds, 27, "navigation cleanup must preserve the last valid position")
}

async function testRollbackAndUtilities() {
  const split = splitIntervalByUtcDay(new Date("2026-01-01T23:59:50Z"), new Date("2026-01-02T00:00:05Z")); assert.equal(split.reduce((n, p) => n + p.seconds, 0), 15); assert.equal(split.length, 2)
  const { student, course, lectureA } = fixtures
  const before = { session: await LearningSession.countDocuments(), progress: (await CourseProgress.findById(fixtures.progress._id)).totalTimeSpent, activity: await UserActivity.countDocuments() }
  const tx = await mongoose.startSession()
  try {
    await tx.withTransaction(async () => {
      await LearningSession.create([{ userId: student._id, courseId: course._id, subsectionId: lectureA._id, status: "ended", startedAt: new Date(), lastHeartbeatAt: new Date(), expiresAt: new Date() }], { session: tx })
      await CourseProgress.updateOne({ _id: fixtures.progress._id }, { $inc: { totalTimeSpent: 17 } }, { session: tx })
      await UserActivity.findOneAndUpdate({ userId: student._id, activityDate: new Date("2026-01-03T00:00:00Z") }, { $setOnInsert: { userId: student._id, activityDate: new Date("2026-01-03T00:00:00Z") }, $inc: { totalLearningSeconds: 17 } }, { upsert: true, session: tx })
      throw new Error("forced rollback")
    })
  } catch (error) { assert.equal(error.message, "forced rollback") } finally { await tx.endSession() }
  assert.equal(await LearningSession.countDocuments(), before.session); assert.equal((await CourseProgress.findById(fixtures.progress._id)).totalTimeSpent, before.progress); assert.equal(await UserActivity.countDocuments(), before.activity)
}

async function main() {
  let connected = false
  let cleanupAllowed = false
  let testError = null
  try {
    const parsed = new URL(uri)
    dbName = parsed.pathname.replace(/^\//, "")
    if (!TEST_NAME.test(dbName) || dbName.toLowerCase() === "projectdb") throw new Error(`Unsafe test database name: ${dbName}`)

    mongoose.set("autoCreate", false)
    mongoose.set("autoIndex", false)
    await mongoose.connect(uri)
    connected = true

    // Validate the actual connected database before any model operation.
    assert.equal(mongoose.connection.db.databaseName, dbName)
    assert.notEqual(mongoose.connection.db.databaseName.toLowerCase(), "projectdb")
    const hello = await mongoose.connection.db.admin().command({ hello: 1 })
    assert(hello.setName || hello.msg === "isdbgrid", "TEST_MONGODB_URL must use a replica set or mongos")
    const collections = await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray()
    const unrelated = collections.filter((c) => c.name !== "system.indexes")
    if (unrelated.length) throw new Error(`Test database is not disposable; existing collections: ${unrelated.map((c) => c.name).join(", ")}`)

    // No cleanup is permitted until all identity, topology, and disposability
    // checks have passed.
    cleanupAllowed = true
    await initializeIndexes()
    await createFixtures()
    await testSessions()
    await testAuthorizationAndPosition()
    await testCompletionGoals()
    await testPlaybackPositionPersistence()
    await testRollbackAndUtilities()
  } catch (error) {
    testError = error
  } finally {
    try {
      if (cleanupAllowed) {
        assert(connected && mongoose.connection.readyState === 1)
        assert.equal(mongoose.connection.db.databaseName, dbName)
        await Promise.all([
          LearningSession.deleteMany({}), UserActivity.deleteMany({}),
          CourseProgress.deleteMany({}), Course.deleteMany({}),
          Section.deleteMany({}), SubSection.deleteMany({}),
          User.deleteMany({}), Profile.deleteMany({}),
        ])
      }
    } catch (cleanupError) {
      testError = testError || cleanupError
    } finally {
      if (connected) await mongoose.disconnect()
    }
  }
  if (testError) {
    console.error("PHASE 1.2 INTEGRATION TESTS FAILED:", testError)
    process.exitCode = 1
    return
  }
  console.log("PHASE 1.2 INTEGRATION TESTS PASSED")
}
main()
