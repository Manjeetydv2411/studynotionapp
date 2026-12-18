"use strict"

/**
 * Integration test suite for Phase 2.2.2: Instructor Quiz Draft Management APIs
 *
 * Tests run against an ephemeral isolated MongoDB replica-set database.
 * HTTP requests are made against a real Express server so that authentication
 * middleware and route-level authorization are exercised end-to-end.
 *
 * Direct service calls are used where the test targets business logic only
 * (no middleware involved), clearly labelled as such.
 */

require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") })

const assert = require("assert")
const http = require("http")
const mongoose = require("mongoose")
mongoose.set("autoCreate", false)
mongoose.set("autoIndex", false)

// ── Models ───────────────────────────────────────────────────────────────────
const User = require("../models/User")
const Profile = require("../models/Profile")
const Course = require("../models/Course")
const Section = require("../models/Section")
const SubSection = require("../models/Subsection")
const Quiz = require("../models/Quiz")
const QuizVersion = require("../models/QuizVersion")

// ── Application under test ───────────────────────────────────────────────────
// We build a minimal Express app that replicates the route mounting from
// index.js without the database.connect() or server.listen() side effects.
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

// ── Test infrastructure ──────────────────────────────────────────────────────
const { setupTestDatabase } = require("../utils/testDatabase")
const jwt = require("jsonwebtoken")

function makeToken(userId, accountType) {
  return jwt.sign({ id: userId.toString(), accountType }, process.env.JWT_SECRET, { expiresIn: "1h" })
}

/**
 * Minimal HTTP client for the test Express server.
 * Returns { status, body }.
 */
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
}

function fail(res, expected) {
  assert.equal(res.status, expected, `Expected ${expected}, got ${res.status}: ${JSON.stringify(res.body)}`)
  assert.equal(res.body.success, false)
}

// ── Fixtures ─────────────────────────────────────────────────────────────────

let fix // shared across test groups

async function buildFixtures() {
  const [pA, pB, pC] = await Profile.create([{}, {}, {}])

  const [instructorA, instructorB, student, admin] = await User.create([
    {
      firstName: "Alice",
      lastName: "Instructor",
      email: `alice-${Date.now()}@test.invalid`,
      password: "x",
      accountType: "instructor",
      additionalDetails: pA._id,
      image: "img",
    },
    {
      firstName: "Bob",
      lastName: "Instructor",
      email: `bob-${Date.now()}@test.invalid`,
      password: "x",
      accountType: "instructor",
      additionalDetails: pB._id,
      image: "img",
    },
    {
      firstName: "Carol",
      lastName: "Student",
      email: `carol-${Date.now()}@test.invalid`,
      password: "x",
      accountType: "student",
      additionalDetails: pC._id,
      image: "img",
    },
    {
      firstName: "Dave",
      lastName: "Admin",
      email: `dave-${Date.now()}@test.invalid`,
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

  // courseA is owned by instructorA; courseB is owned by instructorB
  const [courseA, courseB] = await Course.create([
    {
      courseName: "Course A",
      courseDescription: "Course A",
      instructor: instructorA._id,
      category: new mongoose.Types.ObjectId(),
      courseContent: [section._id],
      status: "Published",
    },
    {
      courseName: "Course B",
      courseDescription: "Course B",
      instructor: instructorB._id,
      category: new mongoose.Types.ObjectId(),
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

// ── Helpers ───────────────────────────────────────────────────────────────────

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
    marks: 5,
    position: 0,
    explanation: "Basic arithmetic",
    ...overrides,
  }
}

// ── Test groups ───────────────────────────────────────────────────────────────

async function testAuthentication(server) {
  console.log("  [auth] unauthenticated requests are rejected")

  // No token
  const r1 = await request(server, "POST", "/api/v1/quiz", {
    body: { courseId: fix.courseA._id.toString(), associationType: "COURSE", title: "T" },
  })
  fail(r1, 401)

  // Invalid token
  const r2 = await request(server, "POST", "/api/v1/quiz", {
    body: { courseId: fix.courseA._id.toString(), associationType: "COURSE", title: "T" },
    token: "not.a.valid.token",
  })
  fail(r2, 401)

  // Student role
  const r3 = await request(server, "GET", "/api/v1/quiz", { token: fix.tokenStudent })
  fail(r3, 401)

  // Admin role
  const r4 = await request(server, "GET", "/api/v1/quiz", { token: fix.tokenAdmin })
  fail(r4, 401)
}

async function testCreateDraft(server) {
  console.log("  [create] valid COURSE-level draft")
  const r = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "COURSE",
      title: "My First Quiz",
    },
  })
  ok(r, 201)
  assert.equal(r.body.data.status, "DRAFT")
  assert.equal(r.body.data.draftRevision, 1)
  assert.equal(r.body.data.instructorId.toString(), fix.instructorA._id.toString())
  fix.quizCourse = r.body.data

  console.log("  [create] valid SECTION-level draft")
  const r2 = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "SECTION",
      sectionId: fix.section._id.toString(),
      title: "Section Quiz",
    },
  })
  ok(r2, 201)
  assert.equal(r2.body.data.associationType, "SECTION")
  fix.quizSection = r2.body.data

  console.log("  [create] valid LECTURE-level draft")
  const r3 = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "LECTURE",
      sectionId: fix.section._id.toString(),
      subsectionId: fix.subsection._id.toString(),
      title: "Lecture Quiz",
    },
  })
  ok(r3, 201)
  fix.quizLecture = r3.body.data
}

async function testCreateDraftRejections(server) {
  console.log("  [create] mass assignment & prohibited fields: instructorId and status are rejected with HTTP 400 and no quiz is created")
  const fakeId = new mongoose.Types.ObjectId().toString()
  const countBefore = await Quiz.countDocuments({ title: "Mass Assign Test" })
  const r = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "COURSE",
      title: "Mass Assign Test",
      instructorId: fakeId, // prohibited field
      status: "PUBLISHED", // prohibited field
      draftRevision: 99, // prohibited field
    },
  })
  fail(r, 400) // prohibited field rejection
  const countAfter = await Quiz.countDocuments({ title: "Mass Assign Test" })
  assert.equal(countAfter, countBefore, "No quiz document must be created when prohibited fields are supplied")

  console.log("  [create] cross-instructor: instructorA cannot create quiz for courseB")
  const r2 = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseB._id.toString(),
      associationType: "COURSE",
      title: "Cross Course",
    },
  })
  fail(r2, 404)

  console.log("  [create] invalid courseId ObjectId")
  const r3 = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: "not-an-objectid",
      associationType: "COURSE",
      title: "Bad ID",
    },
  })
  fail(r3, 400)

  console.log("  [create] SECTION association without sectionId")
  const r4 = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "SECTION",
      title: "Missing Section",
    },
  })
  fail(r4, 400)

  console.log("  [create] LECTURE association with wrong section (not in courseA)")
  const otherSection = await Section.create({ sectionName: "Orphan Section", subSection: [] })
  const r5 = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "SECTION",
      sectionId: otherSection._id.toString(),
      title: "Cross-course section",
    },
  })
  fail(r5, 404)

  console.log("  [create] LECTURE association with subsection not in given section")
  const otherSub = await SubSection.create({
    title: "Other Sub",
    timeDuration: "60",
    description: "d",
    videoUrl: "v",
  })
  const r6 = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "LECTURE",
      sectionId: fix.section._id.toString(),
      subsectionId: otherSub._id.toString(),
      title: "Bad Subsection",
    },
  })
  fail(r6, 404)

  console.log("  [create] missing required title")
  const r7 = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "COURSE",
    },
  })
  fail(r7, 400)
}

async function testListQuizzes(server) {
  console.log("  [list] returns instructorA quizzes (at least 3 from creation tests)")
  const r = await request(server, "GET", "/api/v1/quiz", { token: fix.tokenA })
  ok(r)
  assert(r.body.total >= 3, `Expected >= 3 quizzes, got ${r.body.total}`)
  // Confirm question arrays are not returned in list (summary only)
  for (const q of r.body.quizzes) {
    assert(!q.draft?.questions, "List must not include question arrays")
  }

  console.log("  [list] instructorB sees no quizzes owned by instructorA")
  const r2 = await request(server, "GET", "/api/v1/quiz", { token: fix.tokenB })
  ok(r2)
  const aIds = new Set(r.body.quizzes.map((q) => q._id))
  for (const q of r2.body.quizzes) {
    assert(!aIds.has(q._id), "instructorB must not see instructorA quizzes")
  }

  console.log("  [list] course filter works")
  const r3 = await request(server, "GET", `/api/v1/quiz?courseId=${fix.courseA._id}`, {
    token: fix.tokenA,
  })
  ok(r3)
  assert(r3.body.quizzes.every((q) => q.courseId === fix.courseA._id.toString()))

  console.log("  [list] status filter works")
  const r4 = await request(server, "GET", "/api/v1/quiz?status=DRAFT", { token: fix.tokenA })
  ok(r4)
  assert(r4.body.quizzes.every((q) => q.status === "DRAFT"))

  console.log("  [list] associationType filter works")
  const r5 = await request(server, "GET", "/api/v1/quiz?associationType=SECTION", {
    token: fix.tokenA,
  })
  ok(r5)
  assert(r5.body.quizzes.every((q) => q.associationType === "SECTION"))

  console.log("  [list] pagination metadata is present")
  const r6 = await request(server, "GET", "/api/v1/quiz?limit=2&page=1", { token: fix.tokenA })
  ok(r6)
  assert.equal(typeof r6.body.total, "number")
  assert.equal(typeof r6.body.totalPages, "number")
  assert(r6.body.quizzes.length <= 2)

  console.log("  [list] invalid status filter returns 400")
  const r7 = await request(server, "GET", "/api/v1/quiz?status=INVALID", { token: fix.tokenA })
  fail(r7, 400)

  console.log("  [list] course filter with cross-instructor courseId returns empty list")
  const r8 = await request(server, "GET", `/api/v1/quiz?courseId=${fix.courseB._id}`, {
    token: fix.tokenA,
  })
  ok(r8)
  assert.equal(r8.body.quizzes.length, 0, "Cross-instructor course filter must return empty list")
}

async function testGetDetails(server) {
  console.log("  [get] returns full quiz details for owner")
  const r = await request(server, "GET", `/api/v1/quiz/${fix.quizCourse._id}`, {
    token: fix.tokenA,
  })
  ok(r)
  assert.equal(r.body.data._id.toString(), fix.quizCourse._id.toString())

  console.log("  [get] cross-instructor access returns 404")
  const r2 = await request(server, "GET", `/api/v1/quiz/${fix.quizCourse._id}`, {
    token: fix.tokenB,
  })
  fail(r2, 404)

  console.log("  [get] invalid quizId ObjectId returns 400")
  const r3 = await request(server, "GET", "/api/v1/quiz/not-an-objectid", { token: fix.tokenA })
  fail(r3, 400)

  console.log("  [get] non-existent quizId returns 404")
  const r4 = await request(server, "GET", `/api/v1/quiz/${new mongoose.Types.ObjectId()}`, {
    token: fix.tokenA,
  })
  fail(r4, 404)
}

async function testUpdateDraft(server) {
  const quizId = fix.quizCourse._id

  console.log("  [update] valid draft update increments revision")
  const r = await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
    body: {
      title: "Updated Title",
      questions: [validQuestion()],
    },
  })
  ok(r)
  assert.equal(r.body.data.draftRevision, 2)
  assert.equal(r.body.data.draft.title, "Updated Title")

  console.log("  [update] stale revision returns 409")
  const r2 = await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" }, // stale — current is 2
    body: { title: "Stale Update" },
  })
  fail(r2, 409)

  console.log("  [update] no-op (identical content) does not increment revision")
  const r3 = await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "2" },
    body: {
      title: "Updated Title",
      questions: [validQuestion()],
    },
  })
  ok(r3)
  assert.equal(r3.body.data.draftRevision, 2, "No-op must not increment revision")

  console.log("  [update] mass assignment & prohibited fields: status, instructorId, and unknown fields are rejected with HTTP 400")
  const r4 = await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "2" },
    body: {
      instructorId: new mongoose.Types.ObjectId().toString(),
      status: "PUBLISHED",
      unknownField: "test",
      title: "Hack",
    },
  })
  fail(r4, 400)

  console.log("  [update] missing x-expected-draft-revision header returns 400")
  const r5 = await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenA,
    body: { title: "No Header" },
  })
  fail(r5, 400)

  console.log("  [update] fractional revision header returns 400")
  const r6 = await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1.5" },
    body: { title: "Fractional" },
  })
  fail(r6, 400)

  console.log("  [update] negative revision header returns 400")
  const r7 = await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "-1" },
    body: { title: "Negative" },
  })
  fail(r7, 400)

  console.log("  [update] cross-instructor access returns 404")
  const r8 = await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenB,
    headers: { "x-expected-draft-revision": "2" },
    body: { title: "Hijack" },
  })
  fail(r8, 404)

  console.log("  [update] invalid question payload returns 400")
  const r9 = await request(server, "PATCH", `/api/v1/quiz/${quizId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "2" },
    body: {
      questions: [
        {
          questionKey: "bad",
          prompt: "?",
          type: "SINGLE_CHOICE",
          options: [{ optionKey: "a", text: "A" }], // only 1 option — invalid (min 2)
          correctOptionKeys: ["a"],
          marks: 1,
          position: 0,
        },
      ],
    },
  })
  fail(r9, 400)
}

async function testLegacyDocument(server) {
  console.log("  [legacy] document without draftRevision is treated as revision 1")

  // Directly insert a quiz without draftRevision (simulates pre-Phase-2.2.2 document)
  const legacy = await Quiz.collection.insertOne({
    courseId: fix.courseA._id,
    instructorId: fix.instructorA._id,
    associationType: "COURSE",
    sectionId: null,
    subsectionId: null,
    status: "DRAFT",
    draft: {
      title: "Legacy Quiz",
      instructions: "",
      passingPercentage: 50,
      durationSeconds: 0,
      maxAttempts: 2,
      unlimitedAttempts: false,
      randomizeQuestions: false,
      randomizeOptions: false,
      showExplanationsAfterSubmission: true,
      revealCorrectAnswersAfterAttemptsExhausted: true,
      questions: [],
    },
    // No draftRevision field
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  const legacyId = legacy.insertedId.toString()

  // Should be able to update with expectedRevision = 1
  const r = await request(server, "PATCH", `/api/v1/quiz/${legacyId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
    body: { title: "Legacy Updated" },
  })
  ok(r)
  assert.equal(r.body.data.draftRevision, 2, "Legacy document update must set revision to 2")
  assert.equal(r.body.data.draft.title, "Legacy Updated")
}

async function testConcurrentUpdates(server) {
  console.log("  [concurrent] only one concurrent update wins when both use same revision")

  // Start from a fresh quiz at revision 1
  const cr = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "COURSE",
      title: "Concurrency Test Quiz",
    },
  })
  ok(cr, 201)
  const concQuizId = cr.body.data._id

  // Send two concurrent updates both expecting revision 1
  const [resA, resB] = await Promise.all([
    request(server, "PATCH", `/api/v1/quiz/${concQuizId}/draft`, {
      token: fix.tokenA,
      headers: { "x-expected-draft-revision": "1" },
      body: { title: "Winner A" },
    }),
    request(server, "PATCH", `/api/v1/quiz/${concQuizId}/draft`, {
      token: fix.tokenA,
      headers: { "x-expected-draft-revision": "1" },
      body: { title: "Winner B" },
    }),
  ])

  const statuses = [resA.status, resB.status].sort()
  assert.deepEqual(
    statuses,
    [200, 409],
    `Expected exactly one 200 and one 409, got ${statuses.join(", ")}`
  )

  // The winning revision must be 2
  const winner = resA.status === 200 ? resA : resB
  assert.equal(winner.body.data.draftRevision, 2)
}

async function testPublishedQuizDraftEditing(server) {
  console.log("  [published] editing draft of a published quiz is allowed")

  // Build a published quiz directly in DB
  const pQuiz = await Quiz.create({
    courseId: fix.courseA._id,
    instructorId: fix.instructorA._id,
    associationType: "COURSE",
    status: "DRAFT",
    draft: {
      title: "Pre-publish",
      passingPercentage: 50,
      durationSeconds: 0,
      maxAttempts: 2,
      unlimitedAttempts: false,
      questions: [validQuestion()],
    },
    draftRevision: 1,
  })

  // Promote to PUBLISHED with a version
  const version = await QuizVersion.create({
    quizId: pQuiz._id,
    versionNumber: 1,
    title: "Pre-publish",
    passingPercentage: 50,
    durationSeconds: 0,
    maxAttempts: 2,
    unlimitedAttempts: false,
    questions: [validQuestion()],
    totalMarks: 5,
    publishedAt: new Date(),
    publishedBy: fix.instructorA._id,
  })

  await Quiz.updateOne(
    { _id: pQuiz._id },
    {
      $set: {
        status: "PUBLISHED",
        currentPublishedVersionId: version._id,
        publishedAt: new Date(),
      },
    }
  )

  // Update draft via HTTP
  const r = await request(server, "PATCH", `/api/v1/quiz/${pQuiz._id}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "1" },
    body: { title: "Updated After Publish", passingPercentage: 60 },
  })
  ok(r)
  assert.equal(r.body.data.draftRevision, 2)
  assert.equal(r.body.data.draft.title, "Updated After Publish")

  // Verify published version is untouched
  const reloadedVersion = await QuizVersion.findById(version._id).lean()
  assert.equal(reloadedVersion.title, "Pre-publish", "Published version must not be modified")
  assert.equal(
    reloadedVersion.versionNumber,
    1,
    "Published version number must remain unchanged"
  )

  // Verify currentPublishedVersionId is unchanged
  const reloadedQuiz = await Quiz.findById(pQuiz._id).lean()
  assert.equal(
    reloadedQuiz.currentPublishedVersionId.toString(),
    version._id.toString(),
    "currentPublishedVersionId must not change when editing draft"
  )

  fix.publishedQuizId = pQuiz._id.toString()
}

async function testArchivedQuizRejection(server) {
  console.log("  [archived] editing draft of archived quiz returns 409")

  // Insert an archived quiz directly
  const archived = await Quiz.collection.insertOne({
    courseId: fix.courseA._id,
    instructorId: fix.instructorA._id,
    associationType: "COURSE",
    sectionId: null,
    subsectionId: null,
    status: "ARCHIVED",
    archivedAt: new Date(),
    draft: {
      title: "Archived Quiz",
      instructions: "",
      passingPercentage: 50,
      durationSeconds: 0,
      maxAttempts: 2,
      unlimitedAttempts: false,
      randomizeQuestions: false,
      randomizeOptions: false,
      showExplanationsAfterSubmission: true,
      revealCorrectAnswersAfterAttemptsExhausted: true,
      questions: [],
    },
    draftRevision: 3,
    currentPublishedVersionId: null,
    publishedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  })

  const r = await request(server, "PATCH", `/api/v1/quiz/${archived.insertedId}/draft`, {
    token: fix.tokenA,
    headers: { "x-expected-draft-revision": "3" },
    body: { title: "Should Fail" },
  })
  fail(r, 409)
}

async function testEmptyDraftCreation(server) {
  console.log("  [create] empty draft (no questions) is accepted")
  // Already tested in testCreateDraft — quizzes are created with 0 questions.
  // Confirm by reading details.
  const r = await request(server, "GET", `/api/v1/quiz/${fix.quizCourse._id}`, {
    token: fix.tokenA,
  })
  ok(r)
  // draft.questions is empty array — that is valid at creation
  assert(Array.isArray(r.body.data.draft.questions))
}

async function testPreviewDraft(server) {
  const quizId = fix.quizCourse._id

  console.log("  [preview] returns full draft with correct answers and computed totalMarks")
  const r = await request(server, "GET", `/api/v1/quiz/${quizId}/preview`, { token: fix.tokenA })
  ok(r)
  const data = r.body.data

  assert("totalMarks" in data, "Preview must include totalMarks")
  assert("publishingReady" in data, "Preview must include publishingReady")
  assert(Array.isArray(data.publishingIssues), "Preview must include publishingIssues array")
  assert("draftRevision" in data, "Preview must include draftRevision")

  // Questions should include correctOptionKeys
  if (data.draft.questions.length > 0) {
    assert(
      Array.isArray(data.draft.questions[0].correctOptionKeys),
      "Preview must expose correctOptionKeys"
    )
  }

  // Not ready because only one question
  // (The quiz at this point has 1 question from the update test, so it should be ready)
  assert.equal(typeof data.publishingReady, "boolean")

  console.log("  [preview] server-calculated totalMarks is correct")
  const expectedMarks = (data.draft.questions || []).reduce((s, q) => s + q.marks, 0)
  assert.equal(data.totalMarks, expectedMarks)

  console.log("  [preview] does not modify database")
  const before = await Quiz.findById(quizId).lean()
  await request(server, "GET", `/api/v1/quiz/${quizId}/preview`, { token: fix.tokenA })
  const after = await Quiz.findById(quizId).lean()
  assert.equal(
    before.draftRevision,
    after.draftRevision,
    "Preview must not change draftRevision"
  )
  assert.equal(
    before.updatedAt?.toISOString(),
    after.updatedAt?.toISOString(),
    "Preview must not change updatedAt"
  )

  console.log("  [preview] cross-instructor access returns 404")
  const r2 = await request(server, "GET", `/api/v1/quiz/${quizId}/preview`, { token: fix.tokenB })
  fail(r2, 404)

  console.log("  [preview] readiness issues reported for quiz with no title")
  // Create a quiz and strip title by inserting via driver
  const noTitle = await Quiz.collection.insertOne({
    courseId: fix.courseA._id,
    instructorId: fix.instructorA._id,
    associationType: "COURSE",
    sectionId: null,
    subsectionId: null,
    status: "DRAFT",
    draft: {
      instructions: "",
      passingPercentage: 50,
      durationSeconds: 0,
      maxAttempts: 2,
      unlimitedAttempts: false,
      randomizeQuestions: false,
      randomizeOptions: false,
      showExplanationsAfterSubmission: true,
      revealCorrectAnswersAfterAttemptsExhausted: true,
      questions: [],
    },
    draftRevision: 1,
    currentPublishedVersionId: null,
    publishedAt: null,
    archivedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  const r3 = await request(server, "GET", `/api/v1/quiz/${noTitle.insertedId}/preview`, {
    token: fix.tokenA,
  })
  ok(r3)
  assert.equal(r3.body.data.publishingReady, false)
  assert(r3.body.data.publishingIssues.length > 0)
}

async function testCurrentCourseOwnership(server) {
  console.log(
    "  [ownership] quiz not visible after course is reassigned away from instructor"
  )

  // Create a quiz for courseA (owned by instructorA)
  const r = await request(server, "POST", "/api/v1/quiz", {
    token: fix.tokenA,
    body: {
      courseId: fix.courseA._id.toString(),
      associationType: "COURSE",
      title: "Ownership Transfer Quiz",
    },
  })
  ok(r, 201)
  const transferredQuizId = r.body.data._id

  // Simulate course transfer by changing instructor in DB
  await Course.updateOne({ _id: fix.courseA._id }, { $set: { instructor: fix.instructorB._id } })

  // instructorA can no longer see this quiz
  const r2 = await request(server, "GET", `/api/v1/quiz/${transferredQuizId}`, {
    token: fix.tokenA,
  })
  fail(r2, 404)

  // List should not include quizzes for courses instructorA no longer owns
  const r3 = await request(server, "GET", "/api/v1/quiz", { token: fix.tokenA })
  ok(r3)
  const ids = r3.body.quizzes.map((q) => q._id)
  assert(!ids.includes(transferredQuizId), "Quiz for transferred course must not appear in list")

  // Restore ownership for subsequent tests
  await Course.updateOne({ _id: fix.courseA._id }, { $set: { instructor: fix.instructorA._id } })
}

// ── Main runner ───────────────────────────────────────────────────────────────

async function runTests(server) {
  await testAuthentication(server)
  await testCreateDraft(server)
  await testCreateDraftRejections(server)
  await testListQuizzes(server)
  await testGetDetails(server)
  await testUpdateDraft(server)
  await testLegacyDocument(server)
  await testConcurrentUpdates(server)
  await testPublishedQuizDraftEditing(server)
  await testArchivedQuizRejection(server)
  await testEmptyDraftCreation(server)
  await testPreviewDraft(server)
  await testCurrentCourseOwnership(server)
}

async function main() {
  let cleanup = null
  let testError = null
  let server = null

  try {
    ;({ cleanup } = await setupTestDatabase())

    // Create indexes
    await Promise.all([Quiz.createIndexes(), QuizVersion.createIndexes()])

    // Build fixtures
    await buildFixtures()

    // Start HTTP server
    const app = buildApp()
    server = http.createServer(app)
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))

    console.log("\nRunning Phase 2.2.2 integration tests...\n")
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
    console.error("\nPHASE 2.2.2 INTEGRATION TESTS FAILED:", testError.message)
    if (testError.stack) console.error(testError.stack)
    process.exitCode = 1
    return
  }

  console.log("\nPHASE 2.2.2 INTEGRATION TESTS PASSED SUCCESSFULLY")
}

main()
