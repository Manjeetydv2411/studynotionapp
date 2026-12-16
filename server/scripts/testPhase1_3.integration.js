"use strict"

/* Disposable replica-set database only. Never run against projectDB. */
require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") })
const assert = require("assert")
const mongoose = require("mongoose")
mongoose.set("autoCreate", false)
mongoose.set("autoIndex", false)
const User = require("../models/User")
const Profile = require("../models/Profile")
const Course = require("../models/Course")
const Section = require("../models/Section")
const SubSection = require("../models/SubSection")
const CourseProgress = require("../models/CourseProgress")
const UserActivity = require("../models/UserActivity")
const analytics = require("../services/learningAnalytics")
const helpers = require("../utils/learningAnalytics")

const uri = process.env.TEST_MONGODB_URL
const productionUri = process.env.MONGODB_URL
const SAFE_DB = /^studynotion_test(?:_[a-z0-9-]+)?$/i
if (!uri) throw new Error("TEST_MONGODB_URL is required")
if (uri === productionUri) throw new Error("Refusing to use production MONGODB_URL")

let dbName
let cleanupAllowed = false
let fixtures
const id = (value) => String(value)
const day = (value) => new Date(`${value}T00:00:00.000Z`)

async function createFixtures() {
  const profiles = await Profile.create([{}, {}, {}])
  const [student, emptyStudent, inactiveStudent] = await User.create([
    { firstName: "Analytics", lastName: "Student", email: `analytics-${Date.now()}@test.invalid`, password: "x", accountType: "student", additionalDetails: profiles[0]._id, image: "test", courses: [] },
    { firstName: "Empty", lastName: "Student", email: `empty-${Date.now()}@test.invalid`, password: "x", accountType: "student", additionalDetails: profiles[1]._id, image: "test", courses: [] },
    { firstName: "Inactive", lastName: "Student", email: `inactive-${Date.now()}@test.invalid`, password: "x", accountType: "student", additionalDetails: profiles[2]._id, image: "test", courses: [] },
  ])
  const [legacy, modern, long] = await SubSection.create([
    { tiltle: "Legacy lecture", timeDuration: "135", description: "legacy", videoUrl: "test" },
    { title: "Modern lecture", timeDuration: "5425", description: "modern", videoUrl: "test" },
    { title: "Long lecture", timeDuration: "25:10:25", description: "long", videoUrl: "test" },
  ])
  const [sectionA, sectionB, emptySection] = await Section.create([
    { sectionName: "Basics", subSection: [legacy._id, modern._id] },
    { sectionName: "Advanced", subSection: [long._id] },
    { sectionName: "Empty", subSection: [] },
  ])
  const [partial, complete, empty] = await Course.create([
    { courseName: "Partial Analytics", courseDescription: "test", instructor: student._id, category: new mongoose.Types.ObjectId(), courseContent: [sectionA._id, sectionB._id], studentsEnrolled: [student._id] },
    { courseName: "Completed Analytics", courseDescription: "test", instructor: student._id, category: new mongoose.Types.ObjectId(), courseContent: [sectionA._id], studentsEnrolled: [student._id] },
    { courseName: "Empty Analytics", courseDescription: "test", instructor: student._id, category: new mongoose.Types.ObjectId(), courseContent: [emptySection._id], studentsEnrolled: [student._id] },
  ])
  await User.updateOne({ _id: student._id }, { $set: { courses: [partial._id, complete._id, empty._id] } })
  const staleId = new mongoose.Types.ObjectId()
  await CourseProgress.create([
    { userId: student._id, courseId: partial._id, completedVideos: [legacy._id, staleId], totalTimeSpent: 3600000, lastAccessedLecture: legacy._id, lastAccessedAt: day("2026-12-16"), lastPlaybackPositionSeconds: 19 },
    { userId: student._id, courseId: complete._id, completedVideos: [legacy._id, modern._id], totalTimeSpent: 90625, lastAccessedLecture: modern._id, lastAccessedAt: day("2026-12-15"), lastPlaybackPositionSeconds: 44 },
  ])
  const activity = [
    ["2026-12-08", 0, 0], ["2026-12-09", 100, 1], ["2026-12-10", 0, 0],
    ["2026-12-11", 200, 0], ["2026-12-12", 300, 1], ["2026-12-14", 400, 0],
    ["2026-12-15", 500, 1], ["2026-12-16", 600, 0],
  ]
  await UserActivity.insertMany(activity.map(([date, seconds, completedLectureCount]) => ({ userId: student._id, activityDate: day(date), totalLearningSeconds: seconds, completedLectureCount })))
  await Profile.updateOne({ _id: profiles[0]._id }, { $set: { "learningGoals.dailyGoalMinutes": 5, "learningGoals.weeklyGoalMinutes": 20 } })
  fixtures = { student, emptyStudent, inactiveStudent, partial, complete, empty, legacy, modern, long }
}

async function testHelpers() {
  assert.equal(helpers.normalizeDuration(0), 0)
  assert.equal(helpers.normalizeDuration("135"), 135)
  assert.equal(helpers.normalizeDuration("5425"), 5425)
  assert.equal(helpers.normalizeDuration("25:10:25"), 90625)
  assert.equal(helpers.normalizeDuration("100:00:00"), 360000)
  assert.equal(helpers.normalizeDuration("1000:00:00"), 3600000)
  const filled = helpers.zeroFill([{ activityDate: day("2026-12-10"), totalLearningSeconds: 7 }], day("2026-12-09"), 3)
  assert.deepEqual(filled.map((row) => row.learningSeconds), [0, 7, 0])
}

async function testOverviewAndCourses() {
  const { student, emptyStudent, inactiveStudent, partial, complete, empty, legacy, modern } = fixtures
  const overview = await analytics.overview(student._id)
  const overviewFromString = await analytics.overview(String(student._id))
 assert.equal(overview.totalLearningSeconds, 2100)
  assert.equal(overviewFromString.totalLearningSeconds, overview.totalLearningSeconds)
  assert.equal(overview.totalEnrolledCourses, 3)
  assert.equal(overview.totalAvailableLectures, 5)
  assert.equal(overview.completedLectures, 3)
  assert.equal(overview.remainingLectures, 2)
  assert.equal(overview.overallCompletionPercentage, 60)
  assert.equal(overview.completedCourses, 1)
  assert.equal(overview.coursesNotStarted, 1)
  assert.equal(overview.coursesInProgress, 1)
  assert.equal((await analytics.overview(emptyStudent._id)).totalEnrolledCourses, 0)
  assert.equal((await analytics.overview(inactiveStudent._id)).overallCompletionPercentage, 0)

  const courses = await analytics.courses(student._id)
  const partialData = courses.find((course) => id(course.courseId) === id(partial._id))
  assert.equal(partialData.totalLectures, 3)
  assert.equal(partialData.completedLectures, 1)
  assert.equal(partialData.remainingLectures, 2)
  assert.equal(partialData.totalDurationSeconds, 135 + 5425 + 90625)
  assert.equal(partialData.totalLearningSeconds, 3600000)
  assert.equal(partialData.lastAccessedLecture.title, "Legacy lecture")
  assert.equal(id(partialData.lastAccessedLecture.lectureId), id(legacy._id))
  assert.equal(partialData.savedPlaybackPositionSeconds, 19)
  assert.equal(courses.find((course) => id(course.courseId) === id(complete._id)).courseCompleted, true)
  assert.equal(courses.find((course) => id(course.courseId) === id(empty._id)).courseCompleted, false)
  assert.equal((await analytics.courses(emptyStudent._id)).length, 0)
  assert.equal(id(modern._id) !== "", true)
}

async function testActivityStreaksGoals() {
  const { student, inactiveStudent } = fixtures
  const referenceDate = day("2026-12-16")
  const activity7 = await analytics.activity(student._id, 7, referenceDate)
  assert.equal(activity7.daily.length, 7)
  assert.equal(activity7.todayLearningSeconds, 600)
  assert.equal(activity7.weekLearningSeconds, 1500)
  assert.equal(activity7.monthLearningSeconds, 2100)
  assert(activity7.daily.some((row) => row.learningSeconds === 0))
  assert.equal((await analytics.activity(student._id, 30, referenceDate)).daily.length, 30)
  assert.equal((await analytics.activity(student._id, 90, referenceDate)).daily.length, 90)
 const streaks = await analytics.streaks(student._id, referenceDate)
  assert.equal(streaks.currentStreakDays, 3)
  assert.equal(streaks.longestStreakDays, 3)
  assert.equal(streaks.lastActiveDate, "2026-12-16")
  assert.equal(streaks.totalActiveLearningDays, 6)
 const noStreak = await analytics.streaks(inactiveStudent._id, referenceDate)
  assert.deepEqual(noStreak, { currentStreakDays: 0, longestStreakDays: 0, lastActiveDate: null, totalActiveLearningDays: 0 })
  const goals = await analytics.goals(student._id, referenceDate)
  assert.equal(goals.daily.actualSeconds, 600)
  assert.equal(goals.daily.achieved, true)
  assert.equal(goals.weekly.achieved, true)
  const unconfigured = await analytics.goals(inactiveStudent._id, referenceDate)
  assert.equal(unconfigured.daily.achieved, false)
  assert.equal(unconfigured.weekly.remainingSeconds, 0)
}

async function testContinueAndRecent() {
  const { student, partial, complete, legacy, modern } = fixtures
  const filter = {
    userId: student._id,
    courseId: partial._id
  }

  // Test 1: Resume an incomplete lecture
  await CourseProgress.updateOne(filter, {
    $set: {
      completedVideos: [legacy._id],
      lastAccessedLecture: modern._id,
      lastPlaybackPositionSeconds: 19
    }
  })

  const list = await analytics.continueLearning(student._id, 10)
  assert.equal(list.length, 1)
  assert.equal(id(list[0].courseId), id(partial._id))
  assert.equal(id(list[0].lastAccessedLecture.lectureId), id(modern._id))
  assert.equal(list[0].savedPlaybackPositionSeconds, 19)
  assert(list[0].lastAccessedLecture.sectionId)
  assert(list[0].nextIncompleteLecture?.sectionId)
  assert.equal(list.some(item => id(item.courseId) === id(complete._id)), false)

  // Test 2: Last accessed lecture is completed
  await CourseProgress.updateOne(filter, {
    $set: {
      completedVideos: [legacy._id],
      lastAccessedLecture: legacy._id,
      lastPlaybackPositionSeconds: 19
    }
  })

  const completedLast = await analytics.continueLearning(student._id, 10)
  assert.equal(id(completedLast[0].lastAccessedLecture.lectureId), id(modern._id))
  assert.equal(completedLast[0].savedPlaybackPositionSeconds, 0)

  // Test 3: Last accessed lecture is deleted
  await CourseProgress.updateOne(filter, {
    $set: {
      lastAccessedLecture: new mongoose.Types.ObjectId(),
      lastPlaybackPositionSeconds: 99
    }
  })

  const deletedLast = await analytics.continueLearning(student._id, 10)
  assert.equal(id(deletedLast[0].lastAccessedLecture.lectureId), id(modern._id))
  assert.equal(deletedLast[0].savedPlaybackPositionSeconds, 0)

  // Test 4: Recent activity
  const recent = await analytics.recent(student._id, 10)
  assert(recent.recentCourses.length >= 2)
  assert(recent.dailyActivity.length > 0)
}
async function main() {
  let connected = false
  let error = null
  try {
    const parsed = new URL(uri)
    dbName = parsed.pathname.replace(/^\//, "")
    if (!SAFE_DB.test(dbName) || dbName.toLowerCase() === "projectdb") throw new Error(`Unsafe test database name: ${dbName}`)
    await mongoose.connect(uri)
    connected = true
    assert.equal(mongoose.connection.db.databaseName, dbName)
    assert.notEqual(dbName.toLowerCase(), "projectdb")
    const hello = await mongoose.connection.db.admin().command({ hello: 1 })
    assert(hello.setName || hello.msg === "isdbgrid", "TEST_MONGODB_URL must use a replica set or mongos")
    const collections = await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray()
    const unrelated = collections.filter((item) => item.name !== "system.indexes")
    if (unrelated.length) throw new Error(`Test database is not disposable; existing collections: ${unrelated.map((item) => item.name).join(", ")}`)
    cleanupAllowed = true
    await Promise.all([Profile.createIndexes(), User.createIndexes(), Course.createIndexes(), Section.createIndexes(), SubSection.createIndexes(), CourseProgress.createIndexes(), UserActivity.createIndexes()])
    await createFixtures()
    await testHelpers()
    await testOverviewAndCourses()
    await testActivityStreaksGoals()
    await testContinueAndRecent()
  } catch (caught) { error = caught } finally {
    if (cleanupAllowed) await Promise.all([UserActivity.deleteMany({}), CourseProgress.deleteMany({}), Course.deleteMany({}), Section.deleteMany({}), SubSection.deleteMany({}), User.deleteMany({}), Profile.deleteMany({})])
    if (connected) await mongoose.disconnect()
  }
  if (error) { console.error("PHASE 1.3 INTEGRATION TESTS FAILED:", error); process.exitCode = 1; return }
  console.log("PHASE 1.3 INTEGRATION TESTS PASSED")
}
main()
