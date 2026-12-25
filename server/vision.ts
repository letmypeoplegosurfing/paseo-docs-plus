// The text recognition of macOS, through the system's own scripting. It needs no compiler, no
// permission and no network. The process stays alive between pages, because loading takes longer
// than reading. It gets a job per line and answers with a line, see Reader in recognition.ts.
export const VISION_SCRIPT = `
ObjC.import("Vision");
ObjC.import("AppKit");
ObjC.import("Quartz");
ObjC.bindFunction("CC_SHA256", ["pointer", ["pointer", "unsigned int", "pointer"]]);
const CROP_BOX = 1;
let open = { version: "", document: null };

function draw({ path, version, page: index, dpi, maxSide }) {
  if (open.version !== version) {
    open = { version, document: $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(path)) };
  }
  if (open.document.isNil() || open.document.isLocked) {
    open.version = "";
    throw new Error("The PDF file cannot be read");
  }
  const page = open.document.pageAtIndex(index);
  if (page.isNil()) throw new Error("The page is missing");
  const { width, height } = page.boundsForBox(CROP_BOX).size;
  const isTurned = Number(page.rotation) % 180 !== 0;
  const scale = Math.min(dpi / 72, maxSide / Math.max(width, height));
  const across = Math.max(1, Math.round((isTurned ? height : width) * scale));
  const down = Math.max(1, Math.round((isTurned ? width : height) * scale));
  const dots = $.NSMutableData.dataWithLength(across * down);
  const gray = $.CGColorSpaceCreateDeviceGray();
  const context = $.CGBitmapContextCreate(dots.mutableBytes, across, down, 8, across, gray, 0);
  $.CGContextSetGrayFillColor(context, 1, 1);
  $.CGContextFillRect(context, $.CGRectMake(0, 0, across, down));
  $.CGContextScaleCTM(context, scale, scale);
  page.drawWithBoxToContext(CROP_BOX, context);
  const image = $.CGBitmapContextCreateImage(context);
  $.CGContextRelease(context);
  $.CGColorSpaceRelease(gray);
  return { dots, size: across * down, image };
}
function fingerprint({ dots, size }) {
  const digest = $.NSMutableData.dataWithLength(32);
  $.CC_SHA256(dots.bytes, size, digest.mutableBytes);
  const letters = ObjC.unwrap(digest.base64EncodedStringWithOptions(0));
  return letters.replace(/[+]/g, "-").replace(/[/]/g, "_").replace(/=/g, "");
}
function read(image) {
  const request = $.VNRecognizeTextRequest.alloc.init;
  request.recognitionLevel = $.VNRequestTextRecognitionLevelAccurate;
  request.usesLanguageCorrection = true;
  // The first language decides in doubt. Korean finds English as well, but not the reverse.
  request.recognitionLanguages = $(["ko-KR", "en-US"]);
  request.automaticallyDetectsLanguage = true;
  const error = Ref();
  const handler = $.VNImageRequestHandler.alloc.initWithCGImageOptions(image, $());
  if (!handler.performRequestsError($([request]), error)) {
    throw new Error(ObjC.unwrap(error[0].localizedDescription));
  }
  const words = [];
  for (let index = 0; index < Number(request.results.count); index += 1) {
    const [candidate] = request.results.objectAtIndex(index).topCandidates(1).js;
    if (!candidate || Number(candidate.confidence) < 0.3) continue;
    const text = ObjC.unwrap(candidate.string).normalize("NFC");
    for (const { index: at, 0: word } of text.matchAll(/[^ ]+/g)) {
      const box = candidate.boundingBoxForRangeError($.NSMakeRange(at, word.length), null);
      if (box.isNil()) continue;
      const corners = [box.topLeft, box.topRight, box.bottomLeft];
      words.push([word, ...corners.flatMap(({ x, y }) => [x, 1 - y])
        .map((part) => Math.round(part * 1e5) / 1e5)]);
    }
  }
  return words;
}
function answer(job) {
  try {
    const picture = draw(job);
    try {
      const key = "vision-" + fingerprint(picture);
      const isKnown = $.NSFileManager.defaultManager.fileExistsAtPath(job.known + "/" + key + ".json");
      return { key, words: isKnown ? undefined : read(picture.image) };
    } finally {
      $.CGImageRelease(picture.image);
    }
  } catch (error) {
    return { failure: String(error.message || error) };
  }
}
function run() {
  const input = $.NSFileHandle.fileHandleWithStandardInput;
  const output = $.NSFileHandle.fileHandleWithStandardOutput;
  let text = "";
  for (;;) {
    const data = input.availableData;
    if (Number(data.length) === 0) return;
    text += ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding));
    const lines = text.split("\\n");
    text = lines.pop();
    for (const line of lines) {
      const reply = JSON.stringify(answer(JSON.parse(line))) + "\\n";
      output.writeData($(reply).dataUsingEncoding($.NSUTF8StringEncoding));
    }
  }
}`;
