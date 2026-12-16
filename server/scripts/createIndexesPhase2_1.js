"use strict"

require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") })
const mongoose = require("mongoose")

// Disable autoCreate and autoIndex before loading models
mongoose.set("autoCreate", false)
mongoose.set("autoIndex", false)

const Quiz = require("../models/Quiz")
const QuizVersion = require("../models/QuizVersion")
const QuizAttempt = require("../models/QuizAttempt")
const QuizAttemptCounter = require("../models/QuizAttemptCounter")

const uri = process.env.TEST_MONGODB_URL || process.env.MONGODB_URL
const productionUri = process.env.MONGODB_URL
const SAFE_DB = /^studynotion_test(?:_[a-z0-9-]+)?$/i

function normalize(value) {
  if (Array.isArray(value)) {
    return value.map(normalize)
  }

  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value).sort().map(key => [
        key, normalize(value[key])
      ])
    )
  }

  return value
}

function sameIndex(keys, options, existing) {
  const expectedName = options.name ||
    Object.entries(keys)
      .map(([k, v]) => `${k}_${v}`)
      .join("_")

  return (
    existing.name === expectedName &&
    JSON.stringify(Object.entries(keys)) ===
      JSON.stringify(Object.entries(existing.key)) &&
    !!options.unique === !!existing.unique &&
    !!options.sparse === !!existing.sparse &&
    (options.expireAfterSeconds ?? null) ===
      (existing.expireAfterSeconds ?? null) &&
    JSON.stringify(normalize(options.partialFilterExpression ?? null)) ===
      JSON.stringify(normalize(existing.partialFilterExpression ?? null)) &&
    JSON.stringify(normalize(options.collation ?? null)) ===
      JSON.stringify(normalize(existing.collation ?? null)) &&
    !!options.hidden === !!existing.hidden
  )
}

async function main() {
  const apply = process.argv.includes("--apply")
  const confirmProjectDb = process.argv.includes("--confirm-projectdb")

  console.log(`[Phase 2.1 Index Script] Mode: ${apply ? "APPLY" : "DRY RUN"}`)

  if (!uri) {
    console.error("Database connection URL missing")
    process.exit(1)
  }

  let parsed
  try {
    parsed = new URL(uri)
  } catch (err) {
    console.error("Invalid database URL format.")
    process.exit(1)
  }

  const dbName = parsed.pathname.replace(/^\//, "")
 const isProjectDbTarget = dbName === "projectDB"

  // Enforce allowlist / projectDB rules
  if (isProjectDbTarget) {
    if (!confirmProjectDb) {
      console.error("Refusing to target projectDB without explicit --confirm-projectdb flag.")
      process.exit(1)
    }
  } else {
    if (!SAFE_DB.test(dbName)) {
      console.error(`Refusing to run against unsafe database name: ${dbName}`)
      process.exit(1)
    }
  }

  try {
    await mongoose.connect(uri)
    const connectedDbName = mongoose.connection.db.databaseName
    console.log(`Connected to database: ${connectedDbName}`)

    if (connectedDbName !== dbName) {
      console.error("Safety abort: Connected database name does not match requested database name.")
      await mongoose.disconnect()
      process.exit(1)
    }

    if (connectedDbName.toLowerCase() === "projectdb" && !confirmProjectDb) {
      console.error("Safety abort: Connected to projectDB without explicit confirmation flag.")
      await mongoose.disconnect()
      process.exit(1)
    }

    const models = [
      { name: "Quiz", model: Quiz },
      { name: "QuizVersion", model: QuizVersion },
      { name: "QuizAttempt", model: QuizAttempt },
      { name: "QuizAttemptCounter", model: QuizAttemptCounter },
    ]

    const inspectionResults = []
    let hasConflict = false

    // STAGE 1: Inspect and classify indexes across ALL models
    for (const { name, model } of models) {
      console.log(`\nInspecting indexes for ${name}:`)
      const desiredIndexes = model.schema.indexes()

      let existingIndexes = []
      try {
        existingIndexes = await model.collection.indexes()
      } catch (err) {
        if (err.codeName !== "NamespaceNotFound" && err.code !== 26) {
          throw err
        }
        console.log(`  Collection ${model.collection.name} does not exist yet (NamespaceNotFound).`)
      }

      const desiredMap = new Map()
      desiredIndexes.forEach(([keys, options]) => {
        const keyName = Object.entries(keys)
          .map(([k, v]) => `${k}_${v}`)
          .join("_")
        desiredMap.set(keyName, { keys, options: options || {} })
      })

      console.log("  Desired indexes:")
      desiredMap.forEach((val, key) => {
        console.log(`    - Key: ${key}, Options: ${JSON.stringify(val.options)}`)
      })

      console.log("  Existing indexes:")
      if (existingIndexes.length === 0) {
        console.log("    (None)")
      } else {
        existingIndexes.forEach((idx) => {
          console.log(`    - Name: ${idx.name}, Keys: ${JSON.stringify(idx.key)}, Unique: ${!!idx.unique}, Partial: ${JSON.stringify(idx.partialFilterExpression || null)}`)
        })
      }

      const modelClassifications = []

      for (const [keyName, desired] of desiredMap.entries()) {
  const expectedName = desired.options.name || keyName

  const matched = existingIndexes.find(idx =>
    idx.name === expectedName ||
    JSON.stringify(Object.entries(idx.key)) ===
      JSON.stringify(Object.entries(desired.keys))
  )

        if (!matched) {
          console.log(`  [MISSING] Index for keys ${keyName}`)
          modelClassifications.push({ keyName, status: "MISSING", desired })
        } else {
          const desiredUnique = !!desired.options.unique
          const existingUnique = !!matched.unique
          const desiredPartial = JSON.stringify(desired.options.partialFilterExpression || null)
          const existingPartial = JSON.stringify(matched.partialFilterExpression || null)
          const desiredSparse = !!desired.options.sparse
          const existingSparse = !!matched.sparse

          if (!sameIndex(desired.keys, desired.options, matched)) {
            console.error(`  [CONFLICT] Index for keys ${keyName} conflicts in options! Desired: unique=${desiredUnique}, sparse=${desiredSparse}, partial=${desiredPartial} | Existing: unique=${existingUnique}, sparse=${existingSparse}, partial=${existingPartial}`)
            hasConflict = true
            modelClassifications.push({ keyName, status: "CONFLICT", desired, matched })
          } else {
            console.log(`  [EXISTING] Index for keys ${keyName} matches existing.`)
            modelClassifications.push({ keyName, status: "EXISTING", desired, matched })
          }
        }
      }

      inspectionResults.push({
  name,
  model,
  classifications: modelClassifications
})
    }

    // STAGE 2: Abort if ANY conflict exists across models
    if (hasConflict) {
      console.error("\nAborting: Index conflicts detected across models. No indexes were modified.")
      await mongoose.disconnect()
      process.exit(1)
    }

    if (!apply) {
      console.log("\nDry run completed successfully. No writes performed.")
      await mongoose.disconnect()
      process.exit(0)
    }

    // STAGE 3: Create missing indexes only when --apply is supplied and zero conflicts exist
    console.log("\nApplying missing indexes...")
    for (const { name, model, classifications } of inspectionResults) {
      const missingCount = classifications.filter((c) => c.status === "MISSING").length
      if (missingCount > 0) {
        console.log(`  Creating missing indexes for ${name} (preserving existing)...`)
        for (const item of classifications) {
  if (item.status === "MISSING") {
    await model.collection.createIndex(
      item.desired.keys,
      item.desired.options
    )
  }
}
        console.log(`  Done for ${name}.`)
      } else {
        console.log(`  No missing indexes for ${name}.`)
      }
    }

    // Post-creation verification of every required index definition
    console.log("\nVerifying all required index definitions after application...")
    for (const { name, model, classifications } of inspectionResults) {
      const postIndexes = await model.collection.indexes()
      // const postMap = new Map(postIndexes.map((idx) => [
      //   Object.entries(idx.key).map(([k, v]) => `${k}_${v}`).join("_"),
      //   idx
      // ]))

      for (const item of classifications) {
       const expectedName =
  item.desired.options.name || item.keyName

const found = postIndexes.find(
  idx => idx.name === expectedName
)
        if (!found) {
          console.error(`  [VERIFY FAIL] Required index ${item.keyName} missing on ${name} after apply!`)
          await mongoose.disconnect()
          process.exit(1)
        }
        // const expectedUnique = !!item.desired.options.unique
        // const actualUnique = !!found.unique
       if (!sameIndex(
  item.desired.keys,
  item.desired.options,
  found
)){
          console.error(`  [VERIFY FAIL] Index ${item.keyName} unique option mismatch on ${name}!`)
          await mongoose.disconnect()
          process.exit(1)
        }
      }
      console.log(`  [VERIFIED] All required indexes verified for ${name}`)
    }

    await mongoose.disconnect()
    console.log("\nIndex script apply completed successfully.")
  } catch (err) {
   console.error("Index script failed:", {
  name: err.name,
  code: err.code,
  codeName: err.codeName
})
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect()
    }
    process.exit(1)
  }
}

main()
