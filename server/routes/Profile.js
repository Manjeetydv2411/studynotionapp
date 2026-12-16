const express = require("express")
const router = express.Router()
const { auth, isInstructor, isStudent } = require("../middlewares/auth")
const analytics = require("../controllers/learningAnalytics")
const { getLearningGoals, updateLearningGoals } = require("../controllers/learningGoals")
// console.log("AUTH:", typeof auth)
// console.log("IS INSTRUCTOR:", typeof isInstructor)
const {
  deleteAccount,
  updateProfile,
  getAllUserDetails,
  updateDisplayPicture,
  getEnrolledCourses,
  instructorDashboard,
} = require("../controllers/profile")

// ********************************************************************************************************
//                                      Profile routes
// ********************************************************************************************************
// Delet User Account
router.delete("/deleteProfile", auth, deleteAccount)
router.put("/updateProfile", auth, updateProfile)
router.get("/getUserDetails", auth, getAllUserDetails)
// Get Enrolled Courses
router.get("/getEnrolledCourses", auth, getEnrolledCourses)
router.put("/updateDisplayPicture", auth, updateDisplayPicture)
router.get("/instructorDashboard", auth, isInstructor, instructorDashboard)
router.get("/learning-goals", auth, getLearningGoals)
router.put("/learning-goals", auth, updateLearningGoals)
router.get("/learning-analytics/overview", auth, isStudent, analytics.overview)
router.get("/learning-analytics/activity", auth, isStudent, analytics.activity)
router.get("/learning-analytics/streaks", auth, isStudent, analytics.streaks)
router.get("/learning-analytics/goals", auth, isStudent, analytics.goals)
router.get("/learning-analytics/courses", auth, isStudent, analytics.courses)
router.get("/learning-analytics/continue", auth, isStudent, analytics.continueLearning)
router.get("/learning-analytics/recent", auth, isStudent, analytics.recent)

module.exports = router