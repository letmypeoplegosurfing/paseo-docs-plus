import assert from "node:assert/strict";
import test from "node:test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { withoutDoctypes } from "../engines/odf";

const DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>\n';
/** What macOS writes. */
const MANIFEST = `<!DOCTYPE manifest:manifest PUBLIC "-//OpenOffice.org//DTD Manifest 1.0//EN" "Manifest.dtd">`;
const CONTENT = `${DECLARATION}<office:document-content>도서관 &lt;!DOCTYPE&gt; 안내</office:document-content>`;

const read = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);
const packed = (parts: Record<string, string>) =>
  zipSync({
    mimetype: [strToU8("application/vnd.oasis.opendocument.text"), { level: 0 }],
    ...Object.fromEntries(Object.entries(parts).map(([name, text]) => [name, strToU8(text)])),
  });

test("the document type of OpenDocument files is taken out and all else stays", () => {
  const root = '\n<manifest:manifest xmlns:manifest="urn:x"/>\n';
  const bytes = withoutDoctypes(
    packed({ "META-INF/manifest.xml": DECLARATION + MANIFEST + root, "content.xml": CONTENT }),
  );
  assert.equal(read(bytes, "META-INF/manifest.xml"), DECLARATION + root);
  assert.equal(read(bytes, "content.xml"), CONTENT);
  assert.equal(Object.keys(unzipSync(bytes))[0], "mimetype");
});

test("a document without a document type stays the same bytes", () => {
  const bytes = packed({ "META-INF/manifest.xml": `${DECLARATION}<manifest/>`, "content.xml": CONTENT });
  assert.equal(withoutDoctypes(bytes), bytes);
  // One in the text, or in a file that is none of the document's own, is not touched.
  const other = packed({ "content.xml": `<a><![CDATA[${MANIFEST}]]></a>`, "Object 1/content.xml": MANIFEST });
  assert.equal(withoutDoctypes(other), other);
  const notZip = strToU8("text");
  assert.equal(withoutDoctypes(notZip), notZip);
});

test("nothing that a document type declares or refers to is used", () => {
  const declared = `<!DOCTYPE a [<!ENTITY secret SYSTEM "file:///etc/hosts"> <!ENTITY b "]>">]>`;
  const bytes = withoutDoctypes(packed({ "content.xml": `\ufeff${DECLARATION}<!-- a > b -->${declared}<a>&secret;&b;</a>` }));
  // The references stay, so the engine refuses the file.
  assert.equal(new TextDecoder("utf-8", { ignoreBOM: true }).decode(unzipSync(bytes)["content.xml"]),
    `\ufeff${DECLARATION}<!-- a > b --><a>&secret;&b;</a>`);
});

test("a long start without a document type is read quickly", () => {
  const started = performance.now();
  const bytes = packed({ "content.xml": `${"<!-- a --> ".repeat(900)}<a/>`, "styles.xml": "<!--".repeat(2400) });
  assert.equal(withoutDoctypes(bytes), bytes);
  assert.ok(performance.now() - started < 500);
});
