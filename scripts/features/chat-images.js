import { MODULE_ID } from "../constants.js";
import { canUserShare } from "../helpers.js";
import { findImageUrls } from "../image/formats.js";
import { normalizeSrc } from "../image/urls.js";
import { forEachWindow, isElement, openImagePopout } from "../windows.js";

/** Class of the <figure> around a shared image. */
const SHARED_CLASS = `${MODULE_ID}-image`;
/** Class of an image URL typed into chat that was embedded. */
const EMBED_CLASS = `${MODULE_ID}-embed`;
/** Class of shared images in messages from versions before 14.11. */
const LEGACY_CLASS = `${MODULE_ID}-chat-image`;

/** Images in chat messages that open a popout when clicked. */
const CLICKABLE_IMAGES = `.${SHARED_CLASS} img, img.${EMBED_CLASS}, img.${LEGACY_CLASS}`;

/** Text inside these elements is left alone when embedding image URLs. */
const NO_EMBED_INSIDE = "code, pre, textarea, script, style";

export const ChatImages = {
    init() {
        Hooks.on("preCreateChatMessage", onPreCreateChatMessage);
    },

    /** Delegated, so it covers the sidebar, popped-out chat and chat notifications alike. */
    activateListeners() {
        forEachWindow((win) => win.document.addEventListener("click", (event) => {
            const img = isElement(event.target) ? event.target.closest(CLICKABLE_IMAGES) : null;
            if (!img?.closest(".chat-message")) return;
            const src = img.getAttribute("src");
            if (src) openImagePopout(src, img.alt || "", win);
        }));
    }
};

/**
 * Build the chat message content for a shared image.
 * @param {string} src
 * @param {string} [caption]
 * @returns {string}
 */
export function buildMessageContent(src, caption = "") {
    const figure = document.createElement("figure");
    figure.className = SHARED_CLASS;
    const img = document.createElement("img");
    img.setAttribute("src", src);
    img.alt = caption;
    figure.append(img);
    if (caption) {
        const figcaption = document.createElement("figcaption");
        figcaption.textContent = caption;
        figure.append(figcaption);
    }
    return figure.outerHTML;
}

/** Embed image URLs typed or pasted into a chat message as images. */
function onPreCreateChatMessage(message) {
    if (message.flags?.[MODULE_ID] || !canUserShare()) return;
    // The message's current content, not the creation data: another module may have changed it already
    const { content } = message;
    if (!content || !findImageUrls(content).length) return;
    const embedded = embedImageUrls(content);
    if (embedded !== null) message.updateSource({ content: embedded });
}

/**
 * Replace image URLs in the text of an HTML fragment with <img> elements. Only text is looked
 * at, so URLs in attributes (an existing image's src, a link's href) stay as they are.
 * @param {string} html
 * @returns {string|null}  The new HTML, or null if nothing was embedded
 */
export function embedImageUrls(html) {
    const template = document.createElement("template");
    template.innerHTML = html;
    const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    while (walker.nextNode()) {
        if (!walker.currentNode.parentElement?.closest(NO_EMBED_INSIDE)) textNodes.push(walker.currentNode);
    }

    let changed = false;
    for (const node of textNodes) {
        const parts = [];
        let end = 0;
        for (const { index, url } of findImageUrls(node.data)) {
            const img = document.createElement("img");
            img.className = EMBED_CLASS;
            img.setAttribute("src", normalizeSrc(url));
            img.alt = "";
            parts.push(node.data.slice(end, index), img);
            end = index + url.length;
        }
        if (!parts.length) continue;
        parts.push(node.data.slice(end));
        node.replaceWith(...parts.filter((part) => part !== ""));
        changed = true;
    }
    return changed ? template.innerHTML : null;
}
