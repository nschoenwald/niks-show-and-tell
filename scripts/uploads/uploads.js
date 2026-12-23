import { HOOKS } from "../constants.js";
import { canUserShare, log, UserFacingError } from "../helpers.js";
import { formatForMime, sniffImageMime } from "../image/formats.js";
import { fetchImageBlob, prepareForUpload } from "../image/processing.js";
import { fileNameFromUrl } from "../image/urls.js";
import { getSetting, SETTINGS } from "../settings.js";
import { initSocket, onRequest, otherActiveGM, requestFromGM } from "./socket.js";
import { initStorage, storeFile } from "./storage.js";

/** How long a player waits for the GM's client to answer a relayed upload. */
const RELAY_TIMEOUT_MS = 60_000;

/** Largest file the GM's client accepts through the relay. */
const RELAY_MAX_BYTES = 50 * 1024 * 1024;

/**
 * The one way images get onto the server: download (for URLs) → check and compress → name → upload.
 * The last two steps run on the active GM's client for users without the "Upload New Files"
 * permission, if the relay is enabled.
 */
export const Uploads = {
    init() {
        initSocket();
        initStorage();
        onRequest("upload", handleRelayedUpload);
    },

    /** Whether the current user can get an image uploaded, directly or via the GM relay. */
    get canUpload() {
        return game.user.hasPermission("FILES_UPLOAD") || this.relayAvailable;
    },

    /** Whether uploads can be relayed through a connected GM. */
    get relayAvailable() {
        return !!getSetting(SETTINGS.GM_UPLOAD_RELAY) && !!otherActiveGM();
    },

    /**
     * Upload an image and return its server path.
     * @param {object} source
     * @param {File} [source.file]  An in-memory image file
     * @param {string} [source.url] A data:, blob: or remote URL, downloaded when no file is given
     * @param {object} [options]
     * @param {AbortSignal} [options.signal]  Cancels the work up to the upload itself
     * @returns {Promise<string>}
     * @throws {UserFacingError}  With a localized message for expected failures
     */
    async upload({ file, url } = {}, { signal } = {}) {
        if (!this.canUpload) throw new UserFacingError("Notifications.NoUploadPermission");
        const original = file ?? await download(url, signal);
        if (!original?.size) throw new UserFacingError("Notifications.EmptyImage");
        const image = await prepareForUpload(original);
        signal?.throwIfAborted();

        const direct = game.user.hasPermission("FILES_UPLOAD");
        log.debug("Uploading:", { name: image.name, size: image.size, type: image.type, direct });
        const path = direct ? await storeFile(image, game.user) : await relayUpload(image);

        Hooks.callAll(HOOKS.IMAGE_UPLOADED, path, new File([image], fileNameFromUrl(path), { type: image.type }));
        return path;
    }
};

/**
 * @param {string} url
 * @param {AbortSignal} [signal]
 * @returns {Promise<File>}
 */
async function download(url, signal) {
    try {
        const blob = await fetchImageBlob(url, { signal });
        return new File([blob], fileNameFromUrl(url), { type: blob.type });
    } catch (err) {
        if (signal?.aborted) throw err;
        log.debug("Image download failed:", err.message);
        throw new UserFacingError(err.name === "TimeoutError" ? "Notifications.RemoteImageTimeout" : "Notifications.RemoteImageBlocked");
    }
}

/** Have the active GM's client upload a file on this user's behalf. */
async function relayUpload(file) {
    if (file.size > RELAY_MAX_BYTES) throw new UserFacingError("Notifications.RelayTooLarge");
    return requestFromGM("upload", { name: file.name, data: await file.arrayBuffer() }, RELAY_TIMEOUT_MS);
}

/** On the active GM's client: validate and store a player's image. */
async function handleRelayedUpload({ name, data }, requester) {
    const allowed = getSetting(SETTINGS.GM_UPLOAD_RELAY) && canUserShare(requester);
    const validSize = (data instanceof ArrayBuffer) && (data.byteLength > 0) && (data.byteLength <= RELAY_MAX_BYTES);
    // Trust the bytes, not the sender's claims: the type, and with it the extension, comes from the magic bytes
    const mime = allowed && validSize ? await sniffImageMime(new Blob([data])) : null;
    if (!formatForMime(mime)?.relay) throw new UserFacingError("Notifications.RelayRejected");
    log.debug("Handling relay upload:", { requester: requester.name, size: data.byteLength, mime });
    return storeFile(new File([data], String(name ?? ""), { type: mime }), requester);
}
