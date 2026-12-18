"use strict"

/**
 * quizService.js
 *
 * Business logic for instructor quiz draft management, transactional publishing,
 * archiving, and safe draft deletion.
 */

const mongoose = require("mongoose")
const Quiz = require("../models/Quiz")
const QuizVersion = require("../models/QuizVersion")
const QuizAttempt = require("../models/QuizAttempt")
const QuizAttemptCounter = require("../models/QuizAttemptCounter")
const Course = require("../models/Course")
const Section = require("../models/Section")
const SubSection = require("../models/SubSection")
const {
  isValidObjectId,
  validateAssociationFields,
  canonicalizeDraft,
  validateDraftReadiness,
  calculateTotalMarks,
  DRAFT_UPDATE_ALLOWLIST,
} = require("../utils/quizValidation")

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

async function requireCourseOwnership(courseId, instructorId) {
  const course = await Course.findById(courseId).select("_id instructor").lean()
  if (!course) {
    const err = new Error("Course not found")
    err.status = 404
    throw err
  }
  if (course.instructor.toString() !== instructorId.toString()) {
    const err = new Error("Course not found")
    err.status = 404
    throw err
  }
  return course
}

async function requireSectionInCourse(sectionId, courseId) {
  const course = await Course.findOne({
    _id: courseId,
    courseContent: sectionId,
  })
    .select("_id")
    .lean()
  if (!course) {
    const err = new Error("Section not found in course")
    err.status = 404
    throw err
  }
}

async function requireSubsectionInSection(subsectionId, sectionId) {
  const section = await Section.findOne({
    _id: sectionId,
    subSection: subsectionId,
  })
    .select("_id")
    .lean()
  if (!section) {
    const err = new Error("Subsection not found in section")
    err.status = 404
    throw err
  }
  const sub = await SubSection.findById(subsectionId).select("_id").lean()
  if (!sub) {
    const err = new Error("Subsection not found")
    err.status = 404
    throw err
  }
}

async function requireQuizOwnership(quizId, instructorId) {
  if (!isValidObjectId(quizId)) {
    const err = new Error("Invalid quizId")
    err.status = 400
    throw err
  }
  const quiz = await Quiz.findById(quizId).lean()
  if (!quiz) {
    const err = new Error("Quiz not found")
    err.status = 404
    throw err
  }
  if (quiz.instructorId.toString() !== instructorId.toString()) {
    const err = new Error("Quiz not found")
    err.status = 404
    throw err
  }
  await requireCourseOwnership(quiz.courseId, instructorId)
  return quiz
}

function buildDraftSetPayload(currentDraft, body) {
  const setPayload = {}
  const merged = Object.assign({}, currentDraft)

  for (const key of DRAFT_UPDATE_ALLOWLIST) {
    if (Object.prototype.hasOwnProperty.call(body, key)) {
      setPayload[`draft.${key}`] = body[key]
      merged[key] = body[key]
    }
  }

  return { setPayload, merged }
}

// ---------------------------------------------------------------------------
// Exported service functions
// ---------------------------------------------------------------------------

async function createDraft({ instructorId, courseId, associationType, sectionId, subsectionId, title }) {
  if (!isValidObjectId(courseId)) {
    const err = new Error("Invalid courseId")
    err.status = 400
    throw err
  }
  if (sectionId && !isValidObjectId(sectionId)) {
    const err = new Error("Invalid sectionId")
    err.status = 400
    throw err
  }
  if (subsectionId && !isValidObjectId(subsectionId)) {
    const err = new Error("Invalid subsectionId")
    err.status = 400
    throw err
  }

  const assocCheck = validateAssociationFields(associationType, sectionId, subsectionId)
  if (!assocCheck.valid) {
    const err = new Error(assocCheck.message)
    err.status = 400
    throw err
  }

  await requireCourseOwnership(courseId, instructorId)

  if (associationType === "SECTION" || associationType === "LECTURE") {
    await requireSectionInCourse(sectionId, courseId)
  }
  if (associationType === "LECTURE") {
    await requireSubsectionInSection(subsectionId, sectionId)
  }

  const session = await mongoose.startSession()
  let createdQuiz = null

  try {
    await session.withTransaction(async () => {
      // Coordination write using the exact same transaction session
      await Course.updateOne(
        { _id: new mongoose.Types.ObjectId(courseId) },
        { $inc: { quizLifecycleRevision: 1 } },
        { session }
      )

      const quizzes = await Quiz.create([{
        courseId: new mongoose.Types.ObjectId(courseId),
        instructorId: new mongoose.Types.ObjectId(instructorId),
        associationType,
        sectionId: sectionId ? new mongoose.Types.ObjectId(sectionId) : null,
        subsectionId: subsectionId ? new mongoose.Types.ObjectId(subsectionId) : null,
        status: "DRAFT",
        draft: {
          title,
          passingPercentage: 50,
          durationSeconds: 0,
          maxAttempts: 2,
          unlimitedAttempts: false,
          questions: [],
        },
        draftRevision: 1,
      }], { session })

      createdQuiz = quizzes[0]
    })
  } finally {
    session.endSession()
  }

  return createdQuiz
}

async function listQuizzes({ instructorId, courseId, status, associationType, page, limit }) {
  const PAGE_SIZE_MAX = 50
  const pageNum = Math.max(1, parseInt(page) || 1)
  const pageSize = Math.min(PAGE_SIZE_MAX, Math.max(1, parseInt(limit) || 20))
  const skip = (pageNum - 1) * pageSize

  const ownedCourses = await Course.find({ instructor: instructorId }).select("_id").lean()
  const ownedCourseIds = ownedCourses.map((c) => c._id)

  if (courseId) {
    if (!isValidObjectId(courseId)) {
      const err = new Error("Invalid courseId filter")
      err.status = 400
      throw err
    }
    const isOwned = ownedCourseIds.some((id) => id.toString() === courseId)
    if (!isOwned) {
      return { quizzes: [], total: 0, page: pageNum, limit: pageSize, totalPages: 0 }
    }
  }

  const filter = {
    instructorId,
    courseId: courseId ? new mongoose.Types.ObjectId(courseId) : { $in: ownedCourseIds },
  }
  if (status) filter.status = status
  if (associationType) filter.associationType = associationType

  const [quizzes, total] = await Promise.all([
    Quiz.find(filter)
      .select(
        "_id courseId sectionId subsectionId associationType status draftRevision " +
          "currentPublishedVersionId publishedAt archivedAt publishedDraftRevision updatedAt createdAt " +
          "draft.title draft.passingPercentage draft.durationSeconds draft.maxAttempts " +
          "draft.unlimitedAttempts draft.randomizeQuestions draft.randomizeOptions " +
          "draft.showExplanationsAfterSubmission draft.revealCorrectAnswersAfterAttemptsExhausted"
      )
      .sort({ updatedAt: -1, _id: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean(),
    Quiz.countDocuments(filter),
  ])

  const quizzesWithMeta = quizzes.map((q) => {
    const { draft, ...rest } = q
    return {
      ...rest,
      draft: draft
        ? {
            title: draft.title,
            passingPercentage: draft.passingPercentage,
            durationSeconds: draft.durationSeconds,
            maxAttempts: draft.maxAttempts,
            unlimitedAttempts: draft.unlimitedAttempts,
            randomizeQuestions: draft.randomizeQuestions,
            randomizeOptions: draft.randomizeOptions,
            showExplanationsAfterSubmission: draft.showExplanationsAfterSubmission,
            revealCorrectAnswersAfterAttemptsExhausted: draft.revealCorrectAnswersAfterAttemptsExhausted,
            questionCount: 0,
          }
        : null,
    }
  })

  return {
    quizzes: quizzesWithMeta,
    total,
    page: pageNum,
    limit: pageSize,
    totalPages: Math.ceil(total / pageSize),
  }
}

async function getQuizDetails(quizId, instructorId) {
  const quiz = await requireQuizOwnership(quizId, instructorId)
  return quiz
}

async function updateDraft(quizId, instructorId, body, expectedRevision) {
  if (!isValidObjectId(quizId)) {
    const err = new Error("Invalid quizId")
    err.status = 400
    throw err
  }

  const currentQuiz = await requireQuizOwnership(quizId, instructorId)

  if (currentQuiz.status === "ARCHIVED") {
    const err = new Error("Cannot edit a draft of an archived quiz")
    err.status = 409
    throw err
  }

  const storedRevision = currentQuiz.draftRevision ?? 1

  if (storedRevision !== expectedRevision) {
    const err = new Error(
      `Draft revision conflict: expected ${expectedRevision} but current is ${storedRevision}`
    )
    err.status = 409
    throw err
  }

  const unknownFields = Object.keys(body).filter((k) => !DRAFT_UPDATE_ALLOWLIST.has(k))
  if (unknownFields.length > 0) {
    const err = new Error(`Unknown or prohibited fields: ${unknownFields.join(", ")}`)
    err.status = 400
    throw err
  }

  const { setPayload, merged } = buildDraftSetPayload(currentQuiz.draft || {}, body)

  if (Object.keys(setPayload).length === 0) {
    return await Quiz.findById(quizId).lean()
  }

  const beforeCanon = canonicalizeDraft(currentQuiz.draft || {})
  const afterCanon = canonicalizeDraft(merged)

  if (beforeCanon === afterCanon) {
    return await Quiz.findById(quizId).lean()
  }

  const tempQuiz = new Quiz({
    ...currentQuiz,
    draft: merged,
  })
  try {
    await tempQuiz.validate()
  } catch (validationErr) {
    validationErr.status = 400
    throw validationErr
  }

  const nextRevision = expectedRevision + 1

  const conditionalFilter = {
    _id: new mongoose.Types.ObjectId(quizId),
    instructorId: new mongoose.Types.ObjectId(instructorId),
    status: { $ne: "ARCHIVED" },
    $or: [
      { draftRevision: expectedRevision },
      ...(expectedRevision === 1 ? [{ draftRevision: { $exists: false } }] : []),
    ],
  }

  const updated = await Quiz.findOneAndUpdate(
    conditionalFilter,
    {
      $set: {
        ...setPayload,
        draftRevision: nextRevision,
      },
    },
    { returnDocument: "after", runValidators: true }
  ).lean()

  if (!updated) {
    const err = new Error("Draft revision conflict or quiz was archived")
    err.status = 409
    throw err
  }

  return updated
}

async function previewDraft(quizId, instructorId) {
  if (!isValidObjectId(quizId)) {
    const err = new Error("Invalid quizId")
    err.status = 400
    throw err
  }

  const quiz = await requireQuizOwnership(quizId, instructorId)

  const draft = quiz.draft || {}
  const questions = draft.questions || []
  const totalMarks = calculateTotalMarks(questions)
  const { ready, issues } = validateDraftReadiness(draft)

  return {
    quizId: quiz._id,
    status: quiz.status,
    associationType: quiz.associationType,
    courseId: quiz.courseId,
    sectionId: quiz.sectionId,
    subsectionId: quiz.subsectionId,
    currentPublishedVersionId: quiz.currentPublishedVersionId,
    publishedAt: quiz.publishedAt,
    publishedDraftRevision: quiz.publishedDraftRevision,
    draftRevision: quiz.draftRevision ?? 1,
    draft: {
      title: draft.title,
      instructions: draft.instructions,
      passingPercentage: draft.passingPercentage,
      durationSeconds: draft.durationSeconds,
      maxAttempts: draft.maxAttempts,
      unlimitedAttempts: draft.unlimitedAttempts,
      randomizeQuestions: draft.randomizeQuestions,
      randomizeOptions: draft.randomizeOptions,
      showExplanationsAfterSubmission: draft.showExplanationsAfterSubmission,
      revealCorrectAnswersAfterAttemptsExhausted: draft.revealCorrectAnswersAfterAttemptsExhausted,
      questions,
    },
    totalMarks,
    publishingReady: ready,
    publishingIssues: issues,
  }
}

async function publishQuiz(quizId, instructorId, expectedRevision, options = {}) {
  if (!isValidObjectId(quizId)) {
    const err = new Error("Invalid quizId")
    err.status = 400
    throw err
  }

  const session = await mongoose.startSession()
  let resultVersion = null

  try {
    await session.withTransaction(async () => {
      const quiz = await Quiz.findById(quizId).session(session).lean()
      if (!quiz) {
        const err = new Error("Quiz not found")
        err.status = 404
        throw err
      }

      if (quiz.instructorId.toString() !== instructorId.toString()) {
        const err = new Error("Quiz not found")
        err.status = 404
        throw err
      }

      await requireCourseOwnership(quiz.courseId, instructorId)

      if (quiz.status === "ARCHIVED") {
        const err = new Error("Cannot publish an archived quiz")
        err.status = 409
        throw err
      }

      const storedRevision = quiz.draftRevision ?? 1
      if (storedRevision !== expectedRevision) {
        const err = new Error(
          `Draft revision conflict: expected ${expectedRevision} but current is ${storedRevision}`
        )
        err.status = 409
        throw err
      }

      const draft = quiz.draft || {}
      const { ready, issues } = validateDraftReadiness(draft)
      if (!ready) {
        const err = new Error(`Draft is not ready for publishing: ${issues.join("; ")}`)
        err.status = 400
        throw err
      }

      const assocCheck = validateAssociationFields(quiz.associationType, quiz.sectionId, quiz.subsectionId)
      if (!assocCheck.valid) {
        const err = new Error(assocCheck.message)
        err.status = 400
        throw err
      }
      if (quiz.associationType === "SECTION" || quiz.associationType === "LECTURE") {
        await requireSectionInCourse(quiz.sectionId, quiz.courseId)
      }
      if (quiz.associationType === "LECTURE") {
        await requireSubsectionInSection(quiz.subsectionId, quiz.sectionId)
      }

      if (quiz.publishedDraftRevision === expectedRevision && quiz.currentPublishedVersionId) {
        const existingVersion = await QuizVersion.findById(quiz.currentPublishedVersionId).session(session).lean()
        if (existingVersion) {
          resultVersion = existingVersion
          return
        }
      }

      if (quiz.status === "PUBLISHED" && quiz.currentPublishedVersionId && !quiz.publishedDraftRevision) {
        const currentPubVersion = await QuizVersion.findById(quiz.currentPublishedVersionId).session(session).lean()
        if (currentPubVersion) {
          const draftCanon = canonicalizeDraft(draft)
          const versionDraftMock = {
            title: currentPubVersion.title,
            instructions: currentPubVersion.instructions,
            passingPercentage: currentPubVersion.passingPercentage,
            durationSeconds: currentPubVersion.durationSeconds,
            maxAttempts: currentPubVersion.maxAttempts,
            unlimitedAttempts: currentPubVersion.unlimitedAttempts,
            randomizeQuestions: currentPubVersion.randomizeQuestions,
            randomizeOptions: currentPubVersion.randomizeOptions,
            showExplanationsAfterSubmission: currentPubVersion.showExplanationsAfterSubmission,
            revealCorrectAnswersAfterAttemptsExhausted: currentPubVersion.revealCorrectAnswersAfterAttemptsExhausted,
            questions: currentPubVersion.questions,
          }
          if (draftCanon === canonicalizeDraft(versionDraftMock) && expectedRevision === 1) {
            await Quiz.updateOne(
              { _id: quizId },
              { $set: { publishedDraftRevision: expectedRevision } },
              { session }
            )
            resultVersion = currentPubVersion
            return
          }
        }
      }

      if (options.__testFailAfterVersionCreate) {
        const latestVersion = await QuizVersion.findOne({ quizId }).sort({ versionNumber: -1 }).session(session).lean()
        const nextVersionNumber = latestVersion ? latestVersion.versionNumber + 1 : 1
        const totalMarks = calculateTotalMarks(draft.questions || [])
        await QuizVersion.create([{
          quizId: new mongoose.Types.ObjectId(quizId),
          versionNumber: nextVersionNumber,
          title: draft.title,
          instructions: draft.instructions || "",
          passingPercentage: draft.passingPercentage,
          durationSeconds: draft.durationSeconds,
          maxAttempts: draft.maxAttempts,
          unlimitedAttempts: draft.unlimitedAttempts,
          randomizeQuestions: draft.randomizeQuestions || false,
          randomizeOptions: draft.randomizeOptions || false,
          showExplanationsAfterSubmission: draft.showExplanationsAfterSubmission ?? true,
          revealCorrectAnswersAfterAttemptsExhausted: draft.revealCorrectAnswersAfterAttemptsExhausted ?? true,
          questions: draft.questions,
          totalMarks,
          publishedAt: new Date(),
          publishedBy: new mongoose.Types.ObjectId(instructorId),
        }], { session })
        throw new Error("Forced failure after version create for rollback test")
      }

      // Course coordination write using the exact same transaction session
      await Course.updateOne(
        { _id: new mongoose.Types.ObjectId(quiz.courseId) },
        { $inc: { quizLifecycleRevision: 1 } },
        { session }
      )

      const latestVersion = await QuizVersion.findOne({ quizId })
        .sort({ versionNumber: -1 })
        .session(session)
        .lean()
      const nextVersionNumber = latestVersion ? latestVersion.versionNumber + 1 : 1

      const totalMarks = calculateTotalMarks(draft.questions || [])

      let newVersion
      try {
        const createdVersions = await QuizVersion.create([{
          quizId: new mongoose.Types.ObjectId(quizId),
          versionNumber: nextVersionNumber,
          title: draft.title,
          instructions: draft.instructions || "",
          passingPercentage: draft.passingPercentage,
          durationSeconds: draft.durationSeconds,
          maxAttempts: draft.maxAttempts,
          unlimitedAttempts: draft.unlimitedAttempts,
          randomizeQuestions: draft.randomizeQuestions || false,
          randomizeOptions: draft.randomizeOptions || false,
          showExplanationsAfterSubmission: draft.showExplanationsAfterSubmission ?? true,
          revealCorrectAnswersAfterAttemptsExhausted: draft.revealCorrectAnswersAfterAttemptsExhausted ?? true,
          questions: draft.questions,
          totalMarks,
          publishedAt: new Date(),
          publishedBy: new mongoose.Types.ObjectId(instructorId),
        }], { session })
        newVersion = createdVersions[0]
      } catch (createErr) {
        if (createErr.code === 11000) {
          const racedVersion = await QuizVersion.findOne({ quizId, versionNumber: nextVersionNumber }).session(session).lean()
          if (racedVersion) {
            resultVersion = racedVersion
            await Quiz.updateOne(
              { _id: new mongoose.Types.ObjectId(quizId) },
              {
                $set: {
                  currentPublishedVersionId: racedVersion._id,
                  publishedAt: racedVersion.publishedAt,
                  status: "PUBLISHED",
                  publishedDraftRevision: expectedRevision,
                },
              },
              { session }
            )
            return
          }
        }
        throw createErr
      }

      const updateResult = await Quiz.updateOne(
        {
          _id: new mongoose.Types.ObjectId(quizId),
          instructorId: new mongoose.Types.ObjectId(instructorId),
          draftRevision: storedRevision,
          status: { $ne: "ARCHIVED" },
        },
        {
          $set: {
            currentPublishedVersionId: newVersion._id,
            publishedAt: newVersion.publishedAt,
            status: "PUBLISHED",
            publishedDraftRevision: expectedRevision,
          },
        },
        { session }
      )

      if (updateResult.modifiedCount === 0) {
        const err = new Error("Publish conflict: quiz draft was modified concurrently or archived")
        err.status = 409
        throw err
      }

      resultVersion = newVersion
    })
  } finally {
    session.endSession()
  }

  return resultVersion
}

async function listQuizVersions(quizId, instructorId, page, limit) {
  await requireQuizOwnership(quizId, instructorId)

  const PAGE_SIZE_MAX = 50
  const pageNum = Math.max(1, parseInt(page) || 1)
  const pageSize = Math.min(PAGE_SIZE_MAX, Math.max(1, parseInt(limit) || 20))
  const skip = (pageNum - 1) * pageSize

  const [versions, total] = await Promise.all([
    QuizVersion.find({ quizId })
      .select("quizId versionNumber title passingPercentage durationSeconds totalMarks publishedAt publishedBy createdAt")
      .sort({ versionNumber: -1, _id: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean(),
    QuizVersion.countDocuments({ quizId }),
  ])

  return {
    versions,
    total,
    page: pageNum,
    limit: pageSize,
    totalPages: Math.ceil(total / pageSize),
  }
}

async function getQuizVersionDetails(quizId, versionId, instructorId) {
  await requireQuizOwnership(quizId, instructorId)

  if (!isValidObjectId(versionId)) {
    const err = new Error("Invalid versionId")
    err.status = 400
    throw err
  }

  const version = await QuizVersion.findOne({ _id: versionId, quizId }).lean()
  if (!version) {
    const err = new Error("Quiz version not found")
    err.status = 404
    throw err
  }

  return version
}

async function archiveQuiz(quizId, instructorId, expectedRevision) {
  if (!isValidObjectId(quizId)) {
    const err = new Error("Invalid quizId")
    err.status = 400
    throw err
  }

  const quiz = await requireQuizOwnership(quizId, instructorId)

  const storedRevision = quiz.draftRevision ?? 1
  if (storedRevision !== expectedRevision) {
    const err = new Error(
      `Draft revision conflict: expected ${expectedRevision} but current is ${storedRevision}`
    )
    err.status = 409
    throw err
  }

  if (quiz.status === "ARCHIVED") {
    return quiz
  }

  const conditionalFilter = {
    _id: new mongoose.Types.ObjectId(quizId),
    instructorId: new mongoose.Types.ObjectId(instructorId),
    status: { $ne: "ARCHIVED" },
    $or: [
      { draftRevision: expectedRevision },
      ...(expectedRevision === 1 ? [{ draftRevision: { $exists: false } }] : []),
    ],
  }

  const updated = await Quiz.findOneAndUpdate(
    conditionalFilter,
    {
      $set: {
        status: "ARCHIVED",
        archivedAt: new Date(),
      },
    },
    { returnDocument: "after", runValidators: true }
  ).lean()

  if (!updated) {
    const reloaded = await Quiz.findById(quizId).lean()
    if (reloaded && reloaded.status === "ARCHIVED") {
      const reloadedRev = reloaded.draftRevision ?? 1
      if (reloadedRev !== expectedRevision) {
        const err = new Error("Draft revision conflict during archive")
        err.status = 409
        throw err
      }
      return reloaded
    }
    const err = new Error("Draft revision conflict during archive")
    err.status = 409
    throw err
  }

  return updated
}

async function deleteDraftQuiz(quizId, instructorId, expectedRevision) {
  if (!isValidObjectId(quizId)) {
    const err = new Error("Invalid quizId")
    err.status = 400
    throw err
  }

  const session = await mongoose.startSession()
  let deletedQuiz = null

  try {
    await session.withTransaction(async () => {
      const quiz = await Quiz.findById(quizId).session(session).lean()
      if (!quiz) {
        const err = new Error("Quiz not found")
        err.status = 404
        throw err
      }

      if (quiz.instructorId.toString() !== instructorId.toString()) {
        const err = new Error("Quiz not found")
        err.status = 404
        throw err
      }

      await requireCourseOwnership(quiz.courseId, instructorId)

      if (
        quiz.status !== "DRAFT" ||
        quiz.currentPublishedVersionId ||
        quiz.publishedAt ||
        quiz.publishedDraftRevision
      ) {
        const err = new Error("Only never-published DRAFT quizzes can be deleted")
        err.status = 409
        throw err
      }

      const storedRevision = quiz.draftRevision ?? 1
      if (storedRevision !== expectedRevision) {
        const err = new Error(
          `Draft revision conflict: expected ${expectedRevision} but current is ${storedRevision}`
        )
        err.status = 409
        throw err
      }

      const [hasVersions, hasAttempts, hasCounters] = await Promise.all([
        QuizVersion.exists({ quizId }).session(session),
        QuizAttempt.exists({ quizId }).session(session),
        QuizAttemptCounter.exists({ quizId }).session(session),
      ])

      if (hasVersions || hasAttempts || hasCounters) {
        const err = new Error("Cannot delete quiz: historical versions, attempts, or counters exist")
        err.status = 409
        throw err
      }

      const deleted = await Quiz.findOneAndDelete(
        {
          _id: new mongoose.Types.ObjectId(quizId),
          instructorId: new mongoose.Types.ObjectId(instructorId),
          status: "DRAFT",
          currentPublishedVersionId: null,
          publishedAt: null,
          publishedDraftRevision: null,
          $or: [
            { draftRevision: expectedRevision },
            ...(expectedRevision === 1 ? [{ draftRevision: { $exists: false } }] : []),
          ],
        },
        { session }
      ).lean()

      if (!deleted) {
        const err = new Error("Deletion conflict or prohibited quiz state")
        err.status = 409
        throw err
      }

      deletedQuiz = deleted
    })
  } finally {
    session.endSession()
  }

  return deletedQuiz
}

module.exports = {
  createDraft,
  listQuizzes,
  getQuizDetails,
  updateDraft,
  previewDraft,
  publishQuiz,
  listQuizVersions,
  getQuizVersionDetails,
  archiveQuiz,
  deleteDraftQuiz,
}
