import "./setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { parseUploadLocation, uploadFileName } from "../scripts/uploads/location.js";

const folder = (setting) => parseUploadLocation(setting, "greyhawk").folder;
const DEFAULT = "worlds/greyhawk/niks-show-and-tell-uploads";

test("parses the upload location", () => {
    assert.equal(folder("handouts"), "worlds/greyhawk/handouts");
    assert.equal(folder("/uploads"), "uploads");
    assert.equal(folder("assets//handouts/"), "assets/handouts");
    assert.deepEqual(parseUploadLocation("s3://bucket/a/b/", "greyhawk"), { source: "s3", bucket: "bucket", folder: "a/b" });
});

test("refuses unsuitable folders", () => {
    for (const setting of ["", null, "/", "modules/x", "/systems", "/worlds", "worlds/other", "https://x.org/a"]) {
        assert.equal(folder(setting), DEFAULT, String(setting));
    }
});

test("names uploads uniquely and by their real type", () => {
    const date = new Date(2026, 11, 23, 9, 4, 5);
    assert.equal(uploadFileName("My Map.png", "image/webp", "abc123", date), "20261223090405-My_Map-abc123.webp");
    assert.equal(uploadFileName("../../world.json", "image/png", "id", date), "20261223090405-world-id.png");
    assert.equal(uploadFileName("", "image/png", "id", date), "20261223090405-image-id.png");
    assert.equal(uploadFileName("地図.png", "image/png", "id", date), "20261223090405-image-id.png");
    assert.notEqual(uploadFileName("image.png", "image/png", "a", date), uploadFileName("image.png", "image/png", "b", date));
});
