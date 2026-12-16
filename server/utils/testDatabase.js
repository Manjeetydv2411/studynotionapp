"use strict"

/**
 * Shared test-database utility for StudyNotion integration tests.
 *
 * Safety contract
 * ───────────────
 * 1. Requires TEST_MONGODB_URL. Never falls back to MONGODB_URL.
 * 2. Generates a collision-resistant name: studynotion_test_<13-digit ms timestamp>-<6 random hex chars>.
 *    Length is exactly 37 bytes, below Atlas's 38-byte limit.
 *    The pattern also satisfies cleanupTestDatabases.js's SAFE_DB regex.
 * 3. Validates that the connected database name equals the generated name and
 *    is never "projectdb" (case-insensitive).
 * 4. Rejects pre-existing databases, including ones that contain only empty
 *    collections.
 * 5. Establishes exclusive ownership by inserting a sentinel document that
 *    carries a per-run random token before cleanupAllowed is set.  dropDatabase
 *    re-reads that token and aborts if it no longer matches.
 * 6. autoCreate and autoIndex are disabled until all safety checks pass.
 * 7. dropDatabase() is called only for the exact database this process created
 *    and owns. The sentinel collection disappears with it.
 * 8. cleanup() is meant for a finally block.  It accepts an optional prior
 *    error so the caller can re-throw the original on a secondary failure.
 * 9. Disconnects after cleanup regardless of outcome.
 * 10. Never logs the connection URI or any credential.
 */

const crypto = require("crypto")
const assert = require("assert")
const mongoose = require("mongoose")

const OWNERSHIP_COLLECTION = "_test_ownership"

/**
 * Generates a fresh temporary database name.
 * Pattern:  studynotion_test_<13-digit Unix-ms timestamp>-<6 lowercase hex chars>
 * Example:  studynotion_test_1734384910094-a1b2c3   (37 bytes)
 */
function generateTestDbName() {
  const suffix = crypto.randomBytes(3).toString("hex")
  return `studynotion_test_${Date.now()}-${suffix}`
}

/**
 * Connects to a fresh, exclusively-owned disposable test database.
 *
 * Returns { dbName, connection, cleanup } where:
 *   dbName     – the generated database name
 *   connection – the mongoose Connection object
 *   cleanup    – async (priorError?) => void
 *                Drops the database, disconnects, and either swallows the
 *                cleanup error (if priorError is set) or re-throws it.
 *                If both fail the original priorError is preserved.
 */
async function setupTestDatabase() {
  const uri = process.env.TEST_MONGODB_URL
  if (!uri) throw new Error("TEST_MONGODB_URL is required")
  if (uri === process.env.MONGODB_URL) {
    throw new Error("Refusing to use production MONGODB_URL as the test database")
  }

  try {
    return await setupTestDatabaseInternal(uri)
  } catch (error) {
    if (mongoose.connection.readyState !== 0) {
      try {
        await mongoose.disconnect()
      } catch (disconnectError) {
        error.disconnectError = disconnectError
      }
    }
    throw error
  }
}

async function setupTestDatabaseInternal(uri) {
  // Disable model auto-create and auto-index before connecting so that no
  // collection or index materialises before the safety checks pass.
  mongoose.set("autoCreate", false)
  mongoose.set("autoIndex", false)

  const dbName = generateTestDbName()

  // Connect, forcing the generated database name regardless of what the URI
  // path says.  This guarantees the actual connected database is the one we
  // just generated.
  await mongoose.connect(uri, { dbName })
  const connection = mongoose.connection

  // ── Identity checks ──────────────────────────────────────────────────────
  // These assertions must pass before any read or write touches the database.

  assert.strictEqual(
    connection.db.databaseName,
    dbName,
    `Connected database "${connection.db.databaseName}" does not match expected "${dbName}"`
  )
  assert.notStrictEqual(
    connection.db.databaseName.toLowerCase(),
    "projectdb",
    "Refusing to run tests against projectDB"
  )

  // ── Topology check ───────────────────────────────────────────────────────
  const hello = await connection.db.admin().command({ hello: 1 })
  assert(
    hello.setName || hello.msg === "isdbgrid",
    "TEST_MONGODB_URL must point to a replica set or mongos (required for transactions)"
  )

  // ── Disposability check ──────────────────────────────────────────────────
  // listCollections alone cannot distinguish a never-created database from an
  // existing database with zero collections, so check listDatabases first.
  const { databases } = await connection.db.admin().listDatabases()
  if (databases.some((database) => database.name === dbName)) {
    await mongoose.disconnect()
    throw new Error(`Refusing to use pre-existing test database "${dbName}"`)
  }

  // Reject the database if it already has any collection (even empty ones).
  const existingCollections = await connection.db
    .listCollections({}, { nameOnly: true })
    .toArray()
  const realCollections = existingCollections.filter(
    (c) => c.name !== "system.indexes"
  )
  if (realCollections.length > 0) {
    await mongoose.disconnect()
    throw new Error(
      `Refusing to use "${dbName}": database already contains collections: ` +
        realCollections.map((c) => c.name).join(", ")
    )
  }

  // ── Ownership sentinel ───────────────────────────────────────────────────
  // Insert a document that proves this process created the database.
  // cleanup() re-reads the runId before dropping; a mismatch aborts the drop.
  const runId = crypto.randomBytes(16).toString("hex")
  // Explicit collection creation is the ownership claim. If another process
  // created this collection between the empty-database check and this claim,
  // MongoDB returns NamespaceExists and we refuse to delete the database.
  try {
    await connection.db.createCollection(OWNERSHIP_COLLECTION)
  } catch (error) {
    await mongoose.disconnect()
    throw new Error(`Refusing to claim "${dbName}": ownership collection already exists`)
  }
  await connection.db.collection(OWNERSHIP_COLLECTION).insertOne({
    _runId: runId,
    _pid: process.pid,
    _createdAt: new Date(),
  })

  // ── Cleanup factory ──────────────────────────────────────────────────────
  async function cleanup(priorError) {
    let cleanupError = null
    try {
      // Re-read the sentinel to confirm ownership before dropping.
      const sentinel = await connection.db
        .collection(OWNERSHIP_COLLECTION)
        .findOne({ _runId: runId })
      if (!sentinel) {
        throw new Error(
          `Ownership sentinel for "${dbName}" is missing; ` +
            "refusing to drop database"
        )
      }
      assert.strictEqual(
        connection.db.databaseName,
        dbName,
        `Connected database changed before drop; expected "${dbName}"`
      )
      assert.notStrictEqual(
        connection.db.databaseName.toLowerCase(),
        "projectdb",
        "Drop refused: connected database is projectDB"
      )
      const dropped = await connection.db.dropDatabase()
      if (dropped !== true) {
        throw new Error(`Database drop was not confirmed for "${dbName}"`)
      }
    } catch (err) {
      cleanupError = err
    } finally {
      try {
        if (mongoose.connection.readyState !== 0) {
          await mongoose.disconnect()
        }
      } catch (disconnectError) {
        cleanupError = cleanupError || disconnectError
      }
    }

    if (cleanupError) {
      // Preserve the original test error if there was one.
      if (priorError) {
       console.error("Cleanup also failed:", {
    name: cleanupError.name,
    code: cleanupError.code,
    codeName: cleanupError.codeName
})
      } else {
        throw cleanupError
      }
    }
  }

  return { dbName, connection, cleanup }
}

module.exports = { setupTestDatabase }
