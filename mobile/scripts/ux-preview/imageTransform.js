// Preview only: an image require becomes { uri: file://… } so react-native-web draws the real artwork
module.exports = { process(_src, filename) { return { code: `module.exports = { uri: ${JSON.stringify("file://" + filename)} };` }; } };
