import _ from 'lodash';
import { truncateText } from 'src/utilities/textHelper';

const contentToText = (content) => {
  if (typeof (content) === 'undefined' || !content ||
    typeof (content.ops) === 'undefined' || !content.ops) {
    return '';
  }
  return (Array.isArray(content.ops) ? content.ops : []).reduce((txt, operation) => {
    if (typeof operation?.insert !== 'string') { return txt + ' ' };
    return txt + operation.insert;
  }, '');
};

// The content of an analysis as one line, for its header; each text shortened to maxLength when given. Content
// stored without ops (e.g. through the API) and inserts that are not text (embeds) count as empty text.
const oneLineContent = (content, maxLength) => {
  const ops = Array.isArray(content?.ops) ? content.ops : [{ insert: '' }];
  return {
    ops: ops.map((op) => {
      if (typeof op?.insert !== 'string') { return { ...op, insert: '' }; }
      const line = op.insert.replace(/\n/g, ' ');
      return { ...op, insert: maxLength ? truncateText(line, maxLength) : line };
    }),
  };
};

const keepSupSub = (value) => {
  const content = [];
  value.ops.forEach((op) => {
    if (typeof op.insert === 'string' && op.insert !== '\n') {
      if (op.attributes
            && op.attributes.script
            && (op.attributes.script === 'super'
                || op.attributes.script === 'sub')) {
        content.push({
          insert: op.insert,
          attributes: { script: op.attributes.script }
        });
      } else {
        content.push({ insert: op.insert });
      }
    }
  });
  content.filter(op => op).push({ insert: '\n' });
  // NB: what is this for?
  // if (content.length === 1) {
  //   content.unshift({ insert: '-' });
  // }
  return content;
};

const isImageOp = op => op && op.insert && typeof op.insert === 'object' && op.insert.image;

// A delta is stored as the API was sent it: its ops can be something other than a list, or hold null, which Quill
// fails on.
const keptOps = (ops) => (Array.isArray(ops) ? ops : []).filter(op => op && !isImageOp(op));

const stripImages = (value) => {
  if (!value) return value;
  if (Array.isArray(value)) return keptOps(value);
  if (value.ops) return { ...value, ops: keptOps(value.ops) };
  return value;
};

const rmRedundantSpaceBreak = (target) => {
  return target.replace(/\n/g, '').replace(/\s\s+/g, ' ');
};

// Ops are stored as the API was sent them: a delta can have no ops, and an op an embed or no insert, which are
// kept as they are.
const rmOpsRedundantSpaceBreak = (ops) => {
  const clearOps = (Array.isArray(ops) ? ops : []).map((op) => {
    if (typeof op?.insert !== 'string') { return op; }
    op.insert = rmRedundantSpaceBreak(op.insert);
    return op;
  });
  return clearOps;
};

const rmDeltaRedundantSpaceBreak = (delta) => {
  const clearOps = rmOpsRedundantSpaceBreak(delta?.ops);
  return { ops: clearOps };
};

const frontBreak = (content) => {
  const res = [{ insert: '\n' }, ...content];
  return res;
};

const mapValueToGroupRegex = (content, matchedGroup) => {
  let newContent = _.cloneDeep(content);
  matchedGroup.forEach((m, idx) => {
    newContent = newContent.map((d) => {
      const patt = `#{${idx + 1}}`;
      const insertString = d.insert;
      const dd = { ...d };
      dd.insert = insertString.replace(patt, m || '');
      return dd;
    });
  });

  return newContent;
};

export {
  contentToText,
  oneLineContent,
  keepSupSub,
  rmDeltaRedundantSpaceBreak,
  rmOpsRedundantSpaceBreak,
  rmRedundantSpaceBreak,
  frontBreak,
  stripImages,
};
