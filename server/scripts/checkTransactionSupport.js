"use strict"

require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") })
const mongoose = require("mongoose")

async function main() {
  const uri = process.env.MONGODB_URL || process.env.MONGO_URI
  if (!uri) throw new Error("MONGODB_URL is not configured")
  await mongoose.connect(uri)
  const db = mongoose.connection.db
  const hello = await db.admin().command({ hello: 1 })
  const supported = Boolean(hello.setName || hello.msg === "isdbgrid")
  console.log(JSON.stringify({ database: db.databaseName, topology: hello.setName ? "replicaSet" : hello.msg === "isdbgrid" ? "mongos" : "standalone", transactionsSupported: supported }, null, 2))
  await mongoose.disconnect()
  process.exitCode = supported ? 0 : 2
}
main().catch((error) => { console.error(error.message); process.exitCode = 1 })
