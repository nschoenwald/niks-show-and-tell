/**
 * Helpers for Foundry's detached windows: applications moved into a browser window of their own, with a
 * separate document. Listeners on the main document don't see events there, and elements created there
 * fail `instanceof` checks against the main window's classes.
 */

/**
 * Run a setup function for the main window and for every detached window, including ones opened later.
 * @param {(win: Window) => void} setup
 */
export function forEachWindow(setup) {
    for (const win of allWindows()) setup(win);
    Hooks.on("openDetachedWindow", (_id, win) => setup(win));
}

/** @returns {Window[]}  The main window and all open detached windows */
export function allWindows() {
    const detached = foundry.applications.detached?.windows?.values() ?? [];
    return [window, ...Array.from(detached, (descriptor) => descriptor.window)];
}

/**
 * Render options that open an application in the same window as an existing element's document.
 * @param {Window} [view]
 * @returns {object}
 */
export function renderOptionsFor(view) {
    const inDetached = view && (view !== window) && foundry.applications.detached.windows.has(view.id);
    return inDetached ? { force: true, window: { windowId: view.id } } : { force: true };
}

/**
 * @param {any} target
 * @returns {boolean}  Whether an event target is an element, whichever window it belongs to
 */
export function isElement(target) {
    return target?.nodeType === 1;
}

/**
 * @param {any} target
 * @returns {boolean}  Whether an event target is an <img>, whichever window it belongs to
 */
export function isImageElement(target) {
    return isElement(target) && (target.localName === "img");
}

/**
 * Open an image in Foundry's image viewer.
 * @param {string} src
 * @param {string} title
 * @param {Window} [view]  The window to open it in
 */
export function openImagePopout(src, title, view) {
    new foundry.applications.apps.ImagePopout({ src, window: { title } }).render(renderOptionsFor(view));
}
