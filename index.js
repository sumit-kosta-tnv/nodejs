const express = require('express');
const { chromium } = require('playwright');
const cors = require('cors')




const app = express();
app.use(cors())
app.use(express.json());

let browser;
let page;

// 🔥 Launch browser once (reuse for performance)
(async () => {
  browser = await chromium.launch({
    headless: false,
    slowMo: 50
  });

  const context = await browser.newContext();
  page = await context.newPage();

  await page.goto('https://gemini.google.com/');
})();

app.post("/ask", async (req, res) => {
  try {
    const { question } = req.body;

    const prompt = `Here is the Question: ${question}. Reply without images, table or anything else only text nothing else`;

    // Wait for textbox
    const editor = page.getByRole('textbox');
    await editor.waitFor();

    // Clear previous content (important)
    await editor.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');

    // Type prompt
    await page.keyboard.type(prompt);

    const sendButton = page.locator('button[aria-label="Send message"]');

    // Count existing responses
    const responses = page.locator('div[id^="model-response-message-content"]');
    const prevCount = await responses.count();

    // Send + wait for new response
    await Promise.all([
      page.waitForFunction(
        (count) => {
          return document.querySelectorAll('div[id^="model-response-message-content"]').length > count;
        },
        prevCount
      ),
      sendButton.click()
    ]);

    const lastResponse = responses.last();

    // Wait until streaming finishes
    await page.waitForFunction(() => {
      const els = document.querySelectorAll('div[id^="model-response-message-content"]');
      const last = els[els.length - 1];
      return last && last.getAttribute('aria-busy') === 'false';
    });

    // ✅ Extract structured content
    const parsed = await lastResponse.evaluate(el => {
      const result = [];

      function walk(node) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          const tag = node.tagName.toLowerCase();

          if (['p', 'h1', 'h2', 'h3', 'li', 'b', 'strong'].includes(tag)) {
            const text = node.innerText.trim();
            if (text) {
              result.push({ tag, text });
            }
          }

          node.childNodes.forEach(walk);
        }
      }

      walk(el);
      return result;
    });

    // ✅ Send API response
    res.status(200).json({
      success: true,
      data: parsed
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.listen(5000, () => {
  console.log("Server running on http://localhost:5000");
});