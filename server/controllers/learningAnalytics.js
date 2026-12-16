const analytics = require("../services/learningAnalytics")
function numberParam(value, fallback, max) { const parsed = Number(value ?? fallback); return Number.isInteger(parsed) && parsed > 0 && parsed <= max ? parsed : null }
function wrap(handler) { return async (req, res) => { try { const data = await handler(req); if (data === null) return res.status(404).json({ success: false, message: "User not found" }); return res.status(200).json({ success: true, data }) } catch (error) { const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500 ? error.status : 500; return res.status(status).json({ success: false, message: status === 500 ? "Unable to load learning analytics" : error.message }) } } }
exports.overview = wrap((req) => analytics.overview(req.user.id))
exports.activity = wrap((req) => { const range = numberParam(req.query.range, 7, 90); if (!range || ![7, 30, 90].includes(range)) throw Object.assign(new Error("range must be 7, 30, or 90"), { status: 400 }); return analytics.activity(req.user.id, range) })
exports.streaks = wrap((req) => analytics.streaks(req.user.id))
exports.goals = wrap((req) => analytics.goals(req.user.id))
exports.courses = wrap((req) => analytics.courses(req.user.id))
exports.continueLearning = wrap((req) => { const limit = numberParam(req.query.limit, 10, 50); if (!limit) throw Object.assign(new Error("limit must be between 1 and 50"), { status: 400 }); return analytics.continueLearning(req.user.id, limit) })
exports.recent = wrap((req) => { const limit = numberParam(req.query.limit, 10, 50); if (!limit) throw Object.assign(new Error("limit must be between 1 and 50"), { status: 400 }); return analytics.recent(req.user.id, limit) })
