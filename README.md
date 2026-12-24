# Docs+

**Your agent edits the document. You watch it happen.** Docs+ opens Word and Hangul files in [Paseo](https://paseo.sh) and updates the page after every save.

![A Word document that grows as it is saved, with new text marked in green](assets/live.gif)

No more switching to an office app and reloading to see what the agent wrote.

- **Live after every save.** Your place and zoom stay as they are.
- **New text is marked in green.** Jump from change to change, let the view follow them, or switch the marks off.
- **Word and Hangul in one viewer:** DOCX, HWP and HWPX, with search, text selection and page numbers.
- **Documents stay with you.** They are drawn on your Paseo host and in the app, and are not sent anywhere else.

![A Hangul document](assets/hangul.png)

The viewer is read-only.

Everything it does, and its limits: [OVERVIEW.md](OVERVIEW.md).

## Install

Needs Paseo 0.22.4 or later.

```bash
paseo plugin install letmypeoplegosurfing/docs-plus
```

Plugins are trusted code: the server part runs without a sandbox on the machine of the Paseo daemon.

## Develop

```bash
git clone https://github.com/letmypeoplegosurfing/paseo-docs-plus
cd paseo-docs-plus
npm install
npm run typecheck
paseo plugin install "$PWD"
```

Run `paseo plugin reload paseo-docs-plus` after a change.

## Third-party code

Hangul documents are drawn by [rhwp](https://www.npmjs.com/package/@rhwp/core), Word documents by [docx-preview](https://www.npmjs.com/package/docx-preview) with [JSZip](https://www.npmjs.com/package/jszip). The libraries are included in the repository, with their licences beside them in `server/vendor` and `client/vendor`. Run `npm run vendor` after updating them.
