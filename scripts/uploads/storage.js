import { canUserShare, log, UserFacingError } from "../helpers.js";
import { getSetting, onSettingChange, setSetting, SETTINGS } from "../settings.js";
import { localTimestamp, parseUploadLocation, uploadFileName } from "./location.js";
import { onRequest, otherActiveGM, requestFromGM } from "./socket.js";

/** How long to wait for the GM's client to create an upload folder. */
const FOLDER_TIMEOUT_MS = 10_000;

/** Upload folders known to exist in this session. */
const knownFolders = new Set();

const filePicker = () => foundry.applications.apps.FilePicker.implementation;

export function initStorage() {
    onRequest("prepareFolder", async (_payload, requester) => {
        const allowed = requester.hasPermission("FILES_UPLOAD") && canUserShare(requester);
        if (!allowed) throw new UserFacingError("Notifications.NoUploadPermission");
        return prepareFolder(uploadLocation().folder, requester);
    });
    onSettingChange(SETTINGS.UPLOAD_LOCATION, keepTopLevelFolder);
}

/**
 * Upload a file to the configured folder. Runs on the uploading user's client, or on the GM's for
 * relayed uploads. The stored name is always generated here, never taken over from a sender.
 * @param {File} file   Its type must match its contents
 * @param {User} owner  The user the image belongs to (for per-user subfolders)
 * @returns {Promise<string>}  The uploaded file's path
 */
export async function storeFile(file, owner) {
    const { source, bucket, folder: base } = uploadLocation();
    // S3 has no real folders: uploading to a path is enough
    const folder = source === "s3" ? withSubfolder(base, owner) : await prepareFolder(base, owner);
    const named = new File([file], uploadFileName(file.name, file.type, foundry.utils.randomID(6)), { type: file.type });

    // notify: false — the chat message is the confirmation; Foundry's "saved to…" toast is noise
    const result = await filePicker().upload(source, folder, named, bucket ? { bucket } : {}, { notify: false });
    if (!result?.path) {
        log.debug("Upload returned no path:", result);
        // The folder may have been deleted since it was checked
        knownFolders.delete(folder);
        throw new UserFacingError("Notifications.UploadNoPath");
    }
    return result.path;
}

function uploadLocation() {
    return parseUploadLocation(getSetting(SETTINGS.UPLOAD_LOCATION), game.world.id);
}

/**
 * The folder chosen by the "Organize Uploads" setting.
 * @param {string} base
 * @param {User} owner
 * @returns {string}
 */
function withSubfolder(base, owner) {
    switch (getSetting(SETTINGS.UPLOAD_SUBFOLDER)) {
        case "user": return `${base}/${owner?.name?.slugify({ strict: true }) || owner?.id || "unknown"}`;
        case "month": return `${base}/${localTimestamp().slice(0, 7)}`;
        default: return base;
    }
}

/**
 * Find or create the folder for a user's upload. Foundry only lets Assistant GMs and above create folders,
 * so other users ask the active GM's client. Without one, the base folder is used if the subfolder is missing.
 * @param {string} base
 * @param {User} owner
 * @returns {Promise<string>}
 */
async function prepareFolder(base, owner) {
    const folder = withSubfolder(base, owner);
    if (await isFolderReady(folder)) return folder;
    if (!canCreateFolders() && otherActiveGM()) {
        try {
            // The GM's answer counts: around midnight, their month can differ from this client's
            const prepared = await requestFromGM("prepareFolder", {}, FOLDER_TIMEOUT_MS);
            knownFolders.add(prepared);
            return prepared;
        } catch (err) {
            log.debug("The GM's client could not prepare the upload folder:", err.message);
        }
    }
    if ((folder !== base) && await isFolderReady(base)) return base;
    // Without the "Browse File Explorer" permission the folder can't be checked; the upload reports a missing one
    if (!game.user.hasPermission("FILES_BROWSE")) return base;
    throw new UserFacingError("Notifications.UploadFolderMissing");
}

/** The server allows creating folders from the Assistant GM role up. */
function canCreateFolders() {
    return game.user.hasRole("ASSISTANT") && game.user.hasPermission("FILES_BROWSE");
}

/** Whether a folder exists, creating it if this user is able to. */
async function isFolderReady(folder) {
    if (knownFolders.has(folder)) return true;
    let exists = await folderExists(folder);
    if (!exists && canCreateFolders()) {
        await createFolder(folder);
        exists = await folderExists(folder);
    }
    if (exists) knownFolders.add(folder);
    return exists;
}

async function folderExists(folder) {
    if (!game.user.hasPermission("FILES_BROWSE")) return false;
    try {
        await filePicker().browse("data", folder);
        return true;
    } catch {
        return false;
    }
}

/** Create a folder and its missing parents. Creating one that exists fails, which is fine. */
async function createFolder(folder) {
    log.debug("Creating upload folder:", folder);
    let path = "";
    for (const part of folder.split("/")) {
        path = path ? `${path}/${part}` : part;
        try {
            await filePicker().createDirectory("data", path);
        } catch (e) {
            log.debug("Could not create folder (it may already exist):", path, e.message);
        }
    }
}

/**
 * A bare name in the "Upload Location" setting means a folder inside the world folder. The folder picker
 * returns the same bare name for a top-level folder of the user data, so mark those with a leading slash.
 * @param {string} value
 * @param {string} userId  The user who changed the setting
 */
async function keepTopLevelFolder(value, userId) {
    if ((userId !== game.user.id) || !value || /[/:]/.test(value)) return;
    try {
        const { dirs } = await filePicker().browse("data", "");
        if (dirs.some((dir) => decodeURIComponent(dir) === decodeURIComponent(value))) {
            await setSetting(SETTINGS.UPLOAD_LOCATION, `/${value}`);
        }
    } catch (err) {
        log.debug("Could not check the upload location:", err.message);
    }
}
