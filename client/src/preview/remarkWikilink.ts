import type { Root, Parent, PhrasingContent } from 'mdast';

/**
 * Remark plugin turning `[[Target]]`, `[[Target|alias]]` and `#tag` inside text
 * nodes into custom `wiki-link` / `doc-tag` elements. Operating on the mdast
 * text nodes (rather than regexing HTML) means code blocks, inline code and
 * existing links are naturally untouched.
 */
const SYNTAX = /\[\[([^\][\n|]+)(?:\|([^\][\n]+))?\]\]|(^|[\s(])#([\p{L}\p{N}_/-]+)/gu;

export function remarkWikilink() {
  return (tree: Root) => transformChildren(tree);
}

function transformChildren(parent: Parent): void {
  const out: PhrasingContent[] = [];
  let changed = false;

  for (const child of parent.children) {
    if (child.type !== 'text') {
      // don't rewrite inside existing links
      if ('children' in child && child.type !== 'link' && child.type !== 'linkReference') {
        transformChildren(child as Parent);
      }
      out.push(child as PhrasingContent);
      continue;
    }

    const value = child.value;
    let lastIndex = 0;
    SYNTAX.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = SYNTAX.exec(value)) !== null) {
      const [full, target, alias, tagLead, tag] = match;
      const start = match.index;
      changed = true;

      if (start > lastIndex) out.push({ type: 'text', value: value.slice(lastIndex, start) });

      if (target !== undefined) {
        const display = (alias ?? target).trim();
        out.push({
          type: 'text',
          value: display,
          data: {
            hName: 'wiki-link',
            hProperties: { target: target.trim(), alias: display },
            hChildren: [{ type: 'text', value: display }],
          },
        } as PhrasingContent);
      } else {
        if (tagLead) out.push({ type: 'text', value: tagLead });
        out.push({
          type: 'text',
          value: `#${tag}`,
          data: {
            hName: 'doc-tag',
            hProperties: { tag: tag.toLowerCase() },
            hChildren: [{ type: 'text', value: `#${tag}` }],
          },
        } as PhrasingContent);
      }
      lastIndex = start + full.length;
    }

    if (!changed || lastIndex === 0) {
      out.push(child);
    } else if (lastIndex < value.length) {
      out.push({ type: 'text', value: value.slice(lastIndex) });
    }
  }

  if (changed) parent.children = out as Parent['children'];
}
