import { DEFAULT_UPLOAD_FOLDER } from "../constants.js";
import { extFromMime } from "../image/formats.js";
import { sanitizeFileName } from "../image/urls.js";

/** Longest original name kept in an uploaded file's name. */
const MAX_BASE_LENGTH = 80;

/**
 * Parse the "Upload Location" setting.
 * - "s3://bucket" or "s3://bucket/folder" is an S3 bucket
 * - a bare folder name is placed inside the world folder
 * - anything else, including "/name", is a path in the user data folder; module, system and top-level
 *   world folders are refused in favour of the default
 * @param {string} setting
 * @param {string} worldId
 * @returns {{source: "data"|"s3", bucket: string|null, folder: string}}
 */
export function parseUploadLocation(setting, worldId) {
    const raw = setting?.trim() ?? "";
    const worldDefault = `worlds/${worldId}/${DEFAULT_UPLOAD_FOLDER}`;
    const tidy = (path) => path.replace(/\/{2,}/g, "/").replace(/^\/|\/$/g, "");

    const s3 = /^s3:\/{2,3}([^/]+)\/?(.*)$/i.exec(raw);
    if (s3) return { source: "s3", bucket: s3[1], folder: tidy(s3[2]) || DEFAULT_UPLOAD_FOLDER };

    let folder = tidy(raw);
    // Other URL schemes are not upload targets
    if (!folder || /^[a-z][a-z0-9+.-]*:/i.test(raw)) return { source: "data", bucket: null, folder: worldDefault };

    if (!folder.includes("/") && !raw.startsWith("/")) folder = `worlds/${worldId}/${folder}`;
    if (/^(modules|systems)(\/|$)|^worlds(\/[^/]+)?$/i.test(folder)) folder = worldDefault;
    return { source: "data", bucket: null, folder };
}

/**
 * @param {Date} [date]
 * @returns {string}  The local time as "YYYY-MM-DD HH:MM:SS"
 */
export function localTimestamp(date = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
        + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/**
 * Build an uploaded file's name: <YYYYMMDDHHMMSS>-<sanitized name>-<unique id>.<ext>
 * The id keeps an upload from replacing another one: Foundry overwrites images of the same name, and
 * most pasted images are called "image.png".
 * @param {string} original  Original file name; may be empty
 * @param {string} mime      Decides the extension, whatever the original name says
 * @param {string} id
 * @param {Date} [date]
 * @returns {string}
 */
export function uploadFileName(original, mime, id, date) {
    let base = sanitizeFileName(original).replace(/\.[^.]*$/, "").slice(0, MAX_BASE_LENGTH);
    if (!/[a-z0-9]/i.test(base)) base = "image";
    return `${localTimestamp(date).replace(/\D/g, "")}-${base}-${id}.${extFromMime(mime)}`;
}
