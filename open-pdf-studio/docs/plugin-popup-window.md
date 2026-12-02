# Extensions: one pop-up window

On the desktop an extension can open one separate, native window from a click,
to move a panel out of the app and onto another screen.

```js
button.addEventListener('click', () => {
  const venster = window.open('', 'panel', 'popup=yes,width=420,height=620');
  if (!venster) return; // refused: see below
  venster.document.body.appendChild(panel);
});
```

## What is allowed

- A blank pop-up only: the address must be empty (`about:blank`).
- One at a time. A second `window.open` while one is open returns `null`.
- Opened by the page itself, from a real click. Links with a target and other
  addresses are refused, as before.

Anything else returns `null`, so check the result.

## What you get

- A window without a title bar. The panel inside draws its own bar and moves
  the window by it.
- It can be made larger and smaller by its edges and corners, down to
  200 × 150 pixels.
- The pop-up shares the page context of the window that opened it. A DOM node
  moved into it keeps its event handlers and its state.
- Its size and position are not remembered between sessions.

## Closing it

Close it through the window API. A script's `window.close()` alone leaves the
empty native window behind.

```js
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';

const venster = await WebviewWindow.getByLabel('extensie-venster');
await venster?.close();
```

## Limits

- Desktop only. Mobile builds do not have it.
- Tried on Windows. On macOS and Linux the same code is built in, but it has
  not been tried there.
