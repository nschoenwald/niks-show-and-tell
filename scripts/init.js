import { ChatImages } from "./features/chat-images.js";
import { ImageMenu } from "./features/image-menu.js";
import { PasteDrop } from "./features/paste-drop.js";
import { Uploads } from "./uploads/uploads.js";
import { applyChatImageMaxHeight, registerSettings } from "./settings.js";

Hooks.once("init", () => {
    registerSettings();
    // Before the chat log first renders
    applyChatImageMaxHeight();
    ChatImages.init();
    ImageMenu.initChatEntry();
});

Hooks.once("ready", () => {
    Uploads.init();
    ImageMenu.init();
    ChatImages.activateListeners();
    PasteDrop.init();
});
