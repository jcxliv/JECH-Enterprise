// Runs inside the sandbox: opens pages in the browser, saves pictures of them,
// and prints the errors the pages report.
import { openTab, saveWhole, startBrowser, visit } from "./browser.mjs";

const [, , program, jobs, out] = process.argv, browser = startBrowser(program), errors = new Set();

for (const job of JSON.parse(jobs)) try {
  let done = () => {};
  const tab = await openTab(browser, job, (error) => errors.add(`${job.name}: ${error}`), (m) => { if (m.method === "Page.loadEventFired") done(); });
  await visit({ page: tab.page, loaded: () => new Promise((r) => { done = r; }) }, job.url);
  const { tooWide } = await saveWhole(tab.page, { ...job, to: `${out}/${job.file}` });
  if (tooWide) errors.add(`${job.name}: it is ${tooWide} pixels wide on a screen of ${job.w}, so people have to zoom or scroll sideways`);
  await tab.close();
} catch (err) { console.log(`Could not open ${job.name}: ${err.message}`); }
for (const error of [...errors].slice(0, 8)) console.log(`PAGE ERROR ${error}`);
browser.stop();
process.exit(0);
