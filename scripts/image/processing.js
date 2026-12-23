import { log, UserFacingError } from "../helpers.js";
import { getSetting, SETTINGS } from "../settings.js";
import { formatForMime, isAnimated, sniffImageMime } from "./formats.js";
import { absoluteUrl, isSameOrigin } from "./urls.js";

/** WebP quality of compressed uploads: visibly lossless for screenshots and art at a fraction of the size. */
const WEBP_QUALITY = 0.8;

/** Longest side of a rasterized SVG that is smaller than this (or has no size of its own). */
const VECTOR_SIZE = 1024;

/** How long downloading an image may take. */
const FETCH_TIMEOUT_MS = 60_000;

/**
 * Draw an image to a canvas and encode it. The canvas backing store (width × height × 4 bytes)
 * is released right away instead of waiting for garbage collection.
 * Browsers that can't encode the requested type (Safari and WebP) return a PNG: check the blob's type.
 * @param {CanvasImageSource & {width: number, height: number}} source  An ImageBitmap or loaded <img>
 * @param {object} [options]
 * @param {string} [options.type="image/png"]
 * @param {number} [options.quality]       Encoder quality for lossy types
 * @param {number} [options.maxDimension]  Downscale so the longest side is at most this; 0 = keep size
 * @param {number} [options.minDimension]  Upscale so the longest side is at least this (for vector images)
 * @returns {Promise<{blob: Blob, resized: boolean}>}
 */
export function encodeImage(source, { type = "image/png", quality, maxDimension = 0, minDimension = 0 } = {}) {
    const width = source.naturalWidth || source.width;
    const height = source.naturalHeight || source.height;
    const longest = Math.max(width, height);
    if (!longest) return Promise.reject(new Error("The image has no size"));
    let scale = 1;
    if (maxDimension > 0 && longest > maxDimension) scale = maxDimension / longest;
    else if (longest < minDimension) scale = minDimension / longest;

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            canvas.width = canvas.height = 0;
            if (blob?.size) resolve({ blob, resized: scale < 1 });
            else reject(new Error(`Encoding to ${type} returned no data`));
        }, type, quality);
    });
}

/**
 * Re-encode an image blob.
 * @param {Blob} blob
 * @param {object} [options]  See encodeImage
 * @returns {Promise<{blob: Blob, resized: boolean}>}
 */
export async function reencodeBlob(blob, options) {
    if (formatForMime(blob.type)?.vector) return rasterizeVector(blob, options);
    const bitmap = await createImageBitmap(blob);
    try {
        return await encodeImage(bitmap, options);
    } finally {
        bitmap.close();
    }
}

/** createImageBitmap can't read SVG blobs, an <img> can. */
async function rasterizeVector(blob, options) {
    const url = URL.createObjectURL(blob);
    try {
        const img = new Image();
        img.src = url;
        await img.decode();
        return await encodeImage(img, { minDimension: VECTOR_SIZE, ...options });
    } finally {
        URL.revokeObjectURL(url);
    }
}

/**
 * Fetch an image URL and return its original bytes (preserving animation), with the type its contents
 * have. data: and blob: URLs are read directly. If a cross-origin fetch is blocked, the image is
 * loaded through an <img> with CORS and rasterized instead (first frame only).
 * @param {string} url
 * @param {object} [options]
 * @param {AbortSignal} [options.signal]          Aborts the download
 * @param {number} [options.timeout]              In milliseconds; rejects with a TimeoutError
 * @param {boolean} [options.allowRasterize=true] Allow the rasterizing fallback
 * @returns {Promise<Blob>}
 */
export async function fetchImageBlob(url, { signal, timeout = FETCH_TIMEOUT_MS, allowRasterize = true } = {}) {
    signal = AbortSignal.any([AbortSignal.timeout(timeout), ...(signal ? [signal] : [])]);
    const href = absoluteUrl(url);
    const sameOrigin = isSameOrigin(href);
    const attempts = [{ mode: sameOrigin ? "same-origin" : "cors", signal }];
    // A cached copy loaded earlier by an <img> without CORS headers (common with S3) makes
    // CORS fetches fail, so retry cross-origin requests bypassing the HTTP cache.
    if (!sameOrigin) attempts.push({ mode: "cors", cache: "reload", signal });

    for (const init of attempts) {
        try {
            const response = await fetch(href, init);
            if (!response.ok) throw new Error(`HTTP status ${response.status}`);
            const blob = await response.blob();
            const type = await imageType(blob);
            if (!type) throw new Error(`Response is not an image (${blob.type || "unknown type"})`);
            return type === blob.type ? blob : new Blob([blob], { type });
        } catch (e) {
            if (signal.aborted) throw signal.reason;
            log.debug("Image fetch attempt failed:", init.cache ?? init.mode, e.message);
        }
    }
    if (!allowRasterize) throw new Error(`Could not fetch image: ${href}`);
    log.debug("Falling back to rasterizing the image:", href);
    return rasterizeUrl(href, !sameOrigin, signal);
}

/**
 * The type of an image: from its magic bytes, since servers (e.g. S3) and clipboards may report a
 * generic or wrong one, else the reported type if it is an image type.
 * @param {Blob} blob
 * @returns {Promise<string|null>}
 */
async function imageType(blob) {
    return await sniffImageMime(blob) ?? (blob.type.startsWith("image/") ? blob.type : null);
}

/**
 * Load an image URL into an <img> and encode it as PNG. Cross-origin images are requested with
 * CORS, since a canvas tainted by a non-CORS image cannot be exported.
 * @param {string} url
 * @param {boolean} useCors
 * @param {AbortSignal} signal
 * @returns {Promise<Blob>}
 */
async function rasterizeUrl(url, useCors, signal) {
    const img = new Image();
    if (useCors) img.crossOrigin = "anonymous";
    const { promise: aborted, reject } = Promise.withResolvers();
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    img.src = url;
    try {
        await Promise.race([img.decode(), aborted]);
        return (await encodeImage(img)).blob;
    } catch (e) {
        // Stops a download that is still running
        img.src = "";
        if (signal.aborted) throw signal.reason;
        log.debug("Rasterizing failed:", e.message);
        throw new Error(`The image could not be loaded, probably because of CORS restrictions: ${url}`);
    } finally {
        signal.removeEventListener("abort", onAbort);
    }
}

/**
 * Get an image ready for upload: re-encode it as WebP (downscaled to the "Maximum Image Size"
 * setting) when the "Compress Images" setting is on and that makes it smaller. Animated images are
 * never re-encoded, since a canvas keeps only their first frame, and neither are SVGs.
 * Formats Foundry or browsers can't handle are always converted.
 * @param {File} file
 * @returns {Promise<File>}   With the type its contents have
 * @throws {UserFacingError}  If the format can't be uploaded or converted
 */
export async function prepareForUpload(file) {
    const type = await imageType(file) ?? "";
    const format = formatForMime(type);
    const original = file.type === type ? file : new File([file], file.name, { type });
    if (format?.vector) return original;

    const mustConvert = !format || !!format.convert;
    const compress = getSetting(SETTINGS.COMPRESS_IMAGES);
    if (!mustConvert && (!compress || await isAnimated(original))) {
        log.debug("Uploading the original:", { compress, type, size: file.size });
        return original;
    }
    try {
        const { blob, resized } = await reencodeBlob(original, {
            type: "image/webp",
            quality: WEBP_QUALITY,
            maxDimension: compress ? Number(getSetting(SETTINGS.MAX_IMAGE_DIMENSION)) || 0 : 0
        });
        // A downscaled result is always used (it enforces the size limit); otherwise only when it is smaller
        if (!mustConvert && !resized && blob.size >= file.size) {
            log.debug("Compressed image is not smaller, keeping original:", { original: file.size, compressed: blob.size });
            return original;
        }
        log.debug("Compressed image:", { type: blob.type, original: file.size, compressed: blob.size, resized });
        return new File([blob], file.name, { type: blob.type });
    } catch (e) {
        if (mustConvert) {
            log.debug("Conversion failed:", type, e.message);
            throw new UserFacingError("Notifications.UnsupportedFormat");
        }
        log.warn("Compression failed, uploading original:", e);
        return original;
    }
}
