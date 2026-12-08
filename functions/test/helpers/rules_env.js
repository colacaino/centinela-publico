"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {initializeTestEnvironment} = require("@firebase/rules-unit-testing");
const {requireEmulators} = require("./emulator_guard");

function rulesEnvironment() {
  return initializeTestEnvironment({
    projectId: requireEmulators(),
    firestore: {
      rules: fs.readFileSync(path.join(__dirname, "..", "..", "..", "firestore.rules"), "utf8"),
    },
  });
}

module.exports = {rulesEnvironment};
