"use strict"

/**
 * quizController.js
 *
 * HTTP layer for instructor quiz draft management, publishing, archiving, and safe deletion.
 * Handles request parsing, input validation, response shaping, and error mapping.
 * Delegates all business logic to quizService.js.
 */

const {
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
} = require("../services/quizService")
const { parseExpectedRevision, CREATE_ALLOWLIST, DRAFT_UPDATE_ALLOWLIST } = require("../utils/quizValidation")

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function handleError(res, err) {
  const status = err.status || 500
  const message =
    status === 500 ? "An unexpected error occurred" : err.message || "An error occurred"

  if (err.name === "ValidationError") {
    const messages = Object.values(err.errors || {}).map((e) => e.message)
    return res.status(400).json({ success: false, message: messages.join("; ") || err.message })
  }

  return res.status(status).json({ success: false, message })
}

// ---------------------------------------------------------------------------
// POST /api/v1/quiz  — Create quiz draft
// ---------------------------------------------------------------------------
exports.createDraft = async (req, res) => {
  try {
    const instructorId = req.user.id

    const prohibited = Object.keys(req.body).filter((k) => !CREATE_ALLOWLIST.has(k))
    if (prohibited.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Prohibited or unknown fields: ${prohibited.join(", ")}`,
      })
    }

    const { courseId, associationType, sectionId, subsectionId, title } = req.body

    if (!courseId || !associationType || !title) {
      return res.status(400).json({
        success: false,
        message: "courseId, associationType, and title are required",
      })
    }

    if (!["COURSE", "SECTION", "LECTURE"].includes(associationType)) {
      return res.status(400).json({
        success: false,
        message: "associationType must be COURSE, SECTION, or LECTURE",
      })
    }

    const quiz = await createDraft({
      instructorId,
      courseId,
      associationType,
      sectionId: sectionId || null,
      subsectionId: subsectionId || null,
      title,
    })

    return res.status(201).json({ success: true, data: quiz })
  } catch (err) {
    return handleError(res, err)
  }
}

// ---------------------------------------------------------------------------
// GET /api/v1/quiz  — List instructor quizzes
// ---------------------------------------------------------------------------
exports.listInstructorQuizzes = async (req, res) => {
  try {
    const instructorId = req.user.id
    const { courseId, status, associationType, page, limit } = req.query

    const VALID_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"]
    if (status && !VALID_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `status filter must be one of: ${VALID_STATUSES.join(", ")}`,
      })
    }

    const VALID_TYPES = ["COURSE", "SECTION", "LECTURE"]
    if (associationType && !VALID_TYPES.includes(associationType)) {
      return res.status(400).json({
        success: false,
        message: `associationType filter must be one of: ${VALID_TYPES.join(", ")}`,
      })
    }

    const result = await listQuizzes({
      instructorId,
      courseId,
      status,
      associationType,
      page,
      limit,
    })

    return res.status(200).json({ success: true, ...result })
  } catch (err) {
    return handleError(res, err)
  }
}

// ---------------------------------------------------------------------------
// GET /api/v1/quiz/:quizId  — Get quiz details
// ---------------------------------------------------------------------------
exports.getQuizDetails = async (req, res) => {
  try {
    const instructorId = req.user.id
    const { quizId } = req.params

    const quiz = await getQuizDetails(quizId, instructorId)
    return res.status(200).json({ success: true, data: quiz })
  } catch (err) {
    return handleError(res, err)
  }
}

// ---------------------------------------------------------------------------
// PATCH /api/v1/quiz/:quizId/draft  — Update quiz draft
// ---------------------------------------------------------------------------
exports.updateDraft = async (req, res) => {
  try {
    const instructorId = req.user.id
    const { quizId } = req.params

    let expectedRevision
    try {
      expectedRevision = parseExpectedRevision(req.headers["x-expected-draft-revision"])
    } catch (parseErr) {
      return res.status(400).json({ success: false, message: parseErr.message })
    }

    const prohibited = Object.keys(req.body).filter((k) => !DRAFT_UPDATE_ALLOWLIST.has(k))
    if (prohibited.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Prohibited or unknown fields: ${prohibited.join(", ")}`,
      })
    }

    const updated = await updateDraft(quizId, instructorId, req.body, expectedRevision)
    return res.status(200).json({ success: true, data: updated })
  } catch (err) {
    return handleError(res, err)
  }
}

// ---------------------------------------------------------------------------
// GET /api/v1/quiz/:quizId/preview  — Preview quiz draft
// ---------------------------------------------------------------------------
exports.previewDraft = async (req, res) => {
  try {
    const instructorId = req.user.id
    const { quizId } = req.params

    const preview = await previewDraft(quizId, instructorId)
    return res.status(200).json({ success: true, data: preview })
  } catch (err) {
    return handleError(res, err)
  }
}

// ---------------------------------------------------------------------------
// POST /api/v1/quiz/:quizId/publish  — Publish quiz draft
// ---------------------------------------------------------------------------
exports.publishQuiz = async (req, res) => {
  try {
    const instructorId = req.user.id
    const { quizId } = req.params

    let expectedRevision
    try {
      expectedRevision = parseExpectedRevision(req.headers["x-expected-draft-revision"])
    } catch (parseErr) {
      return res.status(400).json({ success: false, message: parseErr.message })
    }

    if (req.body && Object.keys(req.body).length > 0) {
      return res.status(400).json({
        success: false,
        message: "Publishing does not accept request body fields",
      })
    }

    const version = await publishQuiz(quizId, instructorId, expectedRevision)
    return res.status(200).json({ success: true, data: version })
  } catch (err) {
    return handleError(res, err)
  }
}

// ---------------------------------------------------------------------------
// GET /api/v1/quiz/:quizId/versions  — List quiz versions
// ---------------------------------------------------------------------------
exports.listQuizVersions = async (req, res) => {
  try {
    const instructorId = req.user.id
    const { quizId } = req.params
    const { page, limit } = req.query

    const result = await listQuizVersions(quizId, instructorId, page, limit)
    return res.status(200).json({ success: true, ...result })
  } catch (err) {
    return handleError(res, err)
  }
}

// ---------------------------------------------------------------------------
// GET /api/v1/quiz/:quizId/versions/:versionId  — Get individual quiz version snapshot
// ---------------------------------------------------------------------------
exports.getQuizVersionDetails = async (req, res) => {
  try {
    const instructorId = req.user.id
    const { quizId, versionId } = req.params

    const version = await getQuizVersionDetails(quizId, versionId, instructorId)
    return res.status(200).json({ success: true, data: version })
  } catch (err) {
    return handleError(res, err)
  }
}

// ---------------------------------------------------------------------------
// PATCH /api/v1/quiz/:quizId/archive  — Archive quiz
// ---------------------------------------------------------------------------
exports.archiveQuiz = async (req, res) => {
  try {
    const instructorId = req.user.id
    const { quizId } = req.params

    let expectedRevision
    try {
      expectedRevision = parseExpectedRevision(req.headers["x-expected-draft-revision"])
    } catch (parseErr) {
      return res.status(400).json({ success: false, message: parseErr.message })
    }

    if (req.body && Object.keys(req.body).length > 0) {
      return res.status(400).json({
        success: false,
        message: "Archiving does not accept request body fields",
      })
    }

    const archived = await archiveQuiz(quizId, instructorId, expectedRevision)
    return res.status(200).json({ success: true, data: archived })
  } catch (err) {
    return handleError(res, err)
  }
}

// ---------------------------------------------------------------------------
// DELETE /api/v1/quiz/:quizId  — Safe draft deletion
// ---------------------------------------------------------------------------
exports.deleteQuizDraft = async (req, res) => {
  try {
    const instructorId = req.user.id
    const { quizId } = req.params

    let expectedRevision
    try {
      expectedRevision = parseExpectedRevision(req.headers["x-expected-draft-revision"])
    } catch (parseErr) {
      return res.status(400).json({ success: false, message: parseErr.message })
    }

    if (req.body && Object.keys(req.body).length > 0) {
      return res.status(400).json({
        success: false,
        message: "Deletion does not accept request body fields",
      })
    }

    const deleted = await deleteDraftQuiz(quizId, instructorId, expectedRevision)
    return res.status(200).json({ success: true, message: "Quiz draft deleted successfully", data: deleted })
  } catch (err) {
    return handleError(res, err)
  }
}
