/**
 * Phase 1.1 — Database Verification Script
 *
 * Performs read-only checks:
 *   1. Confirms the target database name.
 *   2. Reports document counts for users, courses, courseProgress, useractivities.
 *   3. Verifies migration results:
 *      - No documents with legacy courseID field.
 *      - No CourseProgress documents missing userId.
 *      - No User documents with scalar (non-array) courses field.
 *      - No User documents with scalar (non-array) courseProgress field.
 *      - No duplicate (userId, courseId) progress pairs.
 *      - No orphaned courseProgress refs in User arrays.
 *      - totalTimeSpent present on all CourseProgress documents.
 *   4. Lists existing indexes on courseprogresses and useractivities.
 *   5. Smoke-tests enrollment integrity:
 *      - Every CourseProgress.userId references an existing User.
 *      - Every CourseProgress.courseId references an existing Course.
 *      - Every User.courseProgress ref resolves to an existing document.
 *      - Every User.courses ref resolves to an existing Course document.
 *      - Course.studentsEnrolled ↔ User.courses cross-check (sample).
 *
 * Usage:
 *   node server/scripts/verifyPhase1_1.js
 *
 * This script never writes to the database.
 */

"use strict"

require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") })
const mongoose = require("mongoose")

// ---------------------------------------------------------------------------
// Minimal strict-false models (independent of application model files)
// ---------------------------------------------------------------------------
function getModel(name, collection) {
  return (
    mongoose.models[name] ||
    mongoose.model(name, new mongoose.Schema({}, { strict: false }), collection)
  )
}

const CP   = getModel("_VCP",    "courseprogresses")
const User = getModel("_VUser",  "users")
const Course = getModel("_VCourse", "courses")
const UA   = getModel("_VUA",    "useractivities")

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const PASS = "  [ PASS ]"
const FAIL = "  [ FAIL ]"
const INFO = "  [ INFO ]"
const WARN = "  [ WARN ]"

function pass(msg) { console.log(PASS, msg) }
function fail(msg) { console.error(FAIL, msg) }
function info(msg) { console.log(INFO, msg) }
function warn(msg) { console.warn(WARN, msg) }
function section(title) { console.log(`\n--- ${title} ---`) }

let failures = 0
function check(condition, passMsg, failMsg) {
  if (condition) pass(passMsg)
  else { fail(failMsg); failures++ }
}

// ---------------------------------------------------------------------------
// 1. Database identity
// ---------------------------------------------------------------------------
async function checkDatabaseIdentity() {
  section("1. Database Identity")
  const admin = mongoose.connection.db.admin()
  const info2 = await admin.serverInfo().catch(() => null)
  const dbName = mongoose.connection.db.databaseName
  info(`Connected database : ${dbName}`)
  if (info2) info(`MongoDB server version: ${info2.version}`)
  // The database name is embedded in MONGODB_URL — no hardcoded name is assumed.
  // We simply confirm the connection resolves to a non-empty name.
  check(
    typeof dbName === "string" && dbName.length > 0,
    `Connected to database: "${dbName}"`,
    `Could not determine database name — verify MONGODB_URL in server/.env`
  )
  info(`MONGODB_URL points to database: "${dbName}" (verify this matches your intended StudyNotion database)`)
}

// ---------------------------------------------------------------------------
// 2. Collection document counts
// ---------------------------------------------------------------------------
async function checkDocumentCounts() {
  section("2. Document Counts")
  const userCount     = await User.countDocuments()
  const courseCount   = await Course.countDocuments()
  const cpCount       = await CP.countDocuments()
  const uaCount       = await UA.countDocuments()

  info(`users              : ${userCount}`)
  info(`courses            : ${courseCount}`)
  info(`courseprogresses   : ${cpCount}`)
  info(`useractivities     : ${uaCount}`)

  check(userCount   >= 0, "users collection is accessible",   "Could not read users collection")
  check(courseCount >= 0, "courses collection is accessible", "Could not read courses collection")
  check(cpCount     >= 0, "courseprogresses collection is accessible", "Could not read courseprogresses")
  check(uaCount     >= 0, "useractivities collection is accessible",   "Could not read useractivities")
}

// ---------------------------------------------------------------------------
// 3. Migration result verification
// ---------------------------------------------------------------------------
async function checkMigrationResults() {
  section("3. Migration Results")

  // 3a — No legacy courseID field remaining
  const legacyCount = await CP.countDocuments({ courseID: { $exists: true }, courseId: { $exists: false } })
  check(legacyCount === 0,
    "No CourseProgress documents with legacy courseID field",
    `${legacyCount} CourseProgress document(s) still use legacy courseID (rename not applied)`
  )

  // 3b — Conflicting courseID + courseId (should be zero per dry-run report)
  const conflictCount = await CP.countDocuments({ courseID: { $exists: true }, courseId: { $exists: true } })
  check(conflictCount === 0,
    "No CourseProgress documents with conflicting courseID + courseId",
    `${conflictCount} document(s) have BOTH courseID and courseId — manual resolution required`
  )

  // 3c — No CourseProgress missing userId
  const missingUserId = await CP.countDocuments({ userId: { $exists: false } })
  check(missingUserId === 0,
    "All CourseProgress documents have userId",
    `${missingUserId} CourseProgress document(s) are still missing userId`
  )

  // 3d — No User with scalar (non-array) courses field
  // $type 7 = objectId scalar; arrays are $type "array"
  const scalarCourses = await User.countDocuments({
    courses: { $exists: true, $not: { $type: "array" } },
  })
  check(scalarCourses === 0,
    "All User.courses fields are arrays",
    `${scalarCourses} User document(s) still have a scalar courses field`
  )

  // 3e — No User with scalar courseProgress field
  const scalarCP = await User.countDocuments({
    courseProgress: { $exists: true, $not: { $type: "array" } },
  })
  check(scalarCP === 0,
    "All User.courseProgress fields are arrays",
    `${scalarCP} User document(s) still have a scalar courseProgress field`
  )

  // 3f — No duplicate (userId, courseId) pairs
  const dupes = await CP.aggregate([
    { $match: { userId: { $exists: true }, courseId: { $exists: true } } },
    { $group: { _id: { userId: "$userId", courseId: "$courseId" }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
  ])
  check(dupes.length === 0,
    "No duplicate (userId, courseId) pairs in CourseProgress",
    `${dupes.length} duplicate pair(s) found — resolve before creating unique index`
  )

  // 3g — totalTimeSpent present on all CourseProgress documents
  const missingTTS = await CP.countDocuments({ totalTimeSpent: { $exists: false } })
  check(missingTTS === 0,
    "All CourseProgress documents have totalTimeSpent",
    `${missingTTS} document(s) are missing totalTimeSpent`
  )
}

// ---------------------------------------------------------------------------
// 4. Index inventory
// ---------------------------------------------------------------------------
async function checkIndexes() {
  section("4. Existing Index Inventory")

  const db = mongoose.connection.db

  async function listIndexes(collectionName) {
    try {
      const indexes = await db.collection(collectionName).indexes()
      info(`${collectionName} indexes (${indexes.length}):`)
      for (const idx of indexes) {
        const flags = [
          idx.unique ? "unique" : "",
          idx.sparse ? "sparse" : "",
          idx.partialFilterExpression ? "partial" : "",
        ].filter(Boolean).join(", ")
        info(`    ${JSON.stringify(idx.key)}${flags ? "  [" + flags + "]" : ""}  name="${idx.name}"`)
      }
      return indexes
    } catch (e) {
      warn(`Could not list indexes for ${collectionName}: ${e.message}`)
      return []
    }
  }

  const cpIndexes = await listIndexes("courseprogresses")
  const uaIndexes = await listIndexes("useractivities")

  const cpHasUnique = cpIndexes.some(
    (i) => i.unique && i.key && i.key.userId !== undefined && i.key.courseId !== undefined
  )
  const uaHasUnique = uaIndexes.some(
    (i) => i.unique && i.key && i.key.userId !== undefined && i.key.activityDate !== undefined
  )

  if (cpHasUnique) pass("CourseProgress compound unique index (userId, courseId) EXISTS")
  else warn("CourseProgress compound unique index (userId, courseId) does NOT exist yet — see Section 5")

  if (uaHasUnique) pass("UserActivity compound unique index (userId, activityDate) EXISTS")
  else warn("UserActivity compound unique index (userId, activityDate) does NOT exist yet — see Section 5")

  return { cpHasUnique, uaHasUnique }
}

// ---------------------------------------------------------------------------
// 5. Enrollment and progress integrity smoke test
// ---------------------------------------------------------------------------
async function smokeTestIntegrity() {
  section("5. Enrollment & Progress Integrity Smoke Test")

  // 5a — Every CourseProgress.userId points to a real User
  const allCP = await CP.find(
    { userId: { $exists: true } },
    { userId: 1, courseId: 1 }
  ).lean()

  const userIds   = [...new Set(allCP.map((d) => d.userId.toString()))]
  const courseIds = [...new Set(allCP.filter((d) => d.courseId).map((d) => d.courseId.toString()))]

  const existingUsers   = await User.find({ _id: { $in: userIds } }, { _id: 1 }).lean()
  const existingCourses = await Course.find({ _id: { $in: courseIds } }, { _id: 1 }).lean()

  const existingUserSet   = new Set(existingUsers.map((u) => u._id.toString()))
  const existingCourseSet = new Set(existingCourses.map((c) => c._id.toString()))

  const orphanedUserRefs   = userIds.filter((id) => !existingUserSet.has(id))
  const orphanedCourseRefs = courseIds.filter((id) => !existingCourseSet.has(id))

  check(orphanedUserRefs.length === 0,
    "All CourseProgress.userId references resolve to existing Users",
    `${orphanedUserRefs.length} CourseProgress document(s) reference non-existent Users: [${orphanedUserRefs.join(", ")}]`
  )
  check(orphanedCourseRefs.length === 0,
    "All CourseProgress.courseId references resolve to existing Courses",
    `${orphanedCourseRefs.length} CourseProgress document(s) reference non-existent Courses: [${orphanedCourseRefs.join(", ")}]`
  )

  // 5b — Every User.courseProgress ref resolves to a real document
  const usersWithCP = await User.find(
    { courseProgress: { $exists: true, $type: "array", $ne: [] } },
    { _id: 1, courseProgress: 1 }
  ).lean()

  let brokenCPRefs = 0
  for (const user of usersWithCP) {
    for (const ref of user.courseProgress) {
      const exists = await CP.exists({ _id: ref })
      if (!exists) {
        warn(`User ${user._id} has stale courseProgress ref: ${ref}`)
        brokenCPRefs++
      }
    }
  }
  check(brokenCPRefs === 0,
    "All User.courseProgress refs resolve to existing CourseProgress documents",
    `${brokenCPRefs} stale courseProgress ref(s) found in User documents`
  )

  // 5c — Every User.courses ref resolves to a real Course
  const usersWithCourses = await User.find(
    { courses: { $exists: true, $type: "array", $ne: [] } },
    { _id: 1, courses: 1 }
  ).lean()

  let brokenCourseRefs = 0
  for (const user of usersWithCourses) {
    for (const ref of user.courses) {
      const exists = await Course.exists({ _id: ref })
      if (!exists) {
        warn(`User ${user._id} has stale courses ref: ${ref}`)
        brokenCourseRefs++
      }
    }
  }
  check(brokenCourseRefs === 0,
    "All User.courses refs resolve to existing Course documents",
    `${brokenCourseRefs} stale courses ref(s) found in User documents`
  )

  // 5d — Cross-check: Course.studentsEnrolled ↔ User.courses (sample up to 10 courses)
  section("5d. Cross-check: Course.studentsEnrolled ↔ User.courses (sample)")
  const sampleCourses = await Course.find(
    { studentsEnrolled: { $exists: true, $not: { $size: 0 } } },
    { _id: 1, courseName: 1, studentsEnrolled: 1 }
  ).limit(10).lean()

  if (sampleCourses.length === 0) {
    info("No enrolled courses found to cross-check.")
  }

  for (const course of sampleCourses) {
    for (const studentId of course.studentsEnrolled) {
      const student = await User.findById(studentId, { _id: 1, courses: 1 }).lean()
      if (!student) {
        warn(`Course ${course._id} lists student ${studentId} who does not exist`)
        failures++
        continue
      }
      const enrolled = (student.courses || []).some(
        (c) => c.toString() === course._id.toString()
      )
      if (!enrolled) {
        warn(
          `Consistency gap: Course "${course.courseName}" (${course._id}) ` +
          `has student ${studentId} in studentsEnrolled but course is NOT in User.courses`
        )
        // Not counted as a hard failure — this is a pre-existing data gap
        // that the migration did not introduce and cannot safely auto-fix
      }
    }
  }
  if (sampleCourses.length > 0) {
    info(`Cross-check complete on ${sampleCourses.length} course(s).`)
  }
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
function printSummary(cpHasUnique, uaHasUnique) {
  section("Summary")
  if (failures === 0) {
    console.log("  All checks passed. Phase 1.1 database state is consistent.")
  } else {
    console.error(`  ${failures} check(s) failed. Review the FAIL lines above before proceeding.`)
  }

  if (!cpHasUnique || !uaHasUnique) {
    console.log("\n  Pending: Run createIndexes.js to create the required compound unique indexes.")
    console.log("  Command: node server/scripts/createIndexesPhase1_1.js")
  } else {
    console.log("\n  Both compound unique indexes are in place.")
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
async function main() {
  const uri = process.env.MONGODB_URL || process.env.MONGO_URI
  if (!uri) throw new Error("MONGODB_URL not set in server/.env")

  await mongoose.connect(uri)
  console.log("\n========================================")
  console.log("  Phase 1.1 — Database Verification")
  console.log("========================================")

  await checkDatabaseIdentity()
  await checkDocumentCounts()
  await checkMigrationResults()
  const { cpHasUnique, uaHasUnique } = await checkIndexes()
  await smokeTestIntegrity()
  printSummary(cpHasUnique, uaHasUnique)

  await mongoose.disconnect()
}

main().catch((err) => {
  console.error("Verification failed:", err)
  process.exit(1)
})
