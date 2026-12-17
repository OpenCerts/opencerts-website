// Jest 26 maps "node:*" imports to this file (jest.config.js), so require("node:...") here would load itself.
module.exports = process.getBuiltinModule("node:buffer");
