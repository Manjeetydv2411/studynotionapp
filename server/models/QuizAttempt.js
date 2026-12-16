const mongoose = require("mongoose")

const ATTEMPT_STATUSES = ["IN_PROGRESS", "SUBMITTED", "EXPIRED"]
const RESULT_REASONS = ["ATTEMPT_SUBMITTED", "ALL_ATTEMPTS_EXHAUSTED", "INSTRUCTOR_REVIEW", "NOT_ALLOWED"]

const answerSnapshotSchema = new mongoose.Schema(
  {
    questionKey: { type: String, required: true, trim: true, maxlength: 50 },
    selectedOptionKeys: {
      type: [String],
      default: [],
      validate: {
        validator: function (keys) {
          if (!Array.isArray(keys) || keys.length > 6) return false
          return new Set(keys).size === keys.length && keys.every((k) => typeof k === "string" && k.trim().length > 0)
        },
        message: "Selected option keys must be unique, non-empty strings and not exceed 6 per question",
      },
    },
    markedForReview: { type: Boolean, default: false },
    lastClientSequence: { type: Number, default: 0, min: 0, validate: Number.isInteger },
    acceptedAt: { type: Date, default: Date.now },
  },
  { _id: false }
)

const evaluatedQuestionSchema = new mongoose.Schema(
  {
    questionKey: { type: String, required: true, trim: true, maxlength: 50 },
    selectedOptionKeys: { type: [String], default: [] },
    correct: { type: Boolean, required: true },
    earnedMarks: { type: Number, required: true, min: 0, validate: Number.isInteger },
    questionMarks: { type: Number, required: true, min: 0, validate: Number.isInteger },
  },
  { _id: false }
)

const quizAttemptSchema = new mongoose.Schema(
  {
    quizId: { type: mongoose.Schema.Types.ObjectId, ref: "Quiz", required: true },
    quizVersionId: { type: mongoose.Schema.Types.ObjectId, ref: "QuizVersion", required: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    courseId: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    attemptNumber: { type: Number, required: true, min: 1, validate: Number.isInteger },
    revisionNumber: { type: Number, default: 1, min: 0, validate: Number.isInteger },
    questionOrder: {
      type: [String],
      default: [],
      validate: {
        validator: function (order) {
          if (!Array.isArray(order) || order.length > 100) return false
          return new Set(order).size === order.length && order.every((k) => typeof k === "string" && k.trim().length > 0)
        },
        message: "questionOrder must contain up to 100 unique non-empty strings",
      },
    },
    optionOrder: {
      type: Map,
      of: [String],
      default: () => new Map(),
    },
    status: { type: String, enum: ATTEMPT_STATUSES, default: "IN_PROGRESS", index: true },
    startedAt: { type: Date, required: true },
    expiresAt: {
      type: Date,
      default: null,
      validate: {
        validator: function (v) {
          if (this.status === "EXPIRED" && !v) return false
          if (v && this.startedAt && v <= this.startedAt) return false
          return true
        },
        message: "expiresAt must be later than startedAt and is required for EXPIRED attempts",
      },
    },
    submittedAt: { type: Date, default: null },
    answers: {
      type: [answerSnapshotSchema],
      default: [],
      validate: {
        validator: function (answers) {
          if (!Array.isArray(answers) || answers.length > 100) return false
          const keys = answers.map((a) => a.questionKey)
          return new Set(keys).size === keys.length
        },
        message: "Answers must be unique per question and not exceed 100",
      },
    },
    totalMarks: { type: Number, required: true, min: 0, validate: Number.isInteger },
    earnedMarks: { type: Number, default: 0, min: 0, validate: Number.isInteger },
    percentage: { type: Number, default: 0, min: 0, max: 100 },
    passed: { type: Boolean, default: false },
    evaluatedQuestions: {
      type: [evaluatedQuestionSchema],
      default: [],
      validate: {
        validator: function (items) {
          if (!Array.isArray(items) || items.length > 100) return false
          const keys = items.map((i) => i.questionKey)
          if (new Set(keys).size !== keys.length) return false
          return items.every((q) => q.earnedMarks <= q.questionMarks)
        },
        message: "Evaluated questions cannot exceed 100, must have unique questionKeys, and earnedMarks cannot exceed questionMarks",
      },
    },
    evaluatedAt: { type: Date, default: null },
    correctAnswersRevealed: { type: Boolean, default: false },
    resultVisibilityReason: { type: String, enum: RESULT_REASONS, default: "NOT_ALLOWED" },
  },
  { timestamps: true }
)

quizAttemptSchema.pre("validate", function () {
  if (this.status !== "IN_PROGRESS") {
    if (!this.submittedAt || !this.evaluatedAt) {
      throw new Error("Submitted or expired attempts require both submittedAt and evaluatedAt")
    }
    if (this.submittedAt < this.startedAt || this.evaluatedAt < this.startedAt) {
      throw new Error("Terminal timestamps cannot be earlier than startedAt")
    }
    if (this.evaluatedAt < this.submittedAt) {
      throw new Error("evaluatedAt cannot precede submittedAt")
    }
  } else {
    if (this.submittedAt || this.evaluatedAt) {
      throw new Error("In-progress attempts cannot have submittedAt or evaluatedAt timestamps")
    }
  }
  if (this.earnedMarks > this.totalMarks) {
    throw new Error("earnedMarks cannot exceed totalMarks")
  }
  const sumEvaluatedMarks = (this.evaluatedQuestions || []).reduce((sum, q) => sum + (q.earnedMarks || 0), 0)
  if (this.evaluatedQuestions.length > 0 && sumEvaluatedMarks !== this.earnedMarks) {
    throw new Error("earnedMarks must equal the sum of evaluatedQuestions earnedMarks")
  }
})

quizAttemptSchema.index({ quizId: 1, studentId: 1, attemptNumber: 1 }, { unique: true })
quizAttemptSchema.index(
  { quizId: 1, studentId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: "IN_PROGRESS" },
  }
)
quizAttemptSchema.index({ studentId: 1, courseId: 1, submittedAt: -1 })
quizAttemptSchema.index({ quizId: 1, status: 1 })
quizAttemptSchema.index({ status: 1, expiresAt: 1 })

module.exports = mongoose.models.QuizAttempt || mongoose.model("QuizAttempt", quizAttemptSchema)
