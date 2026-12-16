import React from "react"
import { MdErrorOutline, MdRefresh } from "react-icons/md"

export default function AnalyticsError({ message = "Something went wrong", onRetry }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 rounded-xl bg-richblack-800 border border-richblack-700 p-10 text-center">
      <MdErrorOutline className="text-5xl text-pink-300" />
      <div>
        <p className="text-lg font-semibold text-richblack-5">Failed to load analytics</p>
        <p className="mt-1 text-sm text-richblack-300">{message}</p>
      </div>
      {onRetry && (
        <button
          onClick={onRetry}
          className="flex items-center gap-2 rounded-lg bg-yellow-50 px-4 py-2 text-sm font-semibold text-richblack-900 transition hover:bg-yellow-25"
        >
          <MdRefresh className="text-lg" />
          Retry
        </button>
      )}
    </div>
  )
}
