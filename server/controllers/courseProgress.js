const mongoose = require("mongoose")
const SubSection = require("../models/Subsection")
const CourseProgress = require("../models/CourseProgress")
const Course = require("../models/Course")
const User = require("../models/User")
const UserActivity = require("../models/UserActivity")

exports.updateCourseProgress = async (req, res) => {
  const { courseId, subsectionId } = req.body
  const userId = req.user.id
  const session = await mongoose.startSession()
  try {
    if (!courseId || !subsectionId) return res.status(400).json({ error: "courseId and subsectionId are required" })
    await session.withTransaction(async () => {
      const user = await User.findById(userId).select("courses").session(session)
      if (!user) throw Object.assign(new Error("User not found"), { status: 404 })
      if (!(user.courses || []).some((id) => id.toString() === courseId.toString())) throw Object.assign(new Error("You are not enrolled in this course"), { status: 403 })
      const course = await Course.findById(courseId).select("courseContent").populate({ path: "courseContent", select: "subSection" }).session(session)
      if (!course) throw Object.assign(new Error("Course not found"), { status: 404 })
      const lectureIds = course.courseContent.flatMap((section) => section.subSection.map((id) => id.toString()))
      if (!lectureIds.includes(subsectionId.toString())) throw Object.assign(new Error("Subsection does not belong to this course"), { status: 400 })
      const progress = await CourseProgress.findOne({ userId, courseId }).session(session)
      if (!progress) throw Object.assign(new Error("Course progress not found"), { status: 404 })
      const wasCompleted = progress.completedVideos.some((id) => id.toString() === subsectionId.toString())
      const validCompleted = progress.completedVideos.filter((id) => lectureIds.includes(id.toString()))
      const nextCompleted = wasCompleted ? validCompleted : [...validCompleted, new mongoose.Types.ObjectId(subsectionId)]
      const completedAt = lectureIds.length > 0 && lectureIds.every((id) => nextCompleted.some((completed) => completed.toString() === id)) ? new Date() : null
      await CourseProgress.updateOne({ _id: progress._id, userId, courseId }, { $set: { completedVideos: nextCompleted, lastAccessedLecture: subsectionId, lastAccessedAt: new Date(), ...(completedAt ? { completedAt } : {}) } }, { session })
      if (!wasCompleted) await UserActivity.findOneAndUpdate({ userId, activityDate: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate())) }, { $setOnInsert: { userId, activityDate: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate())) }, $inc: { completedLectureCount: 1 } }, { upsert: true, returnDocument: "after", session })
    })
    return res.status(200).json({ message: "Course progress updated" })
  } catch (error) { return res.status(error.status || 500).json({ error: error.message || "Internal server error" }) }
  finally { await session.endSession() }
}
