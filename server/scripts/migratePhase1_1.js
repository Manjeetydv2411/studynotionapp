/**
 * Migration Script — Phase 1.1: Data Modeling
 *
 * Usage:
 *   # Dry run (default — no writes, no index creation):
 *   node server/scripts/migratePhase1_1.js
 *
 *   # Apply changes (requires explicit flag):
 *   node server/scripts/migratePhase1_1.js --apply
 *
 * Steps performed:
 *   1.  Detect documents that have BOTH courseID and courseId (conflict report).
 *   2.  Rename legacy courseID → courseId where courseId is absent.
 *   3.  Backfill missing userId via reverse User lookup.
 *       - Reports ambiguous ownership (multiple Users → same progress doc).
 *       - Reports orphans (no User references the doc).
 *   4.  Convert scalar User.courses ObjectId → array.
 *   5.  Deduplicate User.courses array entries.
 *   6.  Convert scalar User.courseProgress ObjectId → array.
 *   7.  Deduplicate User.courseProgress array entries.
 *   8.  Remove stale courseProgress refs from User arrays (pointing to deleted docs).
 *   9.  Report duplicate (userId, courseId) progress pairs without resolving them.
 *   10. Backfill totalTimeSpent = 0 where missing.
 *   11. Index safety check — report only, never create indexes.
 *
 * Idempotency:
 *   Every step queries current state before writing. Re-running after a partial
 *   or full apply is safe and produces no additional changes.
 *
 * What this script does NOT do:
 *   - Delete any CourseProgress document.
 *   - Fabricate historical watch durations or completedVideos.
 *   - Silently overwrite fields that already hold valid data.
 *   - Create or drop any database index.
 *   - Perform any write in dry-run mode.
 *
 * Time-zone strategy for UserActivity (reference):
 *   activityDate is stored as midnight UTC of the calendar day on which the
 *   activity occurred: new Date(Date.UTC(year, month, day)).
 *   All writes must normalise to UTC midnight before inserting to satisfy the
 *   compound unique index on { userId, activityDate }.
 */

"use strict"

require("dotenv").config()
const mongoose = require("mongoose")

// ---------------------------------------------------------------------------
// Mode flag — only --apply enables writes
// ---------------------------------------------------------------------------

const DRY_RUN = !process.argv.includes("--apply")

// ---------------------------------------------------------------------------
// Minimal strict-false schemas so this script works independently of the
// application models, even if those files change between runs.
// ---------------------------------------------------------------------------

function getModel(name, collection) {
  return (
    mongoose.models[name] ||
    mongoose.model(name, new mongoose.Schema({}, { strict: false }), collection)
  )
}

// Use collection names MongoDB actually creates for these models.
const CourseProgress = getModel("_MigCourseProgress", "courseprogresses")
const User           = getModel("_MigUser",           "users")

// ---------------------------------------------------------------------------
// Logging helpers
// ---------------------------------------------------------------------------

function log(msg)  { console.log(msg) }
function info(msg) { console.log("  [INFO]", msg) }
function warn(msg) { console.warn("  [WARN]", msg) }
function ok(msg)   { console.log("  [ OK ]", msg) }

// ---------------------------------------------------------------------------
// Guard: every write must go through this so dry-run is structurally enforced
// ---------------------------------------------------------------------------

async function write(description, fn) {
  if (DRY_RUN) {
    log(`    [DRY RUN — skipped] ${description}`)
    return null
  }
  return fn()
}

// ---------------------------------------------------------------------------
// Connect
// ---------------------------------------------------------------------------

async function connect() {
  const uri = process.env.MONGODB_URL || process.env.MONGO_URI
  if (!uri) {
    throw new Error(
      "No MongoDB connection string found. Set MONGODB_URL or MONGO_URI in your .env file."
    )
  }
  await mongoose.connect(uri)
  log(`\nConnected to MongoDB.`)
  log(`Mode: ${DRY_RUN ? "DRY RUN (no writes)" : "APPLY (writes enabled)"}`)
}

// ---------------------------------------------------------------------------
// Step 1 — Detect conflicting courseID + courseId on the same document
// ---------------------------------------------------------------------------

async function detectConflictingFields() {
  log("\n--- Step 1: Detect documents with BOTH courseID and courseId ---")

  const conflicts = await CourseProgress.find({
    courseID: { $exists: true },
    courseId: { $exists: true },
  }).lean()

  if (conflicts.length === 0) {
    ok("No conflicting courseID/courseId documents found.")
    return []
  }

  warn(`${conflicts.length} document(s) have BOTH courseID and courseId. These are NOT renamed automatically.`)
  for (const doc of conflicts) {
    warn(
      `  _id=${doc._id}  courseID=${doc.courseID}  courseId=${doc.courseId}` +
      `  completedVideos=${(doc.completedVideos || []).length}  userId=${doc.userId || "missing"}`
    )
  }
  warn("ACTION REQUIRED: Inspect these documents manually and resolve the conflict before applying the rename in Step 2.")

  return conflicts.map((d) => d._id.toString())
}

// ---------------------------------------------------------------------------
// Step 2 — Rename legacy courseID → courseId (skip conflicted docs)
// ---------------------------------------------------------------------------

async function renameCourseIDField(conflictedIds) {
  log("\n--- Step 2: Rename legacy courseID → courseId ---")

  const query = {
    courseID: { $exists: true },
    courseId: { $exists: false },
  }
  if (conflictedIds.length > 0) {
    query._id = { $nin: conflictedIds.map((id) => new mongoose.Types.ObjectId(id)) }
  }

  const legacyDocs = await CourseProgress.find(query).lean()
  info(`Found ${legacyDocs.length} document(s) eligible for rename (conflicted docs excluded).`)

  for (const doc of legacyDocs) {
    log(`    ${doc._id}: courseID=${doc.courseID}  userId=${doc.userId || "missing"}`)
    await write(`$rename courseID → courseId on ${doc._id}`, () =>
      CourseProgress.updateOne({ _id: doc._id }, { $rename: { courseID: "courseId" } })
    )
  }
}

// ---------------------------------------------------------------------------
// Step 3 — Backfill missing userId
// ---------------------------------------------------------------------------

async function backfillUserId() {
  log("\n--- Step 3: Backfill missing userId ---")

  const missing = await CourseProgress.find({
    userId: { $exists: false },
  }).lean()

  info(`Found ${missing.length} document(s) missing userId.`)
  if (missing.length === 0) return

  // Build reverse map: progressId (string) → [userId (string), ...]
  // User.courseProgress may still be a scalar or an array — handle both.
  const allUsers = await User.find({
    courseProgress: { $exists: true },
  })
    .select("_id courseProgress")
    .lean()

  const progressToUsers = {}
  for (const user of allUsers) {
    const refs = Array.isArray(user.courseProgress)
      ? user.courseProgress
      : user.courseProgress
        ? [user.courseProgress]
        : []
    for (const ref of refs) {
      if (!ref) continue
      const key = ref.toString()
      if (!progressToUsers[key]) progressToUsers[key] = []
      progressToUsers[key].push(user._id.toString())
    }
  }

  for (const doc of missing) {
    const owners = progressToUsers[doc._id.toString()] || []

    if (owners.length === 0) {
      warn(`Orphaned progress ${doc._id} — no User references it. Skipping (manual review required).`)
      continue
    }
    if (owners.length > 1) {
      warn(
        `Ambiguous ownership for progress ${doc._id} — referenced by ${owners.length} users: ` +
        `[${owners.join(", ")}]. Skipping (manual review required).`
      )
      continue
    }

    log(`    ${doc._id}: assigning userId=${owners[0]}`)
    await write(`set userId=${owners[0]} on progress ${doc._id}`, () =>
      CourseProgress.updateOne(
        { _id: doc._id },
        { $set: { userId: new mongoose.Types.ObjectId(owners[0]) } }
      )
    )
  }
}

// ---------------------------------------------------------------------------
// Step 4 — Convert scalar User.courses → array and deduplicate
// ---------------------------------------------------------------------------

async function convertUserCoursesToArray() {
  log("\n--- Step 4: Convert scalar User.courses → array ---")

  // MongoDB $type 7 = ObjectId (scalar, not array)
  const scalarUsers = await User.find({
    courses: { $exists: true, $not: { $type: "array" } },
  })
    .select("_id courses")
    .lean()

  info(`Found ${scalarUsers.length} user(s) with scalar courses field.`)

  for (const user of scalarUsers) {
    log(`    User ${user._id}: wrapping courses=${user.courses} in array`)
    await write(`convert User.courses to array for ${user._id}`, () =>
      User.updateOne(
        { _id: user._id },
        { $set: { courses: [user.courses] } }
      )
    )
  }

  log("\n--- Step 4b: Deduplicate User.courses arrays ---")

  const arrayUsers = await User.find({
    courses: { $exists: true, $type: "array" },
  })
    .select("_id courses")
    .lean()

  let deduped = 0
  for (const user of arrayUsers) {
    const seen = new Set()
    const unique = []
    for (const ref of user.courses || []) {
      const key = ref ? ref.toString() : null
      if (key && !seen.has(key)) {
        seen.add(key)
        unique.push(ref)
      }
    }
    if (unique.length !== (user.courses || []).length) {
      const removed = (user.courses || []).length - unique.length
      log(`    User ${user._id}: removing ${removed} duplicate courses ref(s)`)
      await write(`deduplicate User.courses for ${user._id}`, () =>
        User.updateOne({ _id: user._id }, { $set: { courses: unique } })
      )
      deduped++
    }
  }
  info(`Deduplicated User.courses on ${deduped} user(s).`)
}

// ---------------------------------------------------------------------------
// Step 5 — Convert scalar User.courseProgress → array and deduplicate
// ---------------------------------------------------------------------------

async function convertUserCourseProgressToArray() {
  log("\n--- Step 5: Convert scalar User.courseProgress → array ---")

  const scalarUsers = await User.find({
    courseProgress: { $exists: true, $not: { $type: "array" } },
  })
    .select("_id courseProgress")
    .lean()

  info(`Found ${scalarUsers.length} user(s) with scalar courseProgress field.`)

  for (const user of scalarUsers) {
    log(`    User ${user._id}: wrapping courseProgress=${user.courseProgress} in array`)
    await write(`convert User.courseProgress to array for ${user._id}`, () =>
      User.updateOne(
        { _id: user._id },
        { $set: { courseProgress: [user.courseProgress] } }
      )
    )
  }

  log("\n--- Step 5b: Deduplicate User.courseProgress arrays ---")

  const arrayUsers = await User.find({
    courseProgress: { $exists: true, $type: "array" },
  })
    .select("_id courseProgress")
    .lean()

  let deduped = 0
  for (const user of arrayUsers) {
    const seen = new Set()
    const unique = []
    for (const ref of user.courseProgress || []) {
      const key = ref ? ref.toString() : null
      if (key && !seen.has(key)) {
        seen.add(key)
        unique.push(ref)
      }
    }
    if (unique.length !== (user.courseProgress || []).length) {
      const removed = (user.courseProgress || []).length - unique.length
      log(`    User ${user._id}: removing ${removed} duplicate courseProgress ref(s)`)
      await write(`deduplicate User.courseProgress for ${user._id}`, () =>
        User.updateOne({ _id: user._id }, { $set: { courseProgress: unique } })
      )
      deduped++
    }
  }
  info(`Deduplicated User.courseProgress on ${deduped} user(s).`)
}

// ---------------------------------------------------------------------------
// Step 6 — Remove stale courseProgress refs from User arrays
// ---------------------------------------------------------------------------

async function removeStaleProgressRefs() {
  log("\n--- Step 6: Remove stale courseProgress refs from User arrays ---")

  const arrayUsers = await User.find({
    courseProgress: { $exists: true, $type: "array" },
  })
    .select("_id courseProgress")
    .lean()

  let cleaned = 0
  for (const user of arrayUsers) {
    if (!user.courseProgress || user.courseProgress.length === 0) continue

    const valid = []
    const stale = []
    for (const ref of user.courseProgress) {
      if (!ref) { stale.push(ref); continue }
      const exists = await CourseProgress.exists({ _id: ref })
      if (exists) valid.push(ref)
      else stale.push(ref)
    }

    if (stale.length > 0) {
      log(`    User ${user._id}: removing ${stale.length} stale ref(s): [${stale.join(", ")}]`)
      await write(`remove stale refs from User ${user._id}`, () =>
        User.updateOne({ _id: user._id }, { $set: { courseProgress: valid } })
      )
      cleaned++
    }
  }
  info(`Cleaned stale refs from ${cleaned} user(s).`)
}

// ---------------------------------------------------------------------------
// Step 7 — Report duplicate (userId, courseId) pairs — never auto-resolve
// ---------------------------------------------------------------------------

async function reportDuplicatePairs() {
  log("\n--- Step 7: Report duplicate (userId, courseId) progress pairs ---")

  const duplicates = await CourseProgress.aggregate([
    {
      $match: {
        userId:   { $exists: true },
        courseId: { $exists: true },
      },
    },
    {
      $group: {
        _id:   { userId: "$userId", courseId: "$courseId" },
        count: { $sum: 1 },
        ids:   { $push: "$_id" },
        completedVideosCounts: { $push: { $size: { $ifNull: ["$completedVideos", []] } } },
      },
    },
    { $match: { count: { $gt: 1 } } },
  ])

  if (duplicates.length === 0) {
    ok("No duplicate (userId, courseId) pairs found.")
  } else {
    warn(
      `${duplicates.length} duplicate (userId, courseId) pair(s) found. ` +
      "These MUST be resolved manually before the unique compound index can be created."
    )
    for (const dup of duplicates) {
      warn(
        `  userId=${dup._id.userId}  courseId=${dup._id.courseId}` +
        `  count=${dup.count}  ids=[${dup.ids.join(", ")}]` +
        `  completedVideoCounts=[${dup.completedVideosCounts.join(", ")}]`
      )
    }
  }

  return duplicates.length
}

// ---------------------------------------------------------------------------
// Step 8 — Report fully orphaned CourseProgress docs after backfill attempt
// ---------------------------------------------------------------------------

async function reportOrphanedDocs() {
  log("\n--- Step 8: Report orphaned CourseProgress documents (no userId) ---")

  const orphans = await CourseProgress.find({
    userId: { $exists: false },
  }).lean()

  if (orphans.length === 0) {
    ok("No orphaned progress documents remain.")
  } else {
    warn(`${orphans.length} document(s) still have no userId (ambiguous ownership or unresolved orphans):`)
    for (const doc of orphans) {
      warn(
        `  _id=${doc._id}` +
        `  courseId=${doc.courseId || doc.courseID || "missing"}` +
        `  completedVideos=${(doc.completedVideos || []).length}`
      )
    }
  }
}

// ---------------------------------------------------------------------------
// Step 9 — Backfill totalTimeSpent = 0 (never overwrites existing values)
// ---------------------------------------------------------------------------

async function backfillTotalTimeSpent() {
  log("\n--- Step 9: Backfill totalTimeSpent = 0 where missing ---")

  const missing = await CourseProgress.countDocuments({
    totalTimeSpent: { $exists: false },
  })

  info(`Found ${missing} document(s) missing totalTimeSpent.`)

  if (missing > 0) {
    await write(
      `set totalTimeSpent=0 on ${missing} document(s)`,
      () => CourseProgress.updateMany(
        { totalTimeSpent: { $exists: false } },
        { $set: { totalTimeSpent: 0 } }
      )
    )
  }
}

// ---------------------------------------------------------------------------
// Step 10 — Index safety check (report only — never create indexes)
// ---------------------------------------------------------------------------

async function checkIndexSafety() {
  log("\n--- Step 10: Index safety check (read-only) ---")

  const db = mongoose.connection.db
  let indexes = []
  try {
    indexes = await db.collection("courseprogresses").indexes()
  } catch (e) {
    warn(`Could not read indexes on courseprogresses: ${e.message}`)
    return
  }

  const hasUniqueCompound = indexes.some(
    (idx) =>
      idx.unique === true &&
      idx.key &&
      idx.key.userId  !== undefined &&
      idx.key.courseId !== undefined
  )

  if (hasUniqueCompound) {
    warn(
      "A compound unique index on (userId, courseId) ALREADY EXISTS. " +
      "If duplicate pairs were reported in Step 7, that index may be causing " +
      "write failures. Drop it until all duplicates are resolved:\n" +
      "  db.courseprogresses.dropIndex({ userId: 1, courseId: 1 })"
    )
  } else {
    info(
      "No compound unique index on (userId, courseId) found yet.\n" +
      "  Create it after all duplicates are resolved:\n" +
      "  db.courseprogresses.createIndex(\n" +
      "    { userId: 1, courseId: 1 },\n" +
      "    { unique: true, partialFilterExpression: { userId: { $exists: true } } }\n" +
      "  )"
    )
  }
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

function printSummary(duplicateCount) {
  log("\n========================================")
  log("  Migration Summary")
  log("========================================")
  log(`  Mode : ${DRY_RUN ? "DRY RUN — no writes were made" : "APPLY — changes written to database"}`)

  if (duplicateCount > 0) {
    warn(
      `ACTION REQUIRED: ${duplicateCount} duplicate (userId, courseId) pair(s) ` +
      "must be resolved manually before the unique compound index is safe to create."
    )
  } else {
    info("No duplicate pairs. Unique compound index can be created when ready.")
  }

  if (DRY_RUN) {
    log("\n  To apply: node server/scripts/migratePhase1_1.js --apply")
  }
  log("========================================\n")
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

async function main() {
  try {
    await connect()

    const conflictedIds  = await detectConflictingFields()
    await renameCourseIDField(conflictedIds)
    await backfillUserId()
    await convertUserCoursesToArray()
    await convertUserCourseProgressToArray()
    await removeStaleProgressRefs()
    const duplicateCount = await reportDuplicatePairs()
    await reportOrphanedDocs()
    await backfillTotalTimeSpent()
    await checkIndexSafety()
    printSummary(duplicateCount)

  } catch (err) {
    console.error("\nMigration failed:", err)
    process.exit(1)
  } finally {
    await mongoose.disconnect()
    log("Disconnected from MongoDB.")
  }
}

main()
