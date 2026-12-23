import { MODULE_ID } from "../constants.js";
import { log, UserFacingError } from "../helpers.js";

const SOCKET_NAME = `module.${MODULE_ID}`;

/** Requests awaiting the GM's answer, by request ID. */
const pending = new Map();

/** Handlers for requests that arrive on the active GM's client, by action. */
const handlers = new Map();

export function initSocket() {
    game.socket.on(SOCKET_NAME, onMessage);
}

/**
 * Register how the active GM's client answers a request. The handler gets the request's payload and the
 * user who sent it, and returns the result. A thrown UserFacingError is shown to that user.
 * @param {string} action
 * @param {(payload: object, requester: User) => Promise<any>} handler
 */
export function onRequest(action, handler) {
    handlers.set(action, handler);
}

/** @returns {User|null}  The active GM, unless that is the current user */
export function otherActiveGM() {
    const gm = game.users.activeGM;
    return gm && (gm !== game.user) ? gm : null;
}

/**
 * Send a request to the active GM's client only, and wait for the answer.
 * @param {string} action
 * @param {object} payload
 * @param {number} timeout  In milliseconds
 * @returns {Promise<any>}
 * @throws {UserFacingError}
 */
export function requestFromGM(action, payload, timeout) {
    const gm = otherActiveGM();
    if (!gm) return Promise.reject(new UserFacingError("Notifications.RelayTimeout"));
    const requestId = foundry.utils.randomID();
    log.debug("Request to the GM's client:", { action, requestId, gm: gm.name });
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            pending.delete(requestId);
            reject(new UserFacingError("Notifications.RelayTimeout"));
        }, timeout);
        pending.set(requestId, { resolve, reject, timer, gmId: gm.id });
        game.socket.emit(SOCKET_NAME, { action, requestId, payload }, { recipients: [gm.id] });
    });
}

/**
 * @param {object} message
 * @param {string} senderId  Set by the server, so it cannot be forged by the sender
 */
function onMessage(message, senderId) {
    if (message?.action === "reply") onReply(message, senderId);
    else if (handlers.has(message?.action) && game.user.isActiveGM) answer(message, senderId);
}

async function answer({ action, requestId, payload }, senderId) {
    const requester = game.users.get(senderId);
    if (!requester) return;
    const reply = (data) => game.socket.emit(SOCKET_NAME, { action: "reply", requestId, ...data }, { recipients: [senderId] });
    try {
        reply({ result: await handlers.get(action)(payload ?? {}, requester) });
    } catch (err) {
        if (!(err instanceof UserFacingError)) log.error(`Request "${action}" from ${requester.name} failed:`, err);
        // The key, not the message: the requester may use another language
        reply({ error: err.key ?? "Notifications.UploadFailed" });
    }
}

function onReply({ requestId, result, error }, senderId) {
    const request = pending.get(requestId);
    if (!request || (request.gmId !== senderId)) return;
    pending.delete(requestId);
    clearTimeout(request.timer);
    if (error) request.reject(new UserFacingError(error));
    else request.resolve(result);
}
