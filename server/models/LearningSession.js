const mongoose = require("mongoose")

const learningSessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  courseId: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
  subsectionId: { type: mongoose.Schema.Types.ObjectId, ref: "SubSection", required: true },
  status: { type: String, enum: ["active", "paused", "ended", "expired"], default: "active" },
  startedAt: { type: Date, required: true },
  lastHeartbeatAt: { type: Date, required: true },
  pausedAt: Date,
  endedAt: Date,
  expiresAt: { type: Date, required: true },
  lastClientSequence: { type: Number, default: 0, min: 0 },
  lastPlaybackPositionSeconds: { type: Number, default: 0, min: 0 },
  totalSessionSeconds: { type: Number, default: 0, min: 0 },
}, { timestamps: true })

// One time-accruing session per student across all courses and lectures.
learningSessionSchema.index(
  { userId: 1 },
  { unique: true, partialFilterExpression: { status: "active" }, name: "one_active_session_per_user" }
)
learningSessionSchema.index({ userId: 1, status: 1, lastHeartbeatAt: 1 })

module.exports = mongoose.model("LearningSession", learningSessionSchema)
