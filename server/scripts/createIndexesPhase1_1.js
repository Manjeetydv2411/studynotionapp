/**
 * Phase 1.1 — Create Compound Unique Indexes
 *
 * Creates exactly two indexes. Safe to re-run — MongoDB is a no-op if the
 * index already exists with the same key pattern and options.
 *
 *   1. courseprogresses: { userId: 1, courseId: 1 }  unique + partial
 *      partialFilterExpression: { userId: { $exists: true } }
 *      Excludes documents without userId so unmigrated/orphaned docs cannot
 *      block index creation.
 *
 *   2. useractivities: { userId: 1, activityDate: 1 }  unique
 *
 * Pre-flight check:
 *   Aborts if any duplicate (userId, courseId) pairs exist in
 *   courseprogresses, because creating a unique index over duplicates would
 *   fail with an E11000 error and leave the collection in an inconsistent
 *   state.
 *
 * Usage:
 *   node server/scripts/createIndexesPhase1_1.js
 *
 * This script never deletes documents or drops existing indexes.
 */

"use strict"

require("dotenv").config()
const mongoose = require("mongoose")

function getModel(name, collection) {
  return (
    mongoose.models[name] ||
    mongoose.model(name, new mongoose.Schema({}, { strict: false }), collection)
  )
}

const CP = getModel("_ICP", "courseprogresses")

async function main() {
  const uri = process.env.MONGODB_URL || process.env.MONGO_URI
  if (!uri) throw new Error("MONGODB_URL not set in server/.env")

  await mongoose.connect(uri)
  const db = mongoose.connection.db
  console.log(`\nConnected to database: ${db.databaseName}`)

  // The existing StudyNotion deployment uses projectDB. Abort rather than
  // creating indexes in an unexpected database.
  if (db.databaseName !== "projectDB") {
    throw new Error(
      `Unexpected database "${db.databaseName}". Expected the existing StudyNotion database "projectDB".`
    )
  }

  // -------------------------------------------------------------------------
  // Pre-flight: abort if duplicates exist in courseprogresses
  // -------------------------------------------------------------------------
  console.log("\nPre-flight: checking for duplicate (userId, courseId) pairs...")

  const dupes = await CP.aggregate([
    { $match: { userId: { $exists: true }, courseId: { $exists: true } } },
    { $group: { _id: { userId: "$userId", courseId: "$courseId" }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
  ])

  if (dupes.length > 0) {
    console.error(`\n  ABORTED: ${dupes.length} duplicate (userId, courseId) pair(s) found.`)
    console.error("  Resolve duplicates manually before creating the unique index.")
    for (const d of dupes) {
      console.error(`    userId=${d._id.userId}  courseId=${d._id.courseId}  count=${d.count}`)
    }
    await mongoose.disconnect()
    process.exit(1)
  }

  console.log("  No duplicates found. Safe to proceed.")

  // -------------------------------------------------------------------------
  // Index 1: courseprogresses — { userId, courseId } unique + partial
  // -------------------------------------------------------------------------
  console.log("\nCreating index on courseprogresses { userId: 1, courseId: 1 }...")
  try {
    await db.collection("courseprogresses").createIndex(
      { userId: 1, courseId: 1 },
      {
        unique: true,
        partialFilterExpression: { userId: { $exists: true } },
        name: "userId_1_courseId_1_unique_partial",
      }
    )
    console.log("  [ OK ] Index created (or already existed).")
  } catch (err) {
    console.error(`  [FAIL] ${err.message}`)
    await mongoose.disconnect()
    process.exit(1)
  }

  // -------------------------------------------------------------------------
  // Index 2: useractivities — { userId, activityDate } unique
  // -------------------------------------------------------------------------
  console.log("\nCreating index on useractivities { userId: 1, activityDate: 1 }...")
  try {
    await db.collection("useractivities").createIndex(
      { userId: 1, activityDate: 1 },
      {
        unique: true,
        name: "userId_1_activityDate_1_unique",
      }
    )
    console.log("  [ OK ] Index created (or already existed).")
  } catch (err) {
    console.error(`  [FAIL] ${err.message}`)
    await mongoose.disconnect()
    process.exit(1)
  }

  // -------------------------------------------------------------------------
  // Verify both indexes are present and enforced
  // -------------------------------------------------------------------------
  console.log("\nVerifying indexes...")

  const cpIndexes = await db.collection("courseprogresses").indexes()
  const uaIndexes = await db.collection("useractivities").indexes()

  const cpOk = cpIndexes.some(
    (i) =>
      i.unique === true &&
      i.key?.userId !== undefined &&
      i.key?.courseId !== undefined
  )
  const uaOk = uaIndexes.some(
    (i) =>
      i.unique === true &&
      i.key?.userId !== undefined &&
      i.key?.activityDate !== undefined
  )

  console.log(`  courseprogresses compound unique index : ${cpOk ? "PRESENT" : "MISSING — check above errors"}`)
  console.log(`  useractivities   compound unique index : ${uaOk ? "PRESENT" : "MISSING — check above errors"}`)

  if (cpOk && uaOk) {
    console.log("\n  Both indexes are in place. Phase 1.1 index creation complete.")
  } else {
    console.error("\n  One or more indexes are missing. Review errors above.")
    await mongoose.disconnect()
    process.exit(1)
  }

  await mongoose.disconnect()
  console.log("Disconnected.\n")
}

main().catch((err) => {
  console.error("Index creation failed:", err)
  process.exit(1)
})
