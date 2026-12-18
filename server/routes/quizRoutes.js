const express = require("express")
const router = express.Router()
const { auth, isInstructor } = require("../middlewares/auth")
const {
  createDraft,
  listInstructorQuizzes,
  getQuizDetails,
  updateDraft,
  previewDraft,
  publishQuiz,
  listQuizVersions,
  getQuizVersionDetails,
  archiveQuiz,
  deleteQuizDraft,
} = require("../controllers/quizController")

router.post("/", auth, isInstructor, createDraft)
router.get("/", auth, isInstructor, listInstructorQuizzes)
router.get("/:quizId", auth, isInstructor, getQuizDetails)
router.patch("/:quizId/draft", auth, isInstructor, updateDraft)
router.get("/:quizId/preview", auth, isInstructor, previewDraft)
router.post("/:quizId/publish", auth, isInstructor, publishQuiz)
router.get("/:quizId/versions", auth, isInstructor, listQuizVersions)
router.get("/:quizId/versions/:versionId", auth, isInstructor, getQuizVersionDetails)
router.patch("/:quizId/archive", auth, isInstructor, archiveQuiz)
router.delete("/:quizId", auth, isInstructor, deleteQuizDraft)

module.exports = router
