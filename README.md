# Docs+

Shows Word (DOCX) and Hangul (HWP, HWPX) documents in the file tabs of [Paseo](https://paseo.sh), and follows them while an agent writes them.

![Docs+](assets/word.png)

![Docs+](assets/hangul.png)

What it does, its settings and its limits are described in [OVERVIEW.md](OVERVIEW.md).

## Install

Needs Paseo 0.22.4 or later.

```bash
paseo plugin install github:letmypeoplegosurfing/paseo-docs-plus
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
