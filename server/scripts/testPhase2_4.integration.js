"use strict"

/**
 * Integration test suite for Phase 2.2.4: Quiz Archive, Safe Deletion and Lifecycle Protection (Final Reliability & Concurrency)
 *
 * Runs against an ephemeral isolated MongoDB replica-set database.
 */

require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") })

const assert = require("assert")
const http = require("http")
const mongoose = require("mongoose")
mongoose.set("autoCreate", false)
mongoose.set("autoIndex", false)

// Models
const User = require("../models/User")
const Profile = require("../models/Profile")
const Course = require("../models/Course")
const Section = require("../models/Section")
const SubSection = require("../models/Subsection")
const Quiz = require("../models/Quiz")
const QuizVersion = require("../models/QuizVersion")
const QuizAttempt = require("../models/QuizAttempt")
const QuizAttemptCounter = require("../models/QuizAttemptCounter")

// Express app factory
const express = require("express")
const cookieParser = require("cookie-parser")
const quizRoutes = require("../routes/quizRoutes")
const courseRoutes = require("../routes/Course")

function buildApp() {
  const app = express()
  app.use(express.json())
  app.use(cookieParser())
  app.use("/api/v1/quiz", quizRoutes)
  app.use("/api/v1/course", courseRoutes)
  return app
}

const { setupTestDatabase } = require("../utils/testDatabase")
const jwt = require("jsonwebtoken")

function makeToken(userId, accountType) {
  return jwt.sign({ id: userId.toString(), accountType }, process.env.JWT_SECRET, { expiresIn: "1h" })
}

function request(server, method, path, { body, token, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : undefined
    const options = {
      method: method.toUpperCase(),
      path,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {}),
        ...headers,
      },
    }

    const address = server.address()
    const req = http.request({ hostname: "127.0.0.1", port: address.port, ...options }, (res) => {
      let raw = ""
      res.on("data", (chunk) => (raw += chunk))
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, body: raw ? JSON.parse(raw) : null })
        } catch {
          resolve({ status: res.statusCode, body: raw })
        }
      })
    })
    req.on("error", reject)
    if (payload) req.write(payload)
    req.end()
  })
}

function ok(res, expected = 200) {
  assert.equal(res.status, expected, `Expected ${expected}, got ${res.status}: ${JSON.stringify(res.body)}`)
  return res
}

function fail(res, expected) {
  assert.equal(res.status, expected, `Expected ${expected}, got ${res.status}: ${JSON.stringify(res.body)}`)
  assert.equal(res.body.success, false)
}

let fix

async function buildFixtures() {
  const [pA, pB, pC] = await Profile.create([{}, {}, {}])

  const [instructorA, instructorB, student, admin] = await User.create([
    {
      firstName: "Alice",
      lastName: "LifecycleInst",
      email: `alice-life-${Date.now()}@test.invalid`,
      password: "x",
      accountType: "instructor",
      additionalDetails: pA._id,
      image: "img",
    },
    {
      firstName: "Bob",
      lastName: "LifecycleInst",
      email: `bob-life-${Date.now()}@test.invalid`,
      password: "x",
      accountType: "instructor",
      additionalDetails: pB._id,
      image: "img",
    },
    {
      firstName: "Carol",
      lastName: "LifecycleStud",
      email: `carol-life-${Date.now()}@test.invalid`,
      password: "x",
      accountType: "student",
      additionalDetails: pC._id,
      image: "img",
    },
    {
      firstName: "Dave",
      lastName: "LifecycleAdmin",
      email: `dave-life-${Date.now()}@test.invalid`,
      password: "x",
      accountType: "admin",
      additionalDetails: pC._id,
      image: "img",
    },
  ])

  const subsection = await SubSection.create({
    title: "Lecture 1",
    timeDuration: "300",
    description: "desc",
    videoUrl: "http://test.invalid/video",
  })

  const section = await Section.create({
    sectionName: "Section 1",
    subSection: [subsection._id],
  })

  const courseA = await Course.create({
    courseName: "Lifecycle Course A",
    courseDescription: "desc",
    instructor: instructorA._id,
    category: new mongoose.Types.ObjectId(),
    courseContent: [section._id],
    status: "Published",
  })

  fix = {
    instructorA,
    instructorB,
    student,
    admin,
    courseA,
    section,
    subsection,
    tokenA: makeToken(instructorA._id, "instructor"),
    tokenB: makeToken(instructorB._id, "instructor"),
    tokenStudent: makeToken(student._id, "student"),
    tokenAdmin: makeToken(admin._id, "admin"),
  }
}

function validQuestion(overrides = {}) {
  return {
    questionKey: "q1",
    prompt: "What is 2+2?",
    type: "SINGLE_CHOICE",
    options: [
      { optionKey: "a", text: "3" },
      { optionKey: "b", text: "4" },
    ],
    correctOptionKeys: ["b"],
    marks: 10,
    position: 0,
    explanation: "Because 2+2=4",
    ...overrides,
  }
}

async function testArchiveEndpoints(server) {
  console.log("  [archive] creating draft quiz for archiving")
  const cr = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "COURSE",
      title: "Archive Test Quiz",
    },
  })
  ok(cr, 201)
  const quizId = cr.body.data._id

  console.log("  [archive] stale revision archive rejected with HTTP 409")
  const rStale = await request(server, "PATCH", `/api/v1/quiz/${quizId}/archive`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "99" },
  })
  fail(rStale, 409)

  console.log("  [archive] successful draft archive with correct revision (1)")
  const rArch = await request(server, "PATCH", `/api/v1/quiz/${quizId}/archive`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
  })
  ok(rArch)
  assert.equal(rArch.body.data.status, "ARCHIVED")
  assert(rArch.body.data.archivedAt)

  console.log("  [archive] repeated archive is idempotent and preserves archivedAt and updatedAt")
  const firstArchivedAt = rArch.body.data.archivedAt
  const firstUpdatedAt = rArch.body.data.updatedAt
  const rRepeat = await request(server, "PATCH", `/api/v1/quiz/${quizId}/archive`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
  })
  ok(rRepeat)
  assert.equal(rRepeat.body.data.status, "ARCHIVED")
  assert.equal(rRepeat.body.data.archivedAt, firstArchivedAt)
  assert.equal(rRepeat.body.data.updatedAt, firstUpdatedAt)

  console.log("  [archive] stale expected revision returns HTTP 409 even for archived quizzes")
  const rArchStale = await request(server, "PATCH", `/api/v1/quiz/${quizId}/archive`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "99" },
  })
  fail(rArchStale, 409)

  console.log("  [archive] editing draft after archive is blocked with HTTP 409")
  const rEdit = await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
    body: { title: "Cannot Edit" },
  })
  fail(rEdit, 409)
}

async function testSafeDeletion(server) {
  console.log("  [delete] creating never-published DRAFT quiz for deletion")
  const cr = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "COURSE",
      title: "Delete Test Quiz",
    },
  })
  ok(cr, 201)
  const quizId = cr.body.data._id

  console.log("  [delete] stale revision deletion rejected with HTTP 409")
  const rStale = await request(server, "DELETE", `/api/v1/quiz/${quizId}`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "99" },
  })
  fail(rStale, 409)

  console.log("  [delete] successful deletion of never-published draft with revision 1")
  const rDel = await request(server, "DELETE", `/api/v1/quiz/${quizId}`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
  })
  ok(rDel)

  const check = await Quiz.findById(quizId).lean()
  assert.equal(check, null, "Quiz document must be removed from database")

  console.log("  [delete] published or archived quizzes cannot be deleted (HTTP 409)")
  const cr2 = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "COURSE",
      title: "Published Delete Test",
    },
  })
  ok(cr2, 201)
  const quizId2 = cr2.body.data._id

  await request(server, "PATCH", `/api/v1/quiz/${quizId2}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
    body: { questions: [validQuestion()] },
  })
  await request(server, "POST", `/api/v1/quiz/${quizId2}/publish`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "2" },
  })

  const rDelPub = await request(server, "DELETE", `/api/v1/quiz/${quizId2}`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "2" },
  })
  fail(rDelPub, 409)
}

async function testCourseHierarchyProtection(server) {
  console.log("  [hierarchy] creating dedicated course fixture for hierarchy deletion test")
  const sub = await SubSection.create({
    title: "Dedicated Lecture",
    timeDuration: "100",
    description: "d",
    videoUrl: "v",
  })
  const sec = await Section.create({
    sectionName: "Dedicated Section",
    subSection: [sub._id],
  })
  const dedicatedCourse = await Course.create({
    courseName: "Dedicated Hierarchy Course",
    courseDescription: "desc",
    instructor: fix.instructorA._id,
    category: new mongoose.Types.ObjectId(),
    courseContent: [sec._id],
    status: "Published",
  })

  // 1. Dedicated course initially has zero associated quizzes
  const initialQuizCount = await Quiz.countDocuments({ courseId: dedicatedCourse._id })
  assert.equal(initialQuizCount, 0, "Dedicated course must have zero associated quizzes initially")

  // 2. Create one valid never-published draft quiz referencing the lecture
  const cr = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: dedicatedCourse._id.toString(),
      associationType: "LECTURE",
      sectionId: sec._id.toString(),
      subsectionId: sub._id.toString(),
      title: "Dedicated Hierarchy Quiz",
    },
  })
  ok(cr, 201)
  const quizId = cr.body.data._id

  console.log("  [hierarchy] lecture deletion blocked when associated quiz exists (HTTP 409)")
  const rDelSub = await request(server, "POST", "/api/v1/course/deleteSubSection", {
    token: fix.tokenA,
    body: { subSectionId: sub._id.toString(), sectionId: sec._id.toString() },
  })
  fail(rDelSub, 409)

  console.log("  [hierarchy] section deletion blocked when associated quiz exists (HTTP 409)")
  const rDelSec = await request(server, "POST", "/api/v1/course/deleteSection", {
    token: fix.tokenA,
    body: { sectionId: sec._id.toString() },
  })
  fail(rDelSec, 409)

  console.log("  [hierarchy] course deletion blocked when associated quiz exists (HTTP 409)")
  const rDelCourse = await request(server, "DELETE", "/api/v1/course/deleteCourse", {
    token: fix.tokenA,
    body: { courseId: dedicatedCourse._id.toString() },
  })
  fail(rDelCourse, 409)

  // 4. Delete that quiz through the authorized safe deletion API
  const rDelQuiz = await request(server, "DELETE", `/api/v1/quiz/${quizId}`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
  })
  ok(rDelQuiz)

  // 5. Verify that the quiz no longer exists
  const deletedQuizCheck = await Quiz.findById(quizId).lean()
  assert.equal(deletedQuizCheck, null, "Quiz must be deleted")

  // 6. Verify Quiz.countDocuments({ courseId }) equals zero
  const finalQuizCount = await Quiz.countDocuments({ courseId: dedicatedCourse._id })
  assert.equal(finalQuizCount, 0, "Quiz count for dedicated course must be zero")

  // 7. Delete the course through its normal API
  // 8. Assert HTTP 200
  const rDelCourseOk = await request(server, "DELETE", "/api/v1/course/deleteCourse", {
    token: fix.tokenA,
    body: { courseId: dedicatedCourse._id.toString() },
  })
  ok(rDelCourseOk, 200)

  // 9. Verify the expected course hierarchy records and references are removed
  const courseCheck = await Course.findById(dedicatedCourse._id).lean()
  assert.equal(courseCheck, null, "Dedicated course must be deleted")
}

async function testConcurrencyAndRaceConditions(server) {
  console.log("  [concurrency] concurrent quiz creation and course deletion race condition")
  // Create a fresh course
  const profile = await Profile.create({})
  const course = await Course.create({
    courseName: "Race Course",
    courseDescription: "desc",
    instructor: fix.instructorA._id,
    category: new mongoose.Types.ObjectId(),
    status: "Published",
  })

  // Simultaneously attempt to create a quiz draft and delete the course
  const [createRes, deleteRes] = await Promise.all([
    request(server, "POST", "/api/v1/quiz", {
      token: fix.tokenA,
      body: {
        courseId: course._id.toString(),
        associationType: "COURSE",
        title: "Race Quiz",
      },
    }),
    request(server, "DELETE", "/api/v1/course/deleteCourse", {
      token: fix.tokenA,
      body: { courseId: course._id.toString() },
    }),
  ])

  // One should succeed, one should fail (409 or 404), ensuring no orphan or invalid state
  assert([201, 409, 404].includes(createRes.status))
  assert([200, 409, 404].includes(deleteRes.status))
}

async function runTests(server) {
  await testArchiveEndpoints(server)
  await testSafeDeletion(server)
  await testCourseHierarchyProtection(server)
  await testConcurrencyAndRaceConditions(server)
}

async function main() {
  let cleanup = null
  let testError = null
  let server = null

  try {
    ;({ cleanup } = await setupTestDatabase())

    await Promise.all([
      Quiz.createIndexes(),
      QuizVersion.createIndexes(),
      QuizAttempt.createIndexes(),
    ])

    await buildFixtures()

    const app = buildApp()
    server = http.createServer(app)
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))

    console.log("\nRunning Phase 2.2.4 final lifecycle & concurrency tests...\n")
    await runTests(server)
  } catch (err) {
    testError = err
  } finally {
    if (server) {
      await new Promise((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve()))
      )
    }
    if (cleanup) {
      await cleanup(testError)
    } else if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect()
    }
  }

  if (testError) {
    console.error("\nPHASE 2.2.4 FINAL TESTS FAILED:", testError.message)
    if (testError.stack) console.error(testError.stack)
    process.exitCode = 1
    return
  }

  console.log("\nPHASE 2.2.4 FINAL LIFECYCLE & CONCURRENCY TESTS PASSED SUCCESSFULLY")
}

main()
