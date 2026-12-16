import React from "react"

// Skeleton shimmer pulse block
const Pulse = ({ className = "" }) => (
  <div className={`animate-pulse rounded bg-richblack-700 ${className}`} />
)

// A single stat card skeleton
const StatCardSkeleton = () => (
  <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-5 flex flex-col gap-3">
    <Pulse className="h-4 w-24" />
    <Pulse className="h-8 w-16" />
    <Pulse className="h-3 w-20" />
  </div>
)

// Section header skeleton
const SectionHeaderSkeleton = () => (
  <div className="flex items-center justify-between mb-4">
    <Pulse className="h-6 w-40" />
    <Pulse className="h-8 w-24 rounded-lg" />
  </div>
)

// Chart skeleton
const ChartSkeleton = () => (
  <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-5">
    <SectionHeaderSkeleton />
    <div className="flex gap-2 mb-4">
      <Pulse className="h-8 w-16 rounded-lg" />
      <Pulse className="h-8 w-16 rounded-lg" />
      <Pulse className="h-8 w-16 rounded-lg" />
    </div>
    <Pulse className="h-56 w-full rounded-lg" />
  </div>
)

// Card row skeleton (streaks / goals)
const InsightCardSkeleton = () => (
  <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-5 flex flex-col gap-4">
    <Pulse className="h-5 w-32" />
    <div className="grid grid-cols-2 gap-3">
      <Pulse className="h-16 rounded-lg" />
      <Pulse className="h-16 rounded-lg" />
    </div>
    <Pulse className="h-4 w-48" />
  </div>
)

// Course card skeleton
const CourseCardSkeleton = () => (
  <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-4 flex gap-4 items-center">
    <Pulse className="h-16 w-24 rounded-lg flex-shrink-0" />
    <div className="flex flex-col gap-2 flex-1">
      <Pulse className="h-4 w-3/4" />
      <Pulse className="h-3 w-1/2" />
      <Pulse className="h-2 w-full rounded-full" />
    </div>
  </div>
)

export default function AnalyticsSkeleton() {
  return (
    <div className="flex flex-col gap-6 animate-pulse-once">
      {/* Page header */}
      <div className="flex items-center justify-between">
        <Pulse className="h-8 w-56" />
        <Pulse className="h-9 w-24 rounded-lg" />
      </div>

      {/* Overview stat cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <StatCardSkeleton key={i} />
        ))}
      </div>

      {/* Activity chart */}
      <ChartSkeleton />

      {/* Streaks & Goals row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <InsightCardSkeleton />
        <InsightCardSkeleton />
      </div>

      {/* Continue Learning */}
      <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-5">
        <SectionHeaderSkeleton />
        <div className="flex flex-col gap-3">
          {Array.from({ length: 2 }).map((_, i) => (
            <CourseCardSkeleton key={i} />
          ))}
        </div>
      </div>

      {/* Course Analytics */}
      <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-5">
        <SectionHeaderSkeleton />
        <div className="flex flex-col gap-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <CourseCardSkeleton key={i} />
          ))}
        </div>
      </div>
    </div>
  )
}
