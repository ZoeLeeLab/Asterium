import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

// Match ReactMarkdown's default remark-to-rehype pipeline. The renderer
// still runs its element, link and raw HTML handling on every result.
const markdown = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: true })
  .freeze();

self.onmessage = (event: MessageEvent<string>) => {
  try {
    self.postMessage(JSON.stringify(markdown.runSync(markdown.parse(event.data))));
  } catch {
    self.postMessage(null);
  }
};
