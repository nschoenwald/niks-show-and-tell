# Nik's Show & Tell

![Foundry v14](https://img.shields.io/badge/foundry-v14-orange)
![Latest Release](https://img.shields.io/badge/release-v14.18.0-blue)
[![Latest Downloads](https://img.shields.io/github/downloads/nschoenwald/niks-show-and-tell/latest/module.zip?label=latest%20downloads)](https://github.com/nschoenwald/niks-show-and-tell/releases/latest)
[![Total Downloads](https://img.shields.io/github/downloads/nschoenwald/niks-show-and-tell/module.zip?label=total%20downloads)](https://github.com/nschoenwald/niks-show-and-tell/releases)

**Nik's Show & Tell** is a module for Foundry VTT that makes sharing images with your players seamless and effortless. Whether it's a handout in a journal, a random image from the web, or a file on your computer, sharing it is just a click or a paste away.

---

## Compatibility

- **Foundry VTT**: V14 (14.371 or newer)
- **System**: System-agnostic (works with any game system)
- **Languages**: English, German and French, see [Languages](#languages). Foundry shows the module in the language set under *Configure Settings → Language*; any text not yet translated falls back to English.

---

## Features

### 🖱️ Context Menu

Right-click on any image in Foundry (Journal Entries, Image Popouts, chat messages, etc.) to access the Show & Tell menu. It can also be used with the keyboard: arrow keys move between entries, Enter chooses one, Escape closes the menu. On chat messages, choose **Image Options** in Foundry's own right-click menu to open it. The menu, pasting and dropping also work in windows you have detached from Foundry.

*   **View**: Open the image in a full-size viewer.
*   **Show to Players** (GM only): Pop the image up on players' screens — great for handouts — without posting it to chat. A dialog lets you add a caption, change the window title players see (so a file name doesn't give anything away) and show the image to everyone or only to selected users, with the same quick-pick buttons as whispers. Only connected users are listed, since a shown image isn't delivered later; the list updates when someone connects or disconnects. Your last selection is preselected.
*   **Post to Chat**: Share the image to the chat log — post it for everyone or whisper it to specific users, with an optional caption.
*   **Copy Link**: Copy the image's link to your clipboard.
*   **Copy Image**: Copy the image itself to your clipboard (as PNG, the format browsers can copy). Animated images copy their link instead, so the animation isn't lost.
*   **Download**: Save the original image file to your computer.

### 📋 Clipboard & Drag/Drop

*   **Paste to Share**: Press `Ctrl+V` (or `Cmd+V`) in the chat input to paste an image from your clipboard. Set **Paste Images** to "Anywhere outside text fields" to paste from anywhere in Foundry instead. A single dialog shows a preview and lets you add a caption and pick who sees it (everyone or a whisper) — the image is uploaded when you post it. If the upload fails, the dialog stays open so you can retry. Pasting into other text fields or editors (e.g. journal pages) works as normal and is not intercepted, and neither is copied text that contains images. By default, pastes elsewhere (e.g. on the canvas) are left to Foundry and other modules, such as ones that create tiles from pasted images.
*   **Drag & Drop**: Drag an image file (or an image from a web page) onto the Chat Log — including a popped-out chat — or the chat input to upload and share it. Items and other Foundry documents dropped on the chat input still become links.
*   **No Duplicate Uploads**: Images that are already on your Foundry server (e.g. copied from a journal) are shared directly instead of being uploaded again.
*   **Players Without Upload Permission**: Optionally, a connected GM's client can upload pasted images for players who aren't allowed to upload files themselves. Players who can't upload at all are told right away when they paste.
*   **Safe URL Pasting**: Pasting a direct image URL (e.g., `.png`, `.jpg`, `.webp` links) into the chat input opens the sharing dialog instead of posting the raw URL, preventing accidental spoilers.

### 💬 Chat Integration

*   **Clickable Images**: Images shared in chat can be clicked to open them in a full-size popout viewer.
*   **Tidy Chat Log**: Shared images are limited in height (300px by default, adjustable per user) so tall images don't take over the chat.
*   **Auto URL-to-Image**: Image links typed into chat messages are shown as images. Links inside code blocks, links that are already part of an image, and links to web pages about an image (e.g. Wikipedia's "File:" pages) are left alone.
*   **Whisper Support**: When sharing images, post them publicly or whisper them to specific users. Connected users are listed first, quick-pick buttons select all players or all GMs, and your last whisper recipients are preselected. Whispering with nobody selected is blocked, so an image is never posted publicly by accident.
*   **Captions**: Add flavor text or descriptions to your images directly in the share dialog.

### 🔗 Integration Hooks (for Module Developers)

Nik's Show & Tell exposes Foundry hooks so other modules can integrate cleanly:

| Hook | Args | Type | Description |
|---|---|---|---|
| `niksShowAndTellContextMenuOpen` | `(src)` | `callAll` | Fired when the right-click context menu opens for an image. |
| `niksShowAndTellGetMenuButtons` | `(entries, src)` | `callAll` | Fired when building the context menu. Add, change or remove entries in `entries`. An entry is `{ id, label, icon, callback }`: `icon` holds Font Awesome classes (e.g. `"fa-solid fa-star"`), `callback` is called with `(src, event)`. The older `name` (for `label`) and an `<i>` element's HTML as `icon` still work. |
| `niksShowAndTellPasteImage` | `(dataUrl, file)` | `call` | Fired before the share dialog opens for a pasted or dropped image (and for images that only exist in your browser, shared from the menu). Return `false` to suppress the dialog. `dataUrl` is the image's URL, or the original file as a `data:` URL; `file` is `null` for URL-only pastes. |
| `niksShowAndTellImageUploaded` | `(path, file)` | `callAll` | Fired after a successful upload with the final server path and uploaded `File`. |
| `niksShowAndTellShareImage` | `(src, caption)` | `call` | Fired right before any image is posted to chat (all entry points), with the final caption. Return `false` to cancel the share. |
| `niksShowAndTellShared` | `(src, caption)` | `callAll` | Fired after an image is successfully posted to chat. |

### 🚀 Optimization & Quality of Life

*   **Automatic Compression**: Images — pasted, dropped or shared by link — are automatically compressed to **WebP** format client-side before uploading (only when that makes them smaller), saving server space and bandwidth. Compression can be turned off, and oversized images can optionally be shrunk to a maximum size.
*   **Animated Image Support**: Animated GIF, APNG, WebP and AVIF images are detected and uploaded as-is, so they keep animating in chat. When you copy an animated image from a web page, the original animated file is used instead of the browser's static snapshot (where the source site allows it).
*   **Smart Previews**: The sharing dialog shows a thumbnail preview of the image you are about to send.
*   **Unique Filenames**: Uploaded files are automatically given a timestamp and a short unique ID, so an upload never replaces another image.
*   **Organized Uploads**: Optionally store uploads in one subfolder per user or per month.

## Usage

1.  **From Journals/Popouts**: Right-click any image → choose an action from the context menu.
2.  **From Clipboard**: Copy an image (e.g., from a browser or screenshot tool), then press `Ctrl+V` in the chat input. Review the preview, optionally add a caption, then click "Post Publicly" or pick recipients and click "Whisper" (Enter posts publicly).
3.  **From Files**: Drag and drop an image file onto the chat log area.
4.  **From URLs**: Paste a direct image URL into the chat input to share it via the dialog.

## Settings

The settings are grouped into sections. Players only see **Your Preferences**.

### Sharing

*   **Minimum Required Role**: Set the minimum user role required to use image sharing features (Player, Trusted Player, Assistant GM, or Game Master).
*   **Enable Drag & Drop**: Toggle drag-and-drop image support on the chat log.

### Uploads

*   **Upload Location**: Choose the folder where pasted and dropped images are stored. A folder name on its own is a folder inside the world folder; with a leading slash (`/uploads`) it is a folder at the top of the user data, which is also what picking such a folder gives you. `s3://bucket/folder` uploads to an S3 bucket.
*   **Organize Uploads**: Store uploads directly in the upload location, or in one subfolder per user or per month. Only GMs can create folders in Foundry, so a connected GM's client creates missing ones for players; without a GM online, images go directly into the upload location.
*   **Upload via GM for Players Without Upload Permission**: Off by default. When enabled, users who may share images but lack Foundry's "Upload New Files" permission can still share pasted images — the active GM's client uploads them (images only, up to 50 MB, no SVG). The image is sent to that GM only, not to every connected player. Requires a GM to be online.

### Compression

*   **Compress Images**: Convert pasted and dropped images to WebP (quality 0.8) before uploading. Disable to upload originals (e.g. detailed maps). Animated images and SVGs are never converted.
*   **Maximum Image Size**: When compressing, shrink images whose longest side exceeds this many pixels (e.g. 2048 for 4K screenshots). 0 keeps the original size (default).

**Maximum Image Size** is greyed out while **Compress Images** is off.

### Your Preferences (per user)

*   **Paste Images**: Share pasted images only when pasting into the chat input (default), anywhere outside text fields, or never.
*   **Image Right-Click Menu**: Open the Show & Tell menu always, everywhere except character/item sheets, only while holding Shift, or never.
*   **Chat Image Maximum Height**: Maximum height of images shared in chat, in pixels. Set to 0 for no limit.
*   **Debug Logging**: Log details about pasting, compressing and uploading to the browser console, for troubleshooting.

Changes to the role, paste and drag & drop settings take effect immediately, without reloading.

---

## Languages

🇬🇧 English · 🇩🇪 Deutsch · 🇫🇷 Français (thanks Kameleau)

Translations into other languages by native speakers are welcome as an issue or pull request.

---

## Modules by Nik

All modules by Nik, with what they do: **[nschoenwald.github.io](https://nschoenwald.github.io/)**
