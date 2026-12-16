"use strict"

/* Disposable replica-set database integration test for Phase 2.1 models and indexes */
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
const Quiz = require("../models/Quiz")
const QuizVersion = require("../models/QuizVersion")
const QuizAttempt = require("../models/QuizAttempt")
const QuizAttemptCounter = require("../models/QuizAttemptCounter")

const uri = process.env.TEST_MONGODB_URL
const productionUri = process.env.MONGODB_URL
const SAFE_DB = /^studynotion_test(?:_[a-z0-9-]+)?$/i

if (!uri) throw new Error("TEST_MONGODB_URL is required")
if (uri === productionUri) throw new Error("Refusing to use production MONGODB_URL")

let dbName
let cleanupAllowed = false

function getValidQuestion(overrides = {}) {
  return {
    questionKey: "q1",
    prompt: "What is 2 + 2?",
    type: "SINGLE_CHOICE",
    options: [
      { optionKey: "a", text: "3" },
      { optionKey: "b", text: "4" },
    ],
    correctOptionKeys: ["b"],
    marks: 5,
    position: 0,
    ...overrides,
  }
}

function getValidTfQuestion(overrides = {}) {
  return {
    questionKey: "q_tf",
    prompt: "JavaScript is awesome.",
    type: "TRUE_FALSE",
    options: [
      { optionKey: "true", text: "True" },
      { optionKey: "false", text: "False" },
    ],
    correctOptionKeys: ["true"],
    marks: 5,
    position: 1,
    ...overrides,
  }
}

function getValidVersionData(quizId, instructorId, overrides = {}) {
  return {
    quizId,
    versionNumber: 1,
    title: "Introductory Quiz v1",
    passingPercentage: 70,
    durationSeconds: 600,
    maxAttempts: 2,
    unlimitedAttempts: false,
    questions: [getValidQuestion(), getValidTfQuestion({ questionKey: "q2", position: 1 })],
    totalMarks: 10,
    publishedAt: new Date(),
    publishedBy: instructorId,
    ...overrides,
  }
}

async function runTests() {
  const parsed = new URL(uri)
  dbName = parsed.pathname.replace(/^\//, "")
  if (!SAFE_DB.test(dbName) || dbName.toLowerCase() === "projectdb") {
    throw new Error(`Unsafe test database name: ${dbName}`)
  }

  await mongoose.connect(uri)
  assert.equal(mongoose.connection.db.databaseName, dbName)
  const hello = await mongoose.connection.db.admin().command({ hello: 1 })
  assert(hello.setName || hello.msg === "isdbgrid", "TEST_MONGODB_URL must use a replica set or mongos")

  const collections = await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray()
  const unrelated = collections.filter((item) => item.name !== "system.indexes")
  if (unrelated.length) {
    throw new Error(`Test database is not disposable; existing collections: ${unrelated.map((i) => i.name).join(", ")}`)
  }

  cleanupAllowed = true

  await Promise.all([
    Quiz.createIndexes(),
    QuizVersion.createIndexes(),
    QuizAttempt.createIndexes(),
    QuizAttemptCounter.createIndexes(),
  ])

  console.log("Creating test fixtures...")
  const profile = await Profile.create({ gender: "Other" })
  const instructor = await User.create({
    firstName: "Quiz",
    lastName: "Instructor",
    email: `instructor-${Date.now()}@test.invalid`,
    password: "x",
    accountType: "instructor",
    additionalDetails: profile._id,
    image: "https://via.placeholder.com/150",
  })

  const studentProfile = await Profile.create({ gender: "Other" })
  const student = await User.create({
    firstName: "Quiz",
    lastName: "Student",
    email: `student-${Date.now()}@test.invalid`,
    password: "x",
    accountType: "student",
    additionalDetails: studentProfile._id,
    image: "https://via.placeholder.com/150",
  })

  const course = await Course.create({
    courseName: "Test Quiz Course",
    courseDescription: "Testing Phase 2.1 models",
    instructor: instructor._id,
    category: new mongoose.Types.ObjectId(),
    status: "Published",
  })

  const sub = await SubSection.create({
    title: "Lecture 1",
    timeDuration: "300",
    description: "test",
    videoUrl: "test",
  })

  const section = await Section.create({
    sectionName: "Section 1",
    subSection: [sub._id],
  })

  // 1. Valid Quiz creation
  const quiz = await Quiz.create({
    courseId: course._id,
    instructorId: instructor._id,
    associationType: "COURSE",
    status: "DRAFT",
    draft: {
      title: "Introductory Quiz",
      passingPercentage: 70,
      durationSeconds: 600,
      maxAttempts: 2,
      unlimitedAttempts: false,
      questions: [getValidQuestion()],
    },
  })
  assert.equal(quiz.draft.title, "Introductory Quiz")

  // 2. QuizVersion creation
  const versionData = getValidVersionData(quiz._id, instructor._id)
  const version = await QuizVersion.create(versionData)
  assert.equal(version.totalMarks, 10)

  // 3. Quiz update to PUBLISHED
  quiz.status = "PUBLISHED"
  quiz.currentPublishedVersionId = version._id
  quiz.publishedAt = new Date()
  await quiz.save()

  // 4. Published QuizVersion immutability
  let failedSaveMutation = false
  try {
    version.title = "Mutated Title"
    await version.save()
  } catch (err) {
    if (err.message.includes("immutable") || err.status === 403) failedSaveMutation = true
  }
  assert(failedSaveMutation, "Should prevent saving modifications to existing published QuizVersion")

  let failedQueryMutation = false
  try {
    await QuizVersion.updateOne({ _id: version._id }, { $set: { title: "Hacked Title" } })
  } catch (err) {
    if (err.message.includes("immutable") || err.status === 403) failedQueryMutation = true
  }
  assert(failedQueryMutation, "Should prevent query-based updates to published QuizVersion")

  const reloadedVersion = await QuizVersion.findById(version._id)
  assert.equal(reloadedVersion.title, "Introductory Quiz v1")

  // 5. QuizAttempt creation
  const attempt = await QuizAttempt.create({
    quizId: quiz._id,
    quizVersionId: version._id,
    studentId: student._id,
    courseId: course._id,
    attemptNumber: 1,
    revisionNumber: 1,
    questionOrder: ["q1", "q2"],
    optionOrder: new Map([["q1", ["a", "b"]], ["q2", ["true", "false"]]]),
    status: "IN_PROGRESS",
    startedAt: new Date(),
    expiresAt: new Date(Date.now() + 600000),
    totalMarks: 10,
    answers: [
      {
        questionKey: "q1",
        selectedOptionKeys: ["b"],
        markedForReview: false,
        lastClientSequence: 1,
      },
    ],
  })
  assert.equal(attempt.status, "IN_PROGRESS")

  // 6. Active attempt uniqueness constraint
  let failedActiveUnique = false
  try {
    await QuizAttempt.create({
      quizId: quiz._id,
      quizVersionId: version._id,
      studentId: student._id,
      courseId: course._id,
      attemptNumber: 2,
      startedAt: new Date(),
      totalMarks: 10,
    })
  } catch (err) {
    if (err.code === 11000) failedActiveUnique = true
  }
  assert(failedActiveUnique, "Should enforce unique active IN_PROGRESS attempt per student and quiz")

  // 7. QuizAttemptCounter creation & validation
  const counter = await QuizAttemptCounter.create({
    quizId: quiz._id,
    studentId: student._id,
    nextAttemptNumber: 2,
    totalFinalizedAttempts: 0,
  })
  assert.equal(counter.nextAttemptNumber, 2)

  let failedCounterValidation = false
  try {
    await QuizAttemptCounter.create({
      quizId: quiz._id,
      studentId: new mongoose.Types.ObjectId(),
      nextAttemptNumber: 2,
      totalFinalizedAttempts: 5,
    })
  } catch (err) {
    if (err.name === "ValidationError") failedCounterValidation = true
  }
  assert(failedCounterValidation, "Should reject totalFinalizedAttempts exceeding consumed attempts")

  // 8. Expanded negative validation tests & edge cases
  // A. Invalid quiz association (COURSE with sectionId set)
  let failedAssociation = false
  try {
    await Quiz.create({
      courseId: course._id,
      instructorId: instructor._id,
      associationType: "COURSE",
      sectionId: section._id,
      title: "Bad Association",
      status: "DRAFT",
    })
  } catch (err) {
    if (err.name === "ValidationError" || err.message.includes("association")) failedAssociation = true
  }
  assert(failedAssociation, "Should reject COURSE association with sectionId present")

  // B. Invalid True/False options (> 2 options)
  // B. Invalid True/False options (> 2 options)
let failedTf = false
try {
  const invalidVersionData = getValidVersionData(
    quiz._id, instructor._id, {
      versionNumber: 2,
      questions: [
        getValidQuestion(),
        getValidTfQuestion({
          options: [
            { optionKey: "true", text: "True" },
            { optionKey: "false", text: "False" },
            { optionKey: "other", text: "Other" },
          ],
        }),
      ],
    }
  )
  await QuizVersion.create(invalidVersionData)
} catch (err) {
  if (err.name === "ValidationError") failedTf = true
}
assert(failedTf, "Should reject TRUE_FALSE with more than 2 options")

  // C. Fractional marks
  // C. Fractional marks
let failedFractionalMarks = false
try {
  const invalidVersionData = getValidVersionData(
    quiz._id, instructor._id, {
      versionNumber: 3,
      totalMarks: 7,
      questions: [
        getValidQuestion({ marks: 2.5 }),
        getValidTfQuestion({ marks: 5 }),
      ],
    }
  )

  await QuizVersion.create(invalidVersionData)
} catch (err) {
  if (
    err.name === "ValidationError" &&
    err.errors?.["questions.0.marks"]
  ) {
    failedFractionalMarks = true
  }
}

assert(
  failedFractionalMarks,
  "Should reject non-integer marks"
)

  // D. Duplicate version numbers
  let failedDuplicateVersion = false
  try {
    const dupVersionData = getValidVersionData(quiz._id, instructor._id, {
      versionNumber: 1,
    })
    await QuizVersion.create(dupVersionData)
  } catch (err) {
    if (err.code === 11000) failedDuplicateVersion = true
  }
  assert(failedDuplicateVersion, "Should reject duplicate version numbers per quiz")

  // E. Duplicate attempt numbers
  let failedDuplicateAttempt = false
  try {
    await QuizAttempt.create({
      quizId: quiz._id,
      quizVersionId: version._id,
      studentId: student._id,
      courseId: course._id,
      attemptNumber: 1,
      revisionNumber: 1,
      status: "SUBMITTED",
      startedAt: new Date(Date.now() - 100000),
      submittedAt: new Date(),
      evaluatedAt: new Date(),
      totalMarks: 10,
      earnedMarks: 10,
    })
  } catch (err) {
    if (err.code === 11000) failedDuplicateAttempt = true
  }
  assert(failedDuplicateAttempt, "Should reject duplicate attempt numbers per student and quiz")

  // F. Multiple terminal attempts for same student and quiz
  const terminalAttempt2 = await QuizAttempt.create({
    quizId: quiz._id,
    quizVersionId: version._id,
    studentId: student._id,
    courseId: course._id,
    attemptNumber: 2,
    revisionNumber: 1,
    status: "SUBMITTED",
    startedAt: new Date(Date.now() - 50000),
    submittedAt: new Date(),
    evaluatedAt: new Date(),
    totalMarks: 10,
    earnedMarks: 8,
  })
  assert.equal(terminalAttempt2.status, "SUBMITTED")

  // G. Duplicate counter document for same quiz and student
  let failedDuplicateCounter = false
  try {
    await QuizAttemptCounter.create({
      quizId: quiz._id,
      studentId: student._id,
      nextAttemptNumber: 3,
      totalFinalizedAttempts: 2,
    })
  } catch (err) {
    if (err.code === 11000) failedDuplicateCounter = true
  }
  assert(failedDuplicateCounter, "Should reject duplicate counter documents for same quiz and student")

  // H. Invalid expiration timestamp (expiresAt <= startedAt)
  let failedExpiration = false
  try {
    const now = new Date()
    await QuizAttempt.create({
      quizId: quiz._id,
      quizVersionId: version._id,
      studentId: new mongoose.Types.ObjectId(),
      courseId: course._id,
      attemptNumber: 1,
      status: "EXPIRED",
      startedAt: now,
      expiresAt: new Date(now.getTime() - 1000), // earlier than startedAt
      submittedAt: now,
      evaluatedAt: now,
      totalMarks: 10,
    })
  } catch (err) {
    if (err.name === "ValidationError") failedExpiration = true
  }
  assert(failedExpiration, "Should reject expiresAt earlier than startedAt")

  // I. Invalid correct-option reference
  let failedCorrectRef = false
  try {
    const invalidVersionData = getValidVersionData(quiz._id, instructor._id, {
      versionNumber: 4,
      questions: [
        getValidQuestion({ correctOptionKeys: ["nonexistent"] }),
      ],
    })
    await QuizVersion.create(invalidVersionData)
  } catch (err) {
    if (err.name === "ValidationError") failedCorrectRef = true
  }
  assert(failedCorrectRef, "Should reject correctOptionKeys not present in options")

  // J. Duplicate question identifiers
  let failedDupQuestionKey = false
  try {
    const invalidVersionData = getValidVersionData(quiz._id, instructor._id, {
      versionNumber: 5,
      questions: [
        getValidQuestion({ questionKey: "same" }),
        getValidQuestion({ questionKey: "same", position: 1 }),
      ],
    })
    await QuizVersion.create(invalidVersionData)
  } catch (err) {
    if (err.name === "ValidationError") failedDupQuestionKey = true
  }
  assert(failedDupQuestionKey, "Should reject duplicate questionKeys within a version")

  // K. Historical attempt preservation after publishing a new version
  const newVersion = await QuizVersion.create(
    getValidVersionData(quiz._id, instructor._id, { versionNumber: 2, title: "v2" })
  )
  quiz.currentPublishedVersionId = newVersion._id
  await quiz.save()

  const reloadedAttempt = await QuizAttempt.findById(attempt._id)
  assert.equal(reloadedAttempt.quizVersionId.toString(), version._id.toString())

  
}

async function main() {
  let error = null
  try {
    await runTests()
  } catch (err) {
    error = err
  } finally {
    if (cleanupAllowed) {
      await Promise.all([
        QuizAttempt.deleteMany({}),
        QuizAttemptCounter.deleteMany({}),
        QuizVersion.collection.deleteMany({}),
        Quiz.deleteMany({}),
        Course.deleteMany({}),
        Section.deleteMany({}),
        SubSection.deleteMany({}),
        User.deleteMany({}),
        Profile.deleteMany({}),
      ]).catch((cleanupErr) => {
        console.error("Cleanup error:", cleanupErr)
        process.exitCode = 1
      })
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect()
    }
  }

  if (error) {
    console.error("PHASE 2.1 INTEGRATION TESTS FAILED:", error)
    process.exitCode = 1
    return
  }

  if (process.exitCode && process.exitCode !== 0) {
    console.error("Integration tests completed with errors.")
    return
  }

  console.log("PHASE 2.1 INTEGRATION TESTS PASSED SUCCESSFULLY")
}

main()
