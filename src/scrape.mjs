import fs from "fs";
import puppeteer from "puppeteer";
import config from "./config.mjs";

const bindPageEventListeners = page => {
  page.on("framenavigated", frame => {
    const url = frame.url();
    if (url.startsWith("https://freesound.org")) {
      console.log(`* Navigated to "${url}"`);
    }
  });
};

const saveBufferToFile = async (strbuf, targetFile) => {
  return new Promise((resolve, reject) => {
    const buf = strToBuffer(strbuf);
    fs.writeFile(targetFile, buf, (err, text) => {
      if (err) reject(err);
      else resolve(targetFile);
    });
  });
  function strToBuffer(str) {
    const buf = new ArrayBuffer(str.length);
    const bufView = new Uint8Array(buf);
    for (var i = 0, strLen = str.length; i < strLen; i++) {
      bufView[i] = str.charCodeAt(i);
    }
    return Buffer.from(buf);
  }
};

const formatRegex = format => {
  formatRegex.cache = formatRegex.cache || {};
  const existingRegex = formatRegex.cache[format];
  if (existingRegex) {
    return existingRegex;
  } else {
    const newRegex = new RegExp(`(\.${format})+$`);
    formatRegex.cache[format] = newRegex;
    return newRegex;
  }
};

(async () => {
  const browser = await puppeteer.launch();
  const page = await browser.newPage();
  bindPageEventListeners(page);
  await page.goto("https://freesound.org/home/login/");
  console.log("- Typing in credentials");
  await page.type("#id_username", config.username);
  await page.type("#id_password", config.password);
  console.log("- Signing in");
  await page.click('input[value="login"]');
  await page.waitFor("#account_user");
  for (
    let pageIndex = config.startPage;
    pageIndex < config.startPage + config.maxPagesToScrape;
    pageIndex++
  ) {
    await page.goto(
      `https://freesound.org/search/?q=&s=created+desc&g=&advanced=1&f=duration%3A[0+TO+6]&page=${pageIndex}#sound`
    );
    const samplePageUrls = await page.$$eval("a.title", links =>
      links.map(link => link.href)
    );
    console.log(`- Found ${samplePageUrls.length} samples`);
    for (const url of samplePageUrls) {
      const samplePage = await browser.newPage();
      bindPageEventListeners(samplePage);
      await samplePage.goto(url);
      const author = await samplePage.$eval("#sound_author", e => e.innerText);
      console.log(`- Author: "${author}"`);
      const id = url
        .split("/")
        .map(s => s.trim())
        .filter(s => s.length > 0)
        .reverse()[0];
      console.log(`- Id: "${id}"`);
      const downloadUrl = await samplePage.$eval(
        "#download_button",
        e => e.href
      );
      console.log(`- Download url: "${downloadUrl}"`);
      const format = downloadUrl.split(".").reverse()[0];
      console.log(`- Format: "${format}"`);
      const title = await samplePage.$eval(
        "#single_sample_header > a:last-child",
        e => e.innerText
      );
      console.log(`- Raw sample title: "${title}"`);
      const sanitizedTitle = title
        .replace("'", "")
        .replace(/[^A-Za-z0-9]+/g, " ")
        .split(/\s+/)
        .join("_")
        .replace(formatRegex(format), "");
      console.log(`- Sanitized title: "${sanitizedTitle}"`);
      const filename = `${author}-${id}-${sanitizedTitle}.${format}`.toLowerCase();
      const filepath = `${config.samplesFolder}\\${filename}`;
      console.log(`- Filepath: "${filepath}"`);
      if (fs.existsSync(filepath)) {
        console.log(`- File already exists, quitting`);
        await samplePage.close();
        await page.close();
        await browser.close();
        return;
      } else {
        await samplePage.exposeFunction("saveBufferToFile", saveBufferToFile);
        await samplePage.evaluate(
          async (downloadUrl, targetPath) => {
            function arrayBufferToString(buffer) {
              let bufView = new Uint8Array(buffer);
              let length = bufView.length;
              let result = "";
              let addition = Math.pow(2, 8) - 1;
              for (var i = 0; i < length; i += addition) {
                if (i + addition > length) {
                  addition = length - i;
                }
                result += String.fromCharCode.apply(
                  null,
                  bufView.subarray(i, i + addition)
                );
              }
              return result;
            }
            return fetch(downloadUrl)
              .then(response => response.arrayBuffer())
              .then(arrayBuffer => {
                var bufstring = arrayBufferToString(arrayBuffer);
                return window.saveBufferToFile(bufstring, targetPath);
              })
              .catch(function(error) {
                console.log("Request failed: ", error);
              });
          },
          downloadUrl,
          filepath
        );
        console.log(`- Downloaded finished`);
      }
      await samplePage.close();
    }
  }
  await browser.close();
})();
