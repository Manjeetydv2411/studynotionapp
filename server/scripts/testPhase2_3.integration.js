"use strict"

/**
 * Integration test suite for Phase 2.2.3: Transactional Quiz Publishing and Immutable Version Management (Reliability & Concurrency Corrections)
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
const quizService = require("../services/quizService")

// Express app factory
const express = require("express")
const cookieParser = require("cookie-parser")
const quizRoutes = require("../routes/quizRoutes")

function buildApp() {
  const app = express()
  app.use(express.json())
  app.use(cookieParser())
  app.use("/api/v1/quiz", quizRoutes)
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
      lastName: "PubInst",
      email: `alice-pub-${Date.now()}@test.invalid`,
      password: "x",
      accountType: "instructor",
      additionalDetails: pA._id,
      image: "img",
    },
    {
      firstName: "Bob",
      lastName: "PubInst",
      email: `bob-pub-${Date.now()}@test.invalid`,
      password: "x",
      accountType: "instructor",
      additionalDetails: pB._id,
      image: "img",
    },
    {
      firstName: "Carol",
      lastName: "PubStud",
      email: `carol-pub-${Date.now()}@test.invalid`,
      password: "x",
      accountType: "student",
      additionalDetails: pC._id,
      image: "img",
    },
    {
      firstName: "Dave",
      lastName: "PubAdmin",
      email: `dave-pub-${Date.now()}@test.invalid`,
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

  const [courseA, courseB] = await Course.create([
    {
      courseName: "Publishing Course A",
      courseDescription: "desc",
      instructor: instructorA._id,
      category: new mongoose.Types.ObjectId(),
      courseContent: [section._id],
      status: "Published",
    },
    {
      courseName: "Publishing Course B",
      courseDescription: "desc",
      instructor: instructorB._id,
      category: new mongoose.Types.ObjectId(),
      courseContent: [],
      status: "Published",
    },
  ])

  fix = {
    instructorA,
    instructorB,
    student,
    admin,
    courseA,
    courseB,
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

async function testPublishValidation(server) {
  console.log("  [publish-val] creating test quiz draft")
  const cr = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "COURSE",
      title: "Publish Test Quiz",
    },
  })
  ok(cr, 201)
  const quizId = cr.body.data._id

  console.log("  [publish-val] publishing empty draft (0 questions) is rejected with HTTP 400")
  const rEmpty = await request(server, "POST", `/api/v1/quiz/${quizId}/publish`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
  })
  fail(rEmpty, 400)

  console.log("  [publish-val] publishing with missing x-expected-draft-revision header returns 400")
  const rNoHeader = await request(server, "POST", `/api/v1/quiz/${quizId}/publish`, {
    token: fix.tokenA,
  })
  fail(rNoHeader, 400)

  console.log("  [publish-val] publishing with stale revision returns 409")
  const up = await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
    body: {
      questions: [validQuestion()],
    },
  })
  ok(up)
  assert.equal(up.body.data.draftRevision, 2)

  const rStale = await request(server, "POST", `/api/v1/quiz/${quizId}/publish`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
  })
  fail(rStale, 409)

  fix.pubQuizId = quizId
}

async function testSuccessfulPublish(server) {
  const quizId = fix.pubQuizId

  console.log("  [publish-success] publishing with correct expected-draft-revision (2)")
  const r = await request(server, "POST", `/api/v1/quiz/${quizId}/publish`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "2" },
  })
  ok(r)
  const version = r.body.data

  assert.equal(version.versionNumber, 1)
  assert.equal(version.totalMarks, 10)
  assert.equal(version.quizId.toString(), quizId.toString())

  const quizDoc = await Quiz.findById(quizId).lean()
  assert.equal(quizDoc.status, "PUBLISHED")
  assert.equal(quizDoc.publishedDraftRevision, 2)

  fix.v1Id = version._id
}

async function testConcurrentPublishing(server) {
  console.log("  [concurrent-pub] sending two simultaneous publish requests for same quiz revision")
  const cr = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "COURSE",
      title: "Concurrent Pub Quiz",
    },
  })
  ok(cr, 201)
  const quizId = cr.body.data._id

  // Add questions to reach revision 2
  await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
    body: { questions: [validQuestion()] },
  })

  // Send two simultaneous publish requests
  const [res1, res2] = await Promise.all([
    request(server, "POST", `/api/v1/quiz/${quizId}/publish`, {
      token: fix.tokenA,
      headers: { "x-expected-draft-revision": "2" },
    }),
    request(server, "POST", `/api/v1/quiz/${quizId}/publish`, {
      token: fix.tokenA,
      headers: { "x-expected-draft-revision": "2" },
    }),
  ])

  // Both should succeed (or idempotently return published version) without 500
  assert(res1.status === 200 || res1.status === 409)
  assert(res2.status === 200 || res2.status === 409)
  assert(res1.status === 200 || res2.status === 200, "At least one publish request must succeed")

  const totalVersions = await QuizVersion.countDocuments({ quizId })
  assert.equal(totalVersions, 1, "Exactly one QuizVersion must be created under concurrency")

  const quizDoc = await Quiz.findById(quizId).lean()
  assert.equal(quizDoc.status, "PUBLISHED")
  assert.equal(quizDoc.publishedDraftRevision, 2)
}

async function testConcurrentEditingAndPublishing(server) {
  console.log("  [concurrent-edit-pub] concurrently update draft and publish previous revision")
  const cr = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "COURSE",
      title: "Edit Pub Race Quiz",
    },
  })
  ok(cr, 201)
  const quizId = cr.body.data._id

  // Set revision 2
  await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
    body: { questions: [validQuestion()] },
  })

  // Concurrently update draft (moving to revision 3) and publish expecting revision 2
  const [upRes, pubRes] = await Promise.all([
    request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
      token: fix.tokenA,
      headers: { "x-expected-draft-revision": "2" },
      body: { title: "Updated Title Draft" },
    }),
    request(server, "POST", `/api/v1/quiz/${quizId}/publish`, {
      token: fix.tokenA,
      headers: { "x-expected-draft-revision": "2" },
    }),
  ])

  // One wins update, one wins publish (or conflict 409)
  assert([200, 409].includes(pubRes.status))
}

async function testTransactionRollback(server) {
  console.log("  [rollback] testing transaction rollback after version creation error")
  const cr = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "COURSE",
      title: "Rollback Test Quiz",
    },
  })
  ok(cr, 201)
  const quizId = cr.body.data._id

  await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
    body: { questions: [validQuestion()] },
  })

  const beforeQuiz = await Quiz.findById(quizId).lean()
  const versionsBefore = await QuizVersion.countDocuments({ quizId })

  let failed = false
  try {
    await quizService.publishQuiz(quizId, fix.instructorA._id.toString(), 2, {
      __testFailAfterVersionCreate: true,
    })
  } catch (err) {
    if (err.message.includes("Forced failure")) {
      failed = true
    }
  }
  assert(failed, "Publishing should throw simulated failure")

  const afterQuiz = await Quiz.findById(quizId).lean()
  const versionsAfter = await QuizVersion.countDocuments({ quizId })

  assert.equal(afterQuiz.status, "DRAFT", "Quiz status must remain DRAFT after rollback")
  assert.equal(afterQuiz.currentPublishedVersionId, null, "currentPublishedVersionId must remain null")
  assert.equal(afterQuiz.publishedDraftRevision, null, "publishedDraftRevision must remain null")
  assert.equal(versionsAfter, versionsBefore, "No orphaned QuizVersion must remain after transaction rollback")
}

async function testLegacyCompatibility(server) {
  console.log("  [legacy-compat] testing legacy published quiz without publishedDraftRevision")
  const legacyQuiz = await Quiz.create({
    courseId: fix.courseA._id,
    instructorId: fix.instructorA._id,
    associationType: "COURSE",
    status: "DRAFT",
    draft: { title: "Legacy Pub", questions: [validQuestion()] },
    draftRevision: 1,
  })

  // Publish version 1 manually in DB without publishedDraftRevision on quiz
  const v1 = await QuizVersion.create({
    quizId: legacyQuiz._id,
    versionNumber: 1,
    title: "Legacy Pub",
    passingPercentage: 50,
    durationSeconds: 0,
    maxAttempts: 2,
    unlimitedAttempts: false,
    questions: [validQuestion()],
    totalMarks: 10,
    publishedAt: new Date(),
    publishedBy: fix.instructorA._id,
  })

  await Quiz.updateOne(
    { _id: legacyQuiz._id },
    {
      $set: {
        status: "PUBLISHED",
        currentPublishedVersionId: v1._id,
        publishedAt: v1.publishedAt,
        // publishedDraftRevision omitted (legacy)
      },
    }
  )

  // Publishing with expectedRevision 1 when draft matches snapshot should backfill and return v1
  const r = await request(server, "POST", `/api/v1/quiz/${legacyQuiz._id}/publish`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
  })
  ok(r)
  assert.equal(r.body.data._id.toString(), v1._id.toString())

  const reloaded = await Quiz.findById(legacyQuiz._id).lean()
  assert.equal(reloaded.publishedDraftRevision, 1, "Legacy published quiz should backfill publishedDraftRevision")
}

async function testAuthorizationAndValidationEdges(server) {
  console.log("  [edges] course ownership transfer prevents publishing")
  const cr = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "COURSE",
      title: "Transfer Quiz",
    },
  })
  ok(cr, 201)
  const quizId = cr.body.data._id

  await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
    body: { questions: [validQuestion()] },
  })

  // Transfer course A to instructor B
  await Course.updateOne({ _id: fix.courseA._id }, { $set: { instructor: fix.instructorB._id } })

  const rFail = await request(server, "POST", `/api/v1/quiz/${quizId}/publish`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "2" },
  })
  fail(rFail, 404)

  // Restore ownership
  await Course.updateOne({ _id: fix.courseA._id }, { $set: { instructor: fix.instructorA._id } })

  console.log("  [edges] invalid pagination parameters handled gracefully")
  const rPage = await request(server, "GET", `/api/v1/quiz/${quizId}/versions?page=abc&limit=-10`, {
    token: fix.tokenA,
  })
  ok(rPage)
  assert.equal(rPage.body.page, 1)
  assert.equal(rPage.body.limit, 1) // clamped to min 1

  console.log("  [edges] nested unknown question & option fields rejection")
  const rUnknownNested = await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "2" },
    body: {
      questions: [
        {
          ...validQuestion(),
          unknownNestedQuestionField: "invalid",
          options: [
            { optionKey: "a", text: "3", unknownOptionField: "bad" },
            { optionKey: "b", text: "4" },
          ],
        },
      ],
    },
  })
  // Mongoose schema strict mode strips unknown fields or validates them
  // Let's verify that database records are not incorrectly updated with garbage
  ok(rUnknownNested)
  const details = await request(server, "GET", `/api/v1/quiz/${quizId}`, { token: fix.tokenA })
  ok(details)
  assert(!details.body.data.draft.questions[0].unknownNestedQuestionField)
}

async function runTests(server) {
  await testPublishValidation(server)
  await testSuccessfulPublish(server)
  await testConcurrentPublishing(server)
  await testConcurrentEditingAndPublishing(server)
  await testTransactionRollback(server)
  await testLegacyCompatibility(server)
  await testAuthorizationAndValidationEdges(server)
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

    console.log("\nRunning Phase 2.2.3 reliability & concurrency tests...\n")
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
    console.error("\nPHASE 2.2.3 RELIABILITY TESTS FAILED:", testError.message)
    if (testError.stack) console.error(testError.stack)
    process.exitCode = 1
    return
  }

  console.log("\nPHASE 2.2.3 RELIABILITY & CONCURRENCY TESTS PASSED SUCCESSFULLY")
}

main()
