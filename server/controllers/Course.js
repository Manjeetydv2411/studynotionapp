const Course = require("../models/Course")
const Category = require("../models/Category")
const Section = require("../models/Section")
const SubSection = require("../models/Subsection")
const User = require("../models/User")
const { uploadImageToCloudinary } = require("../utils/imageUploader")
const CourseProgress = require("../models/CourseProgress")
const { convertSecondsToDuration } = require("../utils/secToDuration")
const mongoose = require("mongoose")

// Function to create a new course
exports.createCourse = async (req, res) => {
  try {
    // Get user ID from request object
    const userId = req.user.id

    // Get all required fields from request body
    let {
      courseName,
      courseDescription,
      whatYouWillLearn,
      price,
      tag: _tag,
      category,
      status,
      instructions: _instructions,
    } = req.body

    console.log("COURSE STATUS FROM REQUEST:", status);

    // Get thumbnail image from request files
    const thumbnail = req.files.thumbnailImage

    // Convert the tag and instructions from stringified Array to Array
    const tag = JSON.parse(_tag)
    const instructions = JSON.parse(_instructions)

    console.log("tag", tag)
    console.log("instructions", instructions)

    // Check if any of the required fields are missing
    if (
      !courseName ||
      !courseDescription ||
      !whatYouWillLearn ||
      !price ||
      !tag.length ||
      !thumbnail ||
      !category ||
      !instructions.length
    ) {
      return res.status(400).json({
        success: false,
        message: "All Fields are Mandatory",
      })
    }


    if (!status) {
    status = "Draft";
}

status = status.trim();

  // Get the logged-in user
const userDetails = await User.findById(userId)

if (!userDetails) {
  return res.status(404).json({
    success: false,
    message: "User Details Not Found",
  })
}

// Admin or Instructor can create courses
if (
  userDetails.accountType !== "admin" &&
  userDetails.accountType !== "instructor"
) {
  return res.status(403).json({
    success: false,
    message: "Only Admin or Instructor can create courses",
  })
}

    // Check if the tag given is valid
    const categoryDetails = await Category.findById(category)
    if (!categoryDetails) {
      return res.status(404).json({
        success: false,
        message: "Category Details Not Found",
      })
    }
    // Upload the Thumbnail to Cloudinary
    const thumbnailImage = await uploadImageToCloudinary(
      thumbnail,
      process.env.FOLDER_NAME
    )
    console.log(thumbnailImage)
    // Create a new course with the given details
    const newCourse = await Course.create({
      courseName,
      courseDescription,
       instructor: userDetails._id,
      whatYouWillLearn: whatYouWillLearn,
      price,
      tag,
      category: categoryDetails._id,
      thumbnail: thumbnailImage.secure_url,
      status: status,
      instructions,
    })

    // Add the new course to the User Schema of the Instructor
    await User.findByIdAndUpdate(
      {
        _id: userDetails._id,
      },
      {
        $push: {
          courses: newCourse._id,
        },
      },
      { new: true }
    )
    // Add the new course to the Categories
    const categoryDetails2 = await Category.findByIdAndUpdate(
      { _id: category },
      {
        $push: {
          courses: newCourse._id,
        },
      },
      { new: true }
    )
    console.log("HEREEEEEEEE", categoryDetails2)
    // Return the new course and a success message
    res.status(200).json({
      success: true,
      data: newCourse,
      message: "Course Created Successfully",
    })
  } catch (error) {
    // Handle any errors that occur during the creation of the course
    console.error(error)
    res.status(500).json({
      success: false,
      message: "Failed to create course",
      error: error.message,
    })
  }
}
// Edit Course Details
exports.editCourse = async (req, res) => {
  try {
    const { courseId } = req.body
    const updates = req.body
    const course = await Course.findById(courseId)

    if (!course) {
      return res.status(404).json({ error: "Course not found" })
    }

    if (course.instructor.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to edit this course",
      })
    }

    // If Thumbnail Image is found, update it
    if (req.files) {
      console.log("thumbnail update")
      const thumbnail = req.files.thumbnailImage
      const thumbnailImage = await uploadImageToCloudinary(
        thumbnail,
        process.env.FOLDER_NAME
      )
      course.thumbnail = thumbnailImage.secure_url
    }

    // Update only the fields that are present in the request body
    for (const key in updates) {
      if (updates.hasOwnProperty(key)) {
        if (key === "tag" || key === "instructions") {
          course[key] = JSON.parse(updates[key])
        } else {
          course[key] = updates[key]
        }
      }
    }

    await course.save()

    const updatedCourse = await Course.findOne({
      _id: courseId,
    })
      .populate({
        path: "instructor",
        populate: {
          path: "additionalDetails",
        },
      })
      .populate("category")
      .populate("ratingAndReviews")
      .populate({
        path: "courseContent",
        populate: {
          path: "subSection",
        },
      })
      .exec()

    res.json({
      success: true,
      message: "Course updated successfully",
      data: updatedCourse,
    })
  } catch (error) {
    console.error(error)
    res.status(500).json({
      success: false,
      message: "Internal server error",
      error: error.message,
    })
  }
}
// Get Course List
exports.getAllCourses = async (req, res) => {
  try {
    const allCourses = await Course.find(
      { status: "Published" },
      {
        courseName: true,
        price: true,
        thumbnail: true,
        instructor: true,
        ratingAndReviews: true,
        studentsEnrolled: true,
      }
    )
      .populate("instructor")
      .exec()

    return res.status(200).json({
      success: true,
      data: allCourses,
    })
  } catch (error) {
    console.log(error)
    return res.status(404).json({
      success: false,
      message: `Can't Fetch Course Data`,
      error: error.message,
    })
  }
}

exports.getCourseDetails = async (req, res) => {
  try {
    const { courseId } = req.body

    console.log("GET COURSE DETAILS CALLED")
    console.log("COURSE ID:", courseId)

    const courseDetails = await Course.findById(courseId)

    if (!courseDetails) {
      return res.status(400).json({
        success: false,
        message: `Could not find course with id: ${courseId}`,
      })
    }

    console.log("1. COURSE FOUND")

    await courseDetails.populate("instructor")

    console.log("2. INSTRUCTOR POPULATED")

    await courseDetails.populate("category")

    console.log("3. CATEGORY POPULATED")

    await courseDetails.populate("ratingAndReviews")

    console.log("4. RATINGS POPULATED")

    await courseDetails.populate({
      path: "courseContent",
      populate: {
        path: "subSection",
        select: "-videoUrl",
      },
    })

    console.log("5. COURSE CONTENT POPULATED")

    return res.status(200).json({
      success: true,
      data: {
        courseDetails,
      },
    })
  } catch (error) {
    console.error("GET COURSE DETAILS ERROR:", error)

    return res.status(500).json({
      success: false,
      message: error.message,
    })
  }
}
exports.getFullCourseDetails = async (req, res) => {
  try {
    const { courseId } = req.body
    const userId = req.user.id
    const courseDetails = await Course.findOne({
      _id: courseId,
    })
      .populate({
        path: "instructor",
        populate: {
          path: "additionalDetails",
        },
      })
      .populate("category")
      .populate("ratingAndReviews")
      .populate({
        path: "courseContent",
        populate: {
          path: "subSection",
        },
      })
      .exec()

    let courseProgressCount = await CourseProgress.findOne({
      courseId: courseId,
      userId: userId,
    })

    console.log("courseProgressCount : ", courseProgressCount)

    if (!courseDetails) {
      return res.status(400).json({
        success: false,
        message: `Could not find course with id: ${courseId}`,
      })
    }

    let totalDurationInSeconds = 0
    courseDetails.courseContent.forEach((content) => {
      content.subSection.forEach((subSection) => {
        const timeDurationInSeconds = parseInt(subSection.timeDuration)
        totalDurationInSeconds += timeDurationInSeconds
      })
    })

    const totalDuration = convertSecondsToDuration(totalDurationInSeconds)

    return res.status(200).json({
      success: true,
      data: {
        courseDetails,
        totalDuration,
        completedVideos: courseProgressCount?.completedVideos
          ? courseProgressCount?.completedVideos
          : [],
      },
    })
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    })
  }
}

// Get a list of Course for a given Instructor
exports.getInstructorCourses = async (req, res) => {
  try {
    // Get the instructor ID from the authenticated user or request body
    const instructorId = req.user.id

    // Find all courses belonging to the instructor
    const instructorCourses = await Course.find({
      instructor: instructorId,
    }).sort({ createdAt: -1 })

    // Return the instructor's courses
    res.status(200).json({
      success: true,
      data: instructorCourses,
    })
  } catch (error) {
    console.error(error)
    res.status(500).json({
      success: false,
      message: "Failed to retrieve instructor courses",
      error: error.message,
    })
  }
}
// Delete the Course
exports.deleteCourse = async (req, res) => {
  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => {
      const { courseId } = req.body

      const course = await Course.findById(courseId).session(session)

      if (!course) {
        const err = new Error("Course not found")
        err.status = 404
        throw err
      }

      if (course.instructor.toString() !== req.user.id) {
        const err = new Error("You are not authorized to perform this action")
        err.status = 403
        throw err
      }

      const Quiz = require("../models/Quiz")
      const quizExists = await Quiz.exists({ courseId }).session(session)
      if (quizExists) {
        const err = new Error("Cannot delete course: associated quizzes exist")
        err.status = 409
        throw err
      }

      await Course.updateOne({ _id: courseId }, { $inc: { quizLifecycleRevision: 1 } }, { session })

      const studentsEnrolled = course.studentsEnrolled || []
      const progressDocs = await CourseProgress.find({ courseId: courseId }).select("_id userId").session(session)

      const progressByUser = {}
      for (const doc of progressDocs) {
        if (doc.userId) {
          progressByUser[doc.userId.toString()] = doc._id
        }
      }

      for (const studentId of studentsEnrolled) {
        const progressId = progressByUser[studentId.toString()]
        await User.findByIdAndUpdate(studentId, {
          $pull: {
            courses: courseId,
            ...(progressId ? { courseProgress: progressId } : {}),
          },
        }, { session })
      }

      await CourseProgress.deleteMany({ courseId: courseId }).session(session)

      const courseSections = course.courseContent || []

      for (const sectionId of courseSections) {
        const section = await Section.findById(sectionId).session(session)

        if (section) {
          const subSections = section.subSection || []

          for (const subSectionId of subSections) {
            await SubSection.findByIdAndDelete(subSectionId).session(session)
          }

          await Section.findByIdAndDelete(sectionId).session(session)
        }
      }

      await Course.findByIdAndDelete(courseId).session(session)

      result = {
        success: true,
        message: "Course deleted successfully",
      }
    })
    return res.status(200).json(result)
  } catch (error) {
    if (error.status === 409) {
      console.log("DELETE COURSE CONFLICT:", error.message)
    } else {
      console.error("DELETE COURSE ERROR:", error)
    }

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Server error",
      error: error.message,
    })
  } finally {
    session.endSession()
  }
}
