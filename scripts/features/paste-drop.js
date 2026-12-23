import { MODULE_ID } from "../constants.js";
import { canUserShare, localize, log } from "../helpers.js";
import { extFromMime, formatForPath, isAnimated } from "../image/formats.js";
import { fetchImageBlob } from "../image/processing.js";
import { fileNameFromUrl, serverPath, withExtension } from "../image/urls.js";
import { getSetting, SETTINGS } from "../settings.js";
import { Uploads } from "../uploads/uploads.js";
import { forEachWindow, isElement } from "../windows.js";
import { Sharing } from "./sharing.js";
import { planTransfer, readTransfer } from "./transfer.js";

/** Elements that accept dropped images: the chat log (sidebar, popout or notifications) and the chat input. */
const DROP_ZONES = ".chat-scroll, #chat-notifications, #chat-message";

/** Editable elements whose pastes are left to the browser and Foundry, unless it is the chat input. */
const EDITABLE = "input, textarea, select, [contenteditable]:not([contenteditable='false']), prose-mirror, code-mirror";

/** How long downloading an animated original may take before the clipboard's still image is used. */
const ORIGINAL_FETCH_TIMEOUT_MS = 8000;

/** The drop hint element and the zone it covers, while a drag is over a drop zone. */
const overlay = { element: null, zone: null };

/** Whether the current drag started inside Foundry, e.g. an item from a sheet. */
let internalDrag = false;

/**
 * Sharing images by pasting them anywhere outside text fields, or into the chat input, and by
 * dropping them on the chat. Listeners are always installed; the role, paste and drag & drop
 * settings are checked per event, so changing them takes effect without a reload.
 */
export const PasteDrop = {
    init() {
        forEachWindow(addListeners);
    }
};

/** @param {Window} win */
function addListeners(win) {
    // Capture phase, so the chat input's editor does not insert the image first
    win.addEventListener("paste", (event) => handleTransfer(event, event.clipboardData, win), { capture: true });
    win.document.addEventListener("drop", (event) => {
        internalDrag = false;
        hideOverlay();
        if (dropZoneFor(event)) handleTransfer(event, event.dataTransfer, win);
    }, { capture: true });

    // The drop hint must not appear for Foundry's own drags. A drag's data can't be read before the drop,
    // so remember where it started. pointerdown covers a missing dragend (its element was removed).
    win.document.addEventListener("dragstart", () => { internalDrag = true; }, { capture: true });
    for (const type of ["dragend", "pointerdown"]) {
        win.document.addEventListener(type, () => { internalDrag = false; }, { capture: true });
    }

    // dragover fires every few milliseconds during any drag, including token and item drags on
    // the canvas — keep it cheap: type check first, DOM work only when the zone changes.
    win.document.addEventListener("dragover", (event) => {
        const zone = !internalDrag && isExternalDrag(event) ? dropZoneFor(event) : null;
        if (zone) showOverlay(zone);
        else hideOverlay();
    });
    win.document.addEventListener("dragleave", (event) => {
        if (!overlay.element) return;
        // relatedTarget is null when the pointer leaves the window
        if (!isElement(event.relatedTarget) || !event.relatedTarget.closest(DROP_ZONES)) hideOverlay();
    });
}

/* -------------------------------------------- */
/*  Paste & Drop Handling                       */
/* -------------------------------------------- */

/**
 * @param {ClipboardEvent|DragEvent} event
 * @param {DataTransfer|null} dt
 * @param {Window} view  The window the event happened in
 */
async function handleTransfer(event, dt, view) {
    if (!dt || !canUserShare()) return;
    const isPaste = event.type === "paste";
    const target = isElement(event.target) ? event.target : null;
    // Drops only get here from a chat drop zone; pastes count as chat when aimed at the chat input
    const chatTarget = !isPaste || !!target?.closest("#chat-message");
    if (!chatTarget && target?.closest(EDITABLE)) return;
    // Users who leave canvas pastes to another module (e.g. to create tiles) can limit pasting to the chat input
    if (isPaste) {
        const mode = getSetting(SETTINGS.PASTE_MODE);
        if (mode === "off" || (mode === "chat" && !chatTarget)) return;
    }

    const contents = readTransfer(dt, chatTarget);
    const plan = planTransfer(contents, { isPaste, chatTarget });
    log.debug(`${event.type} received:`, contents, plan);
    if (contents.localPath && chatTarget) ui.notifications.warn(localize("Notifications.LocalFile"));

    // Decide synchronously: once the handler awaits, the browser has already inserted the pasted content
    if (!plan) return;
    event.preventDefault();
    event.stopImmediatePropagation();

    // Images already on this server (e.g. copied from a journal) are shared by their
    // path — no download, no duplicate upload, no upload permission needed.
    const existing = [plan.url, contents.htmlUrl].map((u) => serverPath(u)).find(Boolean);
    if (existing) return Sharing.shareNewImage({ url: existing }, view);
    if (!Uploads.canUpload) return ui.notifications.warn(localize("Notifications.NoUploadPermission"));
    if (plan.url && !plan.tryClipboard) return Sharing.shareNewImage({ url: plan.url }, view);

    const stopNotice = startBusyNotice();
    try {
        const file = await resolveFile(contents, plan, view);
        if (file) return await Sharing.shareNewImage({ file }, view);
        if (plan.url) return await Sharing.shareNewImage({ url: plan.url }, view);
        ui.notifications.warn(localize("Notifications.PasteFailed"));
    } catch (err) {
        log.error("Could not process the pasted or dropped image:", err);
        ui.notifications.warn(localize("Notifications.PasteFailed"));
    } finally {
        stopNotice();
    }
}

/**
 * Get the image file of a paste or drop.
 * @param {import("./transfer.js").TransferContents} contents
 * @param {{tryClipboard: boolean}} plan
 * @param {Window} view
 * @returns {Promise<File|null>}
 */
async function resolveFile(contents, plan, view) {
    let file = contents.file;
    // A paste that announced an image which could not be read synchronously (e.g. the Chrome
    // ghost file): ask the Async Clipboard API. Not done otherwise, since reading the clipboard
    // can trigger a permission prompt and pick up unrelated data.
    if (plan.tryClipboard) file = await readClipboardImage(view);
    if (!file) return null;

    // Copy the bytes into memory first. Clipboard-backed files can become unreadable later on
    // Chrome/Windows; a memory-backed file cannot.
    try {
        file = new File([await file.arrayBuffer()], file.name, { type: file.type || "image/png" });
    } catch (err) {
        log.warn("Could not read the pasted file:", err);
        return null;
    }
    if (!file.size) return null;

    // "Copy Image" in browsers puts a static PNG (the first frame) on the clipboard. If the
    // copied HTML points at an animated original, use that instead.
    if (file.type === "image/png" && contents.htmlUrl) {
        return await fetchAnimatedOriginal(contents.htmlUrl) ?? file;
    }
    return file;
}

/**
 * Read an image from the system clipboard through the Async Clipboard API, which needs the focused window.
 * @param {Window} view
 * @returns {Promise<File|null>}
 */
async function readClipboardImage({ navigator }) {
    try {
        if (!navigator.clipboard?.read) return null;
        const permission = await navigator.permissions?.query({ name: "clipboard-read" }).catch(() => null);
        if (permission?.state === "denied") return null;
        for (const item of await navigator.clipboard.read()) {
            const type = item.types.find((t) => t.startsWith("image/"));
            if (!type) continue;
            const blob = await item.getType(type);
            return new File([blob], `image.${extFromMime(type)}`, { type });
        }
    } catch (err) {
        log.debug("Async clipboard read failed:", err.message);
    }
    return null;
}

/**
 * Download the original behind a pasted image's HTML, if it is animated.
 * @param {string} url
 * @returns {Promise<File|null>}
 */
async function fetchAnimatedOriginal(url) {
    const name = fileNameFromUrl(url);
    // Skip the download for formats that can never be animated
    if (formatForPath(name)?.animated === false) return null;
    try {
        const blob = await fetchImageBlob(url, { timeout: ORIGINAL_FETCH_TIMEOUT_MS, allowRasterize: false });
        if (!(await isAnimated(blob))) return null;
        log.debug("Using the animated original instead of the clipboard's still image:", { url, type: blob.type, size: blob.size });
        return new File([blob], withExtension(name, extFromMime(blob.type)), { type: blob.type });
    } catch (err) {
        log.debug("Could not download the original image:", err.message);
        return null;
    }
}

/**
 * Show a "Preparing image…" notice if processing takes noticeably long. Quick pastes finish
 * before the delay, so they never flash a notification.
 * @returns {() => void}  Cancels or removes the notice
 */
function startBusyNotice() {
    let notice = null;
    const timer = setTimeout(() => {
        notice = ui.notifications.info(localize("Notifications.PreparingImage"), { permanent: true });
    }, 400);
    return () => {
        clearTimeout(timer);
        if (notice) ui.notifications.remove(notice);
    };
}

/* -------------------------------------------- */
/*  Drop Zones                                  */
/* -------------------------------------------- */

/**
 * @param {DragEvent} event
 * @returns {Element|null}  The chat drop zone under the pointer, if dropping is allowed
 */
function dropZoneFor(event) {
    if (!isElement(event.target)) return null;
    if (!canUserShare() || !getSetting(SETTINGS.ENABLE_DRAG_DROP)) return null;
    return event.target.closest(DROP_ZONES);
}

/**
 * Whether a drag carries files or an image dragged from a web page.
 * @param {DragEvent} event
 * @returns {boolean}
 */
function isExternalDrag(event) {
    const types = event.dataTransfer?.types ?? [];
    return ["Files", "text/uri-list", "text/html"].some((type) => Array.prototype.includes.call(types, type));
}

/**
 * Show the drop hint over a drop zone. The hint is fixed-positioned on <body>, so it covers the
 * visible area even when the zone is a scrolled container. Layout is only read when the zone changes.
 * @param {Element} zone
 */
function showOverlay(zone) {
    if (overlay.zone === zone) return;
    hideOverlay();
    overlay.element = zone.ownerDocument.createElement("div");
    overlay.element.className = `${MODULE_ID}-drop-overlay`;
    overlay.element.textContent = localize("Notifications.DropHint");
    zone.ownerDocument.body.append(overlay.element);
    overlay.zone = zone;
    const { top, left, width, height } = zone.getBoundingClientRect();
    Object.assign(overlay.element.style, { top: `${top}px`, left: `${left}px`, width: `${width}px`, height: `${height}px` });
}

function hideOverlay() {
    overlay.element?.remove();
    overlay.element = overlay.zone = null;
}
