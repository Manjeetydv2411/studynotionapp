"use strict"

require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") })
const mongoose = require("mongoose")

async function main() {
  const uri = process.env.MONGODB_URL || process.env.MONGO_URI
  if (!uri) throw new Error("MONGODB_URL is not configured")
  await mongoose.connect(uri)
  const db = mongoose.connection.db
  if (db.databaseName !== "projectDB") throw new Error(`Unexpected database ${db.databaseName}`)
  await db.collection("learningsessions").createIndex({ userId: 1 }, { unique: true, partialFilterExpression: { status: "active" }, name: "one_active_session_per_user" })
  const indexes = await db.collection("learningsessions").indexes()
  const present = indexes.some((index) => index.name === "one_active_session_per_user")
  console.log(present ? "LearningSession active-session index present" : "LearningSession active-session index missing")
  await mongoose.disconnect()
  if (!present) process.exitCode = 1
}
main().catch((error) => { console.error(error.message); process.exitCode = 1 })
