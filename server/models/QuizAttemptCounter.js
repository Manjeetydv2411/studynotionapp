const mongoose = require("mongoose")

const quizAttemptCounterSchema = new mongoose.Schema(
  {
    quizId: { type: mongoose.Schema.Types.ObjectId, ref: "Quiz", required: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    nextAttemptNumber: { type: Number, required: true, min: 1, validate: Number.isInteger, default: 1 },
    totalFinalizedAttempts: { type: Number, required: true, min: 0, validate: Number.isInteger, default: 0 },
  },
  { timestamps: true }
)

quizAttemptCounterSchema.pre("validate", function () {
  const consumedAttempts = this.nextAttemptNumber - 1

  if (this.totalFinalizedAttempts > consumedAttempts) {
    this.invalidate(
      "totalFinalizedAttempts",
      "totalFinalizedAttempts cannot exceed consumed attempts (nextAttemptNumber - 1)"
    )
  }
})

quizAttemptCounterSchema.index({ quizId: 1, studentId: 1 }, { unique: true })

module.exports = mongoose.models.QuizAttemptCounter || mongoose.model("QuizAttemptCounter", quizAttemptCounterSchema)
