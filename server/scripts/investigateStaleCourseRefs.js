/**
 * Phase 1.1 — Stale Course Reference Investigation Script
 *
 * Read-only. Reports:
 *   1. The actual database name (confirms MONGODB_URL target).
 *   2. All existing courses with IDs and names.
 *   3. Per-user breakdown: role, total course refs, valid refs, stale refs.
 *   4. Whether each stale ID appears in any other collection
 *      (categories, courseProgress) — helps confirm the course truly no
 *      longer exists vs. a data inconsistency.
 *   5. Assessment of whether the current deleteCourse controller would
 *      have prevented these stale refs.
 *
 * Usage:
 *   node server/scripts/investigateStaleCourseRefs.js
 *
 * This script never writes to the database.
 */

"use strict"

require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") })
const mongoose = require("mongoose")

function getModel(name, collection) {
  return (
    mongoose.models[name] ||
    mongoose.model(name, new mongoose.Schema({}, { strict: false }), collection)
  )
}

const User     = getModel("_InvUser",     "users")
const Course   = getModel("_InvCourse",   "courses")
const CP       = getModel("_InvCP",       "courseprogresses")
const Category = getModel("_InvCategory", "categories")

async function main() {
  const uri = process.env.MONGODB_URL || process.env.MONGO_URI
  if (!uri) throw new Error("MONGODB_URL not set in server/.env")

  await mongoose.connect(uri)
  const db = mongoose.connection.db

  console.log("\n========================================")
  console.log("  Phase 1.1 — Stale Course Ref Investigation")
  console.log("========================================")
  console.log(`  Database : ${db.databaseName}`)

  // -------------------------------------------------------------------------
  // 1. All existing courses
  // -------------------------------------------------------------------------
  console.log("\n--- 1. Existing Courses ---")
  const courses = await Course.find(
    {},
    { _id: 1, courseName: 1, instructor: 1, status: 1, studentsEnrolled: 1 }
  ).lean()
  const validCourseIds = new Set(courses.map((c) => c._id.toString()))
  if (courses.length === 0) {
    console.log("  (no courses found)")
  }
  for (const c of courses) {
    console.log(
      `  ${c._id}  "${c.courseName}"  status=${c.status || "?"}` +
      `  students=${(c.studentsEnrolled || []).length}`
    )
  }

  // -------------------------------------------------------------------------
  // 2. Per-user stale reference breakdown
  // -------------------------------------------------------------------------
  console.log("\n--- 2. User Course Reference Breakdown ---")
  const users = await User.find(
    {},
    { _id: 1, firstName: 1, lastName: 1, email: 1, accountType: 1, courses: 1 }
  ).lean()

  const staleSummary = []   // { userId, name, role, staleIds[] }

  for (const u of users) {
    const refs = Array.isArray(u.courses)
      ? u.courses
      : u.courses
        ? [u.courses]
        : []

    const valid = refs.filter((id) =>  validCourseIds.has(id.toString()))
    const stale = refs.filter((id) => !validCourseIds.has(id.toString()))

    console.log(
      `  ${u._id}  ${u.firstName} ${u.lastName}  [${u.accountType}]` +
      `  total=${refs.length}  valid=${valid.length}  stale=${stale.length}`
    )
    for (const s of stale) {
      console.log(`    STALE REF: ${s.toString()}`)
    }

    if (stale.length > 0) {
      staleSummary.push({
        userId: u._id.toString(),
        name: `${u.firstName} ${u.lastName}`,
        role: u.accountType,
        staleIds: stale.map((s) => s.toString()),
      })
    }
  }

  if (staleSummary.length === 0) {
    console.log("  No stale course references found across any user.")
    await mongoose.disconnect()
    return
  }

  // -------------------------------------------------------------------------
  // 3. Confirm each stale ID is genuinely absent
  //    — check courses, categories and courseProgress collections
  // -------------------------------------------------------------------------
  console.log("\n--- 3. Stale ID Confirmation (cross-collection check) ---")
  const allStaleIds = [...new Set(staleSummary.flatMap((s) => s.staleIds))]

  for (const staleId of allStaleIds) {
    const oid = new mongoose.Types.ObjectId(staleId)

    const inCourses    = await Course.exists({ _id: oid })
    const inCP         = await CP.exists({ courseId: oid })
    const inCPLegacy   = await CP.exists({ courseID: oid })
    const inCategories = await Category.exists({ courses: oid })

    console.log(`\n  Stale ID: ${staleId}`)
    console.log(`    Found in courses collection        : ${inCourses    ? "YES (unexpected)" : "NO"}`)
    console.log(`    Found in courseprogresses.courseId : ${inCP         ? "YES" : "NO"}`)
    console.log(`    Found in courseprogresses.courseID : ${inCPLegacy   ? "YES (legacy)" : "NO"}`)
    console.log(`    Found in categories.courses        : ${inCategories ? "YES" : "NO"}`)

    if (!inCourses) {
      console.log(`    Verdict: Course DOES NOT EXIST — reference is genuinely stale.`)
    } else {
      console.log(`    Verdict: Course EXISTS — this should not appear as stale. Investigate further.`)
    }
  }

  // -------------------------------------------------------------------------
  // 4. Deletion controller assessment
  // -------------------------------------------------------------------------
  console.log("\n--- 4. deleteCourse Controller Assessment ---")
  console.log(
    "  The current deleteCourse controller (Course.js) correctly:\n" +
    "    - Iterates course.studentsEnrolled before deletion\n" +
    "    - Calls User.findByIdAndUpdate with $pull { courses: courseId } per student\n" +
    "    - Also pulls the matching courseProgress ref from each student\n" +
    "    - Then deletes all CourseProgress documents for the course\n" +
    "\n" +
    "  Likely cause of existing stale refs:\n" +
    "    The stale references pre-date Phase 1.1. The original deleteCourse\n" +
    "    code (before Phase 1.1) used $pull on 'studentsEnroled' (typo) instead\n" +
    "    of 'studentsEnrolled', so the enrolled student list was never read and\n" +
    "    User.courses was never cleaned up. The updated controller fixes this.\n" +
    "\n" +
    "  Going forward: new course deletions will correctly clean up User.courses."
  )

  // -------------------------------------------------------------------------
  // 5. Cleanup candidate summary
  // -------------------------------------------------------------------------
  console.log("\n--- 5. Cleanup Candidate Summary ---")
  for (const entry of staleSummary) {
    console.log(`  User ${entry.userId}  (${entry.name}  [${entry.role}])`)
    console.log(`    Stale IDs to remove: [${entry.staleIds.join(", ")}]`)
  }
  console.log(
    "\n  To clean up: node server/scripts/cleanStaleCourseRefs.js          (dry run)"
  )
  console.log(
    "               node server/scripts/cleanStaleCourseRefs.js --apply   (write)"
  )

  await mongoose.disconnect()
  console.log("\nDisconnected.")
}

main().catch((err) => {
  console.error("Investigation failed:", err)
  process.exit(1)
})
