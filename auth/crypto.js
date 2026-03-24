// auth/crypto.js
exports.encodeBase64SQL = (text) => {
    return Buffer.from(text, "utf8").toString("base64");
};
