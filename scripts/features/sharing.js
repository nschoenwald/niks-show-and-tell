import { HOOKS, MODULE_ID } from "../constants.js";
import { fileToDataUrl, localize, log } from "../helpers.js";
import { isLocalOnlyUrl, normalizeSrc, serverPath } from "../image/urls.js";
import { setSetting, SETTINGS } from "../settings.js";
import { Uploads } from "../uploads/uploads.js";
import { buildMessageContent } from "./chat-images.js";
import { ShareDialog } from "./share-dialog.js";

/**
 * The entry points for sharing an image to chat, used by the image menu, paste and drop.
 */
export const Sharing = {
    /**
     * Share an image every user can load already: a path on this server or a web URL.
     * Opens the share dialog.
     * Images that only exist in this browser (data:/blob:) are uploaded first.
     * @param {string} src
     * @param {Window} [view]  The window to open the dialog in
     */
    async shareImage(src, view) {
        if (isLocalOnlyUrl(src)) return this.shareNewImage({ url: src }, view);
        const path = normalizeSrc(src);
        ShareDialog.open({ previewUrl: path, resolvePath: () => path }, view);
    },

    /**
     * Share a pasted or dropped image. Images already on this server are shared by their path;
     * anything else is uploaded when the user clicks a share button in the dialog.
     * @param {object} source
     * @param {File} [source.file]  An in-memory image file
     * @param {string} [source.url] A server path, web URL, data: or blob: URL
     * @param {Window} [view]  The window to open the dialog in
     */
    async shareNewImage({ file, url } = {}, view) {
        // Other modules may take over the image. Encoding a file is costly, so it only happens
        // when a handler is registered.
        if (Hooks.events[HOOKS.PASTE_IMAGE]?.length) {
            const dataUrl = url ?? await fileToDataUrl(file);
            if (Hooks.call(HOOKS.PASTE_IMAGE, dataUrl, file ?? null) === false) return;
        }

        const existingPath = file ? null : serverPath(url);
        if (!existingPath && !Uploads.canUpload) {
            ui.notifications.warn(localize("Notifications.NoUploadPermission"));
            return;
        }
        log.debug("Sharing new image:", { file: file && { name: file.name, size: file.size, type: file.type }, url, existingPath });

        // Files are previewed through an object URL instead of a (potentially multi-MB) data: URL
        const previewUrl = file ? URL.createObjectURL(file) : url;
        // A successful upload is kept, so a retry after a failed post doesn't upload again
        let path = existingPath;
        ShareDialog.open({
            previewUrl,
            needsUpload: !existingPath,
            resolvePath: async (signal) => path ??= await Uploads.upload({ file, url }, { signal }),
            onClose: () => file && URL.revokeObjectURL(previewUrl)
        }, view);
    },

    /**
     * Choose who to show an image to, then pop it up on their screens. GM only.
     * @param {string} src     Server path or web URL
     * @param {string} title   Suggested window title of the popout
     * @param {Window} [view]  The window to open the dialog in
     */
    showImage(src, title, view) {
        const path = normalizeSrc(src);
        ShareDialog.open({ mode: "show", previewUrl: path, imageTitle: title, resolvePath: () => path }, view);
    },

    /**
     * Pop an image up on other users' screens with Foundry's own image sharing.
     * @param {string} path
     * @param {object} [options]
     * @param {string} [options.title]    Window title of the popout
     * @param {string} [options.caption]
     * @param {string[]} [options.users]  User IDs; everyone when omitted
     */
    show(path, { title = "", caption, users } = {}) {
        foundry.documents.collections.Journal.showImage(normalizeSrc(path), { title, caption, users: users ?? [] });
        // Preselect the same users next time
        if (users) setSetting(SETTINGS.LAST_SHOW_TARGETS, users);
    },

    /**
     * Post an image to chat.
     * @param {string} path         Server path or web URL
     * @param {string} [caption]
     * @param {string[]} [whisper]  User IDs; public when omitted
     * @returns {Promise<boolean>}  false when another module cancelled the share
     */
    async post(path, caption = "", whisper) {
        const src = normalizeSrc(path);
        // Other modules may cancel the share
        if (Hooks.call(HOOKS.SHARE_IMAGE, src, caption) === false) return false;
        const data = {
            content: buildMessageContent(src, caption),
            flags: { [MODULE_ID]: { image: src } }
        };
        if (whisper) data.whisper = whisper;
        await ChatMessage.implementation.create(data);
        // Preselect the same recipients next time
        if (whisper) setSetting(SETTINGS.LAST_WHISPER_TARGETS, whisper);
        Hooks.callAll(HOOKS.SHARED, src, caption);
        return true;
    }
};
