import "./setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { isFoundryData, planTransfer } from "../scripts/features/transfer.js";

const FILE = { size: 1 };
const URL_ = "https://x.org/a.png";
const contents = (values) => ({
    file: null, hasImageItem: false, htmlUrl: null, hasText: false, plainUrl: null, localPath: false, isDocument: false, ...values
});
const chatPaste = { isPaste: true, chatTarget: true };
const canvasPaste = { isPaste: true, chatTarget: false };
const drop = { isPaste: false, chatTarget: true };

test("shares a copied image", () => {
    const image = contents({ file: FILE, hasImageItem: true, htmlUrl: URL_ });
    for (const context of [chatPaste, canvasPaste, drop]) {
        assert.deepEqual(planTransfer(image, context), { url: null, tryClipboard: false });
    }
});

test("leaves text with images in it alone", () => {
    assert.equal(planTransfer(contents({ htmlUrl: URL_, hasText: true }), chatPaste), null);
    // Spreadsheet cells and Word text also come with a picture of themselves
    assert.equal(planTransfer(contents({ file: FILE, hasImageItem: true, hasText: true }), chatPaste), null);
    assert.equal(planTransfer(contents({ file: FILE, hasImageItem: true, hasText: true }), canvasPaste), null);
});

test("shares image links pasted into the chat only", () => {
    assert.deepEqual(planTransfer(contents({ plainUrl: URL_ }), chatPaste), { url: URL_, tryClipboard: false });
    // A copied hyperlink has its address as HTML text
    assert.deepEqual(planTransfer(contents({ plainUrl: URL_, hasText: true }), chatPaste), { url: URL_, tryClipboard: false });
    assert.equal(planTransfer(contents({ plainUrl: URL_ }), canvasPaste), null);
});

test("tries the clipboard first for unreadable pasted images", () => {
    const ghost = contents({ hasImageItem: true, htmlUrl: URL_ });
    assert.deepEqual(planTransfer(ghost, chatPaste), { url: URL_, tryClipboard: true });
    assert.deepEqual(planTransfer(ghost, canvasPaste), { url: null, tryClipboard: true });
    assert.deepEqual(planTransfer(ghost, drop), { url: URL_, tryClipboard: false });
});

test("leaves Foundry drags and plain text alone", () => {
    assert.equal(planTransfer(contents({ isDocument: true }), drop), null);
    assert.equal(planTransfer(contents({}), chatPaste), null);
    assert.equal(isFoundryData('{"type":"Item","uuid":"Item.x"}'), true);
    assert.equal(isFoundryData('{"uuid":"Item.x"}'), true);
    assert.equal(isFoundryData("{not json"), false);
    assert.equal(isFoundryData("https://x.org/a.png"), false);
});
