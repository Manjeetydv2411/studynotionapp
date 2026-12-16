"use strict"

require("dotenv").config({
  path: require("path").resolve(__dirname, "../.env"),
  quiet: true
})

const mongoose = require("mongoose")

// Matches legacy timestamp databases and the current timestamp-random names.
const SAFE_DB = /^studynotion_test_(?:(?:indexes-|cf-)?\d{13}(?:-[a-f0-9]{6})?)$/i

async function main() {
  const uri = process.env.MONGODB_URL

  if (!uri) {
    throw new Error("MongoDB URL missing")
  }

  if (new URL(uri).pathname !== "/projectDB") {
    throw new Error("Unexpected database target")
  }

  const apply = process.argv.includes("--apply")

  const approved = process.argv
    .slice(2)
    .filter(arg => arg !== "--apply")

  if (apply && approved.length === 0) {
    throw new Error("Specify exact database names to delete")
  }

  if (approved.some(name => !SAFE_DB.test(name))) {
    throw new Error("Unsafe database name supplied")
  }

  mongoose.set("autoCreate", false)
  mongoose.set("autoIndex", false)

  try {
    await mongoose.connect(uri)

    const db = mongoose.connection.db

    if (db.databaseName !== "projectDB") {
      throw new Error("Connected database mismatch")
    }

    const { databases } = await db.admin().listDatabases()

    const candidates = databases.filter(item =>
      SAFE_DB.test(item.name)
    )

    console.log("Mode:", apply ? "APPLY" : "DRY RUN")
    console.log("Test databases found:", candidates.length)

    let eligible = 0
    let deleted = 0
    let skipped = 0

    for (const item of candidates) {
      const name = item.name

      if (apply && !approved.includes(name)) {
        continue
      }

      const testDb = mongoose.connection
        .getClient()
        .db(name)

      const collections = await testDb
        .listCollections()
        .toArray()

      let empty = true

      for (const collection of collections) {
        if (collection.type !== "collection") {
          empty = false
          break
        }

        const doc = await testDb
          .collection(collection.name)
          .findOne({})

        if (doc) {
          empty = false
          break
        }
      }

      if (!empty) {
        console.log("[SKIPPED - NOT EMPTY]", name)
        skipped++
        continue
      }

      eligible++

      console.log(
        "[EMPTY TEST DB]",
        name,
        `(${collections.length} collections)`
      )

      if (apply) {
        const dropped = await testDb.dropDatabase()
        if (dropped !== true) {
          throw new Error(`Database drop was not confirmed for "${name}"`)
        }
        console.log("[DELETED]", name)
        deleted++
      }
    }

    console.log("\nCleanup summary:")
    console.log("Eligible:", eligible)
    console.log("Skipped:", skipped)
    console.log("Deleted:", deleted)

    if (!apply) {
      console.log("Dry run completed. Nothing deleted.")
    }

  } finally {
    await mongoose.disconnect()
  }
}

main().catch(err => {
  console.error("Cleanup failed:", {
    name: err.name,
    code: err.code,
    codeName: err.codeName
  })

  process.exitCode = 1
})