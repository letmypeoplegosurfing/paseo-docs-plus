Docs+ opens Word documents (DOCX, DOCM, DOTX, DOTM) and Hangul documents (HWP, HWPX) in file tabs. All formats share one viewer.

The view follows the file. When an agent or another program saves the document, the tab shows the new version and keeps your place and zoom. A file that is still being written does not replace the version on screen. New and rewritten lines are marked in green, and a button in the toolbar goes to each of them. Turn on **Follow changes** to go to the first change after every save. **Highlight changes** switches the green marks on and off for all documents on the host. Deleted text and changes of formatting are shown but not marked.

- Search with **Ctrl+F** or **⌘F**. **Enter** goes to the next match and **Shift+Enter** to the previous one. Search ignores case and spaces.
- Select and copy text.
- Go to a page by its number, zoom with the buttons, the keyboard or a pinch, or fit the page to the width.

The viewer is read-only. Hangul documents are drawn on the Paseo host by rhwp, a WebAssembly library that is part of the plugin. Word documents are drawn in the app by docx-preview. Documents are not sent anywhere else and the plugin downloads nothing.

Limits:

- Fonts that are not installed on your device are replaced, so line breaks can differ from Word and Hancom Office.
- Word files store page breaks only if the program that saved them did. Without them, several pages appear as one long page.
- Older Word files (DOC) and documents with a password are not supported.
- Hangul documents can have up to 200 MB. Marking changes and the first search read every page, which takes about a second per 100 pages.

The interface is available in English, Arabic, Chinese (Simplified), French, Japanese, Korean, Portuguese (Brazil), Russian and Spanish.
