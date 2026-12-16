const Profile = require("../models/Profile")
const User = require("../models/User")

const LIMITS = { dailyGoalMinutes: 1440, weeklyGoalMinutes: 10080 }

function validateGoal(name, value) {
  if (!Number.isInteger(value) || value < 0 || value > LIMITS[name]) {
    const error = new Error(`${name} must be an integer between 0 and ${LIMITS[name]}`)
    error.status = 400
    throw error
  }
}

exports.getLearningGoals = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("additionalDetails").populate("additionalDetails")
    if (!user) return res.status(404).json({ success: false, message: "User not found" })
    const goals = user.additionalDetails?.learningGoals || { dailyGoalMinutes: 0, weeklyGoalMinutes: 0 }
    return res.status(200).json({ success: true, data: goals })
  } catch (error) { return res.status(500).json({ success: false, message: error.message }) }
}

exports.updateLearningGoals = async (req, res) => {
  try {
    const { dailyGoalMinutes, weeklyGoalMinutes } = req.body
    if (dailyGoalMinutes !== undefined) validateGoal("dailyGoalMinutes", dailyGoalMinutes)
    if (weeklyGoalMinutes !== undefined) validateGoal("weeklyGoalMinutes", weeklyGoalMinutes)
    const user = await User.findById(req.user.id).select("additionalDetails")
    if (!user) return res.status(404).json({ success: false, message: "User not found" })
    const update = {}
    if (dailyGoalMinutes !== undefined) update["learningGoals.dailyGoalMinutes"] = dailyGoalMinutes
    if (weeklyGoalMinutes !== undefined) update["learningGoals.weeklyGoalMinutes"] = weeklyGoalMinutes
    const profile = await Profile.findByIdAndUpdate(user.additionalDetails, { $set: update }, { returnDocument: "after", runValidators: true })
    return res.status(200).json({ success: true, data: profile.learningGoals || { dailyGoalMinutes: 0, weeklyGoalMinutes: 0 } })
  } catch (error) { return res.status(error.status || 500).json({ success: false, message: error.message }) }
}
