const mongoose = require("mongoose")

const ASSOCIATION_TYPES = ["COURSE", "SECTION", "LECTURE"]
const QUIZ_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"]
const QUESTION_TYPES = ["SINGLE_CHOICE", "MULTIPLE_CHOICE", "TRUE_FALSE"]

const optionSchema = new mongoose.Schema(
  {
    optionKey: { type: String, required: true, trim: true, maxlength: 50 },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { _id: false }
)

const questionSchema = new mongoose.Schema(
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
    marks: { type: Number, required: true, min: 1, max: 1000, validate: Number.isInteger, default: 1 },
    explanation: { type: String, trim: true, maxlength: 5000, default: "" },
    position: { type: Number, required: true, min: 0, validate: Number.isInteger },
  },
  { _id: false }
)

const draftQuizSettingsSchema = new mongoose.Schema(
  {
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
      type: [questionSchema],
      default: [],
      validate: {
        validator: function (questions) {
          if (!Array.isArray(questions)) return false
          if (questions.length > 100) return false
          const keys = questions.map((q) => q.questionKey)
          const positions = questions.map((q) => q.position)
          return new Set(keys).size === keys.length && new Set(positions).size === positions.length
        },
        message: "Draft questions must not exceed 100, and questionKeys and positions must be unique",
      },
    },
  },
  { _id: false }
)

const quizSchema = new mongoose.Schema(
  {
    courseId: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    instructorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    associationType: { type: String, enum: ASSOCIATION_TYPES, required: true },
    sectionId: { type: mongoose.Schema.Types.ObjectId, ref: "Section", default: null },
    subsectionId: { type: mongoose.Schema.Types.ObjectId, ref: "SubSection", default: null },
    status: { type: String, enum: QUIZ_STATUSES, default: "DRAFT", index: true },
    draft: { type: draftQuizSettingsSchema, default: () => ({}) },
    currentPublishedVersionId: { type: mongoose.Schema.Types.ObjectId, ref: "QuizVersion", default: null },
    publishedAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null },
    publishedDraftRevision: {
      type: Number,
      default: null,
      min: 1,
      validate: {
        validator: (v) => v === null || Number.isInteger(v),
        message: "publishedDraftRevision must be a positive integer or null"
      }
    },
    draftRevision: {
      type: Number,
      default: 1,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "draftRevision must be a positive integer"
      }
    },
  },
  { timestamps: true }
)

quizSchema.pre("validate", function () {
  const hasSection = Boolean(this.sectionId)
  const hasSubsection = Boolean(this.subsectionId)
  const valid =
    (this.associationType === "COURSE" && !hasSection && !hasSubsection) ||
    (this.associationType === "SECTION" && hasSection && !hasSubsection) ||
    (this.associationType === "LECTURE" && hasSection && hasSubsection)
  if (!valid) throw new Error("Quiz association fields do not match associationType")
  if (this.status === "PUBLISHED" && !this.currentPublishedVersionId) {
    throw new Error("Published quizzes require currentPublishedVersionId")
  }
  if (this.status === "ARCHIVED" && !this.archivedAt) {
    throw new Error("Archived quizzes require archivedAt")
  }
  if (this.draft) {
    if (this.draft.unlimitedAttempts && this.draft.maxAttempts !== null && this.draft.maxAttempts !== undefined) {
      throw new Error("maxAttempts must be null when unlimitedAttempts is true")
    }
    if (!this.draft.unlimitedAttempts && (this.draft.maxAttempts === null || this.draft.maxAttempts === undefined)) {
      throw new Error("maxAttempts must be specified when unlimitedAttempts is false")
    }
  }
})

quizSchema.index({ courseId: 1, associationType: 1, status: 1 })
quizSchema.index({ instructorId: 1, status: 1, updatedAt: -1 })
quizSchema.index({ courseId: 1, sectionId: 1, subsectionId: 1, status: 1 })

module.exports = mongoose.models.Quiz || mongoose.model("Quiz", quizSchema)
