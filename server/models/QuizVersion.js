const mongoose = require("mongoose")

const QUESTION_TYPES = ["SINGLE_CHOICE", "MULTIPLE_CHOICE", "TRUE_FALSE"]

const optionSchema = new mongoose.Schema(
  {
    optionKey: { type: String, required: true, trim: true, maxlength: 50 },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { _id: false }
)

const questionSnapshotSchema = new mongoose.Schema(
  {
    questionKey: { type: String, required: true, trim: true, maxlength: 50 },
    prompt: { type: String, required: true, trim: true, maxlength: 10000 },
    type: { type: String, enum: QUESTION_TYPES, required: true },
    options: {
      type: [optionSchema],
      required: true,
      validate: {
        validator: function (options) {
          if (!Array.isArray(options) || options.length < 2 || options.length > 6) return false
          const keys = options.map((opt) => opt.optionKey)
          return new Set(keys).size === keys.length && keys.every((k) => typeof k === "string" && k.trim().length > 0)
        },
        message: "A question must have between 2 and 6 unique non-empty option keys",
      },
    },
    correctOptionKeys: {
      type: [String],
      required: true,
      validate: {
        validator: function (keys) {
          if (!Array.isArray(keys) || keys.length === 0) return false
          const optionKeys = new Set(this.options?.map((o) => o.optionKey) || [])
          if (!keys.every((k) => optionKeys.has(k)) || new Set(keys).size !== keys.length) return false
          if (this.type === "SINGLE_CHOICE" && keys.length !== 1) return false
          if (this.type === "TRUE_FALSE") {
            if (keys.length !== 1) return false
            const validTrueFalseKeys = new Set(["true", "false"])
            const hasValidKeys = this.options.every((o) => validTrueFalseKeys.has(o.optionKey))
            if (!hasValidKeys || this.options.length !== 2) return false
          }
          if (this.type === "MULTIPLE_CHOICE" && keys.length < 1) return false
          return true
        },
        message: "Invalid correct option keys for question type",
      },
    },
    marks: { type: Number, required: true, min: 1, max: 1000, validate: Number.isInteger },
    explanation: { type: String, trim: true, maxlength: 5000, default: "" },
    position: { type: Number, required: true, min: 0, validate: Number.isInteger },
  },
  { _id: false }
)

const quizVersionSchema = new mongoose.Schema(
  {
    quizId: { type: mongoose.Schema.Types.ObjectId, ref: "Quiz", required: true },
    versionNumber: { type: Number, required: true, min: 1, validate: Number.isInteger },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    instructions: { type: String, trim: true, maxlength: 5000, default: "" },
    passingPercentage: { type: Number, required: true, min: 0, max: 100, default: 50 },
    durationSeconds: { type: Number, required: true, min: 0, max: 86400, validate: Number.isInteger, default: 0 },
    maxAttempts: { type: Number, default: 2, min: 1, max: 100, validate: (v) => v === null || Number.isInteger(v) },
    unlimitedAttempts: { type: Boolean, default: false },
    randomizeQuestions: { type: Boolean, default: false },
    randomizeOptions: { type: Boolean, default: false },
    showExplanationsAfterSubmission: { type: Boolean, default: true },
    revealCorrectAnswersAfterAttemptsExhausted: { type: Boolean, default: true },
    questions: {
      type: [questionSnapshotSchema],
      required: true,
      validate: {
        validator: function (questions) {
          if (!Array.isArray(questions) || questions.length < 1 || questions.length > 100) return false
          const keys = questions.map((q) => q.questionKey)
          const positions = questions.map((q) => q.position)
          return new Set(keys).size === keys.length && new Set(positions).size === positions.length
        },
        message: "Quiz version must contain between 1 and 100 unique questions and unique positions",
      },
    },
    totalMarks: { type: Number, required: true, min: 1, validate: Number.isInteger },
    publishedAt: { type: Date, required: true },
    publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    immutable: { type: Boolean, default: true, immutable: true },
  },
  { timestamps: true }
)

quizVersionSchema.pre("validate", function () {
  if (
    this.unlimitedAttempts &&
    this.maxAttempts !== null &&
    this.maxAttempts !== undefined
  ) {
    this.invalidate(
      "maxAttempts",
      "maxAttempts must be null when unlimitedAttempts is true"
    )
  }

  if (
    !this.unlimitedAttempts &&
    (this.maxAttempts === null || this.maxAttempts === undefined)
  ) {
    this.invalidate(
      "maxAttempts",
      "maxAttempts must be specified when unlimitedAttempts is false"
    )
  }

  const computedTotal = (this.questions || []).reduce(
    (sum, q) => sum + (q.marks || 0),
    0
  )

  if (this.totalMarks !== computedTotal) {
    this.invalidate(
      "totalMarks",
      `totalMarks (${this.totalMarks}) must equal the sum of question marks (${computedTotal})`
    )
  }
})

// Mongoose 9 compatible immutability protection
function preventMutation() {
  const err = new Error("Published QuizVersion documents are strictly immutable and cannot be modified or deleted.")
  err.status = 403
  throw err
}

quizVersionSchema.pre(["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "findOneAndReplace", "deleteOne", "deleteMany", "findOneAndDelete"], preventMutation)
quizVersionSchema.pre("deleteOne", { document: true, query: false }, preventMutation)

quizVersionSchema.pre("save", function () {
  if (!this.isNew) {
    const err = new Error("Existing published QuizVersion documents cannot be modified.")
    err.status = 403
    throw err
  }
})

quizVersionSchema.index({ quizId: 1, versionNumber: 1 }, { unique: true })
quizVersionSchema.index({ quizId: 1, publishedAt: -1 })

module.exports = mongoose.models.QuizVersion || mongoose.model("QuizVersion", quizVersionSchema)
