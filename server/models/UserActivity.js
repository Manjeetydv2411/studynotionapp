const mongoose = require("mongoose");

const userActivitySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  activityDate: {
    type: Date,
    required: true,
  },
  totalLearningSeconds: {
    type: Number,
    default: 0,
  },
  completedLectureCount: {
    type: Number,
    default: 0,
  },
}, { timestamps: true });

// Compound unique index to prevent duplicate daily records per user
userActivitySchema.index({ userId: 1, activityDate: 1 }, { unique: true });

module.exports = mongoose.model("UserActivity", userActivitySchema);
