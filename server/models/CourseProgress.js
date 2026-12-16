const mongoose = require("mongoose");

const courseProgressSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  courseId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Course",
    required: true,
  },
  completedVideos: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SubSection",
    },
  ],
  totalTimeSpent: {
    type: Number,
    default: 0,
  },
  lastAccessedLecture: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "SubSection",
  },
  lastAccessedAt: {
    type: Date,
  },
  completedAt: {
    type: Date,
  },
  lastPlaybackPositionSeconds: {
    type: Number,
    default: 0,
    min: 0,
  },
}, { timestamps: true });

// Compound unique index for userId and courseId
courseProgressSchema.index({ userId: 1, courseId: 1 }, { unique: true, partialFilterExpression: { userId: { $exists: true } } });

module.exports = mongoose.model("courseProgress", courseProgressSchema);
