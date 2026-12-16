import { ALIAS_PATTERNS, KET_TAGS } from 'src/utilities/ketcherSurfaceChemistry/constants';

const extractText = (content) => {
  if (!content) return '';
  try {
    const parsed = JSON.parse(content);
    if (parsed?.blocks?.[0]?.text != null) return parsed.blocks[0].text;
    if (Array.isArray(parsed?.paragraphs)) {
      return parsed.paragraphs
        .flatMap((paragraph) => paragraph.parts || [])
        .map((part) => part.text || '')
        .join('');
    }
  } catch (_e) {
    return content;
  }
  return '';
};

export const parseTextNodeLine = (line) => {
  if (typeof line !== 'string') return null;
  const parts = line.split(KET_TAGS.textIdentifier);
  if (parts.length < 3) return null;

  const position = parseInt(parts[0], 10);
  if (ALIAS_PATTERNS.threeParts.test(parts[1])) {
    const alias = parts[1];
    const content = parts.slice(2).join(KET_TAGS.textIdentifier);
    if (!content) return null;
    return {
      format: 'ket2',
      position: Number.isNaN(position) ? null : position,
      key: null,
      alias,
      content,
      text: extractText(content),
    };
  }

  if (parts.length < 4) return null;
  const [, key, alias, ...rest] = parts;
  if (!ALIAS_PATTERNS.threeParts.test(alias)) return null;
  const content = rest.join(KET_TAGS.textIdentifier);
  if (!content) return null;
  return {
    format: 'draft',
    position: Number.isNaN(position) ? null : position,
    key,
    alias,
    content,
    text: extractText(content),
  };
};
