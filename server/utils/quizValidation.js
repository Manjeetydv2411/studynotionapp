"use strict"

const mongoose = require("mongoose")

/**
 * Returns true if the value is a valid MongoDB ObjectId string.
 */
function isValidObjectId(value) {
  return mongoose.Types.ObjectId.isValid(value) && String(new mongoose.Types.ObjectId(value)) === String(value)
}

/**
 * Parses and strictly validates x-expected-draft-revision.
 * Returns the integer or throws an Error with a human-readable message.
 *
 * Rules:
 *  - Must be present.
 *  - Must parse as a base-10 integer with no fractional or exponent notation.
 *  - Must be a positive safe integer (>= 1 and <= Number.MAX_SAFE_INTEGER).
 */
function parseExpectedRevision(headerValue) {
  if (headerValue === undefined || headerValue === null || headerValue === "") {
    throw Object.assign(new Error("x-expected-draft-revision header is required"), { status: 400 })
  }
  const str = String(headerValue).trim()
  // Reject anything that isn't a plain sequence of digits (no sign, no dot, no e)
  if (!/^\d+$/.test(str)) {
    throw Object.assign(
      new Error("x-expected-draft-revision must be a positive integer"),
      { status: 400 }
    )
  }
  const n = Number(str)
  if (!Number.isSafeInteger(n) || n < 1) {
    throw Object.assign(
      new Error("x-expected-draft-revision must be a positive safe integer"),
      { status: 400 }
    )
  }
  return n
}

/**
 * Validates that association fields are consistent with associationType.
 * Returns { valid: true } or { valid: false, message: string }.
 */
function validateAssociationFields(associationType, sectionId, subsectionId) {
  const hasSection = Boolean(sectionId)
  const hasSubsection = Boolean(subsectionId)

  if (associationType === "COURSE") {
    if (hasSection || hasSubsection) {
      return { valid: false, message: "COURSE association must not include sectionId or subsectionId" }
    }
  } else if (associationType === "SECTION") {
    if (!hasSection) {
      return { valid: false, message: "SECTION association requires sectionId" }
    }
    if (hasSubsection) {
      return { valid: false, message: "SECTION association must not include subsectionId" }
    }
  } else if (associationType === "LECTURE") {
    if (!hasSection) {
      return { valid: false, message: "LECTURE association requires sectionId" }
    }
    if (!hasSubsection) {
      return { valid: false, message: "LECTURE association requires subsectionId" }
    }
  } else {
    return { valid: false, message: `Invalid associationType: ${associationType}` }
  }

  return { valid: true }
}

/**
 * Returns a canonical deep-equality string for draft settings so that
 * no-op detection can compare the incoming payload against the stored draft.
 *
 * Fields included: all editable draft fields that may appear in an update request.
 * Questions are sorted by questionKey so order differences do not create false positives.
 */
function canonicalizeDraft(draft) {
  if (!draft) return ""

  const questions = Array.isArray(draft.questions)
    ? [...draft.questions]
        .sort((a, b) => (a.questionKey < b.questionKey ? -1 : 1))
        .map((q) => ({
          questionKey: q.questionKey,
          prompt: q.prompt,
          type: q.type,
          options: [...(q.options || [])].sort((a, b) => (a.optionKey < b.optionKey ? -1 : 1)),
          correctOptionKeys: [...(q.correctOptionKeys || [])].sort(),
          marks: q.marks,
          explanation: q.explanation ?? "",
          position: q.position,
        }))
    : undefined

  const normalized = {
    title: draft.title ?? undefined,
    instructions: draft.instructions ?? "",
    passingPercentage: draft.passingPercentage ?? undefined,
    durationSeconds: draft.durationSeconds ?? undefined,
    maxAttempts: draft.maxAttempts ?? undefined,
    unlimitedAttempts: draft.unlimitedAttempts ?? undefined,
    randomizeQuestions: draft.randomizeQuestions ?? undefined,
    randomizeOptions: draft.randomizeOptions ?? undefined,
    showExplanationsAfterSubmission: draft.showExplanationsAfterSubmission ?? undefined,
    revealCorrectAnswersAfterAttemptsExhausted: draft.revealCorrectAnswersAfterAttemptsExhausted ?? undefined,
    ...(questions !== undefined ? { questions } : {}),
  }

  return JSON.stringify(normalized)
}

/**
 * Checks whether a quiz draft satisfies all requirements for publishing.
 * Returns { ready: boolean, issues: string[] }.
 *
 * This is used by the preview endpoint and will also gate the publish endpoint
 * in Phase 2.2.3.
 */
function validateDraftReadiness(draft) {
  const issues = []

  if (!draft) {
    issues.push("Draft is missing")
    return { ready: false, issues }
  }

  if (!draft.title || !draft.title.trim()) {
    issues.push("Draft title is required")
  }

  const questions = draft.questions || []

  if (questions.length === 0) {
    issues.push("Draft must have at least one question")
  }

  if (questions.length > 100) {
    issues.push("Draft must not exceed 100 questions")
  }

  const questionKeys = questions.map((q) => q.questionKey)
  if (new Set(questionKeys).size !== questionKeys.length) {
    issues.push("Draft question keys must be unique")
  }

  const positions = questions.map((q) => q.position)
  if (new Set(positions).size !== positions.length) {
    issues.push("Draft question positions must be unique")
  }

  for (const q of questions) {
    if (!q.questionKey || !q.prompt || !q.type) {
      issues.push(`Question ${q.questionKey || "(unknown)"} is missing required fields`)
    }
  }

  if (!draft.unlimitedAttempts && (draft.maxAttempts === null || draft.maxAttempts === undefined)) {
    issues.push("maxAttempts is required when unlimitedAttempts is false")
  }

  if (draft.unlimitedAttempts && draft.maxAttempts != null) {
    issues.push("maxAttempts must be null when unlimitedAttempts is true")
  }

  return { ready: issues.length === 0, issues }
}

/**
 * Calculates total marks from a questions array.
 * Returns 0 for empty or missing arrays.
 */
function calculateTotalMarks(questions) {
  if (!Array.isArray(questions)) return 0
  return questions.reduce((sum, q) => sum + (Number.isFinite(q.marks) ? q.marks : 0), 0)
}

/**
 * Allowlist of fields permitted in a draft update request body.
 * Any key not in this set must be rejected.
 */
const DRAFT_UPDATE_ALLOWLIST = new Set([
  "title",
  "instructions",
  "passingPercentage",
  "durationSeconds",
  "maxAttempts",
  "unlimitedAttempts",
  "randomizeQuestions",
  "randomizeOptions",
  "showExplanationsAfterSubmission",
  "revealCorrectAnswersAfterAttemptsExhausted",
  "questions",
])

/**
 * Allowlist of fields permitted in a create-quiz request body.
 */
const CREATE_ALLOWLIST = new Set([
  "courseId",
  "associationType",
  "sectionId",
  "subsectionId",
  "title",
])

module.exports = {
  isValidObjectId,
  parseExpectedRevision,
  validateAssociationFields,
  canonicalizeDraft,
  validateDraftReadiness,
  calculateTotalMarks,
  DRAFT_UPDATE_ALLOWLIST,
  CREATE_ALLOWLIST,
}
