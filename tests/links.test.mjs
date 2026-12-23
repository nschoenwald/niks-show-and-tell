import "./setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { extFromMime, findImageUrls, isAnimated, isImageUrl, sniffImageMime } from "../scripts/image/formats.js";
import { fileNameFromUrl, normalizeSrc, serverPath, withExtension } from "../scripts/image/urls.js";

const urls = (text) => findImageUrls(text).map(({ url }) => url);

test("finds image links in text", () => {
    assert.deepEqual(urls("see https://x.org/a.png, and https://x.org/b.webp?sig=1."), ["https://x.org/a.png", "https://x.org/b.webp?sig=1"]);
    assert.deepEqual(urls("https://x.org:8080/a.jpg"), ["https://x.org:8080/a.jpg"]);
    assert.deepEqual(urls("https://x.org/a.png.bak https://x.org/page"), []);
    // Formats browsers can't be relied on to show
    assert.deepEqual(urls("https://x.org/a.tiff"), []);
});

test("leaves web pages about images alone", () => {
    for (const url of [
        "https://en.wikipedia.org/wiki/File:Goblin.png",
        "https://de.wikipedia.org/wiki/Datei:Goblin.png",
        "https://en.wikipedia.org/wiki/File%3AGoblin.png",
        "https://github.com/user/repo/blob/main/map.png"
    ]) {
        assert.deepEqual(urls(url), [], url);
        assert.equal(isImageUrl(url), false, url);
    }
    for (const url of [
        "https://upload.wikimedia.org/wikipedia/commons/a/a1/Goblin.png",
        "https://github.com/user/repo/blob/main/map.png?raw=true",
        "https://x.org/a:b/map.png",
        "https://x.org/map.png?time=10:30"
    ]) assert.equal(isImageUrl(url), true, url);
});

test("keeps this server's images as paths", () => {
    assert.equal(normalizeSrc("worlds/w/a.png"), "/worlds/w/a.png");
    assert.equal(normalizeSrc("https://game.example.com/worlds/w/a.png?v=1"), "/worlds/w/a.png?v=1");
    assert.equal(normalizeSrc("http://localhost:30000/worlds/w/a.png"), "/worlds/w/a.png");
    assert.equal(normalizeSrc("https://other.org/worlds/w/a.png"), "https://other.org/worlds/w/a.png");
    assert.equal(serverPath("https://other.org/a.png"), null);
    assert.equal(serverPath("data:image/png;base64,AA"), null);
});

test("reads file names and extensions", () => {
    assert.equal(fileNameFromUrl("https://x.org/My%20Map.png?x=1"), "My Map.png");
    assert.equal(fileNameFromUrl("blob:https://x.org/1"), "");
    assert.equal(withExtension("", "png"), "image.png");
    assert.equal(extFromMime("image/svg+xml"), "svg");
    assert.equal(extFromMime("image/tiff"), "tiff");
});

test("detects types and animation from the bytes", async () => {
    const frame = [0x2C, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 1, 0, 0];
    const gif = (frames) => new Blob([new Uint8Array([
        ...new TextEncoder().encode("GIF89a"), 1, 0, 1, 0, 0, 0, 0, ...Array(frames).fill(frame).flat(), 0x3B
    ])]);
    assert.equal(await sniffImageMime(gif(1)), "image/gif");
    assert.equal(await isAnimated(gif(1)), false);
    assert.equal(await isAnimated(gif(2)), true);
    assert.equal(await sniffImageMime(new Blob(["<html>"])), null);
});
