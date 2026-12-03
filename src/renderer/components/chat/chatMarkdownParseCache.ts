import type { Options } from 'react-markdown';

type RemarkPlugin = Extract<NonNullable<Options['remarkPlugins']>[number], (...args: never[]) => unknown>;
type Processor = ThisParameterType<RemarkPlugin>;
type ParsedMarkdown = ReturnType<NonNullable<Processor['parser']>>;

const minimumLength = 1_024;
const maximumLength = 24 * 1_024;
const maximumTotalLength = 256 * 1_024;
const cachedTrees = new Map<string, ParsedMarkdown>();
let totalLength = 0;

// Used after the fixed chat GFM parser. Every render still runs the
// context-specific transforms and builds links with its own handlers.
export function cacheChatMarkdownParse(this: Processor) {
  const parse = this.parser;
  if (!parse) return;

  this.parser = (source, file) => {
    if (source.length < minimumLength || source.length > maximumLength) return parse(source, file);

    const cached = cachedTrees.get(source);
    if (cached) {
      cachedTrees.delete(source);
      cachedTrees.set(source, cached);
      return structuredClone(cached);
    }

    const tree = parse(source, file);
    cachedTrees.set(source, structuredClone(tree));
    totalLength += source.length;
    for (const oldest of cachedTrees.keys()) {
      if (totalLength <= maximumTotalLength) break;
      cachedTrees.delete(oldest);
      totalLength -= oldest.length;
    }
    return tree;
  };
}
