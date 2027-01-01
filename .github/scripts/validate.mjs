import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";

const html = readFileSync("index.html", "utf8");
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(([, , body]) => body.trim());
assert.ok(scripts.length > 0, "No inline JavaScript was found.");

for (let i = 0; i < scripts.length; i += 1) {
  const [, attributes, body] = scripts[i];
  const isModule = /\btype\s*=\s*["\']module["\']/i.test(attributes);
  const filename = ".tmp-inline-" + i + "." + (isModule ? "mjs" : "js");
  writeFileSync(filename, body);
  const result = spawnSync(process.execPath, ["--check", filename], { encoding: "utf8" });
  unlinkSync(filename);
  if (result.status !== 0) {
    process.stderr.write(result.stderr || result.stdout || ("Syntax check failed for " + filename));
    process.exit(1);
  }
}

assert.match(html, /<main\b[^>]*id=["\']root["\']/i, "The app root must be a main landmark.");
assert.match(html, /<meta\b[^>]*name=["\']viewport["\']/i, "A responsive viewport declaration is required.");
assert.match(html, /role=["\']dialog["\'][^>]*aria-labelledby=/i, "The account dialog must have an accessible name.");
assert.match(html, /prefers-reduced-motion\s*:\s*reduce/i, "Reduced-motion preferences must be respected.");
assert.match(html, /:focus-visible/i, "Keyboard focus styles are required.");

const buttons = [...html.matchAll(/<button\b[^>]*>/gi)].map((match) => match[0]);
assert.ok(buttons.length > 0, "No buttons were found.");
for (const button of buttons) {
  assert.match(button, /\btype\s*=\s*["\'](?:button|submit|reset)["\']/i, "Button is missing an explicit type: " + button);
}

const controls = [...html.matchAll(/<(?:input|select|textarea)\b[^>]*>/gi)].map((match) => match[0]);
for (const control of controls) {
  const id = (control.match(/\bid=["\']([^"\']+)["\']/i) || [])[1];
  if (!id) continue;
  const escapedId = id.replace(/[.*+?^\u0024{}()|[\]\\]/g, "\\$&");
  const labelPattern = new RegExp('<label\\b[^>]*\\bfor=["\\\']' + escapedId + '["\\\']', "i");
  assert.match(html, labelPattern, "Form control " + id + " must have an associated label.");
}

const images = [...html.matchAll(/<img\b[^>]*>/gi)].map((match) => match[0]);
for (const image of images) assert.match(image, /\balt\s*=/i, "Image is missing alt text: " + image);

assert.match(html, /aria-live=["']assertive["']/i, "Account-settings errors must be announced assertively.");
assert.match(html, /aria-live=["']polite["']/i, "Loading and non-critical status updates must be announced politely.");
assert.match(html, /if\s*\(\s*!modal\.contains\(document\.activeElement\)\s*\)\s*\{\s*event\.preventDefault\(\);\s*\(event\.shiftKey\s*\?\s*last\s*:\s*first\)\.focus\(\);/s, "The settings dialog must redirect escaped keyboard focus to the appropriate boundary control.");
assert.match(html, /getClientRects\(\)\.length\s*>\s*0/, "The dialog focus loop must exclude hidden controls.");
assert.match(html, /id=["']inv-item-cost["'][^>]*min=["']0\.01["'][^>]*required/i, "Invoice item cost must be positive and required.");
assert.match(html, /id=["']inv-delivery-cost["'][^>]*min=["']0["'][^>]*required/i, "Invoice delivery cost must be supplied and non-negative.");

// Vendor profile updates must not include the image field until Firestore rules are reviewed.
assert.match(html, /let profileImageDraftRequest = 0/, "Vendor image draft processing must have a request generation guard.");
assert.match(html, /const requestId=\+\+profileImageDraftRequest/, "Each vendor image selection must invalidate older asynchronous processing.");
assert.match(html, /requestId!==profileImageDraftRequest\|\|!state\.settingsOpen\|\|state\.currentUser\?\.id!==userId/, "Stale vendor image reads must not overwrite the current draft or show stale errors.");
assert.match(html, /function removeVendorImage\(\)\s*\{[\s\S]*?profileImageDraftRequest\+=1/, "Removing a vendor image must invalidate any in-flight selection.");

const saveProfile = html.match(/async function saveAccountSettings\(e\)\s*\{([\s\S]*?)\n\}/);
assert.ok(saveProfile, "The account settings save handler must exist.");
assert.match(saveProfile[1], /updateDoc\(doc\(db,\s*["']users["'],\s*u\.id\),\s*updates\)/, "Profile details must be saved to the user's profile.");
assert.doesNotMatch(saveProfile[1], /updates\.profileImage\s*=/, "Profile detail updates must not write profileImage.");
assert.match(saveProfile[1], /imageChangePending/, "Pending image changes must be distinguished from detail saves.");
assert.match(saveProfile[1], /Profile details saved\. The image change was not saved/, "Users must be told when image changes are deferred.");
assert.doesNotMatch(saveProfile[1], /if\s*\(state\.profileImageDraft\)\s*\{[\s\S]*?return/, "An image draft must not block ordinary profile saves.");


// Beta security regression guards.
assert.match(html, /return\s*\{\.\.\.data,\s*id\s*:\s*d\.id/, "Firestore document IDs must override stored id fields.");
assert.match(html, /document\.addEventListener\(["']click["'],\s*event\s*=>\s*\{[\s\S]*?control\.dataset\.orderId/, "Record actions must use delegated event handlers and data attributes.");
assert.doesNotMatch(html, /onclick=["'][^"']*\$\{(?:o|v|u)\.id\}/, "Record IDs must not be interpolated into inline JavaScript handlers.");
assert.doesNotMatch(html, /onclick="[^"]*\$\{(?:o|v|u)\.id\}/, "No dynamic record ID may appear inside a quoted inline handler.");
assert.match(html, /async function assertOrderAction\(/, "Order actions must re-read current Firestore state before writing.");
assert.match(html, /phone:includePrivate\?/, "Private phone numbers must be omitted from public profile mappings.");
assert.match(html, /state\.currentUser\?\.role==="admin"&&\["disputed","refunded"\]\.includes\(status\)/, "Dispute records must only be fetched for administrators.");
assert.match(html, /Promise\.allSettled\(pending\.map/, "One failed dispute preload must not block the admin dashboard.");
assert.match(html, /Date\.now\(\)-lastActivityAt>=IDLE_TIMEOUT_MS/, "Idle timeout must be checked before activity resets the clock.");

process.stdout.write("Passed inline JavaScript syntax, UI structure, labels, buttons, images, dialog accessibility, live feedback, and invoice validation checks.\n");

// Client request regression guards: validate the frontend write contract without
// changing or attempting to validate live Firestore security rules.
const requestHandler = html.match(/async function submitRequest\(e\)\s*\{([\s\S]*?)\n\}/);
assert.ok(requestHandler, "The client request submission handler must exist.");
const requestBody = requestHandler[1];
assert.match(requestBody, /writeBatch\(db\)/, "Client requests must keep the order and initial history writes atomic.");
assert.match(requestBody, /doc\(collection\(db,\s*["']orders["']\)\)/, "Client requests must create an order document.");
assert.match(requestBody, /clientId:\s*auth\.currentUser\.uid/, "The order must identify the authenticated client.");
assert.match(requestBody, /vendorId,/, "The order must identify its selected vendor.");
assert.doesNotMatch(requestBody, /\bvendorName\s*:/, "Client order creation must not write vendorName because the reviewed Firestore create rule does not allow it.");
assert.match(requestBody, /itemDesc:\s*item/, "The order must include the validated item description.");
assert.match(requestBody, /status:\s*["']requested["']/, "New orders must start in the requested state.");
assert.match(requestBody, /queueHistory\(batch,\s*orderRef\.id,\s*["']requested["']\)/, "The initial requested status must be recorded in order history.");
assert.match(requestBody, /await batch\.commit\(\)/, "The client request batch must be committed.");
assert.match(html, /code\.includes\(["']permission-denied["']\)/, "Firestore permission failures must be translated into a user-facing message.");
