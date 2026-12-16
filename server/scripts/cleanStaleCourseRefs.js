/**
 * Phase 1.1 — Stale Course Reference Cleanup Script
 *
 * Removes confirmed stale course IDs from User.courses arrays.
 * A course ID is stale when it exists in a User.courses array but the
 * corresponding Course document no longer exists in the database.
 *
 * Safety rules:
 *   - Never deletes User, Course, or CourseProgress documents.
 *   - Only removes IDs that are confirmed absent from the courses collection.
 *   - Preserves all valid (resolvable) course references.
 *   - Skips any ID that appears in the courses collection (double-checks live).
 *   - Idempotent: re-running after a full apply produces no further changes.
 *   - Dry run performs zero writes (structurally enforced via write() helper).
 *
 * Usage:
 *   # Dry run (default — inspect only, no writes):
 *   node server/scripts/cleanStaleCourseRefs.js
 *
 *   # Apply (requires explicit flag — only run after approval):
 *   node server/scripts/cleanStaleCourseRefs.js --apply
 */

"use strict"

require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") })
const mongoose = require("mongoose")

const DRY_RUN = !process.argv.includes("--apply")

function getModel(name, collection) {
  return (
    mongoose.models[name] ||
    mongoose.model(name, new mongoose.Schema({}, { strict: false }), collection)
  )
}

const User   = getModel("_ClUser",   "users")
const Course = getModel("_ClCourse", "courses")

// All writes routed through this — structurally prevents any write in dry-run
async function write(description, fn) {
  if (DRY_RUN) {
    console.log(`  [DRY RUN — skipped] ${description}`)
    return null
  }
  return fn()
}

async function main() {
  const uri = process.env.MONGODB_URL || process.env.MONGO_URI
  if (!uri) throw new Error("MONGODB_URL not set in server/.env")

  await mongoose.connect(uri)
  const db = mongoose.connection.db

  console.log("\n========================================")
  console.log("  Phase 1.1 — Stale Course Ref Cleanup")
  console.log("========================================")
  console.log(`  Database : ${db.databaseName}`)
  console.log(`  Mode     : ${DRY_RUN ? "DRY RUN (no writes)" : "APPLY (writes enabled)"}`)

  // -------------------------------------------------------------------------
  // 1. Build the set of valid course IDs (live check at runtime)
  // -------------------------------------------------------------------------
  const courses = await Course.find({}, { _id: 1 }).lean()
  const validCourseIds = new Set(courses.map((c) => c._id.toString()))
  console.log(`\n  Valid courses in database: ${validCourseIds.size}`)

  // -------------------------------------------------------------------------
  // 2. Find all users with at least one course reference
  // -------------------------------------------------------------------------
  const users = await User.find(
    { courses: { $exists: true } },
    { _id: 1, firstName: 1, lastName: 1, accountType: 1, courses: 1 }
  ).lean()

  let totalStaleRemoved = 0
  let usersAffected = 0

  for (const user of users) {
    const refs = Array.isArray(user.courses)
      ? user.courses
      : user.courses
        ? [user.courses]
        : []

    if (refs.length === 0) continue

    // Live re-check each ref individually — do not rely on the initial Set alone
    const validRefs = []
    const staleRefs = []

    for (const ref of refs) {
      const idStr = ref.toString()
      if (validCourseIds.has(idStr)) {
        // Already known valid — skip the extra DB call
        validRefs.push(ref)
      } else {
        // Double-check live against the database before marking stale
        const stillExists = await Course.exists({ _id: ref })
        if (stillExists) {
          validRefs.push(ref)
        } else {
          staleRefs.push(ref)
        }
      }
    }

    if (staleRefs.length === 0) continue

    console.log(
      `\n  User ${user._id}  (${user.firstName} ${user.lastName}  [${user.accountType}])`
    )
    console.log(`    Current refs  : ${refs.length}`)
    console.log(`    Valid refs    : ${validRefs.length}`)
    console.log(`    Stale refs    : ${staleRefs.length}`)
    console.log(`    Stale IDs     : [${staleRefs.map((s) => s.toString()).join(", ")}]`)

    await write(
      `Set User ${user._id} courses to [${validRefs.map((v) => v.toString()).join(", ")}]`,
      () =>
        User.updateOne(
          { _id: user._id },
          { $set: { courses: validRefs } }
        )
    )

    totalStaleRemoved += staleRefs.length
    usersAffected++
  }

  // -------------------------------------------------------------------------
  // 3. Summary
  // -------------------------------------------------------------------------
  console.log("\n--- Summary ---")
  console.log(`  Users affected         : ${usersAffected}`)
  console.log(`  Stale refs removed     : ${DRY_RUN ? "(would remove) " : ""}${totalStaleRemoved}`)
  console.log(`  Mode                   : ${DRY_RUN ? "DRY RUN — no writes made" : "APPLY — changes written"}`)

  if (DRY_RUN && totalStaleRemoved > 0) {
    console.log(
      "\n  To apply: node server/scripts/cleanStaleCourseRefs.js --apply"
    )
  } else if (!DRY_RUN && totalStaleRemoved > 0) {
    console.log(
      "\n  Re-run verify to confirm: node server/scripts/verifyPhase1_1.js"
    )
  } else if (totalStaleRemoved === 0) {
    console.log("\n  No stale references found — nothing to clean up.")
  }

  await mongoose.disconnect()
  console.log("Disconnected.\n")
}

main().catch((err) => {
  console.error("Cleanup failed:", err)
  process.exit(1)
})
