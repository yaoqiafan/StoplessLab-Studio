import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  markdownToEditorHtml,
  normalizeMarkdownForCompare,
  tiptapJsonToMarkdown,
} from '../../src/tools/vault/markdownBridge.ts';

test('raw HTML and script inside notes are escaped, not rendered', () => {
  const html = markdownToEditorHtml('<img src=x onerror=alert(1)>\n\n```js\n<script>alert(1)</script>\n```');
  assert.ok(!html.includes('<img'), html);
  assert.ok(!html.includes('<script>'), html);
  assert.ok(html.includes('&lt;script&gt;'), html);
});

test('javascript: links are not turned into anchors', () => {
  const html = markdownToEditorHtml('[x](javascript:alert(1)) [ok](https://example.com/a)');
  assert.ok(!/href="javascript:/i.test(html), html);
  assert.ok(html.includes('<a href="https://example.com/a">ok</a>'), html);
});

test('headings, task lists and tables become editor HTML', () => {
  const html = markdownToEditorHtml('# T\n\n- [x] done\n\n| a | b |\n|---|---|\n| 1 | 2 |');
  assert.ok(html.startsWith('<h1>T</h1>'), html);
  assert.ok(html.includes('data-type="taskItem" data-checked="true"'), html);
  assert.ok(html.includes('<th><p>a</p></th>') && html.includes('<td><p>2</p></td>'), html);
});

test('editor JSON serialises back to markdown', () => {
  const md = tiptapJsonToMarkdown({
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Hi' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'bold', marks: [{ type: 'bold' }] },
          { type: 'text', text: ' and ' },
          { type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href: 'https://x.y' } }] },
        ],
      },
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one' }] }] }] },
      { type: 'codeBlock', attrs: { language: 'js' }, content: [{ type: 'text', text: 'let a = 1;' }] },
    ],
  });
  assert.equal(md, '## Hi\n\n**bold** and [link](https://x.y)\n\n- one\n\n```js\nlet a = 1;\n```');
});

test('compare-normalisation ignores layout but keeps content', () => {
  assert.equal(normalizeMarkdownForCompare('* a\n\n\n+ b'), normalizeMarkdownForCompare('- a\n- b'));
  assert.equal(normalizeMarkdownForCompare('|a|b|\n|:---|---:|'), normalizeMarkdownForCompare('| a | b |\n| --- | --- |'));
  assert.notEqual(normalizeMarkdownForCompare('- a'), normalizeMarkdownForCompare('- b'));
  assert.match(normalizeMarkdownForCompare('- a\nlazy'), /lazy-continuation/);
});
