import { useState, useEffect } from "react"
import { useSelector } from "react-redux"
import { updateLearningGoals } from "../../../../services/operations/analyticsAPI"
import { MdClose } from "react-icons/md"

// const clamp = (val, min, max) => Math.min(max, Math.max(min, val))

export default function EditGoalsModal({ goals, onClose, onSuccess }) {
  const { token } = useSelector((state) => state.auth)

  const [daily, setDaily] = useState("")
  const [weekly, setWeekly] = useState("")
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)

  useEffect(() => {
    if (goals) {
      setDaily(String(goals.daily?.goalMinutes ?? 0))
      setWeekly(String(goals.weekly?.goalMinutes ?? 0))
    }
  }, [goals])

  const validate = () => {
    const errs = {}
    const d = Number(daily)
    const w = Number(weekly)

    if (!Number.isInteger(d) || daily.trim() === "" || isNaN(d)) {
      errs.daily = "Must be a whole number."
    } else if (d < 0 || d > 1440) {
      errs.daily = "Must be between 0 and 1440 minutes."
    }

    if (!Number.isInteger(w) || weekly.trim() === "" || isNaN(w)) {
      errs.weekly = "Must be a whole number."
    } else if (w < 0 || w > 10080) {
      errs.weekly = "Must be between 0 and 10080 minutes."
    }

    return errs
  }

  const handleSave = async () => {
    const errs = validate()
    if (Object.keys(errs).length) {
      setErrors(errs)
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      await updateLearningGoals(token, {
        dailyGoalMinutes: Number(daily),
        weeklyGoalMinutes: Number(weekly),
      })
      onSuccess()
      onClose()
    } catch (err) {
      setSaveError(err?.response?.data?.message || err?.message || "Failed to save goals. Please try again.")
    } finally {
      setSaving(false)
    }
  }

  const handleOverlayClick = (e) => {
    if (e.target === e.currentTarget) onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-richblack-900/80 backdrop-blur-sm px-4"
      onClick={handleOverlayClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-goals-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-richblack-800 border border-richblack-700 p-6 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <h2 id="edit-goals-title" className="text-lg font-semibold text-richblack-5">
            Edit Learning Goals
          </h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-richblack-300 hover:bg-richblack-700 hover:text-richblack-5 transition-colors"
            aria-label="Close modal"
          >
            <MdClose className="text-xl" />
          </button>
        </div>

        <p className="mb-5 text-sm text-richblack-300">
          Set daily and weekly learning targets in minutes. Enter 0 to disable a goal.
        </p>

        {/* Daily Goal */}
        <div className="mb-4">
          <label htmlFor="daily-goal" className="block text-sm font-medium text-richblack-200 mb-1">
            Daily Goal (minutes)
          </label>
          <input
            id="daily-goal"
            type="number"
            min="0"
            max="1440"
            step="1"
            value={daily}
            onChange={(e) => {
              setDaily(e.target.value)
              setErrors((prev) => ({ ...prev, daily: undefined }))
            }}
            className={`w-full rounded-lg bg-richblack-700 border ${
              errors.daily ? "border-pink-300" : "border-richblack-600"
            } px-4 py-2.5 text-richblack-5 focus:outline-none focus:border-yellow-50 transition-colors`}
            placeholder="e.g. 30"
          />
          {errors.daily && <p className="mt-1 text-xs text-pink-300">{errors.daily}</p>}
          <p className="mt-1 text-xs text-richblack-400">Range: 0–1440 min (0 = not set)</p>
        </div>

        {/* Weekly Goal */}
        <div className="mb-5">
          <label htmlFor="weekly-goal" className="block text-sm font-medium text-richblack-200 mb-1">
            Weekly Goal (minutes)
          </label>
          <input
            id="weekly-goal"
            type="number"
            min="0"
            max="10080"
            step="1"
            value={weekly}
            onChange={(e) => {
              setWeekly(e.target.value)
              setErrors((prev) => ({ ...prev, weekly: undefined }))
            }}
            className={`w-full rounded-lg bg-richblack-700 border ${
              errors.weekly ? "border-pink-300" : "border-richblack-600"
            } px-4 py-2.5 text-richblack-5 focus:outline-none focus:border-yellow-50 transition-colors`}
            placeholder="e.g. 180"
          />
          {errors.weekly && <p className="mt-1 text-xs text-pink-300">{errors.weekly}</p>}
          <p className="mt-1 text-xs text-richblack-400">Range: 0–10080 min (0 = not set)</p>
        </div>

        {/* API error */}
        {saveError && (
          <div className="mb-4 rounded-lg bg-pink-900/40 border border-pink-500/40 px-4 py-2.5">
            <p className="text-sm text-pink-300">{saveError}</p>
          </div>
        )}

        {/* Actions */}
        <div className="flex justify-end gap-3">
          <button
            onClick={onClose}
            disabled={saving}
            className="rounded-lg bg-richblack-700 px-4 py-2 text-sm font-medium text-richblack-200 hover:bg-richblack-600 transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="rounded-lg bg-yellow-50 px-5 py-2 text-sm font-semibold text-richblack-900 hover:bg-yellow-25 transition-colors disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save Goals"}
          </button>
        </div>
      </div>
    </div>
  )
}
