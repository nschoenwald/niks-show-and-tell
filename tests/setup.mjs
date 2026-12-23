// Minimal stand-ins for the globals the tested modules read. No Foundry and no DOM.
const settings = { debugLogging: false };

globalThis.window = globalThis;
globalThis.location = new URL("https://game.example.com/game");
globalThis.document = { baseURI: "https://game.example.com/" };
globalThis.Hooks = { events: {}, on() {}, call: () => true, callAll() {} };
globalThis.game = {
    i18n: { localize: (key) => key, format: (key) => key, lang: "en" },
    settings: { get: (_module, key) => settings[key], set() {}, register() {} },
    world: { id: "greyhawk" }
};
