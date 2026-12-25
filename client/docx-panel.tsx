import { type PluginFilePanelProps, useFileBytes, useTranslation } from "@getpaseo/plugin/client";
import { useState } from "react";
import { z } from "zod";
import { DocumentFrame } from "./document-frame";
import { messages } from "./messages";
import { RECEIVE_BYTES, sendBytes } from "./send-bytes";
import libraries from "./vendor/libraries.json";

const resultMessage = z.object({
  type: z.literal("result"),
  failure: z.object({ reason: z.string(), notZip: z.boolean() }).nullable(),
});

const STYLE = `
.docx-wrapper { display: contents !important; }
#pages section.docx { position: relative; margin: 0 !important; background: #fff; color: #000;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3); }`;

const SCRIPT = `${libraries.script}
${RECEIVE_BYTES}
const drawn = async () => {};
const countMatches = async (query) => pages.map((page) => rangesOn(readPage(page), query).length);
const pageLines = async () => pages.map(linesIn);
let latest = 0;
onBytes(async (file) => {
  const turn = (latest += 1);
  try {
    // Prepare it out of sight, so an update does not flash.
    const next = document.createElement("div");
    const styles = document.createElement("div");
    styles.hidden = true;
    await docx.renderAsync(file, next, styles, {
      ignoreLastRenderedPageBreak: false,
      experimental: true,
      useBase64URL: true,
      renderAltChunks: false,
    });
    if (turn !== latest) return;
    setPages([styles, ...next.children], [...next.querySelectorAll("section.docx")]);
    post({ type: "result", failure: null });
  } catch (error) {
    if (turn !== latest) return;
    const reason = String(error?.message ?? error);
    // Word stores documents with a password in another container than ZIP.
    post({ type: "result", failure: { reason, notZip: /zip|central directory/i.test(reason) } });
  }
});`;

export function DocxPanel(props: PluginFilePanelProps) {
  const { t } = useTranslation(messages);
  const content = useFileBytes(props.file);
  const [failure, setFailure] = useState<string>();
  return (
    <DocumentFrame
      panel={props}
      content={content.status === "ready" ? content.bytes : null}
      failure={content.status === "error" ? content.error.message : failure}
      style={STYLE}
      script={SCRIPT}
      send={sendBytes}
      onMessage={(value) => {
        const message = resultMessage.safeParse(value).data;
        if (!message) return;
        setFailure(message.failure?.notZip ? t("notDocx") : message.failure?.reason);
      }}
    />
  );
}
