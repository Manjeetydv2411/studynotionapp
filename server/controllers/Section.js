const Section = require("../models/Section")
const Course = require("../models/Course")
const SubSection = require("../models/Subsection")
const mongoose = require("mongoose")

// Create Section
exports.createSection = async (req, res) => {
  try {
    const { sectionName, courseId } = req.body

    if (!sectionName || !courseId) {
      return res.status(400).json({
        success: false,
        message: "Missing properties",
      })
    }

    const newSection = await Section.create({
      sectionName,
    })

    const updateCourseDetails = await Course.findByIdAndUpdate(
      courseId,
      {
        $push: {
          courseContent: newSection._id,
        },
      },
      { new: true }
    )
      .populate({
        path: "courseContent",
        populate: {
          path: "subSection",
        },
      })
      .exec()

    return res.status(200).json({
      success: true,
      message: "Section created successfully",
      updateCourseDetails,
    })
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to create section",
      error: error.message,
    })
  }
}

// Update Section
exports.updateSection = async (req, res) => {
  try {
    const { sectionName, sectionId } = req.body

    if (!sectionName || !sectionId) {
      return res.status(400).json({
        success: false,
        message: "Missing properties",
      })
    }

    const section = await Section.findByIdAndUpdate(
      sectionId,
      { sectionName },
      { new: true }
    )

    return res.status(200).json({
      success: true,
      message: "Section updated",
    })
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to update section",
      error: error.message,
    })
  }
}

// Delete Section
exports.deleteSection = async (req, res) => {
  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => {
      const { sectionId } = req.body || req.params

      if (!sectionId) {
        const err = new Error("Section ID is required")
        err.status = 400
        throw err
      }

      const section = await Section.findById(sectionId).session(session)

      if (!section) {
        const err = new Error("Section not found")
        err.status = 404
        throw err
      }

      // Check if any quiz references this section
      const Quiz = require("../models/Quiz")
      const quizExists = await Quiz.exists({ sectionId }).session(session)
      if (quizExists) {
        const err = new Error("Cannot delete section: associated quizzes exist")
        err.status = 409
        throw err
      }

      const course = await Course.findOne({ courseContent: sectionId }).session(session)
      if (course) {
        await Course.updateOne({ _id: course._id }, { $inc: { quizLifecycleRevision: 1 } }, { session })
      }

      const subSections = section.subSection || []
      for (const subSectionId of subSections) {
        await SubSection.findByIdAndDelete(subSectionId).session(session)
      }

      await Section.findByIdAndDelete(sectionId).session(session)

      const updatedCourse = await Course.findOneAndUpdate(
        { courseContent: sectionId },
        {
          $pull: {
            courseContent: sectionId,
          },
        },
        { new: true, session }
      )
        .populate({
          path: "courseContent",
          populate: {
            path: "subSection",
          },
        })
        .exec()

      result = {
        success: true,
        message: "Section deleted successfully",
        updatedCourse,
      }
    })
    return res.status(200).json(result)
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Unable to delete section",
      error: error.message,
    })
  } finally {
    session.endSession()
  }
}
