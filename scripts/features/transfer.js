import { isImageUrl } from "../image/formats.js";

/**
 * Reading what a paste or drop contains, and deciding whether the module handles it.
 *
 * @typedef {object} TransferContents
 * @property {File|null} file          An image file, if the transfer holds a readable one
 * @property {boolean} hasImageItem    The transfer announced an image, even if it could not be read
 * @property {string|null} htmlUrl     The src of the first <img> in pasted/dropped HTML
 * @property {boolean} hasText         The HTML has text besides its images
 * @property {string|null} plainUrl    Plain text that is a single image URL
 * @property {boolean} localPath       Plain text that is a path on the user's computer
 * @property {boolean} isDocument      A dragged Foundry document or other Foundry drag data
 */

/**
 * Read a transfer. Synchronous, since DataTransfer contents are only available while the event is
 * being dispatched.
 * @param {DataTransfer} dt
 * @param {boolean} chatTarget  The transfer is aimed at the chat
 * @returns {TransferContents}
 */
export function readTransfer(dt, chatTarget) {
    const contents = {
        file: null, hasImageItem: false, htmlUrl: null, hasText: false, plainUrl: null, localPath: false, isDocument: false
    };
    const plain = dt.getData("text/plain")?.trim() ?? "";
    contents.isDocument = isFoundryData(plain);
    if (contents.isDocument) return contents;

    for (const item of dt.items ?? []) {
        if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
        contents.hasImageItem = true;
        const file = item.getAsFile();
        // Chrome on Windows can return an empty "ghost" file when it fails to turn the copied
        // image into clipboard data; ignore it so the other sources are tried
        if (file?.size) {
            contents.file = file;
            break;
        }
    }
    if (!contents.file) {
        const file = Array.from(dt.files ?? []).find((f) => f.type.startsWith("image/") && f.size);
        if (file) {
            contents.file = file;
            contents.hasImageItem = true;
        }
    }

    // The HTML's image is the original when the clipboard only holds a rasterized copy, and shows
    // whether the image is already on this server. Only parsed when it can be used, since pasted
    // HTML can be large (e.g. from Word).
    const html = (contents.hasImageItem || chatTarget) ? dt.getData("text/html") : "";
    if (html) Object.assign(contents, readHtml(html, contents.hasImageItem));

    if (isImageUrl(plain)) contents.plainUrl = plain;
    if (!contents.file && !contents.htmlUrl) contents.localPath = /^file:|^[a-z]:\\/i.test(plain);
    return contents;
}

/**
 * @param {string} html
 * @param {boolean} hasImageItem
 * @returns {{htmlUrl: string|null, hasText: boolean}}
 */
function readHtml(html, hasImageItem) {
    // Without any image, whether there is text makes no difference
    if (!hasImageItem && !/<img/i.test(html)) return { htmlUrl: null, hasText: false };
    const { body } = new DOMParser().parseFromString(html, "text/html");
    // The raw attribute, not .src: a relative src (as some web apps put on the clipboard) would
    // resolve against Foundry's address and be mistaken for an image on this server.
    const src = body.querySelector("img[src]")?.getAttribute("src")?.trim() ?? "";
    for (const el of body.querySelectorAll("style, script, title")) el.remove();
    return {
        htmlUrl: /^https?:\/\//i.test(src) ? src : null,
        hasText: /[^\s\u200B\uFEFF]/.test(body.textContent)
    };
}

/**
 * Whether plain text is Foundry drag data, e.g. an item dragged from a sheet. A drag that starts on the
 * item's icon also carries that icon as an image.
 * @param {string} text
 * @returns {boolean}
 */
export function isFoundryData(text) {
    if (!text.startsWith("{")) return false;
    try {
        const data = JSON.parse(text);
        return (typeof data.type === "string") || (typeof data.uuid === "string");
    } catch {
        return false;
    }
}

/**
 * Decide whether to share a transfer's image, and from where.
 * @param {TransferContents} contents
 * @param {object} context
 * @param {boolean} context.isPaste     Pasted rather than dropped
 * @param {boolean} context.chatTarget  Aimed at the chat
 * @returns {{url: string|null, tryClipboard: boolean}|null}  null leaves the event to the browser and Foundry.
 *   url is the image's address, used if there is no file; with tryClipboard, reading the clipboard comes first.
 */
export function planTransfer(contents, { isPaste, chatTarget }) {
    if (contents.isDocument) return null;
    // Text with images in it (a copied paragraph, spreadsheet cells) is text: sharing only the image would lose the rest
    if (contents.hasText && !contents.plainUrl) return null;
    // Image URLs are only taken from the chat; elsewhere pasted text stays text
    const url = !contents.file && chatTarget ? contents.htmlUrl ?? contents.plainUrl : null;
    // Outside the chat input nothing is inserted, so an announced image is always worth intercepting
    if (!contents.file && !url && !contents.hasImageItem) return null;
    // A paste that announced an image which could not be read (the Chrome/Windows ghost file) tries
    // the clipboard first: the copied HTML's URL often can't be downloaded, because it needs a
    // login or the site blocks cross-origin requests (e.g. images copied from Notion).
    return { url, tryClipboard: isPaste && !contents.file && contents.hasImageItem };
}
